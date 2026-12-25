"""Read one explicitly mapped SMU table. No connection or reusable settings."""

from __future__ import annotations

import csv
from dataclasses import dataclass
import io
import math
from pathlib import Path
import re
from typing import Any, Iterator

from keith_ivt.data.importers import restore_result
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepMode, SweepResult

_FAMILIES = ("Other SMU", "Keithley 2450", "Keithley 2460", "Keithley 2600B", "Keysight B2900A")
_SCALE = {"": 1.0, "m": 1e-3, "µ": 1e-6, "n": 1e-9, "p": 1e-12, "f": 1e-15}
_UNITS = {q: [p + q for p in _SCALE if q == "A" or p not in {"p", "f"}] for q in "VAs"}
_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
_SOURCE = {"source", "source value", "sourcevalue", "sourcevalues"}
_READING = {"reading", "readings", "measure", "measurement"}
_QUICK = re.compile(r"(voltage|current|time)\s*\(([12])\)", re.I)


def _unit(text: str) -> str:
    return text.strip().replace("u", "µ").replace("μ", "µ")


def _column(label: str) -> dict[str, str]:
    """Recognize unambiguous aliases. Never guess a unit from the data magnitude."""
    clean = label.strip()
    if matched := _QUICK.fullmatch(clean):
        symbol = {"voltage": "V", "current": "A", "time": "s"}[matched[1].lower()]
        return {"quantity": symbol, "unit": "", "channel": matched[2]}
    match = re.search(r"(?:^|[\s_\[(])([a-zA-Zµμ]?[VAs])[])]?$", clean)
    unit = _unit(match[1]) if match else ""
    key = (clean[: match.start()] if match else clean).strip().lower()
    if key in _SOURCE:
        quantity = "source"
    elif key in _READING:
        quantity = "reading"
    elif key in ("voltage", "v", "volt"):
        quantity = "V"
    elif key in ("current", "a", "i", "curr"):
        quantity = "A"
    elif key in (
        "time",
        "elapsed",
        "elapsed time",
        "relative",
        "relative time",
        "timestamps",
        "timestamp",
    ):
        quantity = "s"
    else:
        quantity = unit[-1:]
    return {"quantity": quantity, "unit": unit, "channel": ""}


def _header(rows: Iterator[list[str]], line: object) -> list[str]:
    if type(line) is not int or not 1 <= line <= 100:
        raise ValueError("Choose a header row from 1 to 100.")
    for _ in range(line - 1):
        next(rows, None)
    labels = [v.strip() for v in next(rows, [])]
    if not 2 <= len(labels) <= 128 or any(len(v) > 160 or "\x00" in v for v in labels):
        raise ValueError("Choose a CSV header with 2 to 128 columns.")
    return labels


def preview(prefix: str, line: int) -> dict[str, Any]:
    if not isinstance(prefix, str) or len(prefix) > 65536:
        raise ValueError("Choose a smaller CSV preview.")
    rows = csv.reader(io.StringIO(prefix.removeprefix("\ufeff"), newline=""), strict=True)
    try:
        labels = _header(rows, line)
        first = next(rows, [])
        if len(first) != len(labels):
            raise ValueError("Check the header row. The next row must contain the first reading.")
        return {
            "header": labels,
            "first": [v[:64] for v in first],
            "columns": [_column(v) for v in labels],
            "families": _FAMILIES,
            "units": _UNITS,
        }
    except csv.Error as exc:
        raise ValueError("Malformed CSV preview. Check the header and quoting.") from exc


@dataclass(frozen=True)
class _Axis:
    index: int
    unit: str
    scale: float
    unit_index: int | None
    channel: str

    def value(self, row: list[str], n: int) -> float:
        if self.unit_index is not None and _unit(row[self.unit_index]) != self.unit:
            raise ValueError(f"CSV row {n}: inconsistent units for column {self.index+1}.")
        raw = row[self.index].strip()
        if not _NUMBER.fullmatch(raw):
            raise ValueError(f"CSV row {n}: check the reading in column {self.index+1}.")
        number = float(raw)
        value = number * self.scale
        # Reject SMU overflow markers before scaling even if a small prefix was selected.
        if (
            not math.isfinite(number)
            or abs(number) >= 9.9e37
            or (value == 0 and any(c in "123456789" for c in raw.lower().partition("e")[0]))
        ):
            raise ValueError(
                f"CSV row {n}: reading outside numeric range in column {self.index+1}."
            )
        return value


