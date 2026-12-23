"""Readouts must describe samples and commands without implying a hardware check."""

from __future__ import annotations

from queue import Queue
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult
from keith_ivt.ui.app_state import AppAction, AppState
from keith_ivt.ui.app_state_bridge import AppStateBridgeMixin
from keith_ivt.ui.backup_preference import AutoBackupPreferenceMixin
from keith_ivt.ui.measurement_semantics import MeasurementSemanticsMixin
from keith_ivt.ui.shutdown_safety import ShutdownSafetyMixin
from keith_ivt.ui.status_bar import StatusBarMixin
from keith_ivt.ui.sweep_controller import SweepControllerMixin


class _Base:
    def _on_mode_changed(self, *_args):
        pass


class _Monitor(
    MeasurementSemanticsMixin,
    StatusBarMixin,
    AppStateBridgeMixin,
    ShutdownSafetyMixin,
    AutoBackupPreferenceMixin,
    SweepControllerMixin,
    _Base,
):
    def __init__(self):
        self.app_state = AppState()
        self.mode = Mock()
        self.mode.get.return_value = "VOLT"
        self._live_config = None
        self._live_points = []
        self._x_data = []
        self._y_data = []
        self._queue = Queue()
        self._measurement_xy = Mock()
        self.root = Mock()
        self.settings = SimpleNamespace(auto_save_backup=False)
        self._front_panel_window = None
        self._refresh_live_monitor = Mock()
        self._datasets = Mock()
        self._refresh_trace_list = Mock()
        self._redraw_all_plots = Mock()
        self.backup_text = Mock()
        self.log_event = Mock()
        self._stop_event = Mock()
        self._pause_event = Mock()
        self._live_plot_refresh_due = Mock(return_value=False)
        self._update_run_button_states = Mock()
        self.measurement_status_text = Mock()
        self._clear_live_readout()

    def _set_run_state(self, state):
        self._run_state = state

    def begin(self, simulated=False, mode=SweepMode.VOLTAGE_SOURCE, off=True):
        assert self.app_state.dispatch(AppAction.CONNECT_START)
        assert self.app_state.dispatch(
            AppAction.CONNECT_SIMULATED if simulated else AppAction.CONNECT_SUCCESS
        )
        self.mode.get.return_value = mode.value
        self._live_config = SweepConfig(
            mode,
            0,
            0,
            1,
            0.01,
            sweep_kind=SweepKind.CONSTANT_TIME,
            fast_acquisition=True,
            constant_value=0,
            output_off_after_run=off,
            debug=simulated,
        )
        self._run_state = "running"
        self._clear_live_readout()


def test_detached_panel_never_claims_output_and_tracks_live_monitor():
    app = _Monitor()
    app._front_panel_window = Mock()
    app._front_panel_output_indicator = Mock()
    app._front_panel_measure_indicator = Mock()
    app._front_panel_main_value = Mock()
    app._front_panel_sub_value = Mock()
    app._front_panel_meta = Mock()
    app._refresh_live_measurement_status()
    indicator = app._front_panel_output_indicator.configure
    assert indicator.call_args.kwargs["text"] == "OUTPUT   Unknown"
    assert app._live_readout().measured == "-- A"
    app.begin()
    assert app._live_readout().measured == "-- A"
    assert app._live_readout().source == "-- V"
    app._refresh_live_monitor.reset_mock()
    for i in range(1, 4):
        app._on_point_thread(SweepPoint(0.0, i * 1e-6), i, 0)
    app._process_queue()
    app._refresh_live_monitor.assert_called_once_with()
    assert indicator.call_args.kwargs["text"] == "OUTPUT   ON requested"
    assert app._live_readout().source == "0 V"
    assert app._live_readout().measured == "+3.0000 μA"
    app.toggle_pause()
    reading = app._live_readout()
    assert reading.last and reading.measured_label == "Last current"
    assert reading.output == "Hold · unverified" and reading.warning
    app.abort_sweep()
    assert app._live_readout().output == "OFF pending"
    assert app._live_readout().measured == reading.measured
    assert app._front_panel_window is not None


@pytest.mark.parametrize("stop,off", [(True, False), (False, True), (False, False)])
def test_terminal_batch_uses_actual_last_point_and_preserves_its_limit(stop, off):
    app = _Monitor()
    app.begin(mode=SweepMode.CURRENT_SOURCE, off=off)
    if stop:
        app.abort_sweep()
    app._refresh_live_monitor.reset_mock()
    point = SweepPoint(0.0, 0.003)
    app._on_point_thread(point, 1, 0)
    app._queue.put(("complete", SweepResult(app._live_config, [point])))
    app._process_queue()
    app._refresh_live_monitor.assert_called_once_with()
    app.compliance = Mock()
    app.compliance.get.return_value = 10
    last = app._live_readout()
    assert last.source_label == "Set I" and last.source == "0 A"
    assert last.last and last.measured_label == "Last voltage"
    assert last.measured == "+3.0000 mV" and last.limit == "+10.000 mV"
    assert last.output == ("OFF requested" if stop or off else "Unverified")
    app.mode.get.return_value = "VOLT"
    app._on_mode_changed()
    assert app._live_readout().measured == "-- A"
    assert not app._live_readout().last


def test_error_preserves_partial_measurement_with_unverified_output(monkeypatch):
    app = _Monitor()
    app.begin()
    monkeypatch.setattr("keith_ivt.ui.sweep_controller.messagebox.showerror", Mock())
    app._refresh_live_monitor.reset_mock()
    app._on_point_thread(SweepPoint(0, 0), 1, 0)
    app._queue.put(("error", RuntimeError("output off failed")))
    app._process_queue()
    app._refresh_live_monitor.assert_called_once_with()
    reading = app._live_readout()
    assert app._run_state == "idle"
    assert reading.last and reading.measured == "0 A"
    assert reading.warning and reading.output == "Unverified"
    app.app_state.dispatch(AppAction.DISCONNECT)
    app._clear_live_readout()
    assert app._live_readout().measured == "-- A"
    assert app._live_readout().output == "Unknown"


def test_simulation_and_non_live_range_fields():
    app = _Monitor()
    app.begin(simulated=True)
    app._on_point_thread(SweepPoint(0, 0.001), 1, 0)
    app._process_queue()
    assert app._live_readout().output == "SIM · active"
    for name in ("mode_value", "actual_value", "change_value", "combo"):
        setattr(app, "_front_panel_range_" + name, Mock())
    app.auto_measure_range = Mock()
    app.auto_measure_range.get.return_value = True
    app._front_panel_settle_entry = Mock()
    app._front_panel_discard_entry = Mock()
    for state, expected in [
        ("running", "disabled"),
        ("paused", "disabled"),
        ("stopping", "disabled"),
        ("stopped", "normal"),
    ]:
        app._run_state = state
        app._refresh_front_panel_range_widgets()
        app._front_panel_settle_entry.configure.assert_called_with(state=expected)
        app._front_panel_discard_entry.configure.assert_called_with(state=expected)


def test_pause_after_a_queued_final_reading_does_not_leave_output_on_hold():
    app = _Monitor()
    app.begin()
    point = SweepPoint(0.0, 0.0007)
    app._on_point_thread(point, 1, 1)
    app._queue.put(("complete", SweepResult(app._live_config, [point])))
    app.toggle_pause()
    assert app._run_state == "paused"
    app._process_queue()
    assert app._run_state == "completed"
    assert app.app_state.can_start_sweep()
    assert not app.app_state.pause_requested
    assert app._live_readout().output == "OFF requested"
    assert app._live_readout().last
