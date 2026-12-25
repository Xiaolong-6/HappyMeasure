"""Portable idle workspaces. Stream checked binary64 pages without touching CSVs."""

from __future__ import annotations

import base64
from dataclasses import asdict, replace
import hashlib
import json
import math
from pathlib import Path
from struct import Struct
from typing import Any, Protocol

from keith_ivt.data.exporters import result_metadata, settings_fingerprint
from keith_ivt.data.importers import restore_result
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepMode, SweepPoint, SweepResult

from . import storage

FORMAT = "HappyMeasure workspace 1"
MAX_BYTES = 512 * 1024**2
MAX_TRACES = 128
MAX_ROWS = 5_000_000
_PAGE = 8192
_ROW = Struct("<ddd")
_LAYOUT_LIMIT = 2 * 1024**2
_META_LIMIT = 16 * 1024**2
_PAGE_LIMIT = 1024**2
_STAMP_LIMIT = 128


class _Writer(Protocol):
    def write(self, text: str, /) -> int: ...


def _counts(layout: Any) -> list[int]:
    tracks = layout.get("traces") if isinstance(layout, dict) else None
    if not isinstance(tracks, list) or not 1 <= len(tracks) <= MAX_TRACES:
        raise ValueError(f"Choose between 1 and {MAX_TRACES} traces.")
    counts: list[int] = []
    for track in tracks:
        n = track.get("count") if isinstance(track, dict) else None
        if type(n) is not int or n < 0:
            raise ValueError("Invalid workspace trace counts.")
        counts.append(n)
    if sum(counts) > MAX_ROWS:
        raise ValueError(f"Workspaces support up to {MAX_ROWS:,} readings.")
    return counts


def _metadata(result: SweepResult) -> dict[str, Any]:
    meta = result_metadata(result)
    meta["start_time"] = result.start_time
    # CSV summarizes effective acquisition settings. A workspace also retains
    # the exact inactive controls. Never fill gaps in a legacy imported record.
    if result.known_settings is None:
        meta.update(asdict(result.config))
        meta["settings_fingerprint"] = settings_fingerprint(meta)
    return meta


def write(results: list[SweepResult], layout: Any, stream: _Writer) -> None:
    if _counts(layout) != [len(result.points) for result in results]:
        raise ValueError("Workspace counts no longer match the session.")
    digest = hashlib.sha256()
    size = 0

    def line(data: dict[str, Any], limit: int) -> None:
        nonlocal size
        text = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
        raw = text.encode("utf-8")
        size += len(raw)
        if len(raw) > limit or size + 96 > MAX_BYTES:
            raise ValueError("Workspace or metadata too large. Export fewer traces.")
        digest.update(raw)
        stream.write(text)

    line({"format": FORMAT, "layout": layout}, _LAYOUT_LIMIT)
    # All trace metadata crosses the renderer boundary in the same reply.
    # Bound that payload independently of the paged samples.
    budget = _META_LIMIT
    for result in results:
        before = size
        line(_metadata(result), budget)
        budget -= size - before
        points = result.points
        for start in range(0, len(points), _PAGE):
            end = min(start + _PAGE, len(points))
            binary = storage.point_bytes(points, start, end)
            stamps = []
            for i in range(start, end):
                p = points[i]
                if len(p.timestamp) > _STAMP_LIMIT or not all(
                    map(math.isfinite, (p.source_value, p.measured_value, p.elapsed_s))
                ):
                    raise ValueError("Invalid reading or timestamp in workspace.")
                stamps.append(p.timestamp)
            line(
                {
                    "samples": base64.b64encode(binary).decode("ascii"),
                    "timestamps": stamps,
                },
                _PAGE_LIMIT,
            )
    stream.write(json.dumps({"sha256": digest.hexdigest()}) + "\n")


def _add_page(points: PackedPoints, page: dict[str, Any], rows: int) -> None:
    raw, stamps = page.get("samples"), page.get("timestamps")
    if (
        not isinstance(raw, str)
        or not isinstance(stamps, list)
        or len(stamps) != rows
        or not all(isinstance(s, str) and len(s) <= _STAMP_LIMIT for s in stamps)
    ):
        raise ValueError("Invalid workspace sample page.")
    values = base64.b64decode(raw, validate=True)
    if len(values) != _ROW.size * rows:
        raise ValueError("Incorrect workspace sample count.")
    for (x, y, elapsed), stamp in zip(_ROW.iter_unpack(values), stamps):
        if not all(map(math.isfinite, (x, y, elapsed))):
            raise ValueError("Non-finite reading in workspace.")
        points.append(SweepPoint(x, y, elapsed, stamp))


def read(path: Path, expected: object) -> list[SweepResult]:
    """Only return the complete checked group. The layout never controls hardware."""
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("Workspace exceeds 512 MiB.")
    digest = hashlib.sha256()
    results: list[SweepResult] = []
    with path.open("rb") as stream:

        def line(limit: int) -> dict[str, Any]:
            raw = stream.readline(limit + 1)
            if len(raw) > limit or not raw.endswith(b"\n"):
                raise ValueError("Truncated or oversized workspace record.")
            digest.update(raw)
            value = json.loads(raw.decode("utf-8"))
            if not isinstance(value, dict):
                raise ValueError("Invalid workspace record.")
            json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
            return value

        header = line(_LAYOUT_LIMIT)
        if header.get("format") != FORMAT or header.get("layout") != expected:
            raise ValueError("Workspace format or preview changed. Reopen the file.")
        budget = _META_LIMIT
        for count in _counts(expected):
            before = stream.tell()
            meta = line(budget)
            budget -= stream.tell() - before
            if meta.get("point_count") != count or not meta.get("data_fingerprint"):
                raise ValueError("Inconsistent workspace metadata.")
            points = PackedPoints()
            while len(points) < count:
                _add_page(points, line(_PAGE_LIMIT), min(_PAGE, count - len(points)))
            # The CSV reader fills in the first point from start_time. Here
            # every page already carries the original timestamp of each point.
            started = meta.pop("start_time", "")
            if not isinstance(started, str):
                raise ValueError("Invalid workspace start time.")
            result = restore_result(meta, SweepMode(meta.get("mode")), points, "Workspace")
            results.append(replace(result, start_time=started))
        expected_digest = digest.hexdigest()
        if line(96) != {"sha256": expected_digest} or stream.read(1):
            raise ValueError("Workspace changed or damaged. No records loaded.")
    return results
