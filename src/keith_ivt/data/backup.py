from __future__ import annotations

from contextlib import suppress
import os
import re
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from keith_ivt.data.exporters import save_csv
from keith_ivt.models import SweepResult


def safe_filename(text: str, fallback: str = "Device") -> str:
    clean = re.sub(r"[^A-Za-z0-9_.-]+", "_", text.strip()).strip("._")
    return clean or fallback


def default_backup_dir(project_root: Path | None = None) -> Path:
    base = project_root or Path.cwd()
    return base / "backups" / "auto"


def autosave_result(result: SweepResult, backup_dir: str | Path | None = None) -> Path:
    directory = Path(backup_dir) if backup_dir is not None else default_backup_dir()
    directory.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    device = safe_filename(result.config.device_name)[:64]
    destination = (
        directory / f"{stamp}_{uuid4().hex}_{device}_{result.config.mode.value}_backup.csv"
    )
    temporary = destination.with_suffix(".tmp")
    try:
        save_csv(result, temporary)
        with temporary.open("rb+") as stream:
            os.fsync(stream.fileno())
        temporary.replace(destination)
        return destination
    finally:
        with suppress(OSError):
            temporary.unlink(missing_ok=True)
