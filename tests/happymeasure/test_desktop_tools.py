"""Desktop planning, settings review and diagnostic interlocks. No real port is used."""

import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from happymeasure.engine import Session, tools
from keith_ivt.data.presets import default_sweep_preset
from keith_ivt.version import VERSION

BASE = dict(debug=True, mode="VOLT", start=0, stop=1, step=0.3, compliance=0.001)


def test_preview_preserves_one_sample_peak_and_step_endpoint(tmp_path):
    session = Session(tmp_path)
    step = session.dispatch({"op": "preview", "config": BASE})
    assert step["last"] == pytest.approx(0.9)
    assert step["total"] == 4
    pulse = dict(
        BASE,
        sweep_kind="ADAPTIVE",
        adaptive_segments="0, 0.1, 0.001\n1, 1, 1\n-0.099, -0.001, 0.001",
    )
    plan = session.dispatch({"op": "preview", "config": pulse})
    assert plan["total"] == 201
    assert max(plan["values"]) == plan["max"] == 1
    assert min(plan["values"]) == plan["min"] == pytest.approx(-0.099)
    assert plan["positions"][plan["values"].index(1)] == 101
    assert plan["positions"] == sorted(set(plan["positions"]))
    assert len(plan["values"]) <= 102


def test_diagnostics_require_disconnected_session_explicit_dut_and_known_port(
    tmp_path, monkeypatch
):
    s = Session(tmp_path)
    monkeypatch.setattr(tools, "available_serial_ports", lambda: ["COM7"])
    probe = Mock(return_value=SimpleNamespace(overall="PASS", to_text=lambda: "Result"))
    monkeypatch.setattr(tools, "run_hardware_self_test", probe)
    msg = dict(op="diagnostic", port="COM7", baud=9600, noDut=True)
    s.dispatch({"op": "connect", "config": BASE})
    with pytest.raises(ValueError, match="Disconnect"):
        s.dispatch(msg)
    s.dispatch({"op": "disconnect"})
    for bad in (dict(noDut=1), dict(noDut=False), dict(port="COM4"), dict(baud=1)):
        with pytest.raises(ValueError):
            s.dispatch({**msg, **bad})
    probe.assert_not_called()
    assert s.dispatch(msg) == {"status": "PASS", "report": "Result"}
    probe.assert_called_once_with("COM7", 9600)


def test_manual_release_check_only_returns_status(tmp_path, monkeypatch):
    check = Mock(return_value=dict(status="newer", latest_version="v2.1", message="update"))
    monkeypatch.setattr(tools, "check_github_release", check)
    reply = Session(tmp_path).dispatch({"op": "updates"})
    check.assert_called_once_with("Xiaolong-6", "HappyMeasure", VERSION)
    assert reply == {"status": "newer", "message": "Available on GitHub Releases · v2.1"}


def test_migration_sanitizes_preferences_preserves_target_and_step_units(tmp_path):
    s = Session(tmp_path)
    s.dispatch({"op": "connect", "config": BASE})
    target = s.target
    legacy = dict(
        default_mode="CURR",
        default_start=0,
        default_stop=0.00001,
        default_step=0.000001,
        default_compliance=1,
        default_port="COM9",
        default_debug=False,
        ui_theme="Dark",
        ui_font_family="Verdana",
        ui_font_size=15,
        show_front_panel_on_start=True,
    )
    result = s.dispatch({"op": "migrate", "json": json.dumps(legacy)})
    assert result["prefs"]["scale"] == 125
    assert result["prefs"]["dark"] and result["prefs"]["openPanel"]
    config = result["presets"][0]["config"]
    assert config["debug"] and "port" not in config and s.target == target
    assert config["mode"] == "CURR" and config["stop"] == 1e-5
    assert s.dispatch({"op": "preview", "config": config})["total"] == 11
    s.shutdown()


