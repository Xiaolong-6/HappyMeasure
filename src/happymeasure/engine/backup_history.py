"""Read-only, idle-only projections of recovery files for the Restore dialog."""

from __future__ import annotations

import csv
from datetime import datetime
import json
from pathlib import Path
from typing import Any

from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepKind, SweepResult

from . import checkpoint, storage

_HEADER_BYTES = 64 * 1024
_BUCKETS = 100


def _header(path: Path) -> dict[str, Any]:
    """List only single-v2 hints. The shared CSV reader always decides validity."""
    with path.open("rb") as stream:
        lines = [stream.readline(_HEADER_BYTES + 1) for _ in range(3)]
    if not lines[2].endswith(b"\n"):
        return {}
    rows = csv.reader((line.decode("utf-8-sig") for line in lines), strict=True)
    next(rows)
    if next(rows) != ["# schema", "single-v2"]:
        return {}
    tag, value = next(rows)
    data = json.loads(value)
    return data if tag == "# metadata" and isinstance(data, dict) else {}


def _summary(path: Path) -> dict[str, Any]:
    info = path.stat()
    interrupted = path.suffix == checkpoint.SUFFIX
    if interrupted:
        meta = checkpoint.summary(path)
    else:
        try:
            meta = _header(path)
        except (csv.Error, StopIteration, ValueError, RecursionError):
            meta = {}
    kind, count = meta.get("sweep_kind"), meta.get("point_count")
    state, device = meta.get("state"), meta.get("device_name")
    try:
        date = datetime.fromisoformat(str(meta.get("exported_at"))).isoformat(timespec="seconds")
    except ValueError:
        date = datetime.fromtimestamp(info.st_mtime).isoformat(timespec="seconds")
    return {
        "name": path.name,
        **({"interrupted": True} if interrupted else {}),
        "saved": date,
        "size": info.st_size,
        "device": device[:160] if isinstance(device, str) else "",
        "program": kind if kind in tuple(SweepKind) else None,
        "state": state if state in ("completed", "stopped", "error") else "unknown",
        "count": count if type(count) is int and 0 <= count < 2**53 else None,
    }


def summaries(folder: Path, names: object) -> list[dict[str, Any]]:
    """One bounded page. An unreadable file must not hide the rest."""
    items = []
    for path in storage.backup_paths(folder, names):
        try:
            items.append(_summary(path))
        except (OSError, OverflowError, ValueError):
            items.append(
                {
                    "name": path.name,
                    "unavailable": True,
                    "saved": "",
                    "size": 0,
                    "device": "",
                    "program": None,
                    "state": "unknown",
                    "count": None,
                }
            )
    return items


def _curve(result: SweepResult, time: bool) -> list[list[float]]:
    # Keep both axis extrema in acquisition order, including reverse sweeps.
    # This projection never becomes a source of restored measurements.
    points = result.points
    values = (
        points.rows()
        if isinstance(points, PackedPoints)
        else ((p.source_value, p.measured_value, p.elapsed_s) for p in points)
    )
    width = max(1, (len(points) + _BUCKETS - 1) // _BUCKETS)
    samples: list[list[float]] = []
    bucket: list[list[float]] = []
    for i, (source, measured, elapsed) in enumerate(values, 1):
        bucket.append([elapsed if time else source, measured])
        if i % width == 0 or i == len(points):
            keep = {0, len(bucket) - 1}
            if len(bucket) > 2:
                for axis in (0, 1):
                    indices = range(len(bucket))
                    keep.add(min(indices, key=lambda j: bucket[j][axis]))
                    keep.add(max(indices, key=lambda j: bucket[j][axis]))
            samples.extend(bucket[j] for j in sorted(keep))
            bucket.clear()
    return samples


def preview(folder: Path, name: str) -> dict[str, Any]:
    """Validate a single file with the real reader, without registering any trace."""
    results = storage.restore(folder, name)
    result = next(r for r in results if r.points)
    config = result.config
    kind = (
        config.sweep_kind
        if result.known_settings is None or "sweep_kind" in result.known_settings
        else None
    )
    return {
        "device": config.device_name[:160],
        "program": kind,
        "mode": config.mode,
        "state": result.state,
        "count": len(result.points),
        "traces": len(results),
        "curve": _curve(result, kind == SweepKind.CONSTANT_TIME),
    }
