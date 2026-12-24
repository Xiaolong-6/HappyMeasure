"""Desktop tools. Reading a preferences file never opens or changes a device."""

from __future__ import annotations

import json
import math
from typing import Any

from keith_ivt.data.presets import ACQUISITION_PROFILES, default_acquisition_state, normalize_preset
from keith_ivt.data.settings import sanitize_settings_dict
from keith_ivt.diagnostics.hardware_self_test import run_hardware_self_test
from keith_ivt.services.serial_discovery import (
    APP_SUPPORTED_BAUD_RATES,
    available_serial_ports,
    supported_2400_identity,
)
from keith_ivt.services.update_check import check_github_release
from keith_ivt.version import VERSION

from .config import decode_config, preview


def diagnostic(msg: dict[str, Any]) -> dict[str, Any]:
    if msg.get("noDut") is not True:
        raise ValueError("Disconnect the DUT and confirm before running diagnostics.")
    port, baud = msg.get("port"), msg.get("baud")
    if (
        not isinstance(port, str)
        or port not in available_serial_ports()
        or type(baud) is not int
        or baud not in APP_SUPPORTED_BAUD_RATES
    ):
        raise ValueError("Select an available serial port and baud rate.")
    report = run_hardware_self_test(port, baud)
    reply: dict[str, Any] = {"status": report.overall, "report": report.to_text()}
    if msg.get("includeSummary") is True:
        # Keep raw identity strings, paths, port names and exception messages local.
        # Only the allow-listed model, fixed check labels and statuses are shared.
        known, model = supported_2400_identity(report.instrument_idn)
        reply["summary"] = {
            "version": VERSION,
            "created_local": report.created_at,
            "scope": "No-DUT communication, output-off checks and reconnect only",
            "model": model if known else None,
            "baud_rate": baud,
            "status": report.overall,
            "checks": [{"name": c.name, "status": c.status} for c in report.checks],
            "source_enabled_by_test": False,
            "measurement_performed": False,
        }
    return reply


def updates() -> dict[str, Any]:
    result = check_github_release("Xiaolong-6", "HappyMeasure", VERSION)
    if result["status"] == "newer":
        result["message"] = f"Available on GitHub Releases · {result['latest_version']}"
    return {"status": result["status"], "message": result["message"]}


def _check_flags(data: dict[str, Any], *keys: str) -> None:
    for key in keys:
        if key not in data:
            continue
        value = data[key]
        if isinstance(value, str) and value.strip().lower() in {
            "true",
            "false",
            "on",
            "off",
            "yes",
            "no",
            "y",
            "n",
            "0",
            "1",
        }:
            continue
        if isinstance(value, (bool, float, int)) and value in (0, 1):
            continue
        raise ValueError(f"Check {key} in classic file. Expected a boolean.")


def _check_classic_fields(data: dict[str, Any], nested: bool) -> None:
    """Validate explicit values before the classic loader can replace them."""
    sweep = data["sweep"] if nested else data
    hardware = data.get("hardware", {}) if nested else data
    params = sweep.get("parameters", {}) if nested else data
    acquisition = sweep.get("acquisition", {}) if nested else {}
    for key, block in (
        ("hardware", hardware),
        ("parameters", params),
        ("acquisition", acquisition),
    ):
        if not isinstance(block, dict):
            raise ValueError(f"Expected an object for {key} in classic file.")
    for key, options in (("terminal", ("FRON", "FRONT", "REAR")), ("sense_mode", ("2W", "4W"))):
        field = key if nested else "default_" + key
        if field in hardware and str(hardware[field]).strip().upper() not in options:
            raise ValueError(f"Check {field} in classic file.")
    _check_flags(sweep, "auto_source_range", "auto_measure_range", "hysteresis")
    if nested:
        _check_flags(params, "until_stop", "remove_duplicates")
    else:
        _check_flags(
            data,
            "default_autorange",
            "default_hysteresis",
            "default_constant_until_stop",
            "default_adaptive_remove_duplicates",
            "auto_save_backup",
            "record_log",
            "show_front_panel_on_start",
        )
    table_key, logic_key = (
        ("segments", "logic") if nested else ("default_adaptive_segments", "default_adaptive_logic")
    )
    table = params.get(table_key, "")
    if not isinstance(table, str):
        raise ValueError(f"Check {table_key} in classic file.")
    if not table.strip() and not isinstance(params.get(logic_key, ""), str):
        raise ValueError(f"Check {logic_key} in classic file.")
    if str(acquisition.get("profile", "Standard")).strip() not in ACQUISITION_PROFILES:
        raise ValueError("Check acquisition profile in classic file.")
    flags = (key for key, default in default_acquisition_state().items() if type(default) is bool)
    _check_flags(acquisition, *flags)
    count = acquisition.get("digital_filter_count", 2)
    if isinstance(count, str) and count.strip().isdecimal():
        count = int(count)
    if type(count) is not int or count < 1:
        raise ValueError("Check digital_filter_count in classic file.")
    delay = acquisition.get("trigger_delay_s", 0.0)
    try:
        if isinstance(delay, bool) or not math.isfinite(float(delay)) or float(delay) < 0:
            raise ValueError
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError("Check trigger_delay_s in classic file.") from exc


