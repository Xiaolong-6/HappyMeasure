"""A full-width, read-only instrument display shared by acquisition and review."""

from __future__ import annotations

from dataclasses import dataclass
from tkinter import font, ttk

from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.icons import icon
from keith_ivt.ui.workbench.text_fit import FittedLabel


@dataclass(frozen=True)
class DisplayLayout:
    large: bool
    compact: bool
    size: int
    inset: int
    gutter: int

    @classmethod
    def resolve(cls, width: int, height: int, large: bool, gutter: int = 0) -> DisplayLayout:
        compact = height < 600 or width < 960
        inset = 12 if compact else 24
        width -= max(0, gutter - inset) if large else max(0, gutter - 95 - inset)
        if large:
            # Leave room for the curve and the controls on low-height displays.
            target = min(138, (width - 4 * inset) // 14, max(32, (height - 240) // 3))
        else:
            target = min(57, (width - 95 - 6 * inset) // 20, max(26, height // 12))
        return cls(large, compact, max(21, target), inset, gutter)


def build(app) -> None:
    header = app.monitor = ttk.Frame(app.workspace, style="Display.TFrame")
    header.grid(row=0, column=0, columnspan=3, sticky="ew")
    header.columnconfigure(0, weight=1)
    screen = app.display_panel = ttk.Frame(header, style="Display.TFrame")
    screen.grid(row=0, column=0, sticky="ew")
    title = app.display_identity = ttk.Frame(screen, style="Display.TFrame")
    app.trace_name = FittedLabel(title, style="DisplayTitle.TLabel", width=1, anchor="w")
    captions = app.display_captions = ttk.Frame(title, style="Display.TFrame")
    app.trace_id_label = ttk.Label(captions, style="DisplayID.TLabel")
    app.trace_id_label.pack(side="left")
    app.trace_state = ttk.Label(captions, style="State.TLabel")
    app.trace_state.pack(side="left", padx=(8, 0))
    app.trace_summary = FittedLabel(title, style="DisplayNote.TLabel", width=1, anchor="w")

    app._monitor_values, app._monitor_labels = [], []
    app.display_separators = []
    for primary in (True, False):
        separator = ttk.Frame(screen, style="DisplayRule.TFrame", width=1)
        app.display_separators.append(separator)
        cell = ttk.Frame(screen, style="Display.TFrame")
        cell.columnconfigure(0, weight=1)
        cell.rowconfigure(1, weight=1)
        label = ttk.Label(cell, style="DisplayKey.TLabel")
        label.grid(row=0, column=0, sticky="sw")
        value = ttk.Label(
            cell,
            style="DisplayValue.TLabel" if primary else "DisplayTitle.TLabel",
            width=1,
            anchor="w",
        )
        value.grid(row=1, column=0, sticky="ew", pady=(1, 2))
        note = ttk.Label(cell, style="DisplayNote.TLabel", width=1, anchor="w")
        note.grid(row=2, column=0, sticky="ew")
        app._monitor_values.append(value)
        app._monitor_labels.append(label)
        if primary:
            app.range_caption = note
            add_tip(
                note,
                "Recordings show the initial measurement range. Live range telemetry depends on the active profile.",
            )
        else:
            app.compliance_caption = note
            add_tip(
                note,
                "Configured compliance limit. The instrument does not report a trip flag in the acquired samples.",
            )

    buttons = app.display_actions = ttk.Frame(screen, style="Display.TFrame")
    app.large_digits = False
    app.digit_button = ttk.Button(
        buttons,
        style="Display.TButton",
        width=0,
        command=lambda: toggle_digits(app),
    )
    app.details_button = ttk.Button(
        buttons, text="Details", style="Display.TButton", width=0, command=app._show_run_settings
    )
    add_tip(
        app.digit_button,
        "Enlarge both readings for viewing from a distance. Click again to restore.",
    )
    add_tip(app.details_button, "Show settings for the plotted measurement.")
    app.monitor_setup = ttk.Frame(header, padding=(18, 8, 18, 6))
    app._details_config = None
    app._display_layout = None
    header.bind("<Configure>", app._size_monitor)
    app.workspace.bind("<Configure>", app._size_monitor, add="+")


def toggle_digits(app) -> None:
    """A view option only. Never change acquisition, focus, history, or plot selection."""
    app.large_digits = not app.large_digits
    fit(app)


def _arrange(app, layout: DisplayLayout) -> None:
    panel, title = app.display_panel, app.display_identity
    wide = layout.large
    pad = layout.inset
    for i, weight in enumerate((0, 0, 1, 0, 1, 0) if wide else (31, 0, 31, 0, 38, 0)):
        panel.columnconfigure(i, weight=weight, uniform="digits" if weight else "")
    title.grid(
        row=0, column=0, columnspan=5 if wide else 1, sticky="ew", padx=(0, 0 if wide else pad)
    )
    title.columnconfigure(0, weight=int(not wide))
    title.columnconfigure(1, weight=int(wide))
    title.columnconfigure(2, weight=int(wide))
    app.display_captions.grid(row=0, column=0, sticky="w")
    app.trace_name.grid(
        row=0 if wide else 1, column=int(wide), sticky="ew", padx=(12, 4) if wide else 0, pady=2
    )
    app.trace_summary.grid(row=0 if wide else 2, column=2 if wide else 0, sticky="ew")
    horizontal = wide and not layout.gutter
    panel.columnconfigure(5, minsize=max(0, layout.gutter - pad))
    app.display_actions.grid(
        in_=title if horizontal else panel,
        row=0,
        column=3 if horizontal else 5,
        rowspan=2 if wide and not horizontal else 1,
        sticky="e",
    )
    for n, widget in enumerate((app.digit_button, app.details_button)):
        widget.grid(
            row=0 if horizontal else n,
            column=n if horizontal else 0,
            sticky="ew",
            pady=2,
            padx=(5 if horizontal else 0, 0),
        )
    app.digit_button.configure(text="Reduce" if wide else "Enlarge")
    app._digit_icons = (
        icon(panel, "shrink" if wide else "expand", "#D5E6EE", 15),
        icon(panel, "details", "#D5E6EE", 15),
    )
    for widget, glyph in zip((app.digit_button, app.details_button), app._digit_icons):
        widget.configure(image=glyph, compound="left")
    for i, (value, separator) in enumerate(zip(app._monitor_values, app.display_separators)):
        column = 4 if i == 0 else 2
        if wide and i == 1:
            separator.grid_remove()
        else:
            separator.grid(row=int(wide), column=column - 1, sticky="ns", pady=3)
        value.master.grid(
            row=int(wide),
            column=column,
            sticky="nsew",
            padx=(0 if wide and i else pad, pad),
            pady=(6 if wide else 0, 0),
        )


def fit(app) -> None:
    if not hasattr(app, "display_panel"):
        return
    width, height = app.workspace.winfo_width(), app.workspace.winfo_height()
    if width <= 1 or height <= 1:
        return
    layout = DisplayLayout.resolve(width, height, app.large_digits, getattr(app, "menu_gutter", 0))
    if layout == app._display_layout:
        return
    previous = app._display_layout
    app._display_layout = layout
    if previous is None or (previous.large, previous.compact, previous.gutter) != (
        layout.large,
        layout.compact,
        layout.gutter,
    ):
        _arrange(app, layout)
    compact = layout.compact
    app.display_panel.configure(padding=(layout.inset, 5 if compact else 10))
    family = app.settings.ui_font_family
    caption = 11 if compact else 13
    for label in (*app._monitor_labels, app.trace_id_label):
        label.configure(font=(family, -caption, "bold"))
    for label in (app.compliance_caption, app.range_caption, app.trace_summary):
        label.configure(font=(family, -caption))
    app.trace_state.configure(font=(family, -caption, "bold"))
    title_size = (15 if compact else 18) if layout.large else (18 if compact else 26)
    app.trace_name.configure(font=(family, -title_size, "bold"))
    # Reserve the widest signed reading even when showing 0 or the waiting marker.
    gutter = max(0, layout.gutter - layout.inset)
    for index, value in enumerate(app._monitor_values):
        size = layout.size if layout.large or not index else round(layout.size * 0.85)
        budget = (
            (width - gutter) // 2 - 3 * layout.inset
            if layout.large
            else int((width - max(95, gutter) - 2 * layout.inset) * (0.38 if not index else 0.31))
            - 2 * layout.inset
        )
        face = font.Font(root=app.root, family=app._readout_mono, size=-size)
        while size > 15 and face.measure("+1000.00 μA") > budget - 6:
            size -= 1
            face.configure(size=-size)
        value.configure(font=(app._readout_mono, -size))
