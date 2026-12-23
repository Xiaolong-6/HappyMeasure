"""Read-only instrument strip. The plot header always identifies the readings' owner."""

from __future__ import annotations

from tkinter import ttk

from keith_ivt.ui.widgets import add_tip


def build(app) -> None:
    header = app.monitor = ttk.Frame(app.review_frame)
    header.grid(row=0, column=0, sticky="ew")
    header.columnconfigure(0, weight=1)
    title = ttk.Frame(header)
    title.grid(row=0, column=0, sticky="ew", padx=(0, 5))
    title.columnconfigure(0, weight=1)
    app.trace_name = ttk.Label(title, style="Workspace.TLabel", width=1, anchor="w")
    app.trace_name.grid(row=1, column=0, columnspan=2, sticky="ew", pady=(1, 0))
    captions = ttk.Frame(title)
    captions.grid(row=0, column=0, sticky="w")
    app.trace_id_label = ttk.Label(captions, style="Eyebrow.TLabel")
    app.trace_id_label.pack(side="left")
    app.trace_state = ttk.Label(captions, style="State.TLabel")
    app.trace_state.pack(side="left", padx=(8, 0))
    app.trace_summary = ttk.Label(title, style="Muted.TLabel", width=1)
    app.trace_summary.grid(row=2, column=0, columnspan=2, sticky="ew", pady=(2, 0))

    app._monitor_values, app._monitor_labels = [], []
    for col in (3, 1):
        ttk.Frame(header, style="Rule.TFrame", width=1).grid(row=0, column=col, sticky="ns", pady=2)
        cell = ttk.Frame(header)
        cell.grid(row=0, column=col + 1, sticky="ew", padx=13)
        cell.columnconfigure(0, weight=1)
        label = ttk.Label(cell, style="MeterLabel.TLabel")
        label.grid(row=0, column=0, sticky="sw")
        value = ttk.Label(
            cell, style="Reading.TLabel" if col == 3 else "Detail.TLabel", width=12, anchor="w"
        )
        value.grid(row=1, column=0, sticky="w", pady=(1, 2))
        note = ttk.Label(cell, style="MeterNote.TLabel", anchor="w")
        note.grid(row=2, column=0, sticky="w")
        app._monitor_values.append(value)
        app._monitor_labels.append(label)
        if col == 3:
            app.range_caption = note
            add_tip(
                note,
                "Recorded runs show the initial measurement range. Live range telemetry depends on the active profile.",
            )
        else:
            app.compliance_caption = note
            add_tip(
                note,
                "Configured compliance limit. The instrument does not report a trip flag in the acquired samples.",
            )
    app.details_button = ttk.Button(
        header, text="Details", style="Meter.TButton", width=0, command=app._show_run_settings
    )
    app.details_button.grid(row=0, column=5, sticky="e")
    add_tip(app.details_button, "Show settings for the plotted measurement.")
    app.monitor_setup = ttk.Frame(header, padding=(0, 10, 0, 0))
    app._details_config = None
    header.bind("<Configure>", app._size_monitor)


def fit(app) -> None:
    header = app.monitor
    width = header.winfo_width()
    if width <= 1:
        return
    size = min(31, max(16, (width - 265) // 27))
    large = width >= 850
    compact = width < 720
    family = app.settings.ui_font_family
    header.configure(padding=(17, 12, 17, 10) if large else (10, 6, 9, 5))
    for value in app._monitor_values:
        value.configure(font=(app._readout_mono, -size))
        value.master.grid_configure(padx=13 if large else 7)
    for label in (
        *app._monitor_labels,
        app.compliance_caption,
        app.range_caption,
        app.trace_id_label,
    ):
        label.configure(font=(family, -(13 if large else 11)))
    app.trace_state.configure(font=(family, -(12 if large else 11), "bold"))
    app.trace_name.configure(font=(family, -min(25, max(16, size)), "bold"))
    app.trace_summary.configure(font=(family, -(13 if large else 11)))
    app.details_button.configure(text="Close" if app._details_config else "Details")
    if compact:
        app.trace_id_label.pack_forget()
    elif not app.trace_id_label.winfo_manager():
        app.trace_id_label.pack(
            side="left", **({"before": app.trace_state} if app.trace_state.winfo_manager() else {})
        )
