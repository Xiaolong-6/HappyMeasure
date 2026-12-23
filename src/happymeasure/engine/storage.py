"""Keep file paths local to the engine. Only CSV contents cross the pipe."""

from __future__ import annotations

from contextlib import suppress
from datetime import datetime
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from keith_ivt.data.backup import safe_filename
from keith_ivt.data.exporters import result_metadata, save_combined_csv, save_csv
from keith_ivt.data.importers import load_csv
from keith_ivt.models import SweepResult


def backup_dir() -> Path:
    local = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share")
    return Path(os.environ.get("HAPPYMEASURE_DATA_DIR") or local / "HappyMeasure") / "backups"


def backup(result: SweepResult, folder: Path) -> None:
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    device = safe_filename(result.config.device_name)[:64]
    name = f"{stamp}_{device}_{result.config.mode.value}_{uuid4().hex[:8]}.csv"
    dest = folder / name
    temp = dest.with_suffix(".tmp")
    try:
        save_csv(result, temp)
        with temp.open("rb+") as f:
            os.fsync(f.fileno())
        temp.replace(dest)
    except OSError:
        with suppress(OSError):
            temp.unlink(missing_ok=True)
        raise


def list_backups(folder: Path) -> list[str]:
    return sorted(
        (p.name for p in folder.glob("*.csv") if p.is_file() and not p.is_symlink()), reverse=True
    )


def restore(folder: Path, name: str) -> list[SweepResult]:
    if name not in list_backups(folder):
        raise ValueError("Select an existing automatic backup.")
    return read_csv(folder / name)


def trace_identity(result: SweepResult) -> str:
    """Compare the actual contents, never an identity string supplied by the file."""
    return str(result_metadata(result)["trace_uid"])


def export_csv(results: list[SweepResult]) -> str:
    if not any(r.points for r in results):
        raise ValueError("No measurements to export.")
    with TemporaryDirectory() as folder:
        path = Path(folder) / "export.csv"
        if len(results) == 1:
            save_csv(results[0], path)
        else:
            save_combined_csv(results, path)
        return path.read_text(encoding="utf-8")


def import_csv(text: str) -> list[SweepResult]:
    with TemporaryDirectory() as folder:
        path = Path(folder) / "Imported.csv"
        path.write_bytes(text.encode("utf-8"))
        return read_csv(path)


def read_csv(path: Path) -> list[SweepResult]:
    # Validate labels, counts and numeric fields once in the shared reader.
    results = load_csv(path)
    if not any(r.points for r in results):
        raise ValueError("No measurements found in CSV.")
    return results
