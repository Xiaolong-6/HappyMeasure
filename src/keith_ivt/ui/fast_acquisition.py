from __future__ import annotations

import tkinter as tk
from tkinter import ttk
from typing import Any

from keith_ivt.acquisition import (
    FAST_BENCHMARK_NOTE,
    FAST_NPLC,
    fast_profiles_available,
)
from keith_ivt.models import SweepKind
from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import ToolTip, add_tip

PROFILE_STANDARD = "Standard"
PROFILE_FAST = "Fast"
PROFILE_CUSTOM = "Custom"


class FastAcquisitionMixin(UiMixinTyping):
    """Constant-Time acquisition profile UI layered over SweepConfigMixin."""

    _ADVANCED_VAR_NAMES = (
        "zero_refresh_before_run",
        "autozero_during_run",
        "digital_filter",
        "digital_filter_count",
        "concurrent_measurement",
        "display_during_run",
        "measurement_only_read",
        "range_telemetry",
        "source_write_each_sample",
        "trigger_delay_s",
    )

    def _ensure_acquisition_vars(self) -> None:
        if hasattr(self, "acquisition_profile"):
            return
        self.acquisition_profile = tk.StringVar(master=self.root, value=PROFILE_STANDARD)
        self.acquisition_advanced_visible = tk.BooleanVar(master=self.root, value=False)
        self.zero_refresh_before_run = tk.BooleanVar(master=self.root, value=True)
        self.autozero_during_run = tk.BooleanVar(master=self.root, value=False)
        self.digital_filter = tk.BooleanVar(master=self.root, value=False)
        self.digital_filter_count = tk.IntVar(master=self.root, value=2)
        self.concurrent_measurement = tk.BooleanVar(master=self.root, value=False)
        self.display_during_run = tk.BooleanVar(master=self.root, value=True)
        self.measurement_only_read = tk.BooleanVar(master=self.root, value=True)
        self.range_telemetry = tk.BooleanVar(master=self.root, value=False)
        self.source_write_each_sample = tk.BooleanVar(master=self.root, value=False)
        self.trigger_delay_s = tk.DoubleVar(master=self.root, value=0.0)
        self._pre_fast_nplc: float | None = None
        self._pre_fast_delay_s: float | None = None
        self._custom_acquisition_snapshot: dict[str, object] | None = None
        self._last_acquisition_profile = PROFILE_STANDARD

    def _acquisition_profile_config_kwargs(self, sweep_kind: SweepKind) -> dict[str, Any]:
        self._ensure_acquisition_vars()
        profile = (
            self.acquisition_profile.get()
            if sweep_kind is SweepKind.CONSTANT_TIME
            else PROFILE_STANDARD
        )
        fast = profile == PROFILE_FAST
        custom = profile == PROFILE_CUSTOM
        return {
            "fast_acquisition": fast,
            "custom_acquisition": custom,
            "zero_refresh_before_run": bool(self.zero_refresh_before_run.get()),
            "autozero_during_run": bool(self.autozero_during_run.get()),
            "digital_filter": bool(self.digital_filter.get()),
            "digital_filter_count": int(self.digital_filter_count.get()),
            "concurrent_measurement": bool(self.concurrent_measurement.get()),
            "display_during_run": bool(self.display_during_run.get()),
            "measurement_only_read": bool(self.measurement_only_read.get()),
            "range_telemetry": bool(self.range_telemetry.get()),
            "source_write_each_sample": bool(self.source_write_each_sample.get()),
            "trigger_delay_s": float(self.trigger_delay_s.get()),
        }

    def _update_dynamic_sweep_fields(self) -> None:
        if not hasattr(self, "dynamic_box") or not self.dynamic_box.winfo_exists():
            # Same liveness contract as the base implementation: never build
            # Fast controls into a Sweep page that no longer exists (for
            # example after navigating away or while applying a preset).
            return
        # Sibling SweepConfigMixin provides this at runtime via the MRO.
        super()._update_dynamic_sweep_fields()  # type: ignore[misc]
        if self.sweep_kind.get() != SweepKind.CONSTANT_TIME.value:
            self._restore_pre_fast_common_values()
            return
        self._ensure_acquisition_vars()
        self._build_fast_acquisition_controls()
        self._apply_acquisition_profile_state()

    def _refresh_acquisition_availability(self) -> None:
        """Restrict Fast/Custom to validated hardware without touching science state."""
        combo = getattr(self, "acquisition_profile_combo", None)
        try:
            if combo is None or not combo.winfo_exists():
                return
            self._ensure_acquisition_vars()
        except Exception:
            return
        capabilities = getattr(self, "_active_capabilities", None)
        allow_fast = fast_profiles_available(
            connected=bool(getattr(self, "_connected", False)),
            simulator=bool(
                getattr(self, "debug", None) is not None
                and self.debug.get()
                or getattr(capabilities, "model_family", "") == "smu-iv"
            ),
            supports_fast_acquisition=bool(
                getattr(capabilities, "supports_fast_acquisition", False)
            ),
        )
        values = (
            [PROFILE_STANDARD, PROFILE_FAST, PROFILE_CUSTOM] if allow_fast else [PROFILE_STANDARD]
        )
        combo.configure(values=values)
        if self.acquisition_profile.get() not in values:
            self.acquisition_profile.set(PROFILE_STANDARD)
            self._apply_acquisition_profile_state()

    def _build_fast_acquisition_controls(self) -> None:
        parent = self.dynamic_box
        frame = ttk.Frame(parent, style="Card.TFrame")
        frame.grid(row=0, column=0, columnspan=2, sticky="ew")
        frame.columnconfigure(1, weight=1)
        self.fast_acquisition_frame = frame

        ttk.Label(frame, text="Profile", style="Card.TLabel").grid(
            row=0, column=0, sticky="w", padx=(0, 8), pady=3
        )
        self.acquisition_profile_combo = ttk.Combobox(
            frame,
            textvariable=self.acquisition_profile,
            values=[PROFILE_STANDARD, PROFILE_FAST, PROFILE_CUSTOM],
            state="readonly",
        )
        self.acquisition_profile_combo.grid(row=0, column=1, sticky="ew", pady=3)
        self.acquisition_profile_combo.bind(
            "<<ComboboxSelected>>",
            lambda _e: self._on_acquisition_profile_changed(),
            add="+",
        )
        add_tip(
            self.acquisition_profile_combo,
            "Standard preserves the historical path. Fast applies the benchmark-backed "
            "host-query preset. Custom exposes individual acquisition controls.",
        )
        # The per-profile explanation lives on this affordance hover so the
        # panel stays compact instead of spreading a paragraph inline.
        self.acquisition_profile_help = ttk.Label(
            frame, text="?", style="Muted.TLabel", cursor="question_arrow"
        )
        self.acquisition_profile_help.grid(row=0, column=2, sticky="w", padx=(6, 0))
        self.acquisition_profile_tip = ToolTip(self.acquisition_profile_help, "")

        self.advanced_acquisition_button = ttk.Button(
            parent,
            text="Hide advanced" if self.acquisition_advanced_visible.get() else "Show advanced",
            style="Soft.TButton",
            command=self._toggle_advanced_acquisition,
        )
        self.advanced_acquisition_button.grid(
            row=4, column=0, columnspan=2, sticky="ew", pady=(3, 4)
        )

        advanced = ttk.Frame(parent, style="Card.TFrame", padding=(2, 6))
        advanced.columnconfigure(1, weight=1)
        self.advanced_acquisition_frame = advanced
        self._build_advanced_rows(advanced)
        if self.acquisition_advanced_visible.get():
            advanced.grid(row=5, column=0, columnspan=2, sticky="ew", pady=(4, 0))
        self._refresh_acquisition_availability()

    def _build_advanced_rows(self, parent) -> None:
        parent.columnconfigure(0, weight=1)
        self._advanced_widgets: list[ttk.Widget] = []

        def group_heading(row: int, label: str) -> int:
            ttk.Label(parent, text=label, style="Muted.TLabel").grid(
                row=row, column=0, columnspan=3, sticky="w", pady=(5, 2)
            )
            return row + 1

        def bool_row(
            row: int,
            label: str,
            var,
            recommended: str,
            tip: str,
            command=None,
        ) -> int:
            hover_text = f"{tip}\nRecommended setting: {recommended.removeprefix('Recommended: ')}."
            widget = ttk.Checkbutton(parent, text=label, variable=var, command=command)
            widget.grid(row=row, column=0, columnspan=3, sticky="w", pady=1)
            add_tip(widget, hover_text)
            self._advanced_widgets.append(widget)
            return row + 1

        def entry_row(row: int, label: str, variable, tip: str, attribute: str) -> int:
            label_widget = ttk.Label(parent, text=label, style="Card.TLabel", wraplength=110)
            label_widget.grid(row=row, column=0, sticky="w", padx=(0, 8), pady=2)
            widget = ttk.Entry(parent, textvariable=variable, width=8)
            widget.grid(row=row, column=1, sticky="ew", pady=2)
            add_tip(label_widget, tip)
            add_tip(widget, tip)
            setattr(self, attribute, widget)
            self._advanced_widgets.append(widget)
            return row + 1

        row = group_heading(0, "Instrument")
        row = bool_row(
            row,
            "Zero refresh before run",
            self.zero_refresh_before_run,
            "Recommended: On",
            "Perform one zero refresh before high-rate acquisition.",
        )
        row = bool_row(
            row,
            "Auto zero during run",
            self.autozero_during_run,
            "Recommended: Off",
            "Auto zero costs throughput. Fast performs one refresh then disables it during the run.",
        )
        row = bool_row(
            row,
            "Digital filter",
            self.digital_filter,
            "Recommended: Off",
            "Keithley digital averaging increases point time. Leave off for maximum host-query rate.",
            command=self._update_filter_count_state,
        )
        row = entry_row(
            row,
            "Filter count",
            self.digital_filter_count,
            "Number of readings used by the instrument digital filter. Only applies when Digital filter is enabled. Recommended setting: 2.",
            "digital_filter_count_entry",
        )

        row = group_heading(row, "Data transfer")
        row = bool_row(
            row,
            "Concurrent measurement",
            self.concurrent_measurement,
            "Recommended: Off",
            "Disable concurrent measurement for the leanest 2400/2401 measurement path.",
        )
        row = bool_row(
            row,
            "Instrument display",
            self.display_during_run,
            "Recommended: On",
            "The RS-232 host-loop benchmark showed no useful speed gain from disabling the display.",
        )
        row = bool_row(
            row,
            "Measurement-only read",
            self.measurement_only_read,
            "Recommended: On",
            "Return only the measured field during Constant Time. The fixed source is already known locally.",
        )
        row = bool_row(
            row,
            "Live range telemetry",
            self.range_telemetry,
            "Recommended: Off",
            "Per-sample AUTO? + RANGE? polling added about 28 ms in the tested 2401 / 57600 baud path.",
        )
        row = bool_row(
            row,
            "Source write each sample",
            self.source_write_each_sample,
            "Recommended: Off",
            "Constant Time normally sets the source once before sampling.",
        )

        row = group_heading(row, "Timing")
        entry_row(
            row,
            "Trigger delay (s)",
            self.trigger_delay_s,
            "Extra delay inserted after a trigger before the measurement. It increases point time. Recommended setting: 0 s.",
            "trigger_delay_entry",
        )

        self._update_filter_count_state()

    def _update_filter_count_state(self) -> None:
        entry = getattr(self, "digital_filter_count_entry", None)
        if entry is None:
            return
        try:
            if not entry.winfo_exists():
                return
        except Exception:
            return
        enabled = bool(
            getattr(self, "acquisition_profile", None) is not None
            and self.acquisition_profile.get() == PROFILE_CUSTOM
            and self.digital_filter.get()
            and self._acquisition_idle()
        )
        entry.state(["!disabled"] if enabled else ["disabled"])

    def _toggle_advanced_acquisition(self) -> None:
        visible = not bool(self.acquisition_advanced_visible.get())
        self.acquisition_advanced_visible.set(visible)
        frame = getattr(self, "advanced_acquisition_frame", None)
        if frame is not None and frame.winfo_exists():
            if visible:
                frame.grid(row=5, column=0, columnspan=2, sticky="ew", pady=(4, 0))
            else:
                frame.grid_remove()
        button = getattr(self, "advanced_acquisition_button", None)
        if button is not None and button.winfo_exists():
            button.configure(text="Hide advanced" if visible else "Show advanced")
        try:
            self._refresh_content_scrollregion_later()
        except Exception:
            pass

    def _on_acquisition_profile_changed(self) -> None:
        self._apply_acquisition_profile_state()
        self._update_point_count()

    def _advanced_snapshot(self) -> dict[str, object]:
        return {name: getattr(self, name).get() for name in self._ADVANCED_VAR_NAMES}

    def _restore_advanced_snapshot(self, values: dict[str, object] | None) -> None:
        if not values:
            return
        for name, value in values.items():
            var = getattr(self, name, None)
            if var is not None:
                var.set(value)

    def _set_fast_recommended_vars(self) -> None:
        self.zero_refresh_before_run.set(True)
        self.autozero_during_run.set(False)
        self.digital_filter.set(False)
        self.digital_filter_count.set(2)
        self.concurrent_measurement.set(False)
        self.display_during_run.set(True)
        self.measurement_only_read.set(True)
        self.range_telemetry.set(False)
        self.source_write_each_sample.set(False)
        self.trigger_delay_s.set(0.0)

    def _restore_pre_fast_common_values(self) -> None:
        if getattr(self, "_pre_fast_nplc", None) is not None:
            self.nplc.set(self._pre_fast_nplc)
            self._pre_fast_nplc = None
        if getattr(self, "_pre_fast_delay_s", None) is not None:
            self.delay_s.set(self._pre_fast_delay_s)
            self._pre_fast_delay_s = None

    def _acquisition_idle(self) -> bool:
        return bool(self._run_state in {"idle", "stopped", "completed", "aborted"})

    def _set_sweep_fields_state(self) -> None:
        # The hardware controller updates all children generically on each edit.
        # Reinstate profile-specific locks without reapplying any preset values.
        super()._set_sweep_fields_state()  # type: ignore[misc]
        self._sync_acquisition_widgets()

    def _sync_acquisition_widgets(self) -> None:
        frame = getattr(self, "fast_acquisition_frame", None)
        if frame is None or not frame.winfo_exists():
            return
        profile = self.acquisition_profile.get()
        fast = profile == PROFILE_FAST
        editable = self._connected and self._acquisition_idle()
        self.acquisition_profile_combo.configure(state="readonly" if editable else "disabled")
        self.advanced_acquisition_button.configure(state="normal" if editable else "disabled")
        for widget in self.interval_row:
            if fast:
                widget.grid_remove()
            else:
                widget.grid()
        if fast:
            self.fast_pacing_label.grid(row=3, column=0, columnspan=2, sticky="w", pady=3)
        else:
            self.fast_pacing_label.grid_remove()
        for row in (self.nplc_row, self.delay_row, self.interval_row):
            row[1].state(["!disabled"] if editable and not fast else ["disabled"])
        custom = self._acquisition_idle() and profile == PROFILE_CUSTOM
        for widget in self._advanced_widgets:
            widget.state(["!disabled"] if custom else ["disabled"])
        self._update_filter_count_state()

    def _apply_acquisition_profile_state(self) -> None:
        self._ensure_acquisition_vars()
        profile = self.acquisition_profile.get()
        previous = getattr(self, "_last_acquisition_profile", PROFILE_STANDARD)
        is_fast = profile == PROFILE_FAST
        is_custom = profile == PROFILE_CUSTOM

        if previous == PROFILE_CUSTOM and profile != PROFILE_CUSTOM:
            self._custom_acquisition_snapshot = self._advanced_snapshot()

        if is_fast:
            if self._pre_fast_nplc is None:
                self._pre_fast_nplc = float(self.nplc.get())
            if self._pre_fast_delay_s is None:
                self._pre_fast_delay_s = float(self.delay_s.get())
            self.nplc.set(FAST_NPLC)
            self.delay_s.set(0.0)
            self._set_fast_recommended_vars()
        else:
            self._restore_pre_fast_common_values()
            if is_custom and previous != PROFILE_CUSTOM:
                self._restore_advanced_snapshot(self._custom_acquisition_snapshot)

        self._sync_acquisition_widgets()

        tip = getattr(self, "acquisition_profile_tip", None)
        if tip is not None:
            if is_fast:
                text = (
                    "Fast preset: sample as fast as the host/instrument path allows; "
                    "No fixed interval. 0.1 NPLC, "
                    "one zero refresh, autozero/filter/concurrent/range telemetry Off, "
                    "measurement-only reads, zero delays. Measure range remains selectable. "
                    + FAST_BENCHMARK_NOTE
                )
            elif is_custom:
                text = (
                    "Custom acquisition: advanced controls are editable. Hover a setting for its "
                    "meaning and recommendation; actual speed depends on transport and hardware."
                )
            else:
                text = (
                    "Standard acquisition preserves historical HappyMeasure behavior. "
                    "Choose Fast for the benchmark-backed Constant-Time host-query preset."
                )
            tip.text = text

        self._last_acquisition_profile = profile
        try:
            self._refresh_content_scrollregion_later()
        except Exception:
            pass
