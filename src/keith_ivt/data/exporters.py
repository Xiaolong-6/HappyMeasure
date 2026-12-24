from __future__ import annotations

import csv
import io
import hashlib
import json
import math
from dataclasses import fields
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable, Iterator, Protocol

from keith_ivt.acquisition import resolve_time_acquisition
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepConfig, SweepKind, SweepPoints, SweepResult


class _TextSink(Protocol):
    def write(self, text: str, /) -> int: ...


class _CsvWriter(Protocol):
    def writerow(self, row: Iterable[Any]) -> Any: ...


def _rows(points: SweepPoints) -> Iterator[tuple[float, float, float]]:
    if isinstance(points, PackedPoints):
        return points.rows()
    return ((p.source_value, p.measured_value, getattr(p, "elapsed_s", 0.0)) for p in points)


def point_fingerprint(result: SweepResult) -> str:
    points = result.points
    if isinstance(points, PackedPoints) and (cached := points.cached_fingerprint()):
        return cached
    count = len(points)
    h = hashlib.sha256()
    for x, y, elapsed in _rows(points):
        h.update(f"{elapsed:.17g},{x:.12g},{y:.12g}\n".encode("utf-8"))
    digest = h.hexdigest()[:16]
    if isinstance(points, PackedPoints):
        points.remember_fingerprint(count, digest)
    return digest


def _profile_name(cfg) -> str:
    return (
        "Fast"
        if bool(getattr(cfg, "fast_acquisition", False))
        else "Custom" if bool(getattr(cfg, "custom_acquisition", False)) else "Standard"
    )


def _sampling_contract(cfg, *, as_fast_as_possible: bool) -> tuple[str, float | None]:
    if getattr(cfg, "sweep_kind", None) is not SweepKind.CONSTANT_TIME:
        return "not_applicable", None
    if as_fast_as_possible:
        return "as_fast_as_possible", None
    return "scheduled", float(getattr(cfg, "interval_s", 0.0))


def _acquisition_metadata(cfg) -> dict[str, Any]:
    """Return the effective acquisition state that was actually executed.

    Legacy top-level ``nplc``, ``delay_s`` and ``interval_s`` remain configured
    values for CSV-v2 compatibility.  The fields returned here explicitly state
    the resolved execution contract so Fast traces cannot be misread as using a
    stale configured interval.
    """

    profile = _profile_name(cfg)
    try:
        resolved = resolve_time_acquisition(cfg)
    except Exception:
        fast = bool(getattr(cfg, "fast_acquisition", False))
        sampling_policy, effective_interval_s = _sampling_contract(cfg, as_fast_as_possible=fast)
        return {
            "acquisition_profile": profile,
            "fast_acquisition": fast,
            "custom_acquisition": bool(getattr(cfg, "custom_acquisition", False)),
            "sampling_policy": sampling_policy,
            "effective_interval_s": effective_interval_s,
            "effective_nplc": float(getattr(cfg, "nplc", 0.0)),
            "effective_software_delay_s": float(getattr(cfg, "delay_s", 0.0)),
            "zero_refresh_before_run": bool(getattr(cfg, "zero_refresh_before_run", True)),
            "autozero_during_run": bool(getattr(cfg, "autozero_during_run", False)),
            "digital_filter": bool(getattr(cfg, "digital_filter", False)),
            "digital_filter_count": int(getattr(cfg, "digital_filter_count", 2)),
            "concurrent_measurement": bool(getattr(cfg, "concurrent_measurement", False)),
            "display_during_run": bool(getattr(cfg, "display_during_run", True)),
            "measurement_only_read": bool(getattr(cfg, "measurement_only_read", True)),
            "range_telemetry": bool(getattr(cfg, "range_telemetry", False)),
            "source_write_each_sample": bool(getattr(cfg, "source_write_each_sample", False)),
            "trigger_delay_s": float(getattr(cfg, "trigger_delay_s", 0.0)),
        }

    sampling_policy, effective_interval_s = _sampling_contract(
        cfg, as_fast_as_possible=bool(resolved.as_fast_as_possible)
    )
    return {
        "acquisition_profile": profile,
        "fast_acquisition": bool(getattr(cfg, "fast_acquisition", False)),
        "custom_acquisition": bool(getattr(cfg, "custom_acquisition", False)),
        "sampling_policy": sampling_policy,
        "effective_interval_s": effective_interval_s,
        "effective_nplc": float(resolved.nplc),
        "effective_software_delay_s": float(resolved.software_delay_s),
        "zero_refresh_before_run": bool(resolved.zero_refresh_before_run),
        "autozero_during_run": bool(resolved.autozero_during_run),
        "digital_filter": bool(resolved.digital_filter),
        "digital_filter_count": int(resolved.digital_filter_count),
        "concurrent_measurement": bool(resolved.concurrent_measurement),
        "display_during_run": bool(resolved.display_during_run),
        "measurement_only_read": bool(resolved.measurement_only_read),
        "range_telemetry": bool(resolved.range_telemetry),
        "source_write_each_sample": bool(resolved.source_write_each_sample),
        "trigger_delay_s": float(resolved.trigger_delay_s),
    }