def _classic(data: dict[str, Any]) -> dict[str, Any]:
    """Build a review entry from the same configuration used by the desktop planner."""
    nested = data.get("schema_version") in (2, 3)
    if nested:
        if not isinstance(data.get("sweep"), dict):
            raise ValueError("Incomplete preset.")
    elif "default_mode" not in data:
        raise ValueError("Expected classic settings or presets.")
    _check_classic_fields(data, nested)
    snapshot = normalize_preset(data)
    sweep = snapshot["sweep"]
    hardware = snapshot["hardware"]
    kind = sweep["kind"]
    # Classic settings repair malformed fields with defaults. During import
    # never silently replace a source, limit or measurement program.
    original = data["sweep"] if nested else data
    prefix = "" if nested else "default_"
    if original.get(prefix + "mode") != sweep["mode"]:
        raise ValueError("Check the source mode in the classic file.")
    prior_kind = original.get("kind" if nested else "default_sweep_kind", "STEP")
    if prior_kind == "MANUAL_OUTPUT":
        raise ValueError("Manual output is unsupported. No program was substituted.")
    if prior_kind != kind or kind not in {"STEP", "TIME", "ADAPTIVE"}:
        raise ValueError("Unsupported measurement program.")
    params = sweep["parameters"]
    acquisition = dict(sweep["acquisition"])
    profile = acquisition.pop("profile")
    config: dict[str, Any] = {
        "mode": sweep["mode"],
        "sweep_kind": kind,
        "terminal": hardware["terminal"],
        "sense_mode": hardware["sense_mode"],
        "fast_acquisition": kind == "TIME" and profile == "Fast",
        "custom_acquisition": kind == "TIME" and profile == "Custom",
        "start": 0.0,
        "stop": 0.0,
        "step": 1.0,
        "debug": True,
        **acquisition,
    }
    for key in (
        "compliance",
        "nplc",
        "delay_s",
        "auto_source_range",
        "auto_measure_range",
        "source_range",
        "measure_range",
        "hysteresis",
    ):
        config[key] = sweep[key]
    if kind == "STEP":
        config.update(params)
    elif kind == "TIME":
        config.update({k: v for k, v in params.items() if k != "until_stop"})
        config["continuous_time"] = params["until_stop"]
    else:
        raw = data["sweep"].get("parameters", {}) if nested else data
        # Classic also saved a potentially huge expansion of the table.
        # Only the active expression belongs in the validated desktop draft.
        segments = params["segments"] if params["segments"].strip() else ""
        logic = "" if segments else raw.get("logic" if nested else "default_adaptive_logic", "")
        config.update(
            adaptive_segments=segments,
            adaptive_remove_duplicates=params["remove_duplicates"],
            adaptive_logic=logic,
        )
        if not logic and not segments:
            raise ValueError("Missing adaptive sequence.")
    if not nested:
        settings = sanitize_settings_dict(data)
        config.update(
            operator=settings["default_operator"], device_name=settings["default_device_name"]
        )
    values = original.get("parameters", {}) if nested else original
    for field in (
        "compliance",
        "start",
        "stop",
        "step",
        "constant_value",
        "nplc",
        "delay_s",
        "interval_s",
        "duration_s",
        "source_range",
        "measure_range",
    ):
        if field not in config or (field in ("start", "stop", "step") and kind != "STEP"):
            continue
        raw_fields = values if field in params else original
        if prefix + field not in raw_fields and field not in (
            "compliance",
            "start",
            "stop",
            "step",
            "constant_value",
        ):
            continue
        raw_value = raw_fields.get(prefix + field)
        if raw_value is None or isinstance(raw_value, bool):
            raise ValueError(f"Missing or invalid {field} in classic file.")
        try:
            number = float(raw_value)
        except (TypeError, ValueError, OverflowError) as exc:
            raise ValueError(f"Check {field} in classic file.") from exc
        if not math.isfinite(number) or number != config[field]:
            raise ValueError(f"Check {field} in classic file.")
    plan = preview(decode_config(config))
    return {"config": config, "total": plan["total"]}


def migrate(text: str, *, review: bool = False) -> dict[str, Any]:
    """Validate each program without applying it. Review can show an entirely invalid file."""
    data = json.loads(text)
    if not isinstance(data, dict) or not data:
        raise ValueError("Select a nonempty classic settings or presets file.")
    prefs: dict[str, Any] = {}
    # A preset can itself be named default_mode. A flat settings snapshot
    # stores its mode as a string, whereas named programs are objects.
    if isinstance(data.get("default_mode"), str) and not any(
        isinstance(value, dict) and ("sweep" in value or "default_mode" in value)
        for value in data.values()
    ):
        d = sanitize_settings_dict(data)
        prefs = {
            "dark": d["ui_theme"] == "Dark",
            "record": d["record_log"],
            "autoBackup": d["auto_save_backup"],
            "refresh": d["time_plot_refresh_ms"],
            "lastN": (
                0 if d["time_plot_history_mode"] == "All data" else d["time_plot_history_points"]
            ),
            "markers": d["time_plot_marker_mode"] == "On",
            "font": d["ui_font_family"],
            "scale": max(85, min(125, d["ui_font_size"] * 10)),
            "openPanel": d["show_front_panel_on_start"],
        }
        data = {"Classic defaults": data}
    presets = []
    skipped = []
    for name, value in data.items():
        try:
            if not name.strip():
                raise ValueError("Missing preset name.")
            if not isinstance(value, dict):
                raise ValueError("Expected a preset object.")
            entry = _classic(value)
        except (ValueError, OverflowError, RecursionError) as exc:
            skipped.append({"name": name, "reason": str(exc)})
        else:
            presets.append({"name": name, **entry})
    if not presets and not review:
        raise ValueError("\n".join(f"{e['name']} — {e['reason']}" for e in skipped))
    return {"presets": presets, "skipped": skipped, "prefs": prefs if presets else {}}
