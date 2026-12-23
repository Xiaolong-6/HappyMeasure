"""Editable projection of Adaptive's existing one-segment-per-line format.

The text remains the single draft. Paging bounds widget count even for imported
programs with thousands of rows. A malformed row stays editable as raw text.
"""

from __future__ import annotations

from functools import partial
import tkinter as tk
from tkinter import ttk

from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.engineering import format_quantity, parse_quantity


def row_indices(text: str) -> list[int] | None:
    """Map table rows to original lines without stripping comments or empty lines."""
    # The scientific parser accepts all splitlines() separators. A Tk table
    # only models LF and CRLF, so leave other line breaks in the raw editor.
    if any(c in text.replace("\r\n", "\n") for c in "\r\v\f\x1c\x1d\x1e\x85\u2028\u2029"):
        return None
    indices = []
    for index, line in enumerate(text.split("\n")):
        body = line.partition("#")[0].strip()
        if body:
            if body.count(",") != 2:
                return None
            indices.append(index)
    return indices


def replace_cell(line: str, column: int, value: str, unit: str, original: str | None = None) -> str:
    """Keep the original base-unit syntax and all untouched columns verbatim."""
    body, separator, comment = line.partition("#")
    cells = body.split(",")
    field = original if original is not None else cells[column]
    left = field[: len(field) - len(field.lstrip())]
    right = field[len(field.rstrip()) :] if field.strip() else ""
    token = value.strip()
    try:
        # Keep numeric literals and their precision. Only quantities with
        # explicit units need converting to a base-unit number.
        float(token)
    except ValueError:
        try:
            token = repr(parse_quantity(token, unit))
        except ValueError:
            pass  # The existing segment parser must reject the unfinished draft.
    cells[column] = left + token + right
    return ",".join(cells) + separator + comment


def _append_row(text: str) -> str:
    return text + ("\n" if text and not text.endswith("\n") else "") + ", , "


