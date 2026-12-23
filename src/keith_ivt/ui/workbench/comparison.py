"""Small, read-only comparison of common setup fields with the selected recording."""

from __future__ import annotations

from tkinter import ttk

from keith_ivt.models import SweepKind
from keith_ivt.ui.workbench.engineering import format_quantity
from keith_ivt.ui.workbench.presentation import Program, direction
from keith_ivt.ui.workbench.text_fit import FittedLabel


def differences(previous: Program, draft: Program) -> list[tuple[str, str, str]]:
    rows = []

    def compare(field, recorded, planned):
        if recorded != planned:
            rows.append((field, recorded, planned))

    compare("Device", previous.name, draft.name)
    compare("Direction", direction(previous.mode), direction(draft.mode))
    compare("Sweep", previous.kind.value.title(), draft.kind.value.title())
    source, measured = draft.units
    compare(
        "Compliance",
        format_quantity(previous.compliance, previous.units[1]),
        format_quantity(draft.compliance, measured),
    )
    if (previous.kind, previous.mode) != (draft.kind, draft.mode):
        return rows
    if draft.kind is SweepKind.STEP:
        for field in ("start", "stop", "step"):
            compare(
                field.title(),
                format_quantity(getattr(previous, field), source),
                format_quantity(getattr(draft, field), source),
            )
    if draft.kind is SweepKind.CONSTANT_TIME:
        compare(
            "Setpoint",
            format_quantity(previous.level, source),
            format_quantity(draft.level, source),
        )
        compare("Profile", previous.pacing, draft.pacing)
        compare(
            "Duration",
            "Until STOP" if previous.continuous else format_quantity(previous.duration, "s"),
            "Until STOP" if draft.continuous else format_quantity(draft.duration, "s"),
        )
    else:
        compare("Reverse", "Yes" if previous.reverse else "No", "Yes" if draft.reverse else "No")
    return rows


class Changes(ttk.Frame):
    """Render only changed fields. Never populate the draft from a selected result."""

    def __init__(self, parent) -> None:
        super().__init__(parent)
        self._key: tuple[int, Program, Program] | None = None
        self.columnconfigure((1, 2), weight=1, uniform="values")
        self.labels: list[list[ttk.Label]] = []

    def display(self, trace, draft) -> None:
        key = (
            (trace.trace_id, Program.from_config(trace.result.config), draft)
            if trace and draft
            else None
        )
        if key == self._key:
            return
        self._key = key
        changes = differences(key[1], key[2]) if key else []
        if not changes:
            self.pack_forget()
            return
        if not self.labels:
            ttk.Frame(self, height=1, style="Rule.TFrame").grid(
                row=0, column=0, columnspan=3, sticky="ew", pady=(0, 8)
            )
        data = [("Key changes", f"Trace {trace.trace_id:02d}", "Next run"), *changes]
        while len(self.labels) < len(data):
            row = []
            for column, style in enumerate(("Muted", "Detail", "Changed")):
                label = (FittedLabel if column else ttk.Label)(
                    self,
                    style=f"{style}.TLabel" if self.labels else "Key.TLabel",
                    width=1 if column else 0,
                    anchor="w",
                )
                label.grid(
                    row=len(self.labels) + 1,
                    column=column,
                    sticky="ew",
                    padx=(0, 12 if column == 0 else 0),
                    pady=3,
                )
                row.append(label)
            self.labels.append(row)
        for i, row in enumerate(self.labels):
            for col, label in enumerate(row):
                if i < len(data):
                    if isinstance(label, FittedLabel):
                        label.show(data[i][col], identity=data[i][0] == "Device")
                    else:
                        label.configure(text=data[i][col])
                    label.grid()
                else:
                    label.grid_remove()
        self.pack(fill="x", padx=5, pady=(4, 6))
