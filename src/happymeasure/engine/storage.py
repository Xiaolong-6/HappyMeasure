"""Keep file paths local to the engine. Only CSV contents cross the pipe."""

from __future__ import annotations

import csv
from datetime import datetime
import json
import math
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from keith_ivt.data.backup import safe_filename
from keith_ivt.data.exporters import save_combined_csv, save_csv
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
    save_csv(result, temp)
    temp.replace(dest)


def list_backups(folder: Path) -> list[str]:
    return sorted(
        (p.name for p in folder.glob("*.csv") if p.is_file() and not p.is_symlink()), reverse=True
    )


def restore(folder: Path, name: str) -> list[SweepResult]:
    if name not in list_backups(folder):
        raise ValueError("Select an existing automatic backup.")
    return read_csv(folder / name)


def export_csv(results: list[SweepResult]) -> str:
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
    # The legacy importer substitutes zeros for malformed fields. Reject such
    # input before loading, including incomplete rows in wide/multi-trace files.
    columns = 0
    counts: list[int] = []
    section = "data"
    indices: range | tuple[int, ...] = ()
    with path.open(newline="", encoding="utf-8-sig") as stream:
        for i, row in enumerate(csv.reader(stream, strict=True), 1):
            if not row:
                continue
            if row[0].startswith("#"):
                if row[0].strip() == "# section":
                    section = row[1]
                if row[0].strip() in {"# metadata", "# device_metadata"}:
                    metadata = json.loads(row[1])
                    if "point_count" in metadata:
                        counts.append(int(metadata["point_count"]))
                continue
            if section != "data":
                continue
            if not columns:
                columns = len(row)
                if row[0] == "trace_index":
                    indices = (0, 5, 6, 7, 8)
                elif row[0] == "Elapsed_s" and columns >= 3:
                    indices = range(columns)
                elif columns == 2:
                    indices = (0, 1)
                else:
                    raise ValueError("Expected a HappyMeasure CSV header.")
                continue
            if len(row) != columns or not all(math.isfinite(float(row[k])) for k in indices):
                raise ValueError(f"Missing or non-finite value in CSV row {i}.")
    results = load_csv(path)
    if not results or any(not r.points for r in results):
        raise ValueError("No measurements found in CSV.")
    if counts and counts != [len(result.points) for result in results]:
        raise ValueError("CSV row counts differ from the recorded measurement.")
    return results