class SegmentTable(ttk.Frame):
    """The visible table and the text widget share the controller's draft."""

    page_size = 5

    def __init__(self, parent, app) -> None:
        super().__init__(parent)
        self.app = app
        self.unit = "V"
        self.offset = 0
        self._publishing = False
        self._formatting = False
        self._source: str | None = None
        self._editable = False
        self._text_mode = False
        self._indices: list[int] | None = []
        self._rows: list[list[tk.StringVar]] = []
        self.cells: list[list[ttk.Entry]] = []
        self.delete_buttons: list[ttk.Button] = []
        self._toolbar()
        self._build_grid()
        self._text_editor()
        self.note = ttk.Label(
            self,
            textvariable=app.adaptive_validation_text,
            style="Muted.TLabel",
            wraplength=265,
            justify="left",
        )
        self.note.pack(fill="x", pady=(5, 0))
        self.note.bind(
            "<Configure>", lambda e: self.note.configure(wraplength=max(140, e.width - 4))
        )
        self._trace = app.adaptive_segments.trace_add("write", self.load)
        self.bind("<Destroy>", self._detach)
        self.load()
        # A malformed imported draft opens directly in text mode, bypassing
        # the grid's initial control sync. Apply the same lock in both views.
        self.sync(self.app.app_state.can_start_sweep(), force=True)

    def _detach(self, _event):
        self.app.adaptive_segments.trace_remove("write", self._trace)
        self._rows.clear()

    def _toolbar(self):
        bar = ttk.Frame(self)
        bar.pack(fill="x", pady=(0, 4))
        self.title = ttk.Label(bar, style="Detail.TLabel")
        self.title.pack(side="left")
        self.toggle = ttk.Button(
            bar,
            text="Text",
            width=0,
            style="Quiet.TButton",
            padding=(5, 3),
            command=self.toggle_view,
        )
        self.toggle.pack(side="right")
        self.add = ttk.Button(
            bar,
            text="+ Segment",
            width=0,
            padding=(5, 3),
            style="Meter.TButton",
            command=self.add_row,
        )
        self.add.pack(side="right", padx=(4, 4))

    def _build_grid(self):
        self.table = ttk.Frame(self)
        self.headers = []
        for j, title in enumerate(("Start", "Stop", "Step"), 1):
            self.table.columnconfigure(j, weight=1, uniform="segment")
            header = ttk.Label(self.table, text=title, style="Muted.TLabel")
            header.grid(row=0, column=j, sticky="w", padx=3, pady=(0, 2))
            self.headers.append(header)
        page = self.page = ttk.Frame(self.table)
        self.prev = ttk.Button(
            page,
            text="‹",
            width=2,
            padding=2,
            style="Meter.TButton",
            command=partial(self.move, -1),
        )
        self.prev.pack(side="left")
        self.page_label = ttk.Label(page, style="Muted.TLabel")
        self.page_label.pack(side="left", padx=6)
        self.next = ttk.Button(
            page, text="›", width=2, padding=2, style="Meter.TButton", command=partial(self.move, 1)
        )
        self.next.pack(side="left")
        self._validator = self.register(
            lambda value: not any(c in value for c in ",#\n\r") and len(value.splitlines()) <= 1
        )

    def _text_editor(self):
        self.raw = ttk.Frame(self)
        colors = self.app._palette
        self.syntax = ttk.Label(self.raw, style="Muted.TLabel", wraplength=260)
        self.syntax.pack(fill="x", pady=(0, 4))
        widget = self.app.adaptive_text = tk.Text(
            self.raw,
            width=1,
            height=4,
            wrap="none",
            undo=True,
            font="TkFixedFont",
            padx=6,
            pady=5,
            background=colors["input"],
            foreground=colors["fg"],
            insertbackground=colors["fg"],
            relief="flat",
            highlightthickness=1,
            highlightbackground=colors["border"],
            highlightcolor=colors["accent"],
        )
        scrollbar = ttk.Scrollbar(self.raw, orient="horizontal", command=widget.xview)
        widget.configure(xscrollcommand=scrollbar.set)
        widget.pack(fill="x")
        scrollbar.pack(fill="x")
        widget.bind("<<Modified>>", self._text_changed)
        add_tip(widget, "Direction follows start and stop. Blank lines and # comments are ignored.")

    def _text_changed(self, _event):
        widget = self.app.adaptive_text
        if widget.edit_modified():
            widget.edit_modified(False)
            self.app.adaptive_segments.set(widget.get("1.0", "end-1c"))

    def load(self, *_):
        text = self.app.adaptive_segments.get()
        if self._source == text:
            return
        self._source = text
        widget = self.app.adaptive_text
        if widget.get("1.0", "end-1c") != text:
            state = widget.cget("state")
            widget.configure(state="normal")
            widget.delete("1.0", "end")
            widget.insert("1.0", text)
            widget.edit_reset()
            widget.edit_modified(False)
            widget.configure(state=state)
        if not self._publishing:
            self._indices = row_indices(text)
            as_text = self._text_mode or self._indices is None
            if as_text and self._text_mode:
                self.toggle.configure(state="disabled" if self._indices is None else "normal")
            else:
                self._show(as_text)
        if self.app.sweep_kind.get() == "ADAPTIVE":
            self.app._adaptive_input_changed()

    def _show(self, as_text):
        self._text_mode = as_text
        self.table.pack_forget()
        self.raw.pack_forget()
        self.toggle.configure(
            text="Table" if as_text else "Text",
            state="disabled" if self._indices is None else "normal",
        )
        if as_text:
            self.add.pack_forget()
            self.raw.pack(fill="x", before=self.note)
        else:
            self.add.pack(side="right", padx=(4, 4))
            self.table.pack(fill="x", before=self.note)
            self._render()

    def toggle_view(self):
        # Flush a pending <<Modified>> event before swapping views.
        self._text_changed(None)
        if self._indices is not None:
            self._show(not self._text_mode)

    def set_unit(self, unit: str):
        old = self.unit
        self.unit = unit
        self.title.configure(text=f"Segments ({unit})")
        self.syntax.configure(text=f"Start, stop, step in {unit} · One row per line")
        if old != unit and not self._text_mode:
            self._render()

    def sync(self, editable, *, force=False):
        if self._editable == editable and not force:
            return
        self._editable = editable
        state = "normal" if editable else "disabled"
        for row in self.cells:
            for field in row:
                field.configure(state=state)
        for button in self.delete_buttons:
            button.configure(state=state)
        self.app.adaptive_text.configure(state=state)
        self.add.configure(state=state)

    def move(self, delta):
        self.offset += delta * self.page_size
        self._render()

    def _render(self):
        indices = self._indices or []
        self.offset = max(
            0, min(self.offset, (len(indices) - 1) // self.page_size * self.page_size)
        )
        lines = self.app.adaptive_segments.get().split("\n")
        for child in self.table.winfo_children():
            if child not in self.headers and child is not self.page:
                child.destroy()
        self.cells.clear()
        self._rows.clear()
        self.delete_buttons.clear()
        visible = indices[self.offset : self.offset + self.page_size]
        # An empty draft exposes one editable placeholder without writing a
        # runnable default setpoint or changing its text on opening the page.
        for i, index in enumerate(visible or [-1]):
            line = lines[index] if index >= 0 else ", , "
            values = line.partition("#")[0].split(",")
            ttk.Label(
                self.table, text=str(index + 1) if index >= 0 else "1", style="Muted.TLabel"
            ).grid(row=i + 1, column=0, padx=(0, 3))
            entries = []
            variables = []
            for j, original in enumerate(values):
                value = original.strip()
                try:
                    value = format_quantity(float(value), self.unit)
                except ValueError:
                    pass  # Keep a malformed field visible for repair.
                var = tk.StringVar(self.table, value)
                entry = ttk.Entry(
                    self.table,
                    textvariable=var,
                    style="Run.TEntry",
                    font=(
                        self.app.settings.ui_font_family,
                        int(self.app.settings.ui_font_size),
                        "bold",
                    ),
                    width=1,
                    validate="key",
                    validatecommand=(self._validator, "%P"),
                )
                entry.grid(row=i + 1, column=j + 1, sticky="ew", padx=2, pady=2)
                if index >= 0:
                    self._check(entry, j, value)
                on_commit = partial(self._format_cell, var, j)
                entry.bind("<FocusOut>", on_commit, add="+")
                entry.bind("<Return>", on_commit, add="+")
                var.trace_add("write", partial(self._change, i, j, original))
                entries.append(entry)
                variables.append(var)
            self._rows.append(variables)
            self.cells.append(entries)
            button = ttk.Button(
                self.table,
                text="×",
                style="Quiet.TButton",
                width=2,
                padding=(2, 2),
                command=partial(self.remove_row, i),
            )
            button.grid(row=i + 1, column=4)
            add_tip(button, "Remove this segment")
            self.delete_buttons.append(button)
        if len(indices) > self.page_size:
            self.page.grid(row=self.page_size + 1, column=0, columnspan=5, pady=(4, 0))
            self.prev.configure(state="normal" if self.offset else "disabled")
            self.next.configure(
                state="normal" if self.offset + len(visible) < len(indices) else "disabled"
            )
            self.page_label.configure(
                text=f"{self.offset+1}–{self.offset+len(visible)} of {len(indices)}"
            )
        else:
            self.page.grid_remove()
        self.sync(self._editable, force=True)

    def _check(self, entry, column, text):
        try:
            value = parse_quantity(text, self.unit)
        except ValueError:
            entry.state(["invalid"])
            return None
        entry.state(["invalid"] if column == 2 and value == 0 else ["!invalid"])
        return value

    def _format_cell(self, var, column, event):
        value = self._check(event.widget, column, var.get())
        if value is not None:
            self._formatting = True
            try:
                var.set(format_quantity(value, self.unit))
            finally:
                self._formatting = False

    def _change(self, i, column, original, *_):
        if self._formatting:
            return
        self._check(self.cells[i][column], column, self._rows[i][column].get())
        text = self.app.adaptive_segments.get()
        if not self._indices:
            text = _append_row(text)
            self._indices = [text.count("\n")]
        index = self._indices[self.offset + i]
        lines = text.split("\n")
        lines[index] = replace_cell(
            lines[index], column, self._rows[i][column].get(), self.unit, original
        )
        self._publishing = True
        try:
            self.app.adaptive_segments.set("\n".join(lines))
        finally:
            self._publishing = False

    def add_row(self):
        if not self._editable:
            return
        count = len(self._indices or [])
        self.offset = count // self.page_size * self.page_size
        self.app.adaptive_segments.set(_append_row(self.app.adaptive_segments.get()))
        self.cells[-1][0].focus_set()

    def remove_row(self, i):
        if self._editable and self._indices:
            lines = self.app.adaptive_segments.get().split("\n")
            del lines[self._indices[self.offset + i]]
            self.app.adaptive_segments.set("\n".join(lines))