# The v2 configuration identity covers effective execution. The editable
# settings check also covers inactive fields such as the other Adaptive tab.
SETTINGS = {item.name: item.type for item in fields(SweepConfig)}


def settings_fingerprint(metadata: dict[str, Any]) -> str:
    payload = {}
    for key, kind in SETTINGS.items():
        value = metadata.get(key)
        if kind == "float" and isinstance(value, (float, int)) and not isinstance(value, bool):
            value = float(value)
        payload[key] = value
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:16]


def execution_fingerprint(cfg: SweepConfig) -> str:
    acquisition = _acquisition_metadata(cfg)
    # Typed integer literals and their float equivalents must retain the
    # same identity when a trace makes a full export/import round trip.
    fingerprint_payload = {
        "device_name": cfg.device_name,
        "operator": cfg.operator,
        "mode": cfg.mode.value,
        "sweep_kind": cfg.sweep_kind.value,
        "hysteresis": getattr(cfg, "hysteresis", False),
        "start": float(cfg.start),
        "stop": float(cfg.stop),
        "step": float(cfg.step),
        "constant_value": float(cfg.constant_value),
        "duration_s": float(cfg.duration_s),
        "sampling_policy": acquisition["sampling_policy"],
        "effective_interval_s": acquisition["effective_interval_s"],
        "continuous_time": cfg.continuous_time,
        "compliance": float(cfg.compliance),
        "nplc": acquisition["effective_nplc"],
        "delay_s": acquisition["effective_software_delay_s"],
        "terminal": cfg.terminal.value,
        "sense_mode": cfg.sense_mode.value,
        "auto_source_range": getattr(cfg, "auto_source_range", cfg.autorange),
        "auto_measure_range": getattr(cfg, "auto_measure_range", cfg.autorange),
        "source_range": float(cfg.source_range),
        "measure_range": float(cfg.measure_range),
        "range_settle_delay_ms": cfg.range_settle_delay_ms,
        "discard_after_range_change": cfg.discard_after_range_change,
        "adaptive_segments": cfg.adaptive_segments,
        "adaptive_remove_duplicates": cfg.adaptive_remove_duplicates,
        **acquisition,
    }
    if cfg.sweep_kind is SweepKind.ADAPTIVE and not cfg.adaptive_segments.strip():
        fingerprint_payload["adaptive_logic"] = cfg.adaptive_logic
    return hashlib.sha256(
        json.dumps(fingerprint_payload, sort_keys=True).encode("utf-8")
    ).hexdigest()[:16]


