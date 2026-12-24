"""Decode the desktop wire format without trusting the editor's unit conversion."""

from __future__ import annotations

from dataclasses import fields, replace
from fractions import Fraction
import math
from typing import Any

from keith_ivt.acquisition import resolve_time_acquisition
from keith_ivt.models import (
    PLANNED_POINT_LIMIT,
    SenseMode,
    SweepConfig,
    SweepKind,
    SweepMode,
    Terminal,
    source_grid,
    source_values_for_config,
    timed_count,
    validate_config,
)

_ENUMS = {"mode": SweepMode, "sense_mode": SenseMode, "terminal": Terminal, "sweep_kind": SweepKind}
_FIELDS = {field.name: field.type for field in fields(SweepConfig)}
MANUAL_OUTPUT_ISSUE = "Legacy manual output (MANUAL_OUTPUT) is read-only."


def require_measurement(config: SweepConfig) -> None:
    # Historical records retain the original enum, never permission to apply a pulse.
    if config.sweep_kind == SweepKind.MANUAL_OUTPUT:
        raise ValueError(MANUAL_OUTPUT_ISSUE)


def decode_config(payload: object, *, connection_only: bool = False) -> SweepConfig:
    if not isinstance(payload, dict):
        raise ValueError("A configuration object is required.")
    if payload.get("record_only"):
        raise ValueError("Unverified imported settings. Enter the program in Setup.")
    data: dict[str, Any] = {"debug": True}
    if connection_only:
        # Connecting does not depend on a half-edited sweep.
        data.update(mode=SweepMode.VOLTAGE_SOURCE, start=0, stop=0, step=1, compliance=0)
    for key, value in payload.items():
        if connection_only and key not in {"debug", "debug_model", "port", "baud_rate"}:
            continue
        kind = _FIELDS.get(key)
        if key in _ENUMS:
            value = _ENUMS[key](value)
        elif kind == "float":
            if type(value) not in (float, int) or not math.isfinite(value):
                raise ValueError(f"{key} must be a finite number.")
            value = float(value)
        elif kind == "str" and isinstance(value, str):
            if len(value) > 100_000 or "\x00" in value:
                raise ValueError(f"Invalid text in {key}.")
        elif kind == "int" and type(value) is int:
            pass
        elif kind == "bool" and type(value) is bool:
            pass
        else:
            raise ValueError(f"Unknown or invalid setting: {key}.")
        data[key] = value
    if not data["debug"] and not ("port" in payload and "baud_rate" in payload):
        raise ValueError("Select a serial port and baud rate explicitly.")
    config = SweepConfig(**data)
    require_measurement(config)
    if not config.output_off_after_run:
        raise ValueError("Desktop measurements must switch output off after acquisition.")
    if config.fast_acquisition:
        timing = resolve_time_acquisition(config)
        config = replace(config, nplc=timing.nplc, delay_s=timing.software_delay_s)
    return config


def preview(config: SweepConfig) -> dict[str, Any]:
    require_measurement(config)
    # Validate scale before the existing sweep planner builds a list. A typo in
    # a metric prefix can multiply a small draft by many orders of magnitude.
    estimate = 1
    timed = config.sweep_kind is SweepKind.CONSTANT_TIME
    scheduled = timed and not (config.fast_acquisition or config.continuous_time)
    if config.sweep_kind is SweepKind.STEP and config.step:
        estimate = source_grid(config.start, config.stop, config.step).count
        if config.hysteresis:
            estimate = 2 * estimate - 1
    elif scheduled:
        estimate = timed_count(config.duration_s, config.interval_s)
    if estimate > PLANNED_POINT_LIMIT:
        raise ValueError(
            f"More than {PLANNED_POINT_LIMIT:,} planned points. Check units or split this plan."
        )
    validate_config(config)
    if timed and not scheduled:
        return {"total": None, "values": [config.constant_value] * 2}
    if scheduled:
        # A constant source needs only the endpoints for the preview. Keep
        # the planned last trigger distinct from duration and observed time.
        indices = list(range(estimate)) if estimate <= 102 else [0, estimate - 1]
        return {
            "total": estimate,
            "values": [config.constant_value] * len(indices),
            "positions": indices,
            "min": config.constant_value,
            "max": config.constant_value,
            "last": config.constant_value,
            "lastScheduledS": float((estimate - 1) * Fraction(str(float(config.interval_s)))),
        }
    values = source_values_for_config(config)
    n = len(values)
    # Keep both extrema of each bin in acquisition order. A one-point
    # excursion may be the most important part of a source program.
    indices = list(range(n)) if n <= 102 else [0]
    if n > 102:
        for i in range(50):
            bucket = range(i * n // 50, (i + 1) * n // 50)
            indices.extend(
                sorted({min(bucket, key=values.__getitem__), max(bucket, key=values.__getitem__)})
            )
        indices.append(n - 1)
        indices = sorted(set(indices))
    return {
        "total": n,
        "values": [values[i] for i in indices],
        "positions": indices,
        "min": min(values),
        "max": max(values),
        "last": values[-1],
    }
