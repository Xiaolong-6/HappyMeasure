"""Preserve distinctive suffixes in constrained labels without modifying sample identity."""

from __future__ import annotations

from collections.abc import Callable
from tkinter import ttk

from keith_ivt.ui.widgets import ToolTip


def middle_ellipsis(value: str, width: int, measure: Callable[[str], int]) -> str:
    if measure(value) <= width:
        return value
    if width < measure("…"):
        return ""
    lo, hi, best = 1, len(value) - 1, "…"
    while lo <= hi:
        count = (lo + hi) // 2
        head = count // 2
        trial = value[:head] + "…" + value[head - count :]
        if measure(trial) <= width:
            best, lo = trial, count + 1
        else:
            hi = count - 1
    return best


def whole_fields(value: str, width: int, measure: Callable[[str], int]) -> str:
    """Shorten only between fields. Never drop a sign, digit or unit."""
    if measure(value) <= width:
        return value
    fields = [s.strip() for s in value.split("·")]
    for end in range(len(fields), 0, -1):
        option = " · ".join(fields[:end]) + ("  …" if end < len(fields) else "")
        if measure(option) <= width:
            return option
    return "…" if width >= measure("…") else ""


class FittedLabel(ttk.Label):
    """Fit on text or geometry changes, without repeated measuring on sample updates."""

    def __init__(self, master, **options) -> None:
        super().__init__(master, **options)
        self._full = ""
        self._identity = True
        self._tip = ToolTip(self, "")
        self.bind("<Configure>", self._fit)
        self.bind("<<ThemeChanged>>", self._fit)

    def show(self, text: str, *, identity: bool = True) -> None:
        if (text, identity) != (self._full, self._identity):
            self._identity = identity
            self._full = text
            self._fit()

    def show_fields(self, text: str) -> None:
        self.show(text, identity=False)

    def _fit(self, _event=None) -> None:
        width = self.winfo_width()
        face = self.cget("font") or self.tk.call(
            "ttk::style", "lookup", self.cget("style") or "TLabel", "-font"
        )
        displayed = self._full
        if width > 1 and face:
            shorten = middle_ellipsis if self._identity else whole_fields
            displayed = shorten(
                self._full,
                width - 4,
                lambda s: int(self.tk.call("font", "measure", face, s)),
            )
        if self.cget("text") != displayed:
            self.configure(text=displayed)
        self._tip.text = self._full if displayed != self._full else ""
