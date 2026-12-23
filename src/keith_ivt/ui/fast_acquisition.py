from __future__ import annotations

import tkinter as tk
from tkinter import messagebox
from typing import Any

from keith_ivt.acquisition import (
    FAST_BENCHMARK_NOTE,
    FAST_NPLC,
    fast_profiles_available,
)
from keith_ivt.models import SweepKind
from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.workbench.unit_input import QuantityVar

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
        self.trigger_delay_s = QuantityVar(self.root, "Trigger delay", "s", 0.0)
        self._reset_profile_memory(PROFILE_STANDARD)

    def _reset_profile_memory(self, profile: str) -> None:
        self._pre_fast_nplc: float | None = None
        self._pre_fast_delay_s: float | None = None
        self._custom_acquisition_snapshot: dict[str, object] | None = None
        self._last_acquisition_profile = profile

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

    def _refresh_acquisition_availability(self) -> None:
        """Restrict Fast/Custom to validated hardware without touching science state."""
        combo = getattr(self, "acquisition_profile_combo", None)
        # Changing instruments can invalidate Fast even with the editor closed.
        # The runner has its own independent guard before it applies overrides.
        self._ensure_acquisition_vars()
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
        if combo is not None and combo.winfo_exists():
            combo.configure(values=values)
        if self.acquisition_profile.get() not in values:
            if self.acquisition_profile.get() == PROFILE_CUSTOM:
                # A hardware capability change takes precedence over an unfinished
                # Custom edit. Preserve its exact text for the next eligible device.
                self._custom_acquisition_snapshot = {
                    name: self.root.getvar(str(getattr(self, name)))
                    for name in self._ADVANCED_VAR_NAMES
                }
                self._last_acquisition_profile = PROFILE_STANDARD
                self.trigger_delay_s.set(0.0)
                self.digital_filter_count.set(2)
            self.acquisition_profile.set(PROFILE_STANDARD)
            self._on_acquisition_profile_changed()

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
        editor = getattr(self, "_program_editor", None)
        if editor is not None:
            editor.select("Custom" if visible else "Sweep")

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

    def _sync_acquisition_widgets(self) -> None:
        editor = getattr(self, "_program_editor", None)
        if editor is not None:
            editor.sync_profile()

    def _apply_acquisition_profile_state(self) -> None:
        self._ensure_acquisition_vars()
        profile = self.acquisition_profile.get()
        previous = getattr(self, "_last_acquisition_profile", PROFILE_STANDARD)
        is_fast = profile == PROFILE_FAST
        is_custom = profile == PROFILE_CUSTOM

        # Do not hide an invalid timing entry or save partial profile memory.
        try:
            custom = (
                self._advanced_snapshot() if previous == PROFILE_CUSTOM and not is_custom else None
            )
            if is_fast:
                nplc, delay_s = self.nplc.get(), self.delay_s.get()
        except (ValueError, tk.TclError) as exc:
            self.acquisition_profile.set(previous)
            messagebox.showerror("Check timing", str(exc))
            return
        if custom is not None:
            self._custom_acquisition_snapshot = custom
        if is_fast:
            if self._pre_fast_nplc is None:
                self._pre_fast_nplc = float(nplc)
            if self._pre_fast_delay_s is None:
                self._pre_fast_delay_s = float(delay_s)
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
