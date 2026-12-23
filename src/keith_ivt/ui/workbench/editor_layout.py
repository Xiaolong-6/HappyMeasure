"""Reflow by measured Tk label widths, including large Windows font settings."""

from __future__ import annotations

from keith_ivt.models import SweepKind


def fit_editor(editor, width: int) -> None:
    app = editor.app
    # Resize the existing entries to retain focus, selection and pending text.
    minimum = (
        max(
            editor.source_title.winfo_reqwidth(),
            app.compliance_row[0].winfo_reqwidth(),
            app.nplc_row[0].winfo_reqwidth(),
        )
        + 16
    )
    columns = 4 if width >= minimum * 4 else 2 if width >= minimum * 2 else 1
    span = 4 // columns
    for frame, fields in editor._layout_cells.items():
        for i, cell in enumerate(fields):
            cell.grid_configure(row=i // columns, column=(i % columns) * span, columnspan=span)
    app.constant_until_stop_check.grid_configure(row=span)
    for i, row in enumerate((app.nplc_row, app.delay_row)):
        row[1].master.grid_configure(row=i // columns, column=(i % columns) * span, columnspan=span)
    if app.debug_model_row is not None:
        app.debug_model_row.master.grid_configure(
            row=2 // columns, column=2 if columns == 4 else 0, columnspan=2 if columns == 4 else 4
        )
    for i, row in enumerate((app.source_range_row, app.measure_range_row)):
        row[1].master.grid_configure(
            row=1 if columns == 4 else (2 // columns) + 1 + i,
            column=i * 2 if columns == 4 else 0,
            columnspan=2 if columns == 4 else 4,
        )
    vertical = width < 3 * (
        max(row[0].winfo_reqwidth() for row in (editor.start_row, editor.stop_row, editor.step_row))
        + 12
    )
    for i, row in enumerate((editor.start_row, editor.stop_row, editor.step_row)):
        row[1].master.grid_configure(
            row=i if vertical else 0, column=0 if vertical else i, columnspan=3 if vertical else 1
        )
    stack = (
        width
        < editor.remove_duplicates.winfo_reqwidth() + app.hysteresis_check.winfo_reqwidth() + 34
    )
    app.hysteresis_check.grid_configure(
        row=int(stack and app.sweep_kind.get() == SweepKind.ADAPTIVE.value),
        column=0 if stack else 1,
    )
    if app.sweep_kind.get() == SweepKind.CONSTANT_TIME.value:
        app.hysteresis_check.grid_remove()
    cell_width = max(b.winfo_reqwidth() for b in editor.custom_checks) + 10
    count = max(1, min(3, (width - 24) // cell_width))
    for col in range(3):
        editor.checks.columnconfigure(col, weight=int(col < count))
    for i, button in enumerate(editor.custom_checks):
        button.grid(row=i // count, column=i % count, padx=(0, 8), pady=6, sticky="w")
    for i, entry in enumerate((app.digital_filter_count_entry, app.trigger_delay_entry)):
        entry.master.grid_configure(
            row=1 + i if columns == 1 else 1,
            column=0 if columns == 1 else i,
            columnspan=2 if columns == 1 else 1,
        )
    fit_tab_bar(editor, width)
    fit_program(editor, width)


def fit_tab_bar(editor, width: int) -> None:
    occupied = 0
    row, column = 0, 0
    for b in editor.tabs.values():
        if not b.winfo_manager():
            continue
        required = b.winfo_reqwidth() + 5
        if occupied and occupied + required + 10 > width:
            row += 1
            occupied, column = 0, 0
        b.grid_configure(row=2 * row, column=column, sticky="w")
        if b is editor.tabs[editor.section]:
            editor.underline.grid(row=2 * row + 1, column=column, sticky="ew", padx=(0, 5))
        occupied += required
        column += 1
    if row == 0 and occupied + editor.timing.winfo_reqwidth() + 16 <= width:
        editor.timing.grid_configure(row=0, column=3, sticky="e")
    else:
        editor.timing.grid_remove()


def fit_program(editor, width: int) -> None:
    compact = width < 695
    adaptive = editor.app.sweep_kind.get() == SweepKind.ADAPTIVE.value
    if adaptive:
        editor.preview.grid_configure(row=int(compact), column=1)
        editor.adaptive.grid_configure(column=int(compact))
        group = "" if compact else "split"
        editor.program.columnconfigure(0, weight=int(not compact), uniform=group)
        editor.program.columnconfigure(1, weight=1, uniform=group)
    available = editor.app.content_canvas.winfo_height()
    if compact:
        height = (
            max(95, min(118, available // 6)) if adaptive else max(94, min(132, available // 5))
        )
    else:
        height = max(165, min(315, available // 2))
    editor.preview_canvas.configure(height=height)
