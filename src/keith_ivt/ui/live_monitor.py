"""Bind the active job or a selected historical result to the same review surface."""

from __future__ import annotations

import tkinter as tk
from tkinter import ttk

from keith_ivt.models import SweepKind
from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.plot_views import PlotView
from keith_ivt.ui.workbench import meter
from keith_ivt.ui.workbench.text_fit import FittedLabel
from keith_ivt.ui.workbench.presentation import Program, range_caption, settings_lines, statistics


class LiveMonitorMixin(UiMixinTyping):
    """The historical selection never replaces the live readout or writes to the editor."""

    _monitor_active = False
    _monitor_connection = None

    def _build_live_monitor(self) -> None:
        self.monitor_stats_text = tk.StringVar(master=self.root)
        meter.build(self)

    def _apply_monitor_theme(self) -> None:
        from keith_ivt.ui.workbench.charts import style_charts
        from keith_ivt.ui.workbench.styles import install

        install(self)
        for label in (self.status_label, self.monitor_statistics):
            label.configure(font=(self.settings.ui_font_family, -13))
        self.bench.arrange()
        self._display_layout = None
        self._size_monitor()
        self._size_strip()
        style_charts(self)

    def _size_monitor(self, _event=None) -> None:
        meter.fit(self)

    def _review_trace(self):
        if self._monitor_active:
            return None
        return (
            self._datasets.get(self._selected_trace_id)
            if self._selected_trace_id is not None
            else None
        )

    def _review_config(self):
        trace = self._review_trace()
        return trace.result.config if trace is not None else self._live_config

    def _show_run_settings(self) -> None:
        if self.monitor_setup.winfo_manager():
            self._close_run_settings()
            return
        config = self._review_config()
        if config is None:
            return
        self._details_config = config
        frame = self.monitor_setup
        for widget in frame.winfo_children():
            widget.destroy()
        frame.grid(row=1, column=0, columnspan=1, sticky="ew")
        self.details_button.configure(text="Close")
        for i, (name, value) in enumerate(settings_lines(config)):
            row, col = divmod(i, 2)
            cell = ttk.Frame(frame, padding=(0, 0, 6, 0))
            cell.grid(row=row, column=col, sticky="ew", pady=2)
            frame.columnconfigure(col, weight=1, uniform="data")
            cell.columnconfigure(1, weight=1)
            ttk.Label(cell, text=name, style="SpecKey.TLabel", width=15).grid(
                row=0, column=0, sticky="w"
            )
            detail = FittedLabel(cell, style="SpecValue.TLabel", anchor="w", width=1)
            detail.grid(row=0, column=1, sticky="ew")
            detail.show(value, identity=name in {"Operator", "Simulator load"})

    def _close_run_settings(self) -> None:
        self._details_config = None
        self.monitor_setup.grid_remove()
        self.details_button.configure(text="Details")

    def _refresh_live_monitor(self, *_args) -> None:
        if not hasattr(self, "monitor"):
            return
        trace, reading = self._review_trace(), self._live_readout()
        config = trace.result.config if trace else self._live_config
        if self._details_config is not None and config is not self._details_config:
            self._close_run_settings()
        self.output_label.configure(
            text=(
                ("Output · " + reading.output.removeprefix("SIM · "))
                if self._connected
                else "Disconnected"
            ),
            style=(
                "Caution.TLabel"
                if reading.warning
                else "Powered.TLabel" if self._monitor_active else "Output.TLabel"
            ),
        )
        measured_label, measured = reading.measured_label, reading.measured
        source_label, source = reading.source_label, reading.source
        badge = ""
        if config is None:
            name = "Measurement plot"
            summary = "Ready for data" if self._connected else "Connect or import a trace"
            measured = source = "—"
            source_label, measured_label = "Source", "Reading"
        else:
            p = Program.from_config(config)
            name = trace.name if trace else p.name
            summary = p.description
            if trace:
                src, unit = p.units
                timed = p.kind is SweepKind.CONSTANT_TIME
                point = trace.result.points[-1] if trace.result.points else None
                level = config.constant_value if timed else (point.source_value if point else None)
                source = self._format_eng_value(level if point else None, src)
                measured = self._format_eng_value(point.measured_value if point else None, unit)
                source_label = "Last setpoint" if timed else "Last source"
                measured_label = "Last current" if unit == "A" else "Last voltage"
                badge = "Recorded"
                if trace.result is self._last_result and self._readout_config is config:
                    badge = (
                        self._run_state.capitalize()
                        if self._run_state in {"stopped", "completed"}
                        else "Recorded"
                    )
                if any(w.startswith("Partial data recovered") for w in trace.result.warnings):
                    badge = "Partial"
                if not trace.visible:
                    badge += " · hidden"
            else:
                badge = self._run_state.capitalize()
        self.trace_name.show(name)
        if config is not None:
            current_live = not trace and config.measure_scpi == "CURR"
            self.range_caption.configure(
                text=range_caption(
                    config,
                    recorded=bool(trace),
                    telemetry=current_live and self._effective_range_telemetry_enabled(),
                    snapshot=self._current_range_snapshot() if current_live else None,
                )
            )
            self.compliance_caption.configure(text=f"Compliance   {p.limit.removeprefix('Limit ')}")
        else:
            self.range_caption.configure(text="Range   —")
            self.compliance_caption.configure(text="Compliance   —")
        if hasattr(self, "status_label"):
            if config is not None:
                origin = "Simulator" if config.debug else "Serial"
                label = f"{origin}   ·   {self._display_terminal(config.terminal.value).title()}   ·   {self._display_sense(config.sense_mode.value)}"
                self.status_label.configure(textvariable="", text=label)
            else:
                self.status_label.configure(textvariable=self.status)
        self.trace_id_label.configure(
            text=f"TRACE  {trace.trace_id:02d}" if trace else "MEASUREMENT"
        )
        self.trace_state.configure(text=badge, style="Review.TLabel" if trace else "State.TLabel")
        if badge and not self.trace_state.winfo_manager():
            self.trace_state.pack(side="left", padx=(8, 0))
        elif not badge and self.trace_state.winfo_manager():
            self.trace_state.pack_forget()
        self.trace_summary.show(summary, identity=False)
        self.details_button.configure(state="normal" if config is not None else "disabled")
        for idx, (title, value) in enumerate(((measured_label, measured), (source_label, source))):
            self._monitor_labels[idx].configure(text=title)
            self._monitor_values[idx].configure(text=value)
        self._refresh_monitor_stats()
        self._update_operator_bar()

    def _refresh_monitor_stats(self) -> None:
        if self._live_config is not None:
            window = (
                self._time_history_count()
                if self.plot_view_vars[PlotView.SIGNAL_TIME].get()
                else None
            )
            self.monitor_stats_text.set(statistics(self._live_points, window))
        else:
            trace = self._review_trace()
            self.monitor_stats_text.set(statistics(trace.result.points) if trace else "")

    def _sync_monitor_workspace(self) -> None:
        """Observe AppState boundaries. Never poll the instrument for presentation."""
        if not hasattr(self, "action_bar"):
            return
        from keith_ivt.ui.workbench.charts import sync_charts

        connection = self.app_state.connection_state
        if self._monitor_connection != connection:
            self._monitor_connection = connection
            self._clear_live_readout()
        self.hardware_button.configure(
            text=(
                ("Simulator · 2400" if self.debug.get() else self.status_connection_text.get())
                if self._connected
                else "Hardware"
            )
        )
        active = self._run_state in {"running", "paused", "stopping"}
        if active != self._monitor_active:
            self._monitor_active = active
            self._close_run_settings()
            self.bench.acquisition(active)
            sync_charts(self, active)
            self._refresh_time_history_live_controls()
        from keith_ivt.ui.workbench.styles import controls

        controls(self)
        self._sync_tool_actions()
        self._refresh_live_monitor()
        self._refresh_nav_scaling()
