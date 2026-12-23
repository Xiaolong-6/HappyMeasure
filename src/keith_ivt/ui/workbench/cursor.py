"""Read-only, linked inspection for monotonic I–V sweeps.

The cursor snaps to an acquired sample. A difference is offered only for two
traces with matching source coordinates, in the signed linear view. A reversed
or repeated branch has no single-valued y(x); keep point inspection there.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import isclose, isfinite

import numpy as np
from matplotlib.lines import Line2D
from matplotlib.text import Text

from keith_ivt.ui.plot_views import PlotView
from keith_ivt.utils.formatting import format_si


@dataclass(frozen=True)
class Samples:
    name: str
    x: np.ndarray
    y: np.ndarray
    color: str
    selected: bool

    @classmethod
    def from_line(cls, line, name: str, selected: bool) -> Samples | None:
        x = line.get_xdata(orig=False)
        y = line.get_ydata(orig=False)
        if not len(x) or not np.isfinite(x).all():
            return None
        if x[-1] < x[0]:
            x, y = x[::-1], y[::-1]
        if np.any(np.diff(x) <= 0):
            return None
        return cls(name, x, y, line.get_color(), selected)

    def nearest(self, x: float) -> int:
        right = int(self.x.searchsorted(x))
        if right >= len(self.x) or (right and x - self.x[right - 1] <= self.x[right] - x):
            return right - 1
        return right

    def value_at(self, x: float) -> float | None:
        index = self.nearest(x)
        y = self.y[index]
        if isfinite(y) and isclose(x, self.x[index], rel_tol=1e-12):
            return float(y)
        return None


def _format(value, axis_label: str) -> str:
    unit = axis_label.rpartition("(")[-1].rstrip(")")
    if unit in {"A", "V"}:
        return format_si(value, unit, 6)
    return f"{value:.6g} {unit}"


def _paint(artist, axis, renderer) -> None:
    # Transient artists never join the axes. Hovering cannot affect limits,
    # legends, the number of trace lines, or an exported figure.
    artist.set_figure(axis.figure)
    artist.set_clip_box(axis.bbox)
    artist.draw(renderer)


def _inspection_text(ax, x, hits: list[tuple[str, float]]) -> str:
    """Align identifiers and readings in separate columns, preserving displayed units."""
    values = hits.copy()
    if len(hits) == len(ax._inspectable) == 2 and ax._happy_view is PlotView.LINEAR:
        (a, y1), (b, y2) = hits
        values.append((f"{a} − {b}", y1 - y2))
    names = max((len(name) for name, _ in values), default=0)
    readings = [_format(value, ax.get_ylabel()) for _, value in values]
    width = max(map(len, readings), default=0)
    rows = [_format(x, ax.get_xlabel())]
    for (name, _), reading in zip(values, readings):
        rows.append(f"{name:<{names}}   {reading:>{width}}")
    return "\n".join(rows)


def _readout(ax, renderer, palette, text: str, on_left: bool) -> Text:
    """Float opposite the pointer and below the legend if there is room."""
    compact = ax.bbox.height < 155 or ax.bbox.width < 310
    inset_x = min(0.10, 15 / max(ax.bbox.width, 1))
    inset_y = min(0.15, 15 / max(ax.bbox.height, 1))
    top = 1 - inset_y
    label = Text(
        inset_x if on_left else 1 - inset_x,
        top,
        text,
        transform=ax.transAxes,
        ha="left" if on_left else "right",
        multialignment="left",
        va="top",
        color=palette["fg"],
        fontfamily="DejaVu Sans Mono",
        fontsize=8 if compact else 9,
        linespacing=1.15 if compact else 1.55,
        bbox=dict(
            boxstyle="round,pad=0.48,rounding_size=0.23",
            fc=palette["card"],
            ec=palette.get("border", palette["grid"]),
            lw=0.85,
        ),
    )
    legend = ax.get_legend()
    if legend is not None and legend.get_visible():
        bounds = legend.get_window_extent(renderer).transformed(ax.transAxes.inverted())
        same_side = bounds.x0 < 0.5 if on_left else bounds.x1 > 0.5
        if same_side and bounds.y0 > 0.55:
            label.set_figure(ax.figure)
            height = label.get_window_extent(renderer).height
            if (bounds.y0 - 2 * inset_y) * ax.bbox.height >= height:
                label.set_y(bounds.y0 - inset_y)
    return label


class LinkedCursor:
    def __init__(self, canvas):
        self.canvas = canvas
        self.background = None
        canvas.mpl_connect("draw_event", self.invalidate)
        canvas.mpl_connect("resize_event", self.invalidate)

    def invalidate(self, _event=None) -> None:
        self.background = None

    def clear(self) -> None:
        if self.background is not None:
            self.canvas.restore_region(self.background)
            self.canvas.blit()
            self.invalidate()

    def move(self, event, palette) -> bool:
        origin = event.inaxes
        samples = getattr(origin, "_inspectable", None)
        if not samples or event.xdata is None or not isfinite(event.xdata):
            self.clear()
            return False
        # The primary trace is selected first. Do not extrapolate in the
        # margins, bridge a missing log value, or invent an interpolated point.
        primary = next((s for s in samples if s.x[0] <= event.xdata <= s.x[-1]), None)
        if primary is None:
            self.clear()
            return False
        x = primary.x[primary.nearest(event.xdata)]
        if primary.value_at(x) is None:
            self.clear()
            return False
        figure = self.canvas.figure
        renderer = self.canvas.get_renderer()
        if self.background is None:
            self.background = self.canvas.copy_from_bbox(figure.bbox)
        self.canvas.restore_region(self.background)
        for ax in figure.axes:
            curves = getattr(ax, "_inspectable", None)
            if not curves or ax.get_xlabel() != origin.get_xlabel():
                continue
            left, right = sorted(ax.get_xlim())
            if not left <= x <= right:
                continue
            _paint(
                Line2D(
                    [x, x],
                    [0, 1],
                    transform=ax.get_xaxis_transform(),
                    color=palette["muted"],
                    linestyle="--",
                    linewidth=0.8,
                ),
                ax,
                renderer,
            )
            hits = []
            for series in curves:
                value = series.value_at(x)
                if value is not None:
                    hits.append((series.name, value))
                    _paint(
                        Line2D(
                            [x],
                            [value],
                            marker="o",
                            markersize=6,
                            markeredgecolor=palette["plot_bg"],
                            color=series.color,
                            transform=ax.transData,
                        ),
                        ax,
                        renderer,
                    )
            if ax is origin:
                on_left = event.x > ax.bbox.x0 + ax.bbox.width / 2
                label = _readout(ax, renderer, palette, _inspection_text(ax, x, hits), on_left)
                _paint(label, ax, renderer)
        self.canvas.blit()
        return True
