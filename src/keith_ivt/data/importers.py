from __future__ import annotations

import csv
from dataclasses import replace
import json
import math
from pathlib import Path
import sys
from typing import Any, Iterator

from keith_ivt.data.exporters import (
    SETTINGS,
    execution_fingerprint,
    point_fingerprint,
    settings_fingerprint,
)
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import (
    SenseMode,
    SweepConfig,
    SweepKind,
    SweepMode,
    SweepPoint,
    SweepPoints,
    SweepResult,
    Terminal,
)


def _sweep_mode_from_text(value: Any) -> SweepMode:
    text = str(value or SweepMode.VOLTAGE_SOURCE.value).strip().upper()
    if text in {"CURR", "CURRENT", "I", "CURR_SOURCE", "CURRENT_SOURCE", "CURRENT SOURCE"}:
        return SweepMode.CURRENT_SOURCE
    if text in {"VOLT", "VOLTAGE", "V", "VOLT_SOURCE", "VOLTAGE_SOURCE", "VOLTAGE SOURCE"}:
        return SweepMode.VOLTAGE_SOURCE
    raise ValueError(f"Unknown CSV source mode: {text}.")


def _warnings_from_metadata(metadata: dict[str, Any]) -> list[str]:
    raw = metadata.get("acquisition_warnings", [])
    if isinstance(raw, list):
        return [str(x) for x in raw]
    return []


def _inferred_step(points: SweepPoints) -> float:
    if len(points) < 2:
        return 1.0
    return points[1].source_value - points[0].source_value


def _parse_setting(key: str, value: Any) -> Any:
    """Parse only documented values and legacy spellings, without repair."""
    kind = SETTINGS[key]
    if kind == "str":
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError(key)
        return value
    if kind == "float":
        if isinstance(value, bool):
            raise ValueError(key)
        number = float(value)
        if not math.isfinite(number):
            raise ValueError(key)
        if key == "compliance" and number <= 0:
            raise ValueError(key)
        if key == "nplc" and not 0.01 <= number <= 10:
            raise ValueError(key)
        if key in {"delay_s", "trigger_delay_s", "source_range", "measure_range"} and number < 0:
            raise ValueError(key)
        return number
    if kind == "int":
        integer = _integer(value, key)
        if key in {"baud_rate", "digital_filter_count"} and integer == 0:
            raise ValueError(key)
        return integer
    text = str(value).strip().upper()
    if kind == "bool":
        if text in {"1", "TRUE", "YES", "ON"}:
            return True
        if text in {"0", "FALSE", "NO", "OFF"}:
            return False
    if key == "sweep_kind":
        return SweepKind.CONSTANT_TIME if text == "CONSTANT_TIME" else SweepKind(text)
    if key == "terminal":
        return Terminal.FRONT if text == "FRONT" else Terminal(text)
    if key == "sense_mode":
        wire = text.replace("-", "_").replace(" ", "_")
        if wire in {"FOUR_WIRE", "4_WIRE"}:
            return SenseMode.FOUR_WIRE
        if wire in {"TWO_WIRE", "2_WIRE"}:
            return SenseMode.TWO_WIRE
        return SenseMode(text)
    raise ValueError(key)


def _config_from_metadata(
    metadata: dict[str, Any], mode: SweepMode, fallback_name: str
) -> tuple[SweepConfig, tuple[str, ...], tuple[str, ...]]:
    # These defaults are internal placeholders only. Only parsed fields,
    # the column direction, and a display name can be reported as known.
    fallback = SweepConfig(
        mode=mode,
        start=0.0,
        stop=0.0,
        step=1.0,
        compliance=0.0,
        port="",
        adaptive_logic="",
        device_name=fallback_name,
    )
    parsed: dict[str, Any] = {"mode": mode, "device_name": fallback_name}
    invalid: list[str] = []
    previous = metadata.get("invalid_settings", [])
    if not isinstance(previous, list) or not all(
        isinstance(k, str) and k in SETTINGS for k in previous
    ):
        raise ValueError("Invalid CSV list of unverified settings.")
    for key in SETTINGS:
        if key == "mode":
            continue
        value = metadata.get(key)
        if key in previous:
            invalid.append(key)
        elif value is not None:
            try:
                parsed[key] = _parse_setting(key, value)
            except (TypeError, ValueError, OverflowError):
                invalid.append(key)
    # Validate active parameters without building a plan from an imported
    # file. Inactive Fast intervals or automatic ranges can legitimately be 0.
    required_positive = []
    if parsed.get("sweep_kind") is SweepKind.CONSTANT_TIME:
        if not parsed.get("continuous_time"):
            required_positive.append("duration_s")
        if not parsed.get("fast_acquisition"):
            required_positive.append("interval_s")
    for axis in ("source", "measure"):
        if parsed.get(f"auto_{axis}_range", parsed.get("autorange")) is False:
            required_positive.append(f"{axis}_range")
    for key in required_positive:
        if key in parsed and parsed[key] <= 0:
            invalid.append(key)
            del parsed[key]
    if parsed.get("sweep_kind") is SweepKind.STEP and parsed.get("step") == 0:
        invalid.append("step")
        del parsed["step"]
    # Preserve the same order in warnings and identity across reimport.
    invalid = [key for key in SETTINGS if key in invalid]
    known = tuple(k for k in SETTINGS if k in parsed and k not in invalid)
    for key in ("auto_source_range", "auto_measure_range"):
        parsed.setdefault(key, parsed.get("autorange", True))
    return replace(fallback, **parsed), known, tuple(invalid)


