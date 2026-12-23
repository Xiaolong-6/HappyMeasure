"""Engineering quantities are a UI convenience. Validate and persist in SI only."""

from __future__ import annotations

import os
from tkinter import messagebox, simpledialog
from unittest.mock import Mock

import pytest

from keith_ivt.ui.workbench.engineering import format_quantity, parse_quantity


@pytest.mark.parametrize(
    ("text", "unit", "expected"),
    [
        ("1 mA", "A", 0.001),
        ("25uA", "A", 25e-6),
        ("25µA", "A", 25e-6),
        ("25 μA", "A", 25e-6),
        ("−100mV", "V", -0.1),
        (" -1.5e+3 mV ", "V", -1.5),
        ("5.25 ms", "s", 0.00525),
        ("2.4e-4", "V", 2.4e-4),
        ("+.5 V", "V", 0.5),
        ("2 MA", "A", 2e6),
        ("1.", "", 1),
    ],
)
def test_unit_input_in_base_units(text, unit, expected):
    assert parse_quantity(text, unit) == expected


@pytest.mark.parametrize(
    "text",
    [
        "",
        "-",
        "1 m",
        "1a",
        "20 mV",
        "1 m A",
        "1..0",
        "nan",
        "-inf",
        "1e320",
        "1e-322 mA",
        "0x10",
        "0,25",
        "1 A 2 A",
    ],
)
def test_bad_unit_input_never_means_zero_or_an_old_setpoint(text):
    with pytest.raises(ValueError):
        parse_quantity(text, "A")


def test_entry_formatting_round_trips_the_actual_float():
    assert format_quantity(1e-3, "A") == "1 mA"
    assert format_quantity(0.65, "V") == "650 mV"
    for value in (0.0, -0.0, 0.1, 0.12345678901234568, 0.3, -1.06e-11, 5e-324, 1.7e308):
        for unit in ("A", "V", "s", ""):
            assert parse_quantity(format_quantity(value, unit), unit) == value
    with pytest.raises(ValueError):
        parse_quantity("1 mA", "")


@pytest.fixture
def bench(monkeypatch, tmp_path):
    if os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1":
        pytest.skip("Requires a Tk desktop")
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app
    from keith_ivt.ui.app_state import AppAction

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app,
        "load_settings",
        lambda: AppSettings(default_debug=True, check_updates_on_startup=False),
    )
    app = simple_app.SimpleKeithIVtApp()
    errors = []
    app.root.report_callback_exception = lambda _type, value, _tb: errors.append(value)
    try:
        app.app_state.dispatch(AppAction.CONNECT_SIMULATED, device_id="SIM", device_model="sim")
        app._refresh_capability_widgets()
        app._show_nav("Sweep")
        app.root.update()
        yield app
        app.root.update()
    finally:
        app.root.destroy()
    assert not errors


def enter(widget, value):
    widget.delete(0, "end")
    widget.insert(0, value)


def test_si_entry_live_snapshot_and_mode_change(bench):
    app = bench
    editor = app._program_editor
    enter(editor.start_row[1], "-100mV")
    enter(editor.step_row[1], "25mV")
    enter(app.compliance_row[1], "25 μA")
    enter(app.delay_row[1], "3 ms")
    cfg = app._make_config()
    assert (cfg.start, cfg.step, cfg.compliance, cfg.delay_s) == (-0.1, 0.025, 25e-6, 0.003)
    assert app._current_preset_snapshot()["sweep"]["compliance"] == cfg.compliance
    assert app._current_settings().default_compliance == cfg.compliance
    app.mode.set("CURR")
    app.root.update()
    enter(app.compliance_row[1], "3500mV")
    enter(editor.start_row[1], "-25uA")
    assert app._make_config().compliance == 3.5
    assert app._make_config().start == -25e-6
    app.compliance_row[1].event_generate("<FocusOut>")
    assert app.compliance_row[1].get() == "3.5 V"


