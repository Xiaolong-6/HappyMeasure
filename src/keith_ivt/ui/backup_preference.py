from __future__ import annotations

from pathlib import Path

from keith_ivt.data.backup import autosave_result
from keith_ivt.models import SweepResult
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
    """Keep automatic backup policy separate from run and window lifecycles."""

    _last_backup_path: Path | None

    def _backup_completed_sweep(self, result: SweepResult) -> None:
        state = result.state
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
            if result.points:
                pending_backups(self)[id(result)] = result
            self.backup_text.set("Backup: auto-save off")
            self.log_event(f"Sweep {state}. Automatic backup is disabled in Default Settings.")


__all__ = ["AutoBackupPreferenceMixin"]