def test_migration_accepts_named_time_and_adaptive_presets():
    timed = default_sweep_preset()
    timed["sweep"].update(
        kind="TIME",
        parameters=dict(constant_value=0.02, until_stop=True, duration_s=5, interval_s=0.5),
    )
    timed["sweep"]["acquisition"]["profile"] = "Fast"
    adaptive = default_sweep_preset()
    adaptive["sweep"].update(
        kind="ADAPTIVE", parameters=dict(segments="0,0.2,0.02", remove_duplicates=True)
    )
    reply = tools.migrate(json.dumps({"Fast trace": timed, "Segments": adaptive}))
    first, second = [entry["config"] for entry in reply["presets"]]
    assert not reply["prefs"]
    assert first["fast_acquisition"] and first["continuous_time"]
    assert first["constant_value"] == 0.02
    assert second["adaptive_segments"] == "0,0.2,0.02"


@pytest.mark.parametrize(
    "data",
    [
        {},
        [],
        {"unknown": 2},
        {"Bad": {"schema_version": 3}},
        {"default_mode": "OTHER"},
        {"default_mode": "CURR", "default_compliance": -0.1},
        {"default_mode": "VOLT", "default_stop": "oops"},
    ],
)
def test_invalid_classic_file_cannot_silently_substitute_source_or_limit(data):
    with pytest.raises(ValueError):
        tools.migrate(json.dumps(data))


@pytest.mark.parametrize(
    ("block", "key", "value"),
    [
        ("parameters", "until_stop", 0.5),
        ("parameters", "until_stop", None),
        ("hardware", "terminal", "FRONT?"),
        ("hardware", "sense_mode", "unknown"),
        ("sweep", "auto_measure_range", "on?"),
        ("sweep", "hysteresis", 2),
        ("acquisition", "digital_filter_count", 1.3),
        ("acquisition", "digital_filter_count", 0),
        ("acquisition", "digital_filter_count", True),
        ("acquisition", "trigger_delay_s", -1),
        ("acquisition", "trigger_delay_s", "NaN"),
        ("acquisition", "trigger_delay_s", False),
        ("acquisition", "profile", "SuperFast"),
        ("acquisition", "measurement_only_read", {}),
    ],
)
def test_invalid_classic_time_preset_never_becomes_a_different_program(block, key, value):
    preset = default_sweep_preset()
    sweep = preset["sweep"]
    sweep.update(kind="TIME", parameters=dict(constant_value=0.1, duration_s=10, interval_s=0.5))
    sweep["acquisition"]["profile"] = "Custom"
    target = preset[block] if block in preset else sweep[block]
    target[key] = value
    with pytest.raises(ValueError, match=key):
        tools.migrate(json.dumps({"Test": preset}))


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("default_constant_until_stop", 0.5),
        ("default_terminal", None),
        ("default_sense_mode", "?"),
        ("default_autorange", 123),
        ("auto_save_backup", "not a flag"),
    ],
)
def test_invalid_classic_flat_settings_rejected(field, value):
    data = dict(
        default_mode="VOLT",
        default_sweep_kind="TIME",
        default_constant_value=0.1,
        default_compliance=0.001,
        default_duration_s=10,
    )
    data[field] = value
    with pytest.raises(ValueError, match=field):
        tools.migrate(json.dumps(data))


def test_optional_time_parameters_missing_from_v2_remain_finite():
    preset = default_sweep_preset()
    preset["schema_version"] = 2
    preset["sweep"].update(kind="TIME", parameters=dict(constant_value=0.1, duration_s=10))
    preset["sweep"].pop("acquisition")
    preset["hardware"].update(terminal="FRONT", sense_mode="4W")
    config = tools.migrate(json.dumps({"Legacy": preset}))["presets"][0]["config"]
    assert config["duration_s"] == 10 and config["continuous_time"] is False
    assert config["terminal"] == "FRON" and config["sense_mode"] == "4W"
    assert config["fast_acquisition"] is False and config["custom_acquisition"] is False


