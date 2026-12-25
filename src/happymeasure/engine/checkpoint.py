"""Append-only recovery of Time readings, independent of the meter and UI.

Each batch contains a bounded metadata delta followed by packed binary64 triples.
Host timestamps accompany each batch. The first includes the original plan. A running CRC
covers frame boundaries, order and content. Never resynchronize past a bad tail.
The ordinary full CSV replaces the need for the journal once it is safely saved.
"""

from __future__ import annotations

from collections import deque
from dataclasses import asdict, dataclass
from datetime import datetime
import json
import math
import os
from pathlib import Path
from struct import Struct
import sys
import threading
import time
from typing import Any, BinaryIO, Iterator
from uuid import uuid4
from zlib import crc32

from keith_ivt.core.sweep_runner import ReadingProgress, skip_warnings
from keith_ivt.data.exporters import execution_fingerprint, settings_fingerprint
from keith_ivt.data.importers import restore_result
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepKind, SweepMode, SweepPoint, SweepResult

SUFFIX = ".hmrecover"
PERIOD_S = 1.0
LAG_S = 5.0
BATCH = 2048
_HEADER = Struct("<4sII")  # version, metadata bytes, count
_ROW = Struct("<ddd")  # source, measured, elapsed seconds, as in PackedPoints.page
_CHECK = Struct("<I")
_MAX_META = 8 * 1024 * 1024
_INTERRUPTED = "Interrupted Time recording. Verify output at the instrument."
_PARTIAL = "Only complete recovery batches are available. Later readings may be missing."


def _lock(stream: BinaryIO) -> None:
    """Hold until close. Never wait for another desktop instance or use stale PIDs."""
    if sys.platform == "win32":
        import msvcrt

        msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl

        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)


def interrupted(folder: Path) -> Iterator[str]:
    """Discovery is read-only and does not parse potentially large records."""
    try:
        for path in folder.glob(f"*_Interrupted_*{SUFFIX}"):
            try:
                if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
                    continue
                with path.open("rb") as stream:
                    _lock(stream)
            except OSError:
                continue
            yield path.name
    except OSError:
        return


def _sync(stream: BinaryIO) -> None:
    stream.flush()
    os.fsync(stream.fileno())


@dataclass
class _Cursor:
    offset: int = 0
    pauses: int = 0
    ranges: int = 0
    checksum: int = 0

    def append(
        self,
        stream: BinaryIO,
        result: SweepResult,
        total: int | None,
        progress: ReadingProgress | None = None,
    ) -> None:
        points = result.points
        assert isinstance(points, PackedPoints)
        end = progress.accepted if progress else min(len(points), self.offset + BATCH)
        if not 0 < end <= len(points) or not 0 <= end - self.offset <= BATCH:
            raise ValueError("Invalid recovery batch bounds.")
        last = points[end - 1].elapsed_s

        # The worker publishes events before their next accepted sample. Exclude
        # any changes that happened beyond this batch's last published reading.
        pauses, ranges = self.pauses, self.ranges
        while pauses < len(result.pause_events) and result.pause_events[pauses]["end_s"] <= last:
            pauses += 1
        while (
            ranges < len(result.range_events) and result.range_events[ranges]["after_points"] < end
        ):
            ranges += 1
        if max(pauses - self.pauses, ranges - self.ranges) > 4 * BATCH:
            raise ValueError("Too many events in a recovery batch.")
        delta: dict[str, Any] = {
            "timestamps": [points[i].timestamp for i in range(self.offset, end)],
            "pause_events": result.pause_events[self.pauses : pauses],
            "range_events": result.range_events[self.ranges : ranges],
        }
        if progress is not None:
            delta["skipped"] = (progress.overflow, progress.invalid)
        if not self.offset:
            # Never fingerprint or copy the growing trace on the acquisition path.
            record = asdict(result.config)
            record.update(
                planned_total=total,
                elapsed_basis=result.elapsed_basis,
                start_time=points[0].timestamp,
                config_fingerprint=execution_fingerprint(result.config),
                settings_fingerprint=settings_fingerprint(record),
            )
            delta["record"] = record
        meta = json.dumps(delta, allow_nan=False, ensure_ascii=False).encode("utf-8")
        if len(meta) > _MAX_META:
            raise ValueError("Recovery metadata is too large.")
        header = _HEADER.pack(b"HMT1", len(meta), end - self.offset)
        frame = header + meta + points.page(self.offset, end)
        checksum = crc32(frame, self.checksum)
        stream.write(frame + _CHECK.pack(checksum))
        _sync(stream)
        self.offset, self.pauses, self.ranges, self.checksum = end, pauses, ranges, checksum


