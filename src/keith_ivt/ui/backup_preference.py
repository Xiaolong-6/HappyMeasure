from __future__ import annotations

from dataclasses import replace
from pathlib import Path

from keith_ivt.data.backup import autosave_result
from keith_ivt.models import SweepConfig, SweepResult
from keith_ivt.ui.mixin_typing import UiMixinTyping


def pending_backups(app: UiMixinTyping) -> dict[int, SweepResult]:
    """Keep failed writes recoverable even after another sweep or trace deletion."""
    if not hasattr(app, "_pending_backups"):
        setattr(app, "_pending_backups", {})
    return app._pending_backups


def mark_exported(app: UiMixinTyping, *results: SweepResult) -> None:
    for result in results:
        pending_backups(app).pop(id(result), None)


class AutoBackupPreferenceMixin(UiMixinTyping):
    """Apply the persisted auto-backup preference to completed sweeps.

    This mixin sits between ``ShutdownSafetyMixin`` and ``SweepControllerMixin``
    in the cooperative MRO. Manual ``backup_now()`` remains available regardless
    of the automatic-backup preference.
    """

    _last_result: SweepResult | None
    _last_backup_path: Path | None
    _live_config: SweepConfig | None

    def _handle_complete(self, result: SweepResult) -> None:
        was_stopping = self._run_state == "stopping" or self._stop_requested
        state = "stopped" if was_stopping or result.state == "stopped" else "completed"
        result = replace(result, state=state)
        self._set_run_state(state)
        self._last_result = result
        self._retain_last_reading(result.config, result.points)
        trace = self._datasets.add_result(result, result.config.device_name)
        self._selected_trace_id = trace.trace_id
        self._live_points.clear()
        self._x_data.clear()
        self._y_data.clear()
        self._live_config = None
        self._refresh_trace_list()
        self._redraw_all_plots()

        self._last_backup_path = None
        if bool(getattr(self.settings, "auto_save_backup", True)):
            try:
                self._last_backup_path = autosave_result(result)
                self.backup_text.set(f"Backup: {self._last_backup_path.name}")
                self._mark_last_save("auto-backup")
                self.log_event(f"Sweep {state}. Auto-backup saved: {self._last_backup_path}")
            except Exception as exc:
                pending_backups(self)[id(result)] = result
                self.backup_text.set("Backup failed. Save CSV or close to retry.")
                self.log_event(f"Sweep {state}, backup failed: {exc}")
        else:
            if getattr(self, "_close_after_sweep", False) and result.points:
                pending_backups(self)[id(result)] = result
            self.backup_text.set("Backup: auto-save off")
            self.log_event(f"Sweep {state}. Automatic backup is disabled in Default Settings.")

        self._refresh_live_measurement_status()
        self._close_auto_front_panel_popup()


__all__ = ["AutoBackupPreferenceMixin"]