@pytest.mark.parametrize("profile", ["Standard", "Fast", "Custom"])
def test_classic_time_preset_roundtrips_into_the_active_engine_with_si_values(profile, tmp_path):
    from keith_ivt.data.presets import save_preset

    preset = default_sweep_preset()
    sweep = preset["sweep"]
    sweep.update(
        kind="TIME",
        mode="CURR",
        compliance=1.5,
        parameters=dict(constant_value=-25e-6, duration_s=10, interval_s=0.5, until_stop=False),
    )
    advanced = dict(
        zero_refresh_before_run=False,
        autozero_during_run=True,
        digital_filter=True,
        digital_filter_count=5,
        concurrent_measurement=True,
        display_during_run=False,
        measurement_only_read=False,
        range_telemetry=True,
        source_write_each_sample=True,
        trigger_delay_s=0.004,
    )
    sweep["acquisition"]["profile"] = profile
    if profile == "Custom":
        sweep["acquisition"].update(advanced)
    file = save_preset("Probe", preset, tmp_path / "presets.json")
    reply = tools.migrate(file.read_text(encoding="utf-8"))
    (entry,) = reply["presets"]
    assert entry["name"] == "Probe"
    cfg = entry["config"]
    assert cfg["fast_acquisition"] == (profile == "Fast")
    assert cfg["custom_acquisition"] == (profile == "Custom")
    assert cfg["debug"] and "port" not in cfg and "baud_rate" not in cfg
    assert cfg["mode"] == "CURR" and cfg["constant_value"] == -25e-6
    assert cfg["compliance"] == 1.5
    if profile == "Custom":
        assert {k: cfg[k] for k in advanced} == advanced


def test_legacy_cache_options_cannot_enable_backups_or_override_time_window():
    file = dict(
        default_mode="VOLT",
        default_compliance=0.001,
        default_start=0,
        default_stop=1,
        default_step=0.1,
        cache_enabled=True,
        cache_interval_points=1,
        auto_save_backup=False,
        time_plot_history_mode="Last N points",
        time_plot_history_points=37,
        default_operator="Imported note",
    )
    reply = tools.migrate(json.dumps(file))
    assert reply["prefs"]["lastN"] == 37 and not reply["prefs"]["autoBackup"]
    assert reply["presets"][0]["config"]["operator"] == "Imported note"
    assert "cache_enabled" not in json.dumps(reply)


def test_migration_uses_segments_even_when_classic_expansion_exceeds_text_limit(tmp_path):
    from keith_ivt.data.settings import AppSettings, save_settings
    from keith_ivt.models import source_values_for_config

    table = "0, 1, 0.00005 # ascending"
    points = [i / 20_000 for i in range(20_001)]
    expanded = "values = " + repr(points)
    assert len(expanded) == 168_902
    settings = AppSettings(
        default_sweep_kind="ADAPTIVE",
        default_adaptive_segments=table,
        default_adaptive_logic=expanded,
    )
    path = save_settings(settings, tmp_path / "settings.json")
    original = path.read_bytes()
    (entry,) = tools.migrate(path.read_text(encoding="utf-8"))["presets"]
    assert entry["config"]["adaptive_segments"] == table
    assert entry["config"]["adaptive_logic"] == ""
    assert entry["total"] == len(points)
    assert source_values_for_config(tools.decode_config(entry["config"])) == points
    assert path.read_bytes() == original


@pytest.mark.parametrize("dedupe", [True, False])
def test_migration_keeps_segment_order_duplicates_and_reverse(dedupe):
    from keith_ivt.models import source_values_for_config

    preset = default_sweep_preset()
    preset["sweep"].update(
        kind="ADAPTIVE",
        hysteresis=True,
        parameters=dict(
            segments="0,1,0.5\n1,0,1",
            remove_duplicates=dedupe,
            logic="values = [99]" + " " * 100_000,
        ),
    )
    (entry,) = tools.migrate(json.dumps({"Table": preset}))["presets"]
    forward = [0, 0.5, 1] if dedupe else [0, 0.5, 1, 1, 0]
    expected = forward + forward[-2::-1]
    assert entry["config"]["adaptive_logic"] == ""
    assert entry["total"] == len(expected)
    assert source_values_for_config(tools.decode_config(entry["config"])) == expected