_LONG_COLUMNS = [
    "trace_index",
    "device_name",
    "operator",
    "mode",
    "sweep_type",
    "point_index",
    "elapsed_s",
    "source_value",
    "measured_value",
]


def _axis(label: str) -> SweepMode:
    """Only base-unit headers are unambiguous. Never convert mA to A by guessing."""
    label = label.strip()
    if label.endswith("]") and "[" in label:
        # A combined export labels each measured column "T001 sample [Current_A]".
        label = label.rsplit("[", 1)[-1][:-1].strip()
    key = label.lower().replace(" ", "")
    if key in {"voltage_v", "voltage(v)", "voltage", "v"}:
        return SweepMode.VOLTAGE_SOURCE
    if key in {"current_a", "current(a)", "current", "a", "i"}:
        return SweepMode.CURRENT_SOURCE
    raise ValueError(
        "CSV needs Voltage_V and Current_A headers in source/read order, "
        "optionally preceded by Elapsed_s. Check the units."
    )


def _integer(value: Any, label: str) -> int:
    if type(value) is int and value >= 0:
        return value
    if isinstance(value, str) and value.strip().isdecimal():
        return int(value)
    raise ValueError(f"Expected a non-negative integer for {label}.")


def _events(metadata: dict[str, Any], key: str) -> list[dict]:
    events = metadata.get(key, [])
    if not isinstance(events, list) or not all(isinstance(item, dict) for item in events):
        raise ValueError(f"Invalid {key} in CSV metadata.")
    if key == "pause_events":
        # Elapsed acquisition time subtracts each interval once. Reject
        # overlapping spans and anything outside a finite monotonic clock.
        previous_end = 0.0
        for event in events:
            start, end = event.get("start_s"), event.get("end_s")
            if (
                type(start) not in (int, float)
                or type(end) not in (int, float)
                or not previous_end <= start <= end <= sys.float_info.max
            ):
                raise ValueError("Invalid pause_events in CSV metadata.")
            previous_end = end
    return events


def _range_events(metadata: dict[str, Any], point_count: int) -> list[dict]:
    events = _events(metadata, "range_events")
    previous = 0
    for event in events:
        action = event.get("action")
        # Older files used short action names and omitted telemetry fields.
        if action not in (
            "auto",
            "fixed",
            "lock",
            "autorange",
            "fixed_range",
            "lock_current",
            "range_detected",
        ):
            raise ValueError("Invalid range_events action in CSV metadata.")
        if event.get("provenance", "unknown") not in (
            "unknown",
            "telemetry",
            "configured",
            "cached",
        ):
            raise ValueError("Invalid range_events provenance in CSV metadata.")
        after = event.get("after_points")
        requested = event.get("requested_after_points")
        if type(after) is not int or not previous <= after <= point_count:
            raise ValueError("Invalid range_events after_points in CSV metadata.")
        if requested is not None and (type(requested) is not int or not 0 <= requested <= after):
            raise ValueError("Invalid range_events requested_after_points in CSV metadata.")
        previous = after
        actual = event.get("range_A")
        if actual is not None and not _positive_range(actual):
            raise ValueError("Invalid range_events range_A in CSV metadata.")
        auto = event.get("autorange")
        if auto is not None and type(auto) is not bool:
            raise ValueError("Invalid range_events autorange in CSV metadata.")
        value = event.get("value")
        if value is not None and not (
            (action in ("auto", "autorange") and type(value) is bool)
            or (action in ("fixed", "fixed_range") and _positive_range(value))
        ):
            raise ValueError("Invalid range_events value in CSV metadata.")
    return events


