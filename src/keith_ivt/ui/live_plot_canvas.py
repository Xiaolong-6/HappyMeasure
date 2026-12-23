"""Keep CPU-heavy Matplotlib rasterization out of the Fast acquisition process."""

from __future__ import annotations

from concurrent.futures import Future, ProcessPoolExecutor
from functools import lru_cache
import logging
import multiprocessing
import pickle
from typing import NamedTuple

import numpy as np
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg

logger = logging.getLogger(__name__)


class _Trace(NamedTuple):
    xy: np.ndarray
    xlim: tuple[float, float]
    ylim: tuple[float, float]


def _warm_up() -> None:
    """Load Matplotlib in the spawned worker during instrument setup."""
    from matplotlib.font_manager import FontProperties, findfont

    findfont(FontProperties())


@lru_cache(maxsize=1)
def _build_canvas(snapshot: bytes, dpi: float) -> FigureCanvasAgg:
    # Only accepts this process's in-memory Figure snapshot. Matplotlib omits
    # the GUI canvas and resets the device DPI when copying the figure.
    figure = pickle.loads(snapshot)
    figure.set_dpi(dpi)
    return FigureCanvasAgg(figure)


def _render_frame(
    snapshot: bytes, dpi: float, trace: _Trace | None = None
) -> tuple[bytes, list[tuple]]:
    # This cache lives only in the single render worker. Each update supplies
    # the complete visible trace, so skipped previews never leave holes.
    canvas = _build_canvas(snapshot, dpi)
    if trace is not None:
        (ax,) = canvas.figure.axes
        ax.lines[0].set_data(*trace.xy.T)
        ax.set_xlim(trace.xlim)
        ax.set_ylim(trace.ylim)
    canvas.draw()
    positions = [ax.get_position().bounds for ax in canvas.figure.axes]
    return bytes(canvas.buffer_rgba()), positions


class LivePlotCanvas(FigureCanvasTkAgg):
    """Render at most one frame at a time. Only Tk presents finished pixels."""

    def __init__(self, figure, master) -> None:
        super().__init__(figure, master=master)
        self._pool: ProcessPoolExecutor | None = None
        self._frame: Future | None = None
        self._poll_id: str | None = None
        self._template: tuple[tuple, bytes] | None = None
        self._enabled = False
        self._failed = False
        self._dirty = False
        self._discard = False
        self.get_tk_widget().bind("<Destroy>", self._close, add="+")

    def _worker(self) -> ProcessPoolExecutor:
        if self._pool is None:
            self._pool = ProcessPoolExecutor(
                max_workers=1, mp_context=multiprocessing.get_context("spawn")
            )
        return self._pool

    def set_fast_preview(
        self, enabled: bool, *, reset: bool = False, preparing: bool = False
    ) -> None:
        if reset or not enabled or preparing:
            # An old sweep, view or history window must never replace a new
            # display, even if its render finishes after the next Start.
            self._template = None
            self._discard = self._frame is not None
            self._dirty = False
        self._enabled = enabled and not preparing
        if not enabled or preparing:
            self._failed = False
        if enabled and preparing and self._pool is None:
            try:
                self._worker().submit(_warm_up)
            except Exception:
                self._fallback()

    def _snapshot(self) -> tuple[bytes, _Trace | None]:
        # Only the single live line has a known set of variable properties.
        # Annotations, multiple views and other artists use a fresh figure.
        axes = self.figure.axes
        if len(axes) == 1:
            ax = axes[0]
            signature = getattr(ax, "_happy_live_axis_signature", None)
            if signature and len(ax.lines) == 1 and not any(t.get_visible() for t in ax.texts):
                line = ax.lines[0]
                key = (
                    ax,
                    signature,
                    line,
                    line.get_marker(),
                    line.get_linestyle(),
                    line.get_color(),
                    line.get_linewidth(),
                    self._size,
                    self.figure.dpi,
                )
                if self._template is None or self._template[0] != key:
                    self._template = key, pickle.dumps(
                        self.figure, protocol=pickle.HIGHEST_PROTOCOL
                    )
                trace = _Trace(np.array(line.get_xydata(), copy=True), ax.get_xlim(), ax.get_ylim())
                return self._template[1], trace
        self._template = None
        return pickle.dumps(self.figure, protocol=pickle.HIGHEST_PROTOCOL), None

    def draw(self) -> None:
        if not self._enabled or self._failed or self.is_saving():
            super().draw()
            return
        if self._frame is not None:
            self._dirty = True
            return
        try:
            # Freeze on the Tk thread. Passing a mutable Figure directly to
            # submit would let its feeder thread race with the next update.
            self._size = self.get_width_height(physical=True)
            snapshot, trace = self._snapshot()
            self._frame = self._worker().submit(_render_frame, snapshot, self.figure.dpi, trace)
            self._poll_id = self.get_tk_widget().after(16, self._poll_frame)
        except Exception:
            self._fallback()

    def _poll_frame(self) -> None:
        self._poll_id = None
        frame = self._frame
        if frame is None:
            return
        if not frame.done():
            self._poll_id = self.get_tk_widget().after(16, self._poll_frame)
            return
        self._frame = None
        try:
            if not self._discard and self._size == self.get_width_height(physical=True):
                pixels, positions = frame.result()
                if len(positions) == len(self.figure.axes):
                    # Mirror constrained layout for pan, zoom and hit testing.
                    for ax, position in zip(self.figure.axes, positions):
                        ax.set_position(position)
                        ax.set_in_layout(True)
                    self.renderer = self.get_renderer()
                    self.renderer.buffer_rgba().cast("B")[:] = pixels
                    self.blit()
        except Exception:
            self._fallback()
            return
        self._discard = False
        if self._dirty and self._enabled:
            self._dirty = False
            self.draw_idle()

    def _fallback(self) -> None:
        logger.exception("Fast plot worker unavailable, using local drawing for this sweep")
        self._close()
        self._failed = True
        super().draw_idle()

    def _close(self, event=None) -> None:
        if self._poll_id is not None:
            self.get_tk_widget().after_cancel(self._poll_id)
            self._poll_id = None
        if self._pool is not None:
            self._pool.shutdown(wait=False, cancel_futures=True)
            self._pool = None
        self._frame = None
        self._template = None
        self._dirty = False
        self._discard = False
