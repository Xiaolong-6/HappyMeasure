"""Small, display-only graph of the programmed source, never a DUT prediction."""

from __future__ import annotations

import math
import tkinter as tk
from dataclasses import dataclass

from keith_ivt.ui.plot_optimizer import extrema_envelope
from keith_ivt.ui.workbench.presentation import quantity


@dataclass(frozen=True)
class SourcePreview:
    """Bounded plot coordinates in sample order or elapsed seconds."""

    x: list[float]
    y: list[float]
    unit: str
    time: bool = False
    continuous: bool = False

    @classmethod
    def sweep(cls, values: list[float], unit: str) -> SourcePreview:
        # Use the same values the point counter just generated. Preserve extrema,
        # turning points and endpoints without retaining a second full sweep.
        x, y = extrema_envelope(range(1, len(values) + 1), values, max_points=1200)
        return cls(x, y, unit)

    @classmethod
    def hold(cls, value: float, duration: float | None, unit: str) -> SourcePreview:
        if not math.isfinite(value):
            raise ValueError("Setpoint must be finite.")
        if duration is not None and (not math.isfinite(duration) or duration <= 0):
            raise ValueError("Duration must be finite and positive.")
        return cls([0, duration or 1], [value, value], unit, True, duration is None)


class ProgramPreview(tk.Canvas):
    """Draw on resize/edit, with at most one scheduled redraw per UI turn."""

    def __init__(self, parent, palette) -> None:
        super().__init__(
            parent,
            width=1,
            height=188,
            background=palette["bg"],
            highlightthickness=0,
            borderwidth=0,
        )
        self.palette = palette
        self.program: SourcePreview | None = None
        self._pending: str | None = None
        self._icon: tk.Canvas | None = None
        self.bind("<Configure>", self._schedule)
        self.bind("<Destroy>", self._cancel)

    def thumbnail(self, parent) -> tk.Canvas:
        """A compact source shape, updated from the same bounded preview as the full plot."""
        self._icon = tk.Canvas(
            parent,
            width=52,
            height=26,
            background=self.palette["bg"],
            highlightthickness=0,
            borderwidth=0,
        )
        return self._icon

    def _draw_thumbnail(self) -> None:
        canvas, p = self._icon, self.program
        if canvas is None:
            return
        canvas.delete("all")
        if p is None:
            return
        low, high = min(p.y), max(p.y)
        span = p.x[-1] - p.x[0]
        pts = [
            (
                5 + 42 * ((x - p.x[0]) / span) if span else 26,
                21 - 16 * ((y - low) / (high - low)) if low != high else 13,
            )
            for x, y in zip(p.x, p.y, strict=True)
        ]
        color = self.palette["accent"]
        if len(pts) > 1:
            canvas.create_line(pts, fill=color, width=2)
        for x, y in (pts[0], pts[-1]):
            canvas.create_oval(x - 2.5, y - 2.5, x + 2.5, y + 2.5, fill=color, outline="")

    def set_program(self, program: SourcePreview | None) -> None:
        self.program = program
        self._schedule()

    def _cancel(self, _event) -> None:
        if self._pending:
            self.after_cancel(self._pending)
            self._pending = None

    def _schedule(self, _event=None) -> None:
        if not self._pending:
            self._pending = self.after_idle(self._draw)

    def _draw(self) -> None:
        self._pending = None
        self._draw_thumbnail()
        self.delete("all")
        p = self.program
        width, height = self.winfo_width(), self.winfo_height()
        if width < 100 or height < 80:
            return

        def label(x, y, text, anchor="center"):
            return self.create_text(
                x, y, anchor=anchor, text=text, fill=self.palette["muted"], font="TkDefaultFont"
            )

        if p is None:
            label(width / 2, height / 2, "Check source settings")
            return

        ymin, ymax = min(p.y), max(p.y)
        xmin, xmax = p.x[0], p.x[-1]
        bottom, top, right = height - 30, 12, width - 14
        labels = (
            [(ymax, top + 8), (ymin, bottom - 8)] if ymin < ymax else [(ymin, (bottom + top) / 2)]
        )
        left = 0
        for value, y in labels:
            item = label(12, y, quantity(value, p.unit), "w")
            bounds = self.bbox(item)
            if bounds:
                left = max(left, bounds[2] + 14)
        if right - left < 40:
            return

        self.create_rectangle(left, top, right, bottom, outline=self.palette["border"])
        if ymin < 0 < ymax:
            zero = top + 8 + ymax * (bottom - top - 16) / (ymax - ymin)
            self.create_line(left, zero, right, zero, fill=self.palette["border"])

        color = self.palette["accent"]
        pts = [
            (
                left
                + 6
                + (right - left - 12) * ((x - xmin) / (xmax - xmin) if xmax != xmin else 0.5),
                bottom
                - 8
                - (bottom - top - 16) * ((y - ymin) / (ymax - ymin) if ymax != ymin else 0.5),
            )
            for x, y in zip(p.x, p.y, strict=True)
        ]
        if len(pts) > 1:
            self.create_line(pts, fill=color, width=2)
            for x, y in (pts[0], pts[-1]):
                self.create_oval(x - 3, y - 3, x + 3, y + 3, fill=color, outline="")
        if not p.time and len(pts) < (right - left) / 5:
            for x, y in pts:
                self.create_oval(x - 2, y - 2, x + 2, y + 2, fill=color, outline="")
        baseline = (height + bottom) / 2
        if xmin == xmax:
            label((left + right) / 2, baseline, "Point 1")
            return
        label(left, baseline, "0 s" if p.time else "1", "w")
        end = "Until Stop" if p.continuous else f"{xmax:g} s" if p.time else f"{int(xmax):,}"
        label(right, baseline, end, "e")
        if right - left > (265 if p.time else 215):
            label((left + right) / 2, baseline, "Time" if p.time else "Point index")
