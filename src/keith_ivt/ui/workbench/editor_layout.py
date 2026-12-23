"""Reflow by measured Tk label widths, including large Windows font settings."""

from __future__ import annotations

from keith_ivt.models import SweepKind


def fit_editor(editor, width: int) -> None:
    app = editor.app
    header = app.page_header
    siblings = [w for w in header.grid_slaves(row=0) if w is not editor.selector]
    required = sum(w.winfo_reqwidth() for w in siblings) + editor.selector.winfo_reqwidth() + 85
    if header.winfo_width() < required:
        editor.selector.grid_configure(
            row=1, column=0, columnspan=4, sticky="w", padx=0, pady=(8, 0)
        )
    else:
        editor.selector.grid_configure(row=0, column=1, columnspan=1, sticky="e", padx=8, pady=0)

    # Reuse the same entry widgets. Rebuilding on resize loses active text,
    # selection and IME state even if the underlying Tk variable survives.
    columns = 2 if width < 4 * (editor.source_title.winfo_reqwidth() + 28) else 4
    span = 4 // columns
    for frame, fields in editor._layout_cells.items():
        for i, cell in enumerate(fields):
            cell.grid_configure(row=i // columns, column=(i % columns) * span, columnspan=span)
    app.constant_until_stop_check.grid_configure(row=4 // columns)
    app.nplc_row[1].master.grid_configure(columnspan=span)
    app.delay_row[1].master.grid_configure(column=span, columnspan=span)
    if app.debug_model_row is not None:
        app.debug_model_row.master.grid_configure(
            row=span - 1, column=2 if span == 1 else 0, columnspan=2 * span
        )
    for row in (app.source_range_row, app.measure_range_row):
        row[1].master.grid_configure(row=span)

    cell_width = max(b.winfo_reqwidth() for b in editor.custom_checks) + 10
    count = max(1, min(3, (width - 40) // cell_width))
    for col in range(3):
        editor.checks.columnconfigure(col, weight=int(col < count))
    for i, button in enumerate(editor.custom_checks):
        button.grid(row=i // count, column=i % count, padx=(0, 8), pady=8, sticky="w")
    fit_tab_bar(editor, width)
    fit_program(editor, width)


def fit_tab_bar(editor, width: int) -> None:
    occupied = sum(b.winfo_reqwidth() + 5 for b in editor.tabs.values() if b.winfo_manager())
    if occupied + editor.timing.winfo_reqwidth() + 60 > width:
        editor.timing.grid_configure(row=1, column=0, columnspan=4, sticky="w", pady=(8, 0))
    else:
        editor.timing.grid_configure(row=0, column=3, columnspan=1, sticky="e", pady=0)


def fit_program(editor, width: int) -> None:
    compact = width < max(900, 2 * editor.syntax.winfo_reqwidth() + 100)
    if editor.app.sweep_kind.get() == SweepKind.ADAPTIVE.value:
        editor.preview.grid_configure(row=int(compact), column=1)
        editor.adaptive.grid_configure(column=int(compact))
        group = "" if compact else "split"
        editor.program.columnconfigure(0, weight=int(not compact), uniform=group)
        editor.program.columnconfigure(1, weight=1, uniform=group)
    available = editor.app.content_canvas.winfo_height()
    editor.preview_canvas.configure(
        height=147 if width < 900 else max(175, min(380, available // 2))
    )
