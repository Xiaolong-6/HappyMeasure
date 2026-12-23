"""Persistent run strip. The actions always apply to the draft or the running job."""

from __future__ import annotations

from tkinter import ttk

from keith_ivt.models import SweepKind
from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.draft import read_program
from keith_ivt.ui.workbench.presentation import Program


class OperatorBarMixin(UiMixinTyping):
    def _build_operator_bar(self) -> None:
        bar = self.action_bar = ttk.Frame(self.root, style="Rail.TFrame", padding=(20, 15))
        bar.grid(row=2, column=0, sticky="ew")
        bar.columnconfigure(0, weight=1)
        bar.columnconfigure(2, weight=3)
        self.phase_label = ttk.Label(bar, style="Phase.TLabel", width=1)
        self.next_name = ttk.Label(bar, style="Identity.TLabel", width=1)
        self.phase_label.grid(row=0, column=0, sticky="ew")
        self.next_name.grid(row=1, column=0, sticky="ew", pady=(3, 0))
        ttk.Frame(bar, style="Line.TFrame", width=1).grid(
            row=0, column=1, rowspan=2, sticky="ns", padx=16
        )
        self.program_label = ttk.Label(bar, style="Program.TLabel", width=1)
        self.limit_label = ttk.Label(bar, style="Limit.TLabel", width=1)
        self.program_label.grid(row=0, column=2, sticky="ew")
        self.limit_label.grid(row=1, column=2, sticky="ew", pady=(3, 0))

        controls = self.run_buttons = ttk.Frame(bar, style="Rail.TFrame")
        controls.grid(row=0, column=3, rowspan=2, sticky="e", padx=(12, 0))
        self.monitor_toggle = ttk.Button(
            controls, text="Edit setup", style="Rail.TButton", width=10, command=self._toggle_editor
        )
        self.start_btn = ttk.Button(
            controls, text="Start", style="Start.TButton", width=8, command=self.start_sweep
        )
        self.pause_btn = ttk.Button(
            controls, text="Pause", style="Pause.TButton", width=7, command=self.toggle_pause
        )
        self.stop_btn = ttk.Button(
            controls, text="STOP", style="Stop.TButton", width=7, command=self.abort_sweep
        )
        for col, button in enumerate(
            (self.monitor_toggle, self.start_btn, self.pause_btn, self.stop_btn)
        ):
            button.grid(row=0, column=col, sticky="ew", padx=(6, 0))
        add_tip(self.start_btn, "Start this program. Real hardware output may turn on.")
        add_tip(self.pause_btn, "Pause holds the source setting. Use STOP to request output off.")
        add_tip(
            self.stop_btn,
            "Cooperative STOP waits for active I/O before output-off cleanup. "
            "Use the physical instrument for immediate output off.",
        )
        bar.bind("<Configure>", self._size_strip)
        for variable in (
            self.device_name,
            self.mode,
            self.sweep_kind,
            self.points_text,
            self.compliance,
            self.acquisition_profile,
            self.start,
            self.stop,
            self.constant_value,
            self.duration_s,
            self.constant_until_stop,
            self.hysteresis,
        ):
            variable.trace_add("write", self._update_operator_bar)
        self._update_operator_bar()

    def _toggle_editor(self) -> None:
        if self._active_nav == "Sweep":
            self._show_nav("Plot")
        else:
            self._show_nav("Sweep")

    def _size_strip(self, _event=None) -> None:
        bar, controls = self.action_bar, self.run_buttons
        width = bar.winfo_width()
        if width <= 1:
            return
        stacked = width < controls.winfo_reqwidth() + 412
        compact = width < 960
        if getattr(self, "_strip_layout", None) == (stacked, compact):
            return
        self._strip_layout = (stacked, compact)
        if stacked:
            controls.grid_configure(
                row=2, column=0, columnspan=3, rowspan=1, sticky="ew", padx=0, pady=(8, 0)
            )
        else:
            controls.grid_configure(
                row=0, column=3, columnspan=1, rowspan=2, sticky="e", padx=(12, 0), pady=0
            )
        bar.configure(padding=(12, 7) if compact else (20, 15))
        for col in range(4):
            controls.columnconfigure(col, weight=int(stacked))

    def _update_operator_bar(self, *_args) -> None:
        if not hasattr(self, "action_bar"):
            return
        active = self._monitor_active
        config = self._live_config if active else None
        program = Program.from_config(config) if config else read_program(self)
        state = self._run_state
        phase = state.upper() if active else "NEXT RUN"
        self.phase_label.configure(
            text=phase, style="Hold.TLabel" if state in {"paused", "stopping"} else "Phase.TLabel"
        )
        self.monitor_toggle.configure(
            text=(
                ("Back to plot" if active else "Done")
                if self._active_nav == "Sweep"
                else ("View setup" if active else "Edit setup")
            )
        )
        self.next_name.configure(text=program.name if program else self.device_name.get())
        if program is None:
            self.program_label.configure(text="Check setup")
            self.limit_label.configure(text="Incomplete value")
            return
        self.program_label.configure(text=program.description)
        if program.kind is SweepKind.CONSTANT_TIME:
            note = program.pacing
            if program.pacing == "Fast":
                note += "   ·   No fixed interval"
        elif active:
            note = f"{len(self._live_points):,} pts"
            if self.app_state.estimated_total:
                note += f" / {self.app_state.estimated_total:,}"
        else:
            note = (
                self.points_text.get().replace("Points: ", "").replace(" · Est:", " pts   ·   Est.")
            )
        self.limit_label.configure(text=f"{program.limit}   ·   {note}")