def result_metadata(result: SweepResult) -> dict:
    """Serializable metadata shared by single, combined, and imported files."""
    first_timestamp = result.start_time
    if not first_timestamp and result.points:
        first_timestamp = getattr(result.points[0], "timestamp", "") or ""
    data_fingerprint = point_fingerprint(result)
    cfg = result.config
    acquisition = _acquisition_metadata(cfg)
    metadata: dict[str, Any] = {
        "schema": "HappyMeasure CSV v2",
        "exported_at": datetime.now().isoformat(timespec="seconds"),
        "start_time": first_timestamp,
        "state": result.state or "unknown",
        "error": result.error,
        "planned_total": result.planned_total,
        "elapsed_basis": result.elapsed_basis,
        "pause_events": result.pause_events,
        "range_events": result.range_events,
        "device_name": cfg.device_name,
        "operator": cfg.operator,
        "mode": cfg.mode.value,
        "start": cfg.start,
        "stop": cfg.stop,
        "step": cfg.step,
        "compliance": cfg.compliance,
        "nplc": cfg.nplc,
        "delay_s": cfg.delay_s,
        "port": cfg.port,
        "baud_rate": cfg.baud_rate,
        "terminal": cfg.terminal.value,
        "sense_mode": cfg.sense_mode.value,
        "debug": cfg.debug,
        "output_off_after_run": cfg.output_off_after_run,
        "point_count": len(result.points),
        "sweep_kind": cfg.sweep_kind.value,
        "hysteresis": getattr(cfg, "hysteresis", False),
        "constant_value": cfg.constant_value,
        "duration_s": cfg.duration_s,
        "continuous_time": cfg.continuous_time,
        "interval_s": cfg.interval_s,
        "configured_interval_s": cfg.interval_s,
        "autorange": cfg.autorange,
        "auto_source_range": getattr(cfg, "auto_source_range", cfg.autorange),
        "auto_measure_range": getattr(cfg, "auto_measure_range", cfg.autorange),
        "source_range": cfg.source_range,
        "measure_range": cfg.measure_range,
        "range_settle_delay_ms": cfg.range_settle_delay_ms,
        "discard_after_range_change": cfg.discard_after_range_change,
        "adaptive_logic": cfg.adaptive_logic,
        "adaptive_segments": cfg.adaptive_segments,
        "adaptive_remove_duplicates": cfg.adaptive_remove_duplicates,
        "debug_model": cfg.debug_model,
        **acquisition,
        "data_fingerprint": data_fingerprint,
        "acquisition_warnings": list(result.warnings),
    }
    if result.known_settings is not None:
        # Never turn parsing fallbacks into recorded acquisition conditions,
        # including in the human-readable combined metadata table.
        for key in SETTINGS.keys() | acquisition.keys() | {"configured_interval_s"}:
            if key not in result.known_settings:
                metadata[key] = None
            elif key in acquisition:
                # A partial record cannot reliably resolve a profile. Preserve
                # only acquisition fields explicitly present in the file.
                metadata[key] = getattr(cfg, key)
    if result.invalid_settings:
        metadata["invalid_settings"] = list(result.invalid_settings)
    if result.config_issue:
        metadata["config_issue"] = result.config_issue
    settings = settings_fingerprint(metadata)
    execution = execution_fingerprint(cfg) if result.known_settings is None else settings
    metadata.update(
        settings_fingerprint=settings,
        config_fingerprint=execution,
        trace_uid=f"{execution}-{data_fingerprint}",
    )
    return metadata


def record_identity(result: SweepResult) -> str:
    """Compare the parsed record including provenance, not only its samples."""
    metadata = result_metadata(result)
    # Ignore export time and the file's supplied identity. Include the
    # acquisition outcome and history even when all readings match.
    keys = (
        "trace_uid",
        "settings_fingerprint",
        "config_issue",
        "start_time",
        "state",
        "error",
        "acquisition_warnings",
        "planned_total",
        "elapsed_basis",
        "range_events",
        "pause_events",
    )
    record = {key: metadata.get(key) for key in keys}
    return hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()