def test_migration_validates_only_active_sequence_without_substituting_a_fallback():
    preset = default_sweep_preset()
    params = dict(segments="  ", logic="values = [0, 0.5, 1]")
    preset["sweep"].update(kind="ADAPTIVE", parameters=params)
    (entry,) = tools.migrate(json.dumps({"Logic": preset}))["presets"]
    assert entry["config"]["adaptive_logic"] == params["logic"]
    assert entry["total"] == 3
    params.update(segments="0,1,0.5", logic=None)
    (entry,) = tools.migrate(json.dumps({"Table": preset}))["presets"]
    assert entry["total"] == 3 and not entry["config"]["adaptive_logic"]
    for table, logic, reason in [
        ("", None, "logic"),
        (None, "values = [0]", "segments"),
        ("", "values = [0]" + " " * 100_000, "adaptive_logic"),
        ("", "values = unknown(1)", "linspace"),
        ("0,1,0", "values = [0]", "step"),
        ("0,1,0.000001", "values = [0]", "exceeds"),
        ("# empty", "values = [0]", "at least one"),
    ]:
        params.update(segments=table, logic=logic)
        with pytest.raises(ValueError, match=reason):
            tools.migrate(json.dumps({"Logic": preset}))


def test_review_mixed_classic_presets_by_name_without_changing_original_or_session(tmp_path):
    from keith_ivt.data.presets import save_preset

    session = Session(tmp_path)
    session.dispatch({"op": "connect", "config": BASE})
    original_target = session.target
    step = default_sweep_preset()
    (only,) = tools.migrate(json.dumps({"default_mode": step}))["presets"]
    assert only["name"] == "default_mode" and only["config"]["sweep_kind"] == "STEP"
    archived = default_sweep_preset()
    archived["sweep"]["kind"] = "MANUAL_OUTPUT"
    file = save_preset("Archived manual", archived, tmp_path / "presets.json")
    save_preset("default_mode", step, file)
    save_preset("Good step", step, file)
    original = file.read_bytes()
    result = session.dispatch({"op": "migrate", "json": original.decode()})
    assert [p["name"] for p in result["presets"]] == ["default_mode", "Good step"]
    assert all(p["config"]["sweep_kind"] == "STEP" for p in result["presets"])
    (skipped,) = result["skipped"]
    assert skipped["name"] == "Archived manual" and "Manual output" in skipped["reason"]
    assert not result["prefs"] and original == file.read_bytes()
    assert session.target == original_target and not session.runs
    session.shutdown()


def test_migration_handles_invalid_entries_independently_and_reports_all_reasons():
    step = dict(
        default_mode="VOLT",
        default_compliance=0.01,
        default_start=0,
        default_stop=1,
        default_step=0.1,
    )
    bad = {
        "Invalid source": {**step, "default_step": "wrong"},
        "Missing limit": {**step, "default_compliance": None},
        "Zero limit": {**step, "default_compliance": 0},
        "Malformed": None,
        "   ": step,
    }
    result = tools.migrate(json.dumps({**bad, "Good": step}))
    assert [p["name"] for p in result["presets"]] == ["Good"]
    issues = {p["name"]: p["reason"] for p in result["skipped"]}
    assert "step" in issues["Invalid source"]
    assert "compliance" in issues["Missing limit"]
    assert "compliance" in issues["Zero limit"].lower()
    assert len(issues) == len(bad) and all(issues.values())
    with pytest.raises(ValueError, match="Invalid source"):
        tools.migrate(json.dumps(bad))


def test_review_with_no_valid_programs_cannot_apply_preferences(tmp_path):
    session = Session(tmp_path)
    invalid = json.dumps(
        dict(default_mode="VOLT", default_sweep_kind="MANUAL_OUTPUT", ui_theme="Dark")
    )
    review = session.dispatch({"op": "migrate", "json": invalid, "review": True})
    assert not review["presets"] and not review["prefs"]
    assert review["skipped"][0]["name"] == "Classic defaults"
    assert "Manual output" in review["skipped"][0]["reason"]
    with pytest.raises(ValueError, match="Manual output"):
        session.dispatch({"op": "migrate", "json": invalid})
