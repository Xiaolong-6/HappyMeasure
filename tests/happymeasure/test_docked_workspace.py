"""Instrument UI boundary checks. No serial driver is opened by these tests."""

from dataclasses import replace
import os
from tkinter import messagebox
from unittest.mock import Mock

import pytest

from keith_ivt.core.current_range import CurrentRangeState
from keith_ivt.models import (
    SweepConfig,
    SweepKind,
    SweepMode,
    source_values_for_config,
    validate_config,
)
from keith_ivt.ui.workbench.engineering import parse_quantity
from keith_ivt.ui.workbench.plan_size import confirm_large_plan, step_count, timed_count
from keith_ivt.ui.workbench.presentation import range_caption
from keith_ivt.ui.workbench.shell import Placement

STEP = SweepConfig(SweepMode.VOLTAGE_SOURCE, -0.2, 0.65, 0.01, 0.001)
TIME = replace(STEP, sweep_kind=SweepKind.CONSTANT_TIME, custom_acquisition=True)


def test_dock_requires_enough_space_for_plot_and_scales_with_font():
    dock = Placement.resolve("Sweep", 1360, 9, False)
    assert dock.dock > 340 and 1360 - dock.dock > 900
    assert not Placement.resolve("Sweep", 760, 9, False).can_split
    assert not Placement.resolve("Sweep", 1100, 15, False).can_split
    assert not Placement.resolve("Sweep", 1360, 9, True).dock
    assert not Placement.resolve("Hardware", 1920, 9, False).dock


def test_range_telemetry_never_crosses_measurement_or_trace_boundaries():
    snap = CurrentRangeState(True, actual_range_A=1e-4)
    for recorded, telemetry, expected in (
        (True, True, "Initial range   Auto"),
        (False, False, "Auto   ·   Unmonitored"),
        (False, True, "Range   100 μA"),
    ):
        assert (
            range_caption(STEP, recorded=recorded, telemetry=telemetry, snapshot=snap) == expected
        )
    cfg = replace(STEP, mode=SweepMode.CURRENT_SOURCE, auto_measure_range=False, measure_range=2)
    assert (
        range_caption(cfg, recorded=False, telemetry=True, snapshot=snap) == "Range setting   2 V"
    )


@pytest.mark.parametrize(
    ("config", "error"),
    [
        (replace(TIME, duration_s=parse_quantity("0 ms", "s")), "Duration must be positive"),
        (replace(TIME, interval_s=parse_quantity("-1 ms", "s")), "Interval must be positive"),
        (replace(TIME, trigger_delay_s=parse_quantity("-10 µs", "s")), "Trigger delay"),
        (replace(TIME, digital_filter_count=0), "Digital filter count"),
        (replace(TIME, sweep_kind=SweepKind.STEP), "only for Time"),
    ],
)
def test_bad_timing_or_profile_never_passes_config_validation(config, error):
    with pytest.raises(ValueError, match=error):
        validate_config(config)


def test_estimates_do_not_generate_points_or_change_the_program(monkeypatch):
    assert step_count(0.65, -0.2, -0.01) == len(source_values_for_config(STEP))
    assert timed_count(TIME.duration_s, TIME.interval_s) == len(source_values_for_config(TIME))
    single = replace(STEP, start=0.65, hysteresis=True)
    assert step_count(single.start, single.stop, single.step) == 1
    assert source_values_for_config(single) == [0.65]
    with pytest.raises(ValueError, match="too small"):
        step_count(1, 2, parse_quantity("1 aV", "V"))
    ask = Mock(return_value=False)
    monkeypatch.setattr(messagebox, "askokcancel", ask)
    assert confirm_large_plan(STEP)
    assert confirm_large_plan(replace(TIME, continuous_time=True, interval_s=1e-12))
    assert confirm_large_plan(
        replace(TIME, custom_acquisition=False, fast_acquisition=True, interval_s=1e-12)
    )
    ask.assert_not_called()
    assert not confirm_large_plan(replace(STEP, step=parse_quantity("1 nV", "V")))
    assert ask.call_args.kwargs["default"] == messagebox.CANCEL
    assert not confirm_large_plan(replace(TIME, duration_s=1e7))


@pytest.mark.skipif(os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1", reason="Needs a desktop")
def test_dock_expansion_preserves_edit_and_cancel_keeps_output_off(tmp_path, monkeypatch):
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app,
        "load_settings",
        lambda: AppSettings(default_debug=True, check_updates_on_startup=False),
    )
    app = simple_app.SimpleKeithIVtApp()
    worker = Mock()
    errors = []
    app.root.report_callback_exception = lambda t, v, tb: errors.append(v)
    try:
        monkeypatch.setattr(app, "_run_sweep_thread", worker)
        app.root.geometry("1360x820")
        app.root.update()
        app.connect_btn.invoke()
        app.current_content.winfo_children()[0].setup.invoke()
        app.root.update()
        assert app.bench.placement.dock
        editor = app._program_editor
        field = editor.step_row[1]
        field.delete(0, "end")
        field.insert(0, "1 nV")
        app.root.update()
        assert "Approx." in app.points_text.get()
        for width, expand in ((1360, True), (1360, False), (760, False), (1360, False)):
            if expand != app.bench.expanded:
                app.expand_button.invoke()
            app.root.geometry(f"{width}x740")
            app.root.update()
            assert bool(app.review_frame.winfo_ismapped()) == (not expand and width == 1360)
            assert app._program_editor is editor and app.step.get() == 1e-9
            assert app.action_bar.winfo_ismapped()
        monkeypatch.setattr(messagebox, "askokcancel", lambda *a, **k: False)
        app.start_btn.invoke()
        assert app._run_state == "idle"
        assert not app._live_config
        worker.assert_not_called()
        app.discard_button.invoke()
        assert app.step.get() != 1e-9
        assert not errors
    finally:
        app.root.destroy()


def test_key_changes_compare_selected_snapshot_without_rounding_or_overwriting():
    from keith_ivt.ui.workbench.presentation import Program
    from keith_ivt.ui.workbench.comparison import differences

    previous = Program.from_config(replace(STEP, device_name="Device 02"))
    new = replace(previous, name="Device 03", stop=0.7, step=0.005, compliance=0.002)
    assert differences(previous, new) == [
        ("Device", "Device 02", "Device 03"),
        ("Compliance", "1 mA", "2 mA"),
        ("Stop", "650 mV", "700 mV"),
        ("Step", "10 mV", "5 mV"),
    ]
    assert previous.stop == 0.65
    assert not differences(new, new)
    timed = Program.from_config(TIME)
    assert differences(timed, replace(timed, continuous=True)) == [
        ("Duration", "10 s", "Until STOP")
    ]