def _positive_range(value: Any) -> bool:
    return type(value) in (float, int) and 0 < value <= sys.float_info.max


_INCOMPLETE = "Incomplete settings. Enter the program in Setup to run it."
_CHANGED = "Settings differ from the saved record. Re-enter the program in Setup."
_UNVERIFIED = "Settings could not be verified. Re-enter the program in Setup."


def _settings_status(
    meta: dict[str, Any], cfg: SweepConfig, known: tuple[str, ...], invalid: tuple[str, ...]
) -> tuple[tuple[str, ...] | None, str]:
    if invalid:
        return known, "Invalid settings: " + ", ".join(invalid) + ". Re-enter the program in Setup."
    if len(known) < len(SETTINGS):
        return known, _INCOMPLETE
    if meta.get("config_issue"):
        # A fresh export must not silently legitimize a previously blocked record.
        return None, _CHANGED if meta["config_issue"] == _CHANGED else _UNVERIFIED
    if not meta.get("config_fingerprint"):
        return None, _UNVERIFIED
    if meta["config_fingerprint"] != execution_fingerprint(cfg) or (
        "settings_fingerprint" in meta
        and meta["settings_fingerprint"] != settings_fingerprint(meta)
    ):
        return None, _CHANGED
    return None, ""


def restore_result(
    meta: dict[str, Any],
    mode: SweepMode,
    points: SweepPoints,
    name: str,
) -> SweepResult:
    """Combine checked readings with CSV or Time recovery metadata."""
    if meta.get("mode") and _sweep_mode_from_text(meta["mode"]) is not mode:
        raise ValueError("CSV source mode conflicts with the data columns.")
    if "point_count" in meta and _integer(meta["point_count"], "point_count") != len(points):
        raise ValueError("CSV row counts differ from the recorded measurement.")
    if not points and "point_count" not in meta:
        raise ValueError("No measurements found in CSV.")
    cfg, parsed, invalid = _config_from_metadata(meta, mode, name)
    if points and not meta:
        cfg = replace(
            cfg,
            start=points[0].source_value,
            stop=points[-1].source_value,
            step=_inferred_step(points),
        )
    warnings = _warnings_from_metadata(meta)
    state = str(meta.get("state") or "unknown").lower()
    error = str(meta.get("error") or "")
    # Older files only had warning strings. Do not equate imported count with
    # planned count or infer a successful run from the absence of an error.
    partial = next(
        (
            w
            for w in warnings
            if w.startswith(
                ("Partial measurement:", "Partial data recovered after measurement error:")
            )
        ),
        "",
    )
    if partial or error:
        state = "error"
        error = error or partial.partition(":")[2].strip()
    elif "Acquisition stopped before completion." in warnings and state != "error":
        state = "stopped"
    elif state not in {"completed", "stopped", "error"}:
        state = "unknown"
    planned = meta.get("planned_total")
    if planned is not None:
        planned = _integer(planned, "planned_total")
    start = str(meta.get("start_time") or "")
    if start and points:
        if isinstance(points, PackedPoints):
            points.set_start(start)
        else:
            points[0] = replace(points[0], timestamp=start)
    elapsed_basis = meta.get("elapsed_basis", "unknown")
    if elapsed_basis not in ("wall_clock", "unknown"):
        raise ValueError("Invalid elapsed_basis in CSV metadata.")
    known, issue = _settings_status(meta, cfg, parsed, invalid)
    result = SweepResult(
        cfg,
        points,
        warnings,
        state=state,
        error=error,
        planned_total=planned,
        start_time=start,
        range_events=_range_events(meta, len(points)),
        pause_events=_events(meta, "pause_events"),
        elapsed_basis=elapsed_basis,
        known_settings=known,
        config_issue=issue,
        invalid_settings=invalid,
    )
    if meta.get("data_fingerprint") and meta["data_fingerprint"] != point_fingerprint(result):
        raise ValueError("CSV data differ from the recorded fingerprint. Check the original file.")
    return result


def _metadata(text: str) -> dict[str, Any]:
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("Expected an object for CSV metadata.")
    # Standalone JSON readers can accept NaN/Infinity, the measurement pipe cannot.
    json.dumps(value, allow_nan=False)
    return value


