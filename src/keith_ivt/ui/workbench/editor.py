"""Docked or expanded editor for the next run. No instrument or acquisition access."""

from __future__ import annotations

import tkinter as tk
from functools import partial
from tkinter import ttk

from keith_ivt.instrument.simulator import debug_model_names
from keith_ivt.models import SweepKind, SweepMode
from keith_ivt.ui.fast_acquisition import PROFILE_CUSTOM, PROFILE_FAST
from keith_ivt.ui.widgets import ToolTip, add_tip
from keith_ivt.ui.workbench.comparison import Changes
from keith_ivt.ui.workbench.editor_preview import ProgramPreview
from keith_ivt.ui.workbench.segments import SegmentTable
from keith_ivt.ui.workbench.editor_layout import fit_editor, fit_program, fit_tab_bar


def build_editor(app, parent) -> None:
    """Mount a fresh editor over the current draft. Widgets live for one page."""
    app._ensure_acquisition_vars()
    editor = SweepEditor(app, parent)
    editor.changes = Changes(parent)
    app._program_editor = editor
    editor.pack(fill="both", expand=True)
    app._update_units_for_mode()
    app._update_dynamic_sweep_fields()
    app._set_operator_identity_state()


def _field(parent, column, label, row=0, span=1):
    cell = ttk.Frame(parent)
    cell.grid(row=row, column=column, columnspan=span, padx=5, pady=4, sticky="new")
    cell.columnconfigure(0, weight=1)
    title = ttk.Label(cell, style="Muted.TLabel")
    if isinstance(label, tk.Variable):
        title.configure(textvariable=label)
    else:
        title.configure(text=label)
    title.grid(row=0, column=0, sticky="w", pady=(0, 3))
    return cell, title


def _columns(frame, n):
    for i in range(n):
        frame.columnconfigure(i, weight=1, uniform="field")


