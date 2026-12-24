from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

from happymeasure.engine.tools import migrate
from keith_ivt.data.settings import AppSettings, sanitize_settings_dict
from keith_ivt.diagnostics.hardware_self_test import _supported_identity

ROOT = Path(__file__).resolve().parents[2]


def test_import_preserves_safety_preferences_without_changing_desktop_update_policy():
    for value in (True, False):
        settings = AppSettings(
            auto_save_backup=value, record_log=value, check_updates_on_startup=value
        )
        prefs = migrate(json.dumps(asdict(settings)))["prefs"]
        assert prefs["autoBackup"] is value and prefs["record"] is value
        assert not any("update" in key.lower() for key in prefs)


def test_new_data_safety_preferences_default_on_for_older_settings() -> None:
    sanitized = sanitize_settings_dict({"default_port": "COM9"})
    assert sanitized["auto_save_backup"] is True
    assert sanitized["record_log"] is True


def test_plot_layout_settings_match_actual_ui_choices() -> None:
    assert sanitize_settings_dict({"default_plot_layout": "Auto"})["default_plot_layout"] == "Auto"
    assert (
        sanitize_settings_dict({"default_plot_layout": "Horizontal"})["default_plot_layout"]
        == "Horizontal"
    )
    assert (
        sanitize_settings_dict({"default_plot_layout": "Vertical"})["default_plot_layout"]
        == "Vertical"
    )


def test_hardware_diagnostic_model_check_uses_actual_idn_model_field() -> None:
    assert _supported_identity("KEITHLEY INSTRUMENTS INC.,MODEL 2400,TESTSERIAL,A01")
    assert _supported_identity("KEITHLEY INSTRUMENTS INC.,MODEL 2401,TESTSERIAL,B02")
    assert _supported_identity("KEITHLEY INSTRUMENTS INC.,MODEL 2410,TESTSERIAL,C01")
    assert not _supported_identity("OTHER,MODEL 2401,TESTSERIAL,B02")
    assert not _supported_identity("KEITHLEY INSTRUMENTS INC.,MODEL 2450,SERIAL2401,1.0")
    assert not _supported_identity("KEITHLEY INSTRUMENTS INC.,MODEL 9999,SERIAL2400,1.0")
    assert not _supported_identity("KEITHLEY 2401")


def test_ci_has_core_and_version_policy_gates_without_desktop_map() -> None:
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert 'pip install -e ".[dev]"' in ci
    assert "python -m mypy src/keith_ivt src/happymeasure" in ci
    assert "tests/common tests/happymeasure" in ci
    assert "check_version_sequence.py" in ci
    assert "fetch-depth: 0" in ci
    assert "src/map_reconstruction" not in ci
    assert "tests/map_reconstruction" not in ci
    assert "PySide6" not in ci
