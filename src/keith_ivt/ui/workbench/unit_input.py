"""Quantity editing only. The driver receives SI floats through SweepConfig as before."""

from __future__ import annotations

from collections.abc import Callable
import tkinter as tk
from tkinter import ttk

from keith_ivt.models import SweepMode
from keith_ivt.ui.workbench.engineering import format_quantity, parse_quantity


class QuantityVar(tk.DoubleVar):
    """Draft SI value, or the literal unfinished edit, never a previous valid value."""

    def __init__(self, master, label: str, unit: str | Callable[[], str], value):
        self.label = label
        self._unit = unit
        self._root_widget = master
        super().__init__(master=master, value=value)

    @property
    def unit(self) -> str:
        return self._unit() if callable(self._unit) else self._unit

    def raw(self) -> str:
        return str(self._root_widget.getvar(str(self)))

    def get(self) -> float:
        try:
            return parse_quantity(self.raw(), self.unit)
        except ValueError as exc:
            raise ValueError(f"{self.label} — {exc}") from exc


def init_quantities(app) -> None:
    """Bind dimensions to the active source direction, including restored presets."""
    defaults = app.settings

    def source() -> str:
        return "V" if app._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A"

    def measured() -> str:
        return "A" if source() == "V" else "V"

    app.start = QuantityVar(app.root, "Start", source, defaults.default_start)
    app.stop = QuantityVar(app.root, "Stop", source, defaults.default_stop)
    app.step = QuantityVar(app.root, "Step", source, defaults.default_step)
    app.constant_value = QuantityVar(
        app.root, "Time setpoint", source, defaults.default_constant_value
    )
    app.duration_s = QuantityVar(app.root, "Duration", "s", defaults.default_duration_s)
    app.interval_s = QuantityVar(app.root, "Interval", "s", defaults.default_interval_s)
    app.compliance = QuantityVar(app.root, "Compliance", measured, defaults.default_compliance)
    app.nplc = QuantityVar(app.root, "NPLC", "", defaults.default_nplc)
    app.delay_s = QuantityVar(app.root, "Delay", "s", defaults.default_delay_s)
    app.source_range = QuantityVar(app.root, "Source range", source, defaults.default_source_range)
    app.measure_range = QuantityVar(
        app.root, "Measure range", measured, defaults.default_measure_range
    )


def bind_quantity(app, entry: ttk.Entry, var: QuantityVar) -> None:
    """Show readable SI units while preserving the operator's caret during edits.

    The display string is local to this entry. Every edit immediately reaches
    the draft, including a paste followed directly by Start without FocusOut.
    """
    displayed = tk.StringVar(master=entry)
    app.style.map(
        "Quantity.TEntry",
        bordercolor=[("invalid", app._palette["danger"]), ("focus", app._palette["accent"])],
    )
    entry.configure(textvariable=displayed, style="Quantity.TEntry")
    syncing = False

    def render(*_args):
        nonlocal syncing
        if syncing:
            return
        try:
            text = format_quantity(var.get(), var.unit)
        except ValueError:
            text = var.raw()
            entry.state(["invalid"])
        else:
            entry.state(["!invalid"])
        syncing = True
        try:
            displayed.set(text)
        finally:
            syncing = False

    def edit(*_args):
        nonlocal syncing
        if syncing:
            return
        text = displayed.get()
        try:
            value = parse_quantity(text, var.unit)
        except ValueError:
            entry.state(["invalid"])
            draft = text
        else:
            entry.state(["!invalid"])
            draft = value
        syncing = True
        try:
            var.set(draft)
        finally:
            syncing = False

    render()
    read_token = displayed.trace_add("write", edit)
    write_token = var.trace_add("write", render)
    entry.bind("<FocusOut>", render, add="+")
    entry.bind("<Return>", render, add="+")
    # Auto ranges may keep their value when source direction changes.
    entry.bind("<<QuantityUnitChanged>>", render, add="+")

    def detach(_event):
        displayed.trace_remove("write", read_token)
        var.trace_remove("write", write_token)

    entry.bind("<Destroy>", detach, add="+")