def test_invalid_paste_blocks_start_and_persistence_across_remounts(bench, monkeypatch):
    from keith_ivt.ui import settings_preset_actions

    app = bench
    error = Mock()
    runner = Mock()
    save = Mock()
    monkeypatch.setattr(messagebox, "showerror", error)
    monkeypatch.setattr(simpledialog, "askstring", lambda *_args, **_kw: "trial")
    monkeypatch.setattr(app, "_run_sweep_thread", runner)
    monkeypatch.setattr(settings_preset_actions, "save_preset", save)
    entry = app.compliance_row[1]
    app.root.clipboard_clear()
    app.root.clipboard_append("1 mV")
    entry.delete(0, "end")
    entry.event_generate("<<Paste>>")
    assert entry.get() == "1 mV"
    app.start_sweep()
    runner.assert_not_called()
    assert "Compliance" in error.call_args.args[1]
    entry.event_generate("<FocusOut>")
    assert entry.instate(["invalid"])
    assert entry.get() == "1 mV"
    app._show_nav("Preset")
    app.save_named_preset_dialog()
    save.assert_not_called()
    assert "Compliance" in error.call_args.args[1]
    app.review_and_save_settings()
    assert "Compliance" in error.call_args.args[1]
    with pytest.raises(ValueError, match="Compliance"):
        app._make_config()
    app._show_nav("Sweep")
    assert app.compliance_row[1].get() == "1 mV"
    enter(app.compliance_row[1], "1 mA")
    assert app._make_config().compliance == 0.001
    assert app.compliance_row[1].instate(["!invalid"])


def test_bad_delay_cannot_leak_into_profile_memory_or_presets(bench, monkeypatch):
    app = bench
    monkeypatch.setattr(messagebox, "showerror", Mock())
    app.sweep_kind.set("TIME")
    enter(app.delay_row[1], "2 A")
    app.acquisition_profile.set("Fast")
    app._on_acquisition_profile_changed()
    assert app.acquisition_profile.get() == "Standard"
    assert app._pre_fast_nplc is None and app._pre_fast_delay_s is None
    enter(app.delay_row[1], "50 ms")
    app.acquisition_profile.set("Custom")
    app._on_acquisition_profile_changed()
    enter(app.trigger_delay_entry, "2 V")
    with pytest.raises(ValueError, match="Trigger delay"):
        app._current_preset_snapshot()
    enter(app.trigger_delay_entry, "25 ms")
    assert app._current_preset_snapshot()["sweep"]["acquisition"]["trigger_delay_s"] == 0.025


def test_bad_custom_input_cannot_keep_unsupported_profile_active(bench, monkeypatch):
    from keith_ivt.drivers.base import DriverCapabilities

    app = bench
    monkeypatch.setattr(messagebox, "showerror", Mock())
    app.sweep_kind.set("TIME")
    app.acquisition_profile.set("Custom")
    app._on_acquisition_profile_changed()
    enter(app.trigger_delay_entry, "3 mV")
    app._show_nav("Hardware")
    app.debug.set(False)
    app._connected = True
    app._active_capabilities = DriverCapabilities(
        name="Standard-only", vendor="Example", model_family="synthetic"
    )
    app._refresh_capability_widgets()
    assert app.acquisition_profile.get() == "Standard"
    assert not app._make_config().custom_acquisition
    app.debug.set(True)
    app._refresh_capability_widgets()
    app.acquisition_profile.set("Custom")
    app._on_acquisition_profile_changed()
    with pytest.raises(ValueError, match="Trigger delay"):
        app._make_config()


def test_range_units_track_confirmed_direction_and_revert_on_discard(bench):
    app = bench
    assert app.source_range_row[1].get().endswith(" V")
    app.mode.set("CURR")
    app.root.update()
    assert app.source_range_row[1].get().endswith(" A")
    assert app.measure_range_row[1].get().endswith(" V")
    enter(app.compliance_row[1], "35 uA")
    assert app.compliance_row[1].instate(["invalid"])
    app._discard_edits()
    app._show_nav("Sweep")
    app.root.update()
    assert app.source_range_row[1].get().endswith(" V")
    assert app.measure_range_row[1].get().endswith(" A")
    assert not app.compliance_row[1].instate(["invalid"])
    app._make_config()


def test_explicit_preset_quantities_supersede_fast_and_custom_edit_memory(bench):
    app = bench
    app.sweep_kind.set("TIME")
    app.acquisition_profile.set("Custom")
    app._on_acquisition_profile_changed()
    enter(app.delay_row[1], "10 ms")
    enter(app.trigger_delay_entry, "20 ms")
    preset = app._current_preset_snapshot()
    enter(app.delay_row[1], "50 ms")
    enter(app.trigger_delay_entry, "75 ms")
    app.acquisition_profile.set("Fast")
    app._on_acquisition_profile_changed()
    assert app._apply_preset_snapshot(preset)
    config = app._make_config()
    assert config.delay_s == 0.01
    assert config.trigger_delay_s == 0.02
