"""Append-only numeric rows for the desktop engine, in acquisition order."""

from __future__ import annotations

from array import array
from collections.abc import Iterator, Sequence
from datetime import datetime, timedelta
from struct import Struct
from typing import TYPE_CHECKING, overload

if TYPE_CHECKING:
    from keith_ivt.models import SweepPoint


_ROW = Struct("<ddd")  # source, measured, elapsed seconds
_MILLISECOND = timedelta(milliseconds=1)


class PackedPoints(Sequence["SweepPoint"]):
    """Retain full precision without retaining a Python object graph per reading.

    One acquisition worker appends. Readers request a bounded copy of an
    already published prefix. No memoryview may pin the growing bytearray.
    CSV imports only have a starting timestamp. Live readings additionally
    retain each host timestamp, including nonstandard timestamp strings.
    """

    def __init__(self) -> None:
        self._data = bytearray()
        self._milliseconds = array("q")
        self._timestamps: dict[int, str] = {}
        self._fingerprint: tuple[int, str] | None = None

    def __len__(self) -> int:
        return len(self._data) // _ROW.size

    def append_values(self, source: float, measured: float, elapsed: float) -> None:
        self._data.extend(_ROW.pack(source, measured, elapsed))

    def append(self, point: SweepPoint) -> None:
        # Publish length only after storing the timestamp. A naive datetime
        # delta preserves local host time across clock changes and DST folds.
        if point.timestamp:
            index = len(self)
            stamp = point.timestamp
            try:
                dt = datetime.fromisoformat(stamp)
            except ValueError:
                dt = None
            if (
                dt is not None
                and dt.isoformat(timespec="milliseconds") == stamp
                and dt.tzinfo is None
            ):
                while len(self._milliseconds) < index:
                    self._milliseconds.append(0)
                self._milliseconds.append((dt - datetime.min) // _MILLISECOND + 1)
            else:
                self._timestamps[index] = stamp
        self.append_values(point.source_value, point.measured_value, point.elapsed_s)

    def set_start(self, stamp: str) -> None:
        """Attach the sole local timestamp available from a CSV header."""
        self._timestamps[0] = stamp

    @overload
    def __getitem__(self, index: int) -> SweepPoint: ...

    @overload
    def __getitem__(self, index: slice) -> list[SweepPoint]: ...

    def __getitem__(self, index: int | slice) -> SweepPoint | list[SweepPoint]:
        from keith_ivt.models import SweepPoint

        count = len(self)
        if isinstance(index, slice):
            return [self[i] for i in range(*index.indices(count))]
        if index < 0:
            index += count
        if not 0 <= index < count:
            raise IndexError(index)
        stamp = self._timestamps.get(index, "")
        if index < len(self._milliseconds) and (value := self._milliseconds[index]):
            stamp = (datetime.min + (value - 1) * _MILLISECOND).isoformat(timespec="milliseconds")
        x, y, elapsed = _ROW.unpack_from(self._data, index * _ROW.size)
        return SweepPoint(x, y, elapsed, stamp)

    def page(self, start: int, stop: int) -> bytes:
        if not 0 <= start <= stop <= len(self):
            raise ValueError("Invalid sample bounds.")
        return bytes(self._data[start * _ROW.size : stop * _ROW.size])

    def rows(self) -> Iterator[tuple[float, float, float]]:
        count = len(self)
        for start in range(0, count, 4096):
            yield from _ROW.iter_unpack(self.page(start, min(start + 4096, count)))

    def cached_fingerprint(self) -> str | None:
        # Only ordered numeric values are fingerprinted. Appending a reading
        # changes length, so a preceding calculation cannot become stale.
        if self._fingerprint and self._fingerprint[0] == len(self):
            return self._fingerprint[1]
        return None

    def remember_fingerprint(self, count: int, fingerprint: str) -> None:
        self._fingerprint = (count, fingerprint)