def _axis(labels: list[str], mapping: Any, symbol: str, role: str) -> _Axis:
    index = mapping.get("index") if isinstance(mapping, dict) else None
    if type(index) is not int or not 0 <= index < len(labels):
        raise ValueError(f"Choose a column for {symbol}.")
    if not labels[index] or _NUMBER.fullmatch(labels[index]):
        raise ValueError("Check the header row. Choose named measurement columns.")
    unit = mapping.get("unit")
    column = _column(labels[index])
    if unit not in _UNITS[symbol] or column["unit"] not in ("", unit):
        raise ValueError(f"Check the {symbol} unit against the CSV header.")
    quantity = column["quantity"]
    if quantity not in ("", role, symbol):
        raise ValueError(f"Check the {symbol} column and the source direction.")
    # Source/reading buffer exports can also declare a separate unit for every row.
    names = {
        "source": {"source unit", "source units", "sourceunit"},
        "reading": {"unit", "units", "reading unit", "reading units"},
    }
    units = [i for i, v in enumerate(labels) if v.lower() in names.get(quantity, set())]
    if len(units) > 1:
        raise ValueError("Ambiguous unit columns.")
    return _Axis(index, unit, _SCALE[unit[:-1]], units[0] if units else None, column["channel"])


def _read(rows: Iterator[list[str]], options: dict[str, Any]) -> SweepResult:
    family, direction, line = options.get("family"), options.get("mode"), options.get("line", 0)
    if (
        family not in _FAMILIES
        or direction not in ("VOLT", "CURR")
        or type(options.get("time")) is not bool
    ):
        raise ValueError("Select the instrument label, source and trace type.")
    device = options.get("device", "")
    if not isinstance(device, str) or len(device) > 100 or not all(c.isprintable() for c in device):
        raise ValueError("Check the device name.")
    labels = _header(rows, line)
    if labels != options.get("header"):
        raise ValueError("The CSV header changed. Reopen the file.")
    source, measured = ("V", "A") if direction == "VOLT" else ("A", "V")
    x = _axis(labels, options.get(source), source, "source")
    y = _axis(labels, options.get(measured), measured, "reading")
    t = (
        _axis(labels, options.get("s"), "s", "time")
        if options.get("s") is not None or options["time"]
        else None
    )
    axes = [x, y, t] if t else [x, y]
    if len({a.index for a in axes}) != len(axes):
        raise ValueError("Select a different column for each quantity.")
    if len({a.channel for a in axes if a.channel}) > 1:
        raise ValueError("Select values from the same SMU channel.")
    points = PackedPoints()
    previous = -1.0
    for n, row in enumerate(rows, line + 1):
        if not row:
            continue
        if len(row) != len(labels):
            raise ValueError(f"CSV row {n}: column count differs from the header.")
        elapsed = t.value(row, n) if t else 0.0
        if t and (elapsed < 0 or elapsed <= previous):
            raise ValueError(
                f"CSV row {n}: elapsed time must be non-negative and strictly increasing."
            )
        points.append_values(x.value(row, n), y.value(row, n), elapsed)
        previous = elapsed
    # Keep acquisition metadata absent. Only the operator's explicit column mapping
    # and label are known. A partial record is never eligible for a new run.
    columns = ", ".join(f"#{a.index+1} {a.unit}" for a in axes)
    meta = {
        "operator": f"User mapping · {family} · source, reading{', time' if t else ''} · {columns}"
    }
    if options["time"]:
        meta["sweep_kind"] = "TIME"
    return restore_result(meta, SweepMode(direction), points, device.strip() or family)


def read(path: Path, options: object) -> SweepResult:
    if not isinstance(options, dict):
        raise ValueError("Missing SMU column mapping.")
    try:
        with path.open(encoding="utf-8-sig", newline="") as stream:
            return _read(csv.reader(stream, strict=True), options)
    except (csv.Error, UnicodeDecodeError) as exc:
        raise ValueError("Malformed CSV. Check UTF-8 encoding and quoting.") from exc