def _table(
    rows: Iterator[list[str]],
) -> tuple[list[str], dict[int, dict[str, Any]], str, int | None]:
    section = "data"
    fmt = ""
    meta: dict[int, dict[str, Any]] = {}
    count = None
    for row in rows:
        if not row:
            continue
        if row[0].strip().startswith("#"):
            key = row[0].strip().lstrip("#").strip()
            payload = row[1].strip() if len(row) >= 2 else ""
            if key == "section":
                section = payload
            elif key in ("metadata", "device_metadata"):
                item = _metadata(payload)
                idx = _integer(item.get("trace_index", len(meta) + 1), "trace_index")
                if not idx or idx in meta:
                    raise ValueError("Invalid or repeated trace index.")
                meta[idx] = item
            elif key == "format":
                fmt = payload
            elif key == "trace_count":
                count = _integer(payload, key)
            continue
        if section == "data":
            return [cell.strip() for cell in row], meta, fmt, count
    raise ValueError("CSV data section is missing.")


def _measurements(rows: Iterator[list[str]], width: int) -> Iterator[list[str]]:
    for row in rows:
        if not row or row[0].strip().startswith("#"):
            continue
        if len(row) != width:
            raise ValueError("Inconsistent number of columns in CSV measurement.")
        yield row


def _number(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError("Missing or non-finite value in CSV measurement.")
    return value


def _load_csv(rows: Iterator[list[str]], name: str, compact: bool) -> list[SweepResult]:
    def new_series() -> SweepPoints:
        return PackedPoints() if compact else []

    def store(series: SweepPoints, x: float, y: float, elapsed: float) -> None:
        if isinstance(series, PackedPoints):
            series.append_values(x, y, elapsed)
        else:
            series.append(SweepPoint(x, y, elapsed))

    header, meta, fmt, count = _table(rows)
    data = _measurements(rows, len(header))
    if header == _LONG_COLUMNS:
        # Metadata, not data-row order, also identifies traces stopped before
        # their first point. Such traces must survive a mixed Export all.
        grouped: dict[int, SweepPoints] = {i: new_series() for i in meta}
        modes = {i: _sweep_mode_from_text(m["mode"]) for i, m in meta.items() if m.get("mode")}
        names: dict[int, str] = {}
        for row in data:
            idx = _integer(row[0], "trace_index")
            if not idx or (meta and idx not in meta) or not row[3].strip():
                raise ValueError("Missing or invalid trace index or mode in combined CSV.")
            mode = _sweep_mode_from_text(row[3])
            if modes.setdefault(idx, mode) is not mode:
                raise ValueError("Conflicting source modes in combined CSV.")
            names[idx] = row[1]
            if idx not in grouped:
                grouped[idx] = new_series()
            points = grouped[idx]
            if _integer(row[5], "point_index") != len(points) + 1:
                raise ValueError("Missing or reordered point in combined CSV.")
            store(points, _number(row[7]), _number(row[8]), _number(row[6]))
        if any(i not in modes for i in grouped):
            raise ValueError("Missing source mode for an empty trace.")
        results = [
            restore_result(meta.get(i, {}), modes[i], grouped[i], names.get(i) or name)
            for i in sorted(grouped)
        ]
    else:
        timed = header[0].casefold() == "elapsed_s"
        first = int(timed)
        n = len(header) - first - 1
        if n < 1 or (n > 1 and not (timed and (fmt == "wide-v2" or meta))):
            raise ValueError("Expected a HappyMeasure CSV header.")
        if meta and set(meta) != set(range(1, n + 1)):
            raise ValueError("CSV columns differ from the recorded traces.")
        source = _axis(header[first])
        if any(_axis(label) is source for label in header[first + 1 :]):
            raise ValueError("Expected one voltage and one current quantity.")
        traces = [new_series() for _ in range(n)]
        for row in data:
            elapsed = _number(row[0]) if timed else 0.0
            x = _number(row[first])
            for i, series in enumerate(traces):
                store(series, x, _number(row[first + 1 + i]), elapsed)
        results = [
            restore_result(
                meta.get(i, {}),
                source,
                series,
                name if n == 1 else header[first + i].rsplit("[", 1)[0].strip(),
            )
            for i, series in enumerate(traces, 1)
        ]
    if count is not None and count != len(results):
        raise ValueError("CSV trace count differs from the recorded measurement.")
    return results


def load_csv(path: str | Path, *, compact: bool = False) -> list[SweepResult]:
    """Read single and combined exports through one strict streaming decoder."""
    path = Path(path)
    # A long run's recorded range history may exceed csv's 128 KiB field default.
    previous = csv.field_size_limit()
    try:
        csv.field_size_limit(max(previous, min(path.stat().st_size, 2**31 - 1)))
        with path.open(newline="", encoding="utf-8-sig") as f:
            return _load_csv(csv.reader(f, strict=True), path.stem, compact)
    except csv.Error as exc:
        raise ValueError(f"Malformed CSV: {exc}") from exc
    finally:
        csv.field_size_limit(previous)
