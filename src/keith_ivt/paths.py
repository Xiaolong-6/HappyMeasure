"""Current desktop backup location and legacy Python file paths."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path

from keith_ivt.data.backup import default_backup_dir
from keith_ivt.data.presets import PRESETS_PATH
from keith_ivt.data.settings import DEFAULT_SETTINGS_PATH
from keith_ivt.logging_config import DEFAULT_LOG_DIR


def desktop_backup_dir() -> Path:
    local = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share")
    return Path(os.environ.get("HAPPYMEASURE_DATA_DIR") or local / "HappyMeasure") / "backups"


@dataclass(frozen=True)
class AppPaths:
    """Preserve historical settings, presets and backup locations for Python clients."""

    root: Path
    logs: Path
    exports: Path
    autosaves: Path
    presets: Path
    settings: Path

    @classmethod
    def from_root(cls, root: str | os.PathLike[str] | None = None) -> "AppPaths":
        project_root = Path(root) if root is not None else Path.cwd()
        return cls(
            root=project_root,
            logs=project_root / DEFAULT_LOG_DIR,
            exports=project_root / "exports",
            autosaves=default_backup_dir(project_root),
            presets=project_root / PRESETS_PATH.parent,
            settings=project_root / DEFAULT_SETTINGS_PATH.parent,
        )

    def ensure(self) -> None:
        for path in (self.logs, self.exports, self.autosaves, self.presets, self.settings):
            path.mkdir(parents=True, exist_ok=True)
