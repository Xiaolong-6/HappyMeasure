"""Persistent run strip. The actions always apply to the draft or the running job."""

from __future__ import annotations

from tkinter import Canvas, ttk

from keith_ivt.models import SweepKind
from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.text_fit import FittedLabel
from keith_ivt.ui.workbench.draft import read_program
from keith_ivt.ui.workbench.presentation import Program, direction


class OperatorBarMixin(UiMixinTyping):
    def _build_operator_bar(self) -> None:
        bar = self.action_bar = ttk.Frame(self.root, style="Rail.TFrame", padding=(20, 15))
        bar.grid(row=2, column=0, sticky="ew")
        bar.columnconfigure(0, weight=1)
        bar.columnconfigure(2, weight=3)
        self.phase_label = ttk.Label(bar, style="Phase.TLabel", width=1)
        self.next_name = FittedLabel(bar, style="Identity.TLabel", width=1)
        self.phase_label.grid(row=0, column=0, sticky="ew")
        self.next_name.grid(row=1, column=0, sticky="ew", pady=(3, 0))
        self.run_divider = ttk.Frame(bar, style="Line.TFrame", width=1)
        self.run_divider.grid(row=0, column=1, rowspan=2, sticky="ns", padx=16)
        self.program_label = FittedLabel(bar, style="Program.TLabel", width=1)
        self.limit_label = FittedLabel(bar, style="Limit.TLabel", width=1)
        self.program_label.grid(row=0, column=2, sticky="ew")
        self.limit_label.grid(row=1, column=2, sticky="ew", pady=(3, 0))

        self.run_progress = Canvas(bar, height=5, width=1, highlightthickness=0, borderwidth=0)
        self.run_progress.bind("<Configure>", lambda _: self._draw_progress())
        self._progress_fraction: float | None = None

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
            self.step,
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
        free = width - controls.winfo_reqwidth()
        for widget, normal, narrow in (
            (self.monitor_toggle, 11, 10),
            (self.start_btn, 8, 6),
            (self.pause_btn, 7, 6),
            (self.stop_btn, 7, 5),
        ):
            target = narrow if width < 960 else normal
            if int(widget.cget("width")) != target:
                widget.configure(width=target)
                self.root.after_idle(self._size_strip)
        stacked = free < 260
        compact = width < 960
        short = 260 <= free < 455
        if getattr(self, "_strip_layout", None) == (stacked, compact, short):
            return
        self._strip_layout = (stacked, compact, short)
        self._short_summary = short
        if short:
            self.program_label.grid_remove()
            self.run_divider.grid_remove()
            self.phase_label.grid_remove()
            self.next_name.grid_configure(row=0, columnspan=3, pady=0)
        else:
            self.phase_label.grid()
            self.run_divider.grid()
            self.program_label.grid()
            self.next_name.grid_configure(row=1, columnspan=1, pady=(3, 0))
        for field in (self.limit_label, self.run_progress):
            if field.winfo_manager():
                field.grid_configure(column=0 if short else 2, columnspan=3 if short else 1)
        if stacked:
            controls.grid_configure(
                row=2, column=0, columnspan=3, rowspan=1, sticky="ew", padx=0, pady=(8, 0)
            )
        else:
            controls.grid_configure(
                row=0, column=3, columnspan=1, rowspan=2, sticky="e", padx=(12, 0), pady=0
            )
        bar.configure(padding=(12, 6) if compact else (18, 11))
        for col in range(4):
            controls.columnconfigure(col, weight=int(stacked))
        self._update_operator_bar()

    def _update_operator_bar(self, *_args) -> None:
        if not hasattr(self, "action_bar"):
            return
        active = self._monitor_active
        config = self._live_config if active else None
        program = Program.from_config(config) if config else read_program(self)
        state = self._run_state
        self.monitor_toggle.configure(
            text=(
                (
                    "Hide setup"
                    if self.bench.placement and self.bench.placement.dock
                    else "Back to plot"
                )
                if self._active_nav == "Sweep"
                else ("View setup" if active else "Edit setup")
            )
        )
        name = program.name if program else self.device_name.get()
        self.next_name.show(name)
        if config is not None and program is not None:
            self._show_acquisition(config, program, state)
            return
        editor = getattr(self, "_program_editor", None)
        if self._active_nav == "Sweep" and editor is not None:
            docked = self.bench.placement and self.bench.placement.dock
            editor.changes.display(self._review_trace() if docked else None, program)
        self.run_progress.grid_remove()
        short = getattr(self, "_short_summary", False)
        self.limit_label.grid(column=0 if short else 2, columnspan=3 if short else 1)
        self.phase_label.configure(text="NEXT RUN", style="Phase.TLabel")
        if short:
            self.next_name.show("Next   ·   " + name)
        if program is None or "invalid" in self.points_text.get().lower():
            self.program_label.show_fields("Check setup")
            self.limit_label.show_fields("Incomplete or invalid program")
            return
        self.program_label.show_fields(program.description)
        if short:
            self.limit_label.show_fields(
                f"{program.kind.value.title()} · {direction(program.mode)} · {program.limit}"
            )
            return
        if program.kind is SweepKind.CONSTANT_TIME:
            note = program.pacing
            if program.pacing == "Fast":
                note += "   ·   No fixed interval"
        else:
            note = (
                self.points_text.get().replace("Points: ", "").replace(" · Est:", " pts   ·   Est.")
            )
        self.limit_label.show_fields(f"{program.limit}   ·   {note}")

    def _show_acquisition(self, config, program: Program, state: str) -> None:
        """Base progress on acquired samples. Never invent a target for open-ended jobs."""
        count = len(self._live_points)
        elapsed = self._live_points[-1].elapsed_s if count else 0
        timed = program.kind is SweepKind.CONSTANT_TIME
        phase = {"paused": "SOURCE HOLD", "stopping": "STOP REQUESTED"}.get(state, "PROGRESS")
        self.phase_label.configure(
            text=phase, style="Hold.TLabel" if state in {"paused", "stopping"} else "Phase.TLabel"
        )
        target = 0.0
        if timed:
            if not config.continuous_time:
                target = config.duration_s
            note = (
                f"{elapsed:.1f} / {target:g} s" if target else f"{elapsed:.1f} s   ·   Until STOP"
            )
            note = f"{program.pacing}   ·   {note}"
        else:
            target = self.app_state.estimated_total
            note = f"{count:,} / {target:,} pts" if target else f"{count:,} pts"
        text = f"{program.kind.value.title()}   ·   {program.limit}   ·   {note}"
        self._progress_fraction = (
            min(1.0, max(0.0, (elapsed if timed else count) / target)) if target else None
        )
        short = getattr(self, "_short_summary", False)
        if short:
            self.next_name.show(f"{program.limit} · {note}", identity=False)
        elif (
            state == "running"
            and self._active_nav in {"Sweep", "Plot"}
            and self.review_frame.winfo_manager()
        ):
            if self._progress_fraction is not None:
                self.next_name.show(f"{self._progress_fraction:.1%}")
            else:
                self.next_name.show(f"{count:,} pts")
        if self._progress_fraction is None:
            self.run_progress.grid_remove()
            self.limit_label.grid(column=0 if short else 2, columnspan=3 if short else 1)
            self.program_label.show_fields(program.description)
            self.limit_label.show_fields(
                f"{program.limit}" if short else f"{note}   ·   {program.limit}"
            )
        else:
            self.program_label.show_fields(text)
            self.limit_label.grid_remove()
            self.run_progress.grid(
                row=1,
                column=0 if short else 2,
                columnspan=3 if short else 1,
                sticky="ew",
                pady=(7, 4),
                padx=(0, 12),
            )
            self._draw_progress()

    def _draw_progress(self) -> None:
        fraction = self._progress_fraction
        if fraction is None:
            return
        canvas = self.run_progress
        canvas.configure(background=self._palette["border"])
        canvas.delete("all")
        color = (
            self._palette["danger"]
            if self._run_state in {"paused", "stopping"}
            else self._palette["accent"]
        )
        canvas.create_rectangle(
            0, 0, int(canvas.winfo_width() * fraction), 5, outline="", fill=color
        )
