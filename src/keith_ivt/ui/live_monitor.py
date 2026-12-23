"""Embedded readout and plot-focused workspace for HappyMeasure."""

from __future__ import annotations

import tkinter as tk
from tkinter import font as tkfont, ttk

from keith_ivt.models import SweepKind
from keith_ivt.ui.app_state import ConnectionState
from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.plot_views import PlotView
from keith_ivt.ui.widgets import add_tip


class LiveMonitorMixin(UiMixinTyping):
    """Keep the editor mounted while switching between setup and live data."""

    def _build_live_monitor(self) -> None:
        self.monitor_stats_text = tk.StringVar(value="")
        self._monitor_view = False
        self._monitor_active = False
        self._monitor_connection: ConnectionState | None = None
        self._setup_width = 420
        self._restore_drawer = False
        self._compact_window = False
        self.monitor = tk.Frame(self.root, bg="#112936", padx=12, pady=9)
        self.monitor.grid(row=0, column=self._workspace_column, sticky="ew", pady=(0, 6))

        self._monitor_labels: list[tk.Label] = []
        self._monitor_values: list[tk.Label] = []
        for col, weight in enumerate((36, 21, 21, 22)):
            self.monitor.columnconfigure(col, weight=weight, uniform="readout")
            for row, labels in enumerate((self._monitor_labels, self._monitor_values)):
                label = tk.Label(
                    self.monitor,
                    width=1,
                    anchor="w",
                    borderwidth=0,
                    padx=0,
                    bg="#112936",
                    fg="#b1c8d6" if row == 0 else "#f0f7fa",
                )
                label.grid(row=row, column=col, sticky="sew" if row == 0 else "ew", padx=(4, 2))
                labels.append(label)
        self._monitor_values[0].configure(fg="#80ead8")
        add_tip(
            self._monitor_values[3],
            "Command status only. Verify physical output on the instrument.",
        )
        self.monitor_toggle = ttk.Button(
            self.monitor,
            text="Live Monitor",
            width=13,
            command=lambda: self._set_monitor_view(not self._monitor_view),
        )
        self.monitor_toggle.grid(row=0, column=4, sticky="ew", pady=(0, 4))
        self.panel_button = ttk.Button(
            self.monitor,
            text="Front panel",
            width=13,
            command=lambda: self._open_front_panel_popup(auto_open=False),
        )
        self.panel_button.grid(row=1, column=4, sticky="ew")
        add_tip(self.panel_button, "Open independent readings and range controls.")
        self.monitor_setup = ttk.Frame(self.main_pane, style="Card.TFrame", padding=(16, 12))
        self._apply_monitor_theme()
        self.monitor.bind("<Configure>", lambda event: self._size_monitor(event.width))
        self.main_pane.bind("<Configure>", self._size_workspace, add="+")
        self.main_pane.bind("<ButtonRelease-1>", self._size_workspace, add="+")
        for var in (self.mode, self.sweep_kind, self.start, self.constant_value, self.compliance):
            var.trace_add("write", self._refresh_live_monitor)

    def _apply_monitor_theme(self) -> None:
        if not hasattr(self, "monitor"):
            return
        self._monitor_mono = tkfont.nametofont("TkFixedFont").actual("family")
        self._monitor_size = 0
        self._size_monitor(max(self.monitor.winfo_width(), 600))

    def _size_monitor(self, width: int) -> None:
        # Keep the readout stable between samples, including changes in SI prefix.
        space = width - self.monitor_toggle.winfo_reqwidth() - 24
        size = min(40, max(16, space // 22))
        if self._monitor_size == size:
            return
        self._monitor_size = size
        family = self.settings.ui_font_family
        for label in self._monitor_labels:
            label.configure(font=(family, -min(14, max(11, size // 2))))
        for idx, label in enumerate(self._monitor_values):
            if idx == 3:
                label.configure(font=(family, -max(10, min(16, size // 2)), "bold"))
            else:
                label.configure(
                    font=(self._monitor_mono, -(size if idx == 0 else max(11, size // 2)))
                )

    def _refresh_live_monitor(self, *_args) -> None:
        if not hasattr(self, "monitor"):
            return
        reading = self._live_readout()
        state = self._run_state
        source_label, source, limit = reading.source_label, reading.source, reading.limit
        if self._live_config is None and self._readout_config is None:
            current = self._is_current_measurement()
            kind = self.sweep_kind.get()
            time = kind == SweepKind.CONSTANT_TIME.value
            source_label = (
                "Setpoint" if time else "Start" if kind == SweepKind.STEP.value else "Source"
            )
            if time or kind == SweepKind.STEP.value:
                source = self._preview_value(
                    self.constant_value if time else self.start, "V" if current else "A"
                )
            limit = self._preview_value(self.compliance, "A" if current else "V")
        if reading.last and self._live_config is None:
            source_label = "Last set" if source_label.startswith("Set ") else "Last source"
        titles = (
            reading.measured_label,
            source_label,
            "Last limit" if reading.last and self._live_config is None else "Compliance",
            f"Output · {state.capitalize()}" if self._connected else "Output",
        )
        output = reading.output if self._connected else "Disconnected"
        values = (reading.measured, source, limit, output)
        for label, title, value_label, value in zip(
            self._monitor_labels, titles, self._monitor_values, values, strict=True
        ):
            label.configure(text=title)
            value_label.configure(text=value)
        self._monitor_values[3].configure(fg="#ffcb82" if reading.warning else "#f0f7fa")
        self._refresh_monitor_stats()

    def _preview_value(self, variable, unit: str) -> str:
        # A DoubleVar may temporarily contain a partial number while editing.
        try:
            return self._format_eng_value(variable.get(), unit)
        except (tk.TclError, ValueError):
            return self._format_eng_value(None, unit)

    def _refresh_monitor_stats(self) -> None:
        live = self._live_config is not None
        points = self._live_points
        if not live:
            if self._last_result is None or self._readout_config is not self._last_result.config:
                self.monitor_stats_text.set("")
                return
            points = self._last_result.points
        count = len(points)
        window = (
            self._time_history_count()
            if live and self.plot_view_vars[PlotView.SIGNAL_TIME].get()
            else None
        )
        text = f"{count:,} pts"
        if window is not None and count > window:
            text = f"Time {window:,} / {text}"
        if points:
            text += f"  ·  {points[-1].elapsed_s:.2f} s"
            span = points[-1].elapsed_s - points[0].elapsed_s
            if count > 1 and span > 0:
                text += f"  ·  Avg {(count - 1) / span:.1f} Sa/s"
        self.monitor_stats_text.set(text)

    def _sync_monitor_workspace(self) -> None:
        """React once per run boundary. A manual view choice survives pause and resume."""
        if not hasattr(self, "monitor"):
            return
        connection = self.app_state.connection_state
        if self._monitor_connection != connection:
            self._monitor_connection = connection
            self._clear_live_readout()
        active = self._run_state in {"running", "paused", "stopping"}
        if active != self._monitor_active:
            self._monitor_active = active
            if active:
                self._populate_monitor_setup()
                self._refresh_time_history_live_controls()
            self._set_monitor_view(active)
            self._update_plot_body_layout()
        elif self._run_state == "idle":
            self._refresh_live_monitor()

    def _populate_monitor_setup(self) -> None:
        config = self._live_config
        if config is None:
            return
        current = config.measure_scpi == "CURR"
        acquisition = config.sweep_kind.value.title()
        if config.sweep_kind is SweepKind.CONSTANT_TIME:
            profile = (
                "Fast"
                if config.fast_acquisition
                else "Custom" if config.custom_acquisition else "Standard"
            )
            acquisition += f" · {profile}"
        measure_range = (
            "Auto"
            if config.auto_measure_range
            else self._format_eng_value(config.measure_range, "A" if current else "V").lstrip("+")
        )
        lines = [
            ("Mode", "Source V → Measure I" if current else "Source I → Measure V"),
            ("Acquisition", acquisition),
            ("Initial range", measure_range),
            ("Integration", f"{config.nplc:g} NPLC"),
            (
                "Connection",
                f"{self._display_terminal(config.terminal.value)} · {self._display_sense(config.sense_mode.value)}",
            ),
        ]
        if config.sweep_kind is SweepKind.CONSTANT_TIME:
            lines.append(
                ("Duration", "Until STOP" if config.continuous_time else f"{config.duration_s:g} s")
            )
        for child in self.monitor_setup.winfo_children():
            child.destroy()
        ttk.Label(self.monitor_setup, text="Run settings", style="TraceTitle.TLabel").pack(
            anchor="w", pady=(0, 4)
        )
        for title, value in lines:
            ttk.Label(self.monitor_setup, text=title, style="Muted.TLabel").pack(
                anchor="w", pady=(12, 1)
            )
            ttk.Label(self.monitor_setup, text=value, style="Card.TLabel").pack(anchor="w")

    def _set_monitor_view(self, enabled: bool) -> None:
        """Swap only the left pane. The existing canvas and editor stay alive."""
        if enabled != self._monitor_view:
            self._monitor_view = enabled
            if enabled:
                self._setup_width = self.main_pane.sashpos(0)
                self._restore_drawer = self._drawer_open
                self.main_pane.forget(self.content_frame)
                self._hide_drawer()
            else:
                if str(self.monitor_setup) in self.main_pane.panes():
                    self.main_pane.forget(self.monitor_setup)
                self.main_pane.insert(0, self.content_frame, weight=1)
                if self._restore_drawer:
                    self._show_drawer()
                self.root.after_idle(self._restore_setup_width)
            self.monitor_toggle.configure(text="Show setup" if enabled else "Live Monitor")
        self._size_workspace()

    def _restore_setup_width(self) -> None:
        if not self._monitor_view:
            self.main_pane.sashpos(0, self._setup_width)
            self._size_workspace()

    def _size_workspace(self, _event=None) -> None:
        width = self.main_pane.winfo_width()
        if width <= 1:
            return
        if self._monitor_view:
            show = (
                self._monitor_active
                and width >= 850
                and self.main_pane.winfo_height() >= self.monitor_setup.winfo_reqheight()
            )
            visible = str(self.monitor_setup) in self.main_pane.panes()
            if show and not visible:
                self.main_pane.insert(0, self.monitor_setup, weight=0)
                self.main_pane.sashpos(0, max(204, self.monitor_setup.winfo_reqwidth()))
            elif not show and visible:
                self.main_pane.forget(self.monitor_setup)
        else:
            compact = self.root.winfo_width() < 955
            if compact and self._drawer_open and not self._compact_window:
                self._hide_drawer()
            self._compact_window = compact
            sash = self.main_pane.sashpos(0)
            bound = max(282, min(width - 330, sash))
            if sash != bound:
                self.main_pane.sashpos(0, bound)
