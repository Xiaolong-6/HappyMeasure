"""Keep file paths local to the engine. Only CSV contents cross the pipe."""

from __future__ import annotations

from contextlib import suppress
from datetime import datetime
import os
from pathlib import Path
from struct import pack
from tempfile import TemporaryDirectory
from uuid import uuid4

from keith_ivt.data.backup import safe_filename
from keith_ivt.data.exporters import csv_text, record_identity, save_csv
from keith_ivt.data.importers import load_csv
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepPoints, SweepResult


def new_points() -> PackedPoints:
    return PackedPoints()


def point_bytes(points: SweepPoints, start: int, stop: int) -> bytes:
    """Copy only the requested numeric samples for the desktop wire format."""
    if isinstance(points, PackedPoints):
        return points.page(start, stop)
    if not 0 <= start <= stop <= len(points):
        raise ValueError("Invalid sample bounds.")
    return b"".join(
        pack("<ddd", p.source_value, p.measured_value, p.elapsed_s) for p in points[start:stop]
    )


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
    return record_identity(result)


def duplicate_indices(existing: list[SweepResult], incoming: list[SweepResult]) -> set[int]:
    """Only records of equal length can match. Avoid scanning unrelated large traces."""
    lengths = {len(r.points) for r in incoming}
    lengths.intersection_update(len(r.points) for r in existing)
    known = {(len(r.points), trace_identity(r)) for r in existing if len(r.points) in lengths}
    return {
        index
        for index, result in enumerate(incoming)
        if len(result.points) in lengths and (len(result.points), trace_identity(result)) in known
    }


def export_csv(results: list[SweepResult]) -> str:
    return csv_text(results)


def import_csv(text: str) -> list[SweepResult]:
    with TemporaryDirectory() as folder:
        path = Path(folder) / "Imported.csv"
        with path.open("w", encoding="utf-8", newline="") as stream:
            for start in range(0, len(text), 1024 * 1024):
                stream.write(text[start : start + 1024 * 1024])
        return read_csv(path)


def read_csv(path: Path) -> list[SweepResult]:
    # Validate labels, counts and numeric fields once in the shared reader.
    results = load_csv(path, compact=True)
    if not any(r.points for r in results):
        raise ValueError("No measurements found in CSV.")
    return results
