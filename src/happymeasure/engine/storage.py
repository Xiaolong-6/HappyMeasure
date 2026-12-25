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
from keith_ivt.paths import desktop_backup_dir

from . import checkpoint

backup_dir = desktop_backup_dir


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
    names = [p.name for p in folder.glob("*.csv") if p.is_file() and not p.is_symlink()]
    names.extend(checkpoint.interrupted(folder))
    return sorted(names, reverse=True)


def backup_paths(folder: Path, names: object) -> list[Path]:
    """Only local recovery names, never a path supplied by the UI."""
    if (
        not isinstance(names, list)
        or not 1 <= len(names) <= 24
        or not all(isinstance(name, str) for name in names)
        or len(set(names)) != len(names)
    ):
        raise ValueError("Select between 1 and 24 distinct backups.")
    if not set(names).issubset(list_backups(folder)):
        raise ValueError("Select an existing automatic backup. Refresh the list.")
    return [folder / name for name in names]


def _read_backup(path: Path) -> list[SweepResult]:
    if path.suffix == checkpoint.SUFFIX:
        return [checkpoint.restore(path)]
    return read_csv(path)


def restore(folder: Path, name: str) -> list[SweepResult]:
    (path,) = backup_paths(folder, [name])
    return _read_backup(path)


def restore_many(folder: Path, names: object) -> list[SweepResult]:
    # Validate the entire selection before Session can register any rows.
    results = []
    for path in backup_paths(folder, names):
        try:
            results.extend(_read_backup(path))
        except (OSError, ValueError, OverflowError, RecursionError) as exc:
            raise ValueError(
                f"Cannot restore {path.name}. Check the backup and try again."
            ) from exc
    return results


def trace_identity(result: SweepResult) -> str:
    """Compare the actual contents, never an identity string supplied by the file."""
    return record_identity(result)


def duplicate_indices(
    existing: list[SweepResult], incoming: list[SweepResult], *, within_batch: bool = False
) -> set[int]:
    """Only records of equal length can match. Avoid scanning unrelated large traces."""
    lengths = {len(r.points) for r in incoming}
    if not within_batch:
        lengths.intersection_update(len(r.points) for r in existing)
    known = {(len(r.points), trace_identity(r)) for r in existing if len(r.points) in lengths}
    matches = set()
    for index, result in enumerate(incoming):
        if len(result.points) in lengths:
            key = (len(result.points), trace_identity(result))
            if key in known:
                matches.add(index)
            elif within_batch:
                known.add(key)
    return matches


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