class SweepEditor(ttk.Frame):
    """Project the existing Tk draft into explicit fields, pages and interlocks.

    Update state by control role instead of recursively mutating child widgets.
    Hiding a group never discards its draft values. The controller still owns
    capability checks, defaults, acquisition policy and config validation.
    """

    changes: Changes

    def __init__(self, app, parent) -> None:
        super().__init__(parent, padding=(0, 1, 0, 1))
        self.app = app
        self.kind_buttons: dict[str, ttk.Button] = {}
        self.tabs: dict[str, ttk.Button] = {}
        self.section = "Sweep"
        self._kind: SweepKind | None = None
        self._detailed = {SweepKind.ADAPTIVE}
        self._fields: list[tk.Widget] = []
        self._traces: list[tuple[tk.Variable, str]] = []
        self._kind_selector()
        self._common_fields()
        self._group_tabs()
        self._sweep_page()
        self._ranges_page()
        self._custom_page()
        self._layout_cells = {
            frame: [cell for cell in frame.winfo_children() if isinstance(cell, ttk.Frame)]
            for frame in (app.common_box, self.time)
        }
        self.pages = {
            "Sweep": app.dynamic_box,
            "Ranges": self.ranges,
            "Custom": app.advanced_acquisition_frame,
        }
        self.bind("<Destroy>", self._detach)
        self.bind("<Configure>", lambda event: fit_editor(self, event.width))
        for auto in (app.auto_source_range, app.auto_measure_range):
            self._watch(auto, app._update_range_state)
        self._watch(app.start_label, self._source_unit)

    def _watch(self, var, callback):
        handle = var.trace_add("write", lambda *_: callback())
        self._traces.append((var, handle))

    def _detach(self, _event):
        for var, handle in self._traces:
            var.trace_remove("write", handle)
        if getattr(self.app, "_program_editor", None) is self:
            self.app._program_editor = None

    def _entry(self, parent, column, title, var, *, row=0, tip="", numeric=True):
        box, label = _field(parent, column, title, row)
        entry = ttk.Entry(box, textvariable=var, width=8)
        entry.grid(row=1, column=0, sticky="ew")
        if numeric:
            self.app._bind_numeric_entry_fallback(entry, var)
            self._fields.append(entry)
        entry.configure(style="Run.TEntry", font=self._value_font(numeric))
        if tip:
            add_tip(entry, tip)
        return label, entry

    def _value_font(self, numeric):
        settings = self.app.settings
        size = int(settings.ui_font_size)
        return (
            (settings.ui_font_family, size + 1, "bold")
            if numeric
            else (settings.ui_font_family, size)
        )

    def _combo(self, box, var, values, tip):
        combo = ttk.Combobox(box, textvariable=var, values=values, state="readonly", width=8)
        combo.configure(style="Run.TCombobox", font=self._value_font(var is self.app.mode))
        combo.grid(row=1, column=0, sticky="ew")
        for event in ("<MouseWheel>", "<Button-4>", "<Button-5>"):
            combo.bind(event, self.app._on_content_mousewheel, add="+")
        add_tip(combo, tip)
        self._fields.append(combo)
        return combo

    def _kind_selector(self):
        app = self.app
        self.selector = app.editor_tabs = ttk.Frame(self, style="ModeBar.TFrame", padding=3)
        self.selector.pack(fill="x", padx=5, pady=(0, 6))
        for i, kind in enumerate(app._available_sweep_kinds()):
            button = ttk.Button(
                self.selector, text=kind.title(), command=partial(app.sweep_kind.set, kind), width=0
            )
            self.selector.columnconfigure(i, weight=1, uniform="kind")
            button.grid(row=0, column=i, sticky="ew", padx=1)
            self.kind_buttons[kind] = button
            self._fields.append(button)

    def _common_fields(self):
        a = self.app
        common = a.common_box = ttk.Frame(self)
        common.pack(fill="x")
        _columns(common, 4)
        _, a.device_entry = self._entry(common, 0, "Device", a.device_name, numeric=False)
        _, a.operator_entry = self._entry(common, 1, "Operator", a.operator, numeric=False)
        source, self.source_title = _field(common, 2, "Source → Measure")
        self.source_title.grid_configure(columnspan=2)
        a.mode_combo = self._combo(
            source, a.mode, a._available_modes(), "VOLT sources voltage. CURR sources current."
        )
        a.measure_quantity = ttk.Label(source, style="Direction.TLabel")
        a.measure_quantity.grid(row=1, column=1, padx=(8, 0))
        a.compliance_row = self._entry(
            common,
            3,
            a.compliance_label,
            a.compliance,
            tip="Limit for the measured quantity. Enter a base-unit number or include units, e.g. 1 mA or 2 V.",
        )

    def _group_tabs(self):
        bar = ttk.Frame(self)
        bar.columnconfigure(3, weight=1)
        bar.pack(fill="x", padx=5, pady=(6, 0))
        self.underline = ttk.Frame(bar, style="TabLine.TFrame", height=2)
        for section, label in (
            ("Sweep", "Sweep"),
            ("Ranges", "Ranges & timing"),
            ("Custom", "Custom"),
        ):
            button = ttk.Button(
                bar, text=label, width=0, padding=(5, 4), command=partial(self.select, section)
            )
            button.grid(row=0, column=len(self.tabs), padx=(0, 5))
            self.tabs[section] = button
        self.app.advanced_acquisition_button = self.tabs["Custom"]
        self.tabs["Custom"].configure(command=self.app._toggle_advanced_acquisition)
        self.timing = ttk.Label(bar, style="Muted.TLabel")
        self.timing.grid(row=0, column=3, sticky="e")
        ttk.Frame(self, height=1, style="Rule.TFrame").pack(fill="x", padx=5, pady=(1, 5))
        self.app.sweep_capability_note = ttk.Label(self, style="Muted.TLabel", wraplength=275)

    def _source_unit(self):
        # The three Step entries share the same base unit, including bare values.
        unit = "V" if self.app._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A"
        step = self.app.sweep_kind.get() == SweepKind.STEP.value
        self.tabs["Sweep"].configure(text=f"Sweep ({unit})" if step else "Sweep")
        fit_tab_bar(self, self.winfo_width())

    def _sweep_page(self):
        a = self.app
        page = a.dynamic_box = ttk.Frame(self)
        self.step = ttk.Frame(page)
        _columns(self.step, 3)
        self.start_row = self._entry(self.step, 0, "Start", a.start)
        self.stop_row = self._entry(self.step, 1, "Stop", a.stop)
        self.step_row = self._entry(
            self.step,
            2,
            "Step",
            a.step,
            tip="Direction follows Start and Stop. Sign is ignored.",
        )
        self.time = a.fast_acquisition_frame = ttk.Frame(page)
        _columns(self.time, 4)
        profile, profile_label = _field(self.time, 0, "Profile")
        a.acquisition_profile_combo = self._combo(
            profile,
            a.acquisition_profile,
            (),
            "Standard, Fast or Custom according to instrument capability.",
        )
        a.acquisition_profile_combo.bind(
            "<<ComboboxSelected>>", lambda _: a._on_acquisition_profile_changed()
        )
        a.acquisition_profile_tip = ToolTip(profile_label, "")
        a.constant_row = self._entry(self.time, 1, a.const_label, a.constant_value)
        a.duration_row = self._entry(self.time, 2, "Duration (s)", a.duration_s)
        a.interval_row = self._entry(self.time, 3, "Interval (s)", a.interval_s)
        a.fast_pacing_label = ttk.Label(
            a.interval_row[1].master,
            text="No fixed interval",
            style="Muted.TLabel",
            wraplength=140,
        )
        a.constant_until_stop_check = ttk.Checkbutton(
            self.time, text="Run until Stop", variable=a.constant_until_stop
        )
        a.constant_until_stop_check.grid(row=1, column=0, columnspan=4, sticky="w", padx=8, pady=4)
        self._fields.append(a.constant_until_stop_check)
        self.program = ttk.Frame(page)
        self.program.columnconfigure(1, weight=1)
        self.preview = ttk.Frame(self.program)
        self.preview.grid(row=0, column=1, sticky="nsew", padx=5, pady=2)
        top = ttk.Frame(self.preview, style="Program.TFrame", padding=(7, 3))
        top.pack(fill="x")
        top.columnconfigure(2, weight=1)
        self.preview_title = ttk.Button(
            top, style="Preview.TButton", padding=(5, 3), width=0, command=self.toggle_preview
        )
        self.preview_title.grid(row=0, column=1, sticky="w")
        add_tip(self.preview_title, "Show or hide the programmed source trace.")
        self.preview_stats = ttk.Label(top, textvariable=a.points_text, style="Estimate.TLabel")
        self.preview_stats.grid(row=0, column=2, sticky="e")
        self.preview_canvas = ProgramPreview(self.preview, a._palette)
        self.preview_thumbnail = self.preview_canvas.thumbnail(top)
        top.bind("<Configure>", lambda _: self._align_summary())
        self._watch(a.points_text, self._align_summary)
        self.adaptive = SegmentTable(self.program, a)
        self.options = ttk.Frame(page)
        a.hysteresis_check = ttk.Checkbutton(
            self.options, text="Forward + reverse", variable=a.hysteresis
        )
        a.hysteresis_check.grid(row=0, column=1, sticky="w", padx=8)
        add_tip(
            a.hysteresis_check,
            "Return through the source sequence without repeating its turning point.",
        )
        self.remove_duplicates = ttk.Checkbutton(
            self.options, text="Skip duplicates", variable=a.adaptive_remove_duplicates
        )
        add_tip(
            self.remove_duplicates,
            "Keep only the first occurrence of each source value, across all segments.",
        )
        self._fields.append(self.remove_duplicates)

    def toggle_preview(self):
        kind = self.app._sweep_kind_from_ui()
        self._detailed.symmetric_difference_update({kind})
        self._show_preview(kind)
        self.app._refresh_content_scrollregion_later()

    def _show_preview(self, kind):
        if kind in self._detailed:
            self.preview_canvas.pack(fill="both", expand=True)
            self.preview_title.configure(text="Hide preview")
        else:
            self.preview_canvas.pack_forget()
            self.preview_title.configure(text="Preview")
        self._align_summary()

    def _align_summary(self):
        width = self.preview.winfo_width() - 14
        if width < 80:
            return
        self.preview_stats.configure(wraplength=width)
        used = self.preview_title.winfo_reqwidth() + self.preview_stats.winfo_reqwidth() + 10
        enough = used <= width
        if width - used >= 60 and not self.preview_canvas.winfo_manager():
            self.preview_thumbnail.grid(row=0, column=0, padx=(0, 4))
        else:
            self.preview_thumbnail.grid_remove()
        self.preview_stats.grid_configure(
            row=0 if enough else 1,
            column=2 if enough else 0,
            columnspan=1 if enough else 3,
            sticky="e" if enough else "w",
        )

    def _ranges_page(self):
        a = self.app
        self.ranges = ttk.Frame(self)
        _columns(self.ranges, 4)
        a.nplc_row = self._entry(
            self.ranges,
            0,
            "Integration (NPLC)",
            a.nplc,
            tip="Number of power-line cycles per integration.",
        )
        a.delay_row = self._entry(
            self.ranges, 1, "Delay (s)", a.delay_s, tip="Source settling delay before readback."
        )
        a.debug_model_row = None
        if a.debug.get():
            load, _ = _field(self.ranges, 2, "Simulator load", span=2)
            a.debug_model_row = self._combo(
                load, a.debug_model, debug_model_names(), "Simulator response model."
            )
        a.source_range_row = self._range(0, a.source_range, a.auto_source_range)
        a.measure_range_row = self._range(2, a.measure_range, a.auto_measure_range)

    def _range(self, column, variable, automatic):
        box, label = _field(self.ranges, column, "", row=1, span=2)
        button = ttk.Button(box, width=8, command=lambda: automatic.set(not automatic.get()))
        button.grid(row=1, column=0, sticky="w", padx=(0, 8))
        box.columnconfigure(0, weight=0)
        box.columnconfigure(1, weight=1)
        label.grid_configure(columnspan=2, sticky="ew")
        label.bind("<Configure>", lambda e: label.configure(wraplength=max(100, e.width - 4)))
        entry = ttk.Entry(box, textvariable=variable, width=8, font=self._value_font(True))
        self.app._bind_numeric_entry_fallback(entry, variable)
        entry.configure(style="Run.TEntry")
        entry.grid(row=1, column=1, columnspan=2, sticky="ew")
        unit = ttk.Label(box, style="Muted.TLabel")
        unit.grid(row=0, column=2, sticky="e", padx=(6, 0), pady=(0, 3))
        add_tip(button, "Toggle automatic and fixed range.")
        return label, entry, button, unit

    def _custom_page(self):
        a = self.app
        page = a.advanced_acquisition_frame = ttk.Frame(self)
        _columns(page, 2)
        self.checks = ttk.Frame(page)
        self.checks.grid(row=0, column=0, columnspan=2, padx=8, sticky="ew")
        self.custom_checks = []
        for label, variable, help_text in (
            (
                "Zero refresh before run",
                a.zero_refresh_before_run,
                "Perform one zero refresh before acquiring data.",
            ),
            (
                "Auto zero during run",
                a.autozero_during_run,
                "Repeated auto zero can reduce throughput.",
            ),
            (
                "Digital filter",
                a.digital_filter,
                "Average readings on the instrument. Filter count sets the number of readings.",
            ),
            (
                "Concurrent measurement",
                a.concurrent_measurement,
                "Allow the instrument to measure multiple quantities concurrently.",
            ),
            (
                "Instrument display",
                a.display_during_run,
                "Keep the instrument display enabled during acquisition.",
            ),
            (
                "Measurement-only read",
                a.measurement_only_read,
                "Read the measured field only. The source setpoint is already known.",
            ),
            (
                "Live range telemetry",
                a.range_telemetry,
                "Querying range on every sample increases point time.",
            ),
            (
                "Source write each sample",
                a.source_write_each_sample,
                "Resend the source setpoint for each sample.",
            ),
        ):
            button = ttk.Checkbutton(self.checks, text=label, variable=variable)
            add_tip(button, help_text)
            self.custom_checks.append(button)
        self._watch(a.digital_filter, a._update_filter_count_state)
        a._capture_numeric_entry_defaults((a.digital_filter_count, a.trigger_delay_s))
        _, a.digital_filter_count_entry = self._entry(
            page, 0, "Filter count", a.digital_filter_count, row=1
        )
        _, a.trigger_delay_entry = self._entry(
            page, 1, "Trigger delay (s)", a.trigger_delay_s, row=1
        )

    def select(self, section: str):
        """Show one group without rebuilding its controls or changing values."""
        for key, frame in self.pages.items():
            if key == section:
                frame.pack(fill="x", pady=(0, 2))
            else:
                frame.pack_forget()
            self.tabs[key].configure(
                style="SelectedSection.TButton" if key == section else "Section.TButton"
            )
        self.section = section
        fit_tab_bar(self, self.winfo_width())
        self.app.acquisition_advanced_visible.set(section == "Custom")
        self.app._refresh_content_scrollregion_later()

    def reload(self):
        """Reflect an accepted mode, kind or preset change."""
        a = self.app
        kind = a._sweep_kind_from_ui()
        timed = kind is SweepKind.CONSTANT_TIME
        adaptive = kind is SweepKind.ADAPTIVE
        for key, button in self.kind_buttons.items():
            button.configure(style="SelectedMode.TButton" if key == kind.value else "Mode.TButton")
        self.step.pack_forget()
        self.time.pack_forget()
        self.program.pack_forget()
        self.options.pack_forget()
        if timed:
            self.time.pack(fill="x")
        if kind is SweepKind.STEP:
            self.step.pack(fill="x")
        for field in a.constant_row:
            if timed:
                field.grid()
            else:
                field.grid_remove()
        if adaptive:
            unit = "V" if a._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A"
            self.adaptive.set_unit(unit)
            self.adaptive.grid(row=0, column=0, sticky="nsew", padx=5, pady=2)
            self.remove_duplicates.grid(row=0, column=0, sticky="w", padx=8)
            a._adaptive_input_changed()
        else:
            self.adaptive.grid_remove()
            self.remove_duplicates.grid_remove()
            self.preview.grid_configure(row=0, column=1)
            self.program.columnconfigure(0, weight=0, uniform="")
            self.program.columnconfigure(1, weight=1, uniform="")
        self._source_unit()
        self._show_preview(kind)
        fit_program(self, self.winfo_width())
        if not timed:
            self.options.pack(fill="x", pady=(3, 2))
        self.program.pack(fill="both", expand=True, pady=(1, 0))
        self.select(self.section if self._kind is kind else "Sweep")
        self._kind = kind
        if timed:
            a._refresh_acquisition_availability()
            a._apply_acquisition_profile_state()
        else:
            a._restore_pre_fast_common_values()
        a._update_hysteresis_state()
        a._update_point_count()

    def sync_controls(self):
        a = self.app
        editable = a.app_state.can_start_sweep()
        self.adaptive.sync(editable)
        for widget in self._fields:
            if editable:
                widget.configure(state="readonly" if isinstance(widget, ttk.Combobox) else "normal")
            else:
                widget.configure(state="disabled")
        if a._connected:
            a.sweep_capability_note.pack_forget()
        else:
            a.sweep_capability_note.configure(text=a._sweep_capability_note())
            a.sweep_capability_note.pack(fill="x", padx=8, pady=5, before=self.pages[self.section])
        a._update_time_duration_state()
        a._update_hysteresis_state()
        a._update_range_state()
        self.sync_profile()

    def sync_profile(self):
        a = self.app
        timed = a.sweep_kind.get() == SweepKind.CONSTANT_TIME.value
        fast = timed and a.acquisition_profile.get() == PROFILE_FAST
        custom = timed and a.acquisition_profile.get() == PROFILE_CUSTOM
        editable = a.app_state.can_start_sweep()
        if custom:
            self.tabs["Custom"].grid()
        else:
            self.tabs["Custom"].grid_remove()
            if self.section == "Custom":
                self.select("Sweep")
        self.tabs["Custom"].configure(state="normal" if a._connected else "disabled")
        for field in a.interval_row:
            if fast:
                field.grid_remove()
            else:
                field.grid()
        if fast:
            a.fast_pacing_label.grid(row=0, column=0, rowspan=2, sticky="w")
        else:
            a.fast_pacing_label.grid_remove()
        for row in (a.nplc_row, a.delay_row, a.interval_row):
            row[1].state(["!disabled"] if editable and not fast else ["disabled"])
        for widget in [*self.custom_checks, a.trigger_delay_entry]:
            widget.state(["!disabled"] if custom and a._acquisition_idle() else ["disabled"])
        a._update_filter_count_state()
        try:
            self.timing.configure(text=f"{a.nplc.get():g} NPLC  ·  {a.delay_s.get():g} s")
        except (ValueError, tk.TclError):
            self.timing.configure(text="Check timing")
        fit_tab_bar(self, self.winfo_width())
