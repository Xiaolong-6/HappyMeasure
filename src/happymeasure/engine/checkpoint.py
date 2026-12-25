"""Append-only recovery of Time readings, independent of the meter and UI.

Each batch contains a bounded metadata delta followed by packed binary64 triples.
Host timestamps accompany each batch. The first includes the original plan. A running CRC
covers frame boundaries, order and content. Never resynchronize past a bad tail.
The ordinary full CSV replaces the need for the journal once it is safely saved.
"""

from __future__ import annotations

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

    def append(self, stream: BinaryIO, result: SweepResult, total: int | None) -> None:
        points = result.points
        assert isinstance(points, PackedPoints)
        end = min(len(points), self.offset + BATCH)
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
        self.error = ""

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
        return {
            "saved": min(saved, count),
            "ageS": None if stamp is None else max(0.0, now - stamp),
            "lagging": not self.error and saved < count and now - self._caught_up >= LAG_S,
            "error": self.error,
        }

    def _write(self, folder: Path, result: SweepResult, total: int | None) -> None:
        try:
            while not self._stop.wait(PERIOD_S):
                if result.points:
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
            if cursor.offset < len(result.points):
                cursor.append(stream, result, total)
                self._progress = (cursor.offset, time.monotonic())
            else:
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
    if magic != b"HMT1" or not 1 <= size <= _MAX_META or not 1 <= count <= BATCH:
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


def _record(delta: dict[str, Any]) -> dict[str, Any]:
    record = delta.get("record")
    if not isinstance(record, dict) or record.get("sweep_kind") != SweepKind.CONSTANT_TIME:
        raise ValueError("Expected a Time recording.")
    return record


def summary(path: Path) -> dict[str, Any]:
    with path.open("rb") as stream:
        _lock(stream)
        first, _, _ = _frame(stream, stream.read(_HEADER.size), 0)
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
    warnings = [_PARTIAL]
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
            except (ValueError, RecursionError, OverflowError):
                warnings.append("Recovery stopped at a damaged or incomplete batch.")
                break
            for (source, measured, elapsed), stamp in zip(rows, stamps):
                points.append(SweepPoint(source, measured, elapsed, stamp))
            ranges.extend(delta["range_events"])
            pauses.extend(delta["pause_events"])
    if not points:
        raise ValueError("No complete batches in the interrupted Time recording.")
    record.update(
        state="error",
        error=_INTERRUPTED,
        acquisition_warnings=warnings,
        range_events=ranges,
        pause_events=pauses,
    )
    return restore_result(record, SweepMode(record.get("mode")), points, path.stem)