class Checkpoint:
    """One reader of the existing append-only buffer, with no pending sample queue."""

    def __init__(self) -> None:
        self._stop = threading.Event()
        self._closed = threading.Event()
        self._thread: threading.Thread | None = None
        self._path: Path | None = None
        self._discard = False
        self._progress: tuple[int, float | None] = (0, None)
        self._caught_up = time.monotonic()
        self._latest = ReadingProgress()
        self._boundaries: deque[ReadingProgress] = deque()
        self._synced_skips = 0
        self.error = ""

    def observe(self, progress: ReadingProgress) -> None:
        # A writer behind by many pages needs the totals at each page boundary,
        # never a copy of every reading, timestamp or skipped slot.
        if self.error:
            return
        if not progress.consecutive_skipped and progress.accepted % BATCH == 0:
            self._boundaries.append(progress)
        self._latest = progress

    def start(self, folder: Path, result: SweepResult, total: int | None) -> None:
        try:
            self._thread = threading.Thread(
                target=self._write, args=(folder, result, total), name="Time recovery", daemon=True
            )
            self._thread.start()
        except RuntimeError:
            self.error = "Could not start Time recovery. Save the trace when the run ends."

    def status(self, count: int) -> dict[str, Any]:
        saved, stamp = self._progress
        now = time.monotonic()
        latest = self._latest
        pending = saved < count or (
            count > 0 and self._synced_skips < latest.overflow + latest.invalid
        )
        return {
            "saved": min(saved, count),
            "ageS": None if stamp is None else max(0.0, now - stamp),
            "lagging": not self.error and pending and now - self._caught_up >= LAG_S,
            "error": self.error,
        }

    def _write(self, folder: Path, result: SweepResult, total: int | None) -> None:
        try:
            while not self._stop.wait(PERIOD_S):
                if self._latest.accepted:
                    break
                self._caught_up = time.monotonic()
            else:
                return
            folder.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
            path = folder / f"{stamp}_Interrupted_{uuid4().hex}{SUFFIX}"
            with path.open("xb") as stream:
                self._path = path
                _lock(stream)
                try:
                    self._drain(stream, result, total)
                except Exception:
                    # Do not let another instance classify a live run as interrupted.
                    self.error = (
                        "Time recovery write failed. Check free space and save the trace manually."
                    )
                    self._stop.wait()
        except Exception:
            self.error = (
                "Time recovery file unavailable. Check storage and save the trace manually."
            )
        finally:
            self._closed.set()
            if self._discard:
                self._remove()

    def _drain(self, stream: BinaryIO, result: SweepResult, total: int | None) -> None:
        cursor = _Cursor()
        while not self._stop.is_set():
            latest = self._latest
            boundary = (cursor.offset // BATCH + 1) * BATCH
            page = latest
            if latest.accepted >= boundary:
                # If the last full page is also the end of the trace so far,
                # include any overflow streak that followed its last point.
                full_page = self._boundaries.popleft()
                if latest.accepted > boundary:
                    page = full_page
            skipped = page.overflow + page.invalid
            if cursor.offset < page.accepted or skipped > self._synced_skips:
                cursor.append(stream, result, total, page)
                self._progress = (cursor.offset, time.monotonic())
                self._synced_skips = skipped
            # During continuous overflow, sync at most one metadata-only frame
            # per period. No extra reads and no fabricated recovery points.
            if cursor.offset >= self._latest.accepted:
                self._caught_up = time.monotonic()
                self._stop.wait(PERIOD_S)

    def finish(self, saved: bool) -> None:
        # Called after output cleanup and the normal CSV attempt. A stalled fsync
        # must not hold up the run. The writer also cleans up on a delayed exit.
        if saved:
            self.discard()
        self._stop.set()
        if self._thread is not None and self._thread.ident is not None:
            self._thread.join(timeout=0.05)

    def discard(self) -> None:
        self._discard = True
        if self._closed.is_set():
            self._remove()

    def _remove(self) -> None:
        path = self._path
        if path is not None:
            try:
                path.unlink(missing_ok=True)
                self._path = None
            except OSError:
                self.error = "A recovery file could not be removed. Check for an extra copy."


def _frame(stream: BinaryIO, header: bytes, previous: int) -> tuple[dict[str, Any], bytes, int]:
    if len(header) != _HEADER.size:
        raise ValueError("Incomplete header.")
    magic, size, count = _HEADER.unpack(header)
    if magic != b"HMT1" or not 1 <= size <= _MAX_META or count > BATCH:
        raise ValueError("Invalid recovery batch.")
    data = stream.read(size + count * _ROW.size)
    check = crc32(data, crc32(header, previous))
    if len(data) != size + count * _ROW.size or stream.read(_CHECK.size) != _CHECK.pack(check):
        raise ValueError("Damaged recovery batch.")
    meta = json.loads(data[:size])
    if not isinstance(meta, dict):
        raise ValueError("Invalid recovery metadata.")
    json.dumps(meta, allow_nan=False)
    return meta, data[size:], check


def _skip_totals(delta: dict[str, Any], previous: tuple[int, int] | None) -> tuple[int, int] | None:
    if "skipped" not in delta and previous is None:
        return None  # Older files contain no evidence of skipped readings.
    values = delta.get("skipped")
    if (
        not isinstance(values, list)
        or len(values) != 2
        or any(type(v) is not int or not 0 <= v < 2**63 for v in values)
        or (previous and (values[0] < previous[0] or values[1] < previous[1]))
    ):
        raise ValueError("Invalid recovery skip totals.")
    return values[0], values[1]


def _record(delta: dict[str, Any]) -> dict[str, Any]:
    record = delta.get("record")
    if not isinstance(record, dict) or record.get("sweep_kind") != SweepKind.CONSTANT_TIME:
        raise ValueError("Expected a Time recording.")
    return record


def summary(path: Path) -> dict[str, Any]:
    with path.open("rb") as stream:
        _lock(stream)
        first, data, _ = _frame(stream, stream.read(_HEADER.size), 0)
        if not data:
            raise ValueError("Expected initial Time readings.")
    return {
        "device_name": _record(first).get("device_name"),
        "state": "error",
        "sweep_kind": "TIME",
    }


def restore(path: Path) -> SweepResult:
    """Read only the contiguous checked prefix. Never write or reconnect on restore."""
    points = PackedPoints()
    previous = 0
    last = 0.0
    warnings: list[str] = []
    skipped: tuple[int, int] | None = None
    record: dict[str, Any] = {}
    ranges: list[dict] = []
    pauses: list[dict] = []
    with path.open("rb") as stream:
        _lock(stream)
        while header := stream.read(_HEADER.size):
            try:
                delta, data, previous = _frame(stream, header, previous)
                if not points:
                    record = _record(delta)
                rows = list(_ROW.iter_unpack(data))
                stamps = delta.get("timestamps")
                if (
                    not isinstance(stamps, list)
                    or len(stamps) != len(rows)
                    or not all(isinstance(s, str) for s in stamps)
                ):
                    raise ValueError("Invalid host timestamps.")
                for source, measured, elapsed in rows:
                    if not all(map(math.isfinite, (source, measured, elapsed))) or elapsed < last:
                        raise ValueError("Invalid reading.")
                    last = elapsed
                if not isinstance(delta.get("range_events"), list) or not isinstance(
                    delta.get("pause_events"), list
                ):
                    raise ValueError("Invalid recovery events.")
                totals = _skip_totals(delta, skipped)
                if points and (totals is None) != (skipped is None):
                    raise ValueError("Inconsistent recovery skip tracking.")
                if not rows and (
                    not points
                    or skipped is None
                    or totals == skipped
                    or delta["range_events"]
                    or delta["pause_events"]
                    or set(delta) != {"timestamps", "range_events", "pause_events", "skipped"}
                ):
                    raise ValueError("Expected an advancing skipped reading count.")
                skipped = totals
            except (ValueError, RecursionError, OverflowError):
                warnings.append("Recovery stopped at a damaged or incomplete batch.")
                break
            for (source, measured, elapsed), stamp in zip(rows, stamps):
                points.append(SweepPoint(source, measured, elapsed, stamp))
            ranges.extend(delta["range_events"])
            pauses.extend(delta["pause_events"])
    if not points:
        raise ValueError("No complete batches in the interrupted Time recording.")
    summary_warnings = (
        ["Skip counts are unavailable for this older Time recovery file."]
        if skipped is None
        else skip_warnings(*skipped)
    )
    record.update(
        state="error",
        error=_INTERRUPTED,
        acquisition_warnings=[_PARTIAL, *summary_warnings, *warnings],
        range_events=ranges,
        pause_events=pauses,
    )
    return restore_result(record, SweepMode(record.get("mode")), points, path.stem)