def save_csv(result: SweepResult, path: str | Path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        _write_single(csv.writer(f), result)
    return path


def _write_single(writer: _CsvWriter, result: SweepResult) -> None:
    x_header, y_header = result.config.csv_headers
    metadata = result_metadata(result)
    writer.writerow(["# HappyMeasure measurement export"])
    writer.writerow(["# schema", "single-v2"])
    writer.writerow(["# metadata", json.dumps(metadata, ensure_ascii=False)])
    writer.writerow(["# section", "data"])
    writer.writerow(["Elapsed_s", x_header, y_header])
    for x, y, elapsed in _rows(result.points):
        writer.writerow([f"{elapsed:.17g}", f"{x:.12g}", f"{y:.12g}"])


def _write_trace_metadata_table(writer: _CsvWriter, records: list[dict[str, Any]]) -> None:
    writer.writerow(["# section", "trace_metadata"])
    writer.writerow(
        [
            "trace_index",
            "device_name",
            "operator",
            "mode",
            "sweep_type",
            "hysteresis",
            "points",
            "start",
            "stop",
            "step",
            "compliance",
            "nplc",
            "delay_s",
            "source_range",
            "measure_range",
            "auto_source_range",
            "auto_measure_range",
            "data_fingerprint",
            "trace_uid",
        ]
    )
    for index, m in enumerate(records, start=1):
        writer.writerow(
            [
                index,
                m["device_name"],
                m.get("operator", ""),
                m["mode"],
                m["sweep_kind"],
                m.get("hysteresis", False),
                m["point_count"],
                m["start"],
                m["stop"],
                m["step"],
                m["compliance"],
                m["nplc"],
                m.get("delay_s", 0.0),
                m["source_range"],
                m["measure_range"],
                m["auto_source_range"],
                m["auto_measure_range"],
                m["data_fingerprint"],
                m["trace_uid"],
            ]
        )


def save_combined_csv(results: Iterable[SweepResult], path: str | Path) -> Path:
    """Save multiple device traces in a human-readable CSV."""
    results = list(results)
    if not results:
        raise ValueError("No sweep results to save.")

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    with path.open("w", newline="", encoding="utf-8") as f:
        _write_combined(csv.writer(f), results)
    return path


def csv_text(results: list[SweepResult]) -> str:
    """Render a desktop export without depending on space on the system volume."""
    with io.StringIO(newline="") as stream:
        write_csv_stream(results, stream)
        return stream.getvalue()


def write_csv_stream(results: list[SweepResult], stream: _TextSink) -> None:
    """Write the same CSV bytes as csv_text without materializing the document."""
    if not any(r.points for r in results):
        raise ValueError("No measurements to export.")
    writer = csv.writer(stream, lineterminator="\r\n")
    if len(results) == 1:
        _write_single(writer, results[0])
    else:
        _write_combined(writer, results)


def _same_coordinate(a: float, b: float) -> bool:
    # CSV and the point fingerprint preserve the sign of zero.
    return a == b and (a != 0 or math.copysign(1, a) == math.copysign(1, b))


def _same_axes(first: SweepResult, other: SweepResult) -> bool:
    if first.config.mode != other.config.mode or len(first.points) != len(other.points):
        return False
    return all(
        _same_coordinate(x, other_x) and _same_coordinate(t, other_t)
        for (x, _, t), (other_x, _, other_t) in zip(
            _rows(first.points), _rows(other.points), strict=True
        )
    )


def _write_combined(writer: _CsvWriter, results: list[SweepResult]) -> None:
    first = results[0]
    # Wide rows may share the elapsed and source axes only when every pair
    # matches exactly. Compare lazily to avoid temporary arrays of all samples.
    use_wide = all(_same_axes(first, other) for other in results[1:])
    table_format = "wide-v2" if use_wide else "long-v2"

    writer.writerow(["# HappyMeasure combined device export"])
    writer.writerow(["# schema", "combined-v2"])
    writer.writerow(["# created_at", datetime.now().isoformat(timespec="seconds")])
    writer.writerow(["# format", table_format])
    writer.writerow(["# trace_count", len(results)])
    records = [result_metadata(result) for result in results]
    for index, metadata in enumerate(records, start=1):
        metadata["trace_index"] = index
        writer.writerow(["# device_metadata", json.dumps(metadata, ensure_ascii=False)])

    _write_trace_metadata_table(writer, records)

    writer.writerow(["# section", "data"])
    if use_wide:
        x_header, y_header = first.config.csv_headers
        labels = []
        for i, r in enumerate(results, start=1):
            name = r.config.device_name or f"Device_{i}"
            op = f" · {r.config.operator}" if r.config.operator else ""
            labels.append(f"T{i:03d} {name}{op} [{y_header}]")
        writer.writerow(["Elapsed_s", x_header] + labels)
        for samples in zip(*(_rows(r.points) for r in results), strict=True):
            x, _, elapsed = samples[0]
            row = [f"{elapsed:.17g}", f"{x:.12g}"]
            row.extend(f"{y:.12g}" for _, y, _ in samples)
            writer.writerow(row)
    else:
        writer.writerow(
            [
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
        )
        for trace_idx, result in enumerate(results, start=1):
            kind = (
                result.config.sweep_kind.value
                if result.known_settings is None or "sweep_kind" in result.known_settings
                else ""
            )
            for point_idx, (x, y, elapsed) in enumerate(_rows(result.points), start=1):
                writer.writerow(
                    [
                        trace_idx,
                        result.config.device_name,
                        result.config.operator,
                        result.config.mode.value,
                        kind,
                        point_idx,
                        f"{elapsed:.17g}",
                        f"{x:.12g}",
                        f"{y:.12g}",
                    ]
                )
