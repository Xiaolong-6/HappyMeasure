"""Classic close and backup paths using a simulated window and local test storage."""

from datetime import datetime
from queue import Queue
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from keith_ivt.data import backup
from keith_ivt.data.dataset_store import DatasetStore
from keith_ivt.data.importers import load_csv
from keith_ivt.models import SweepConfig, SweepMode, SweepPoint, SweepResult
from keith_ivt.ui import backup_preference, shutdown_safety, sweep_controller, trace_panel


def _result(value=1e-6):
    config = SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 1, 0.1, 0.001, debug=True)
    return SweepResult(config, [SweepPoint(0.0, value)])


class _Window(
    shutdown_safety.ShutdownSafetyMixin,
    backup_preference.AutoBackupPreferenceMixin,
    sweep_controller.SweepControllerMixin,
    trace_panel.TracePanelMixin,
):
    def __init__(self):
        self._run_state = "stopping"
        self._stop_requested = True
        self._close_after_sweep = True
        self._datasets = DatasetStore()
        self._live_points = []
        self._x_data = []
        self._y_data = []
        self.settings = SimpleNamespace(auto_save_backup=True)
        self.root = Mock()
        self.backup_text = Mock()
        self.log_event = Mock()
        self._retain_last_reading = Mock()
        self._refresh_trace_list = Mock()
        self._redraw_all_plots = Mock()
        self._close_auto_front_panel_popup = Mock()
        self._refresh_live_measurement_status = Mock()
        self._mark_last_save = Mock()

    def _set_run_state(self, state):
        self._run_state = state


def test_identical_clock_reads_create_two_complete_backups(monkeypatch, tmp_path):
    clock = Mock()
    clock.now.return_value = datetime(2026, 1, 1, 12, 30, 1)
    monkeypatch.setattr(backup, "datetime", clock)
    a = backup.autosave_result(_result(), tmp_path)
    b = backup.autosave_result(_result(2e-6), tmp_path)
    assert a != b
    assert set(tmp_path.iterdir()) == {a, b}
    assert [load_csv(p)[0].points[0].measured_value for p in (a, b)] == [1e-6, 2e-6]


def test_failed_classic_flush_leaves_no_visible_or_partial_file(monkeypatch, tmp_path):
    existing = backup.autosave_result(_result(), tmp_path)
    monkeypatch.setattr(backup.os, "fsync", Mock(side_effect=OSError("disk full")))
    with pytest.raises(OSError, match="disk full"):
        backup.autosave_result(_result(2e-6), tmp_path)
    assert list(tmp_path.iterdir()) == [existing]
    assert load_csv(existing)[0].points[0].measured_value == 1e-6


def test_stop_close_fails_safely_until_user_retries_successfully(monkeypatch, tmp_path):
    app = _Window()
    failed = Mock(side_effect=OSError("disk full"))
    monkeypatch.setattr(backup_preference, "autosave_result", failed)
    app._handle_complete(_result())
    app.root.destroy.assert_not_called()
    assert app._close_after_sweep is False
    assert app._last_backup_path is None
    assert app._last_result.state == app._datasets.all()[0].result.state == "stopped"
    monkeypatch.setattr(shutdown_safety, "autosave_result", failed)
    monkeypatch.setattr(shutdown_safety.messagebox, "askretrycancel", lambda *a, **kw: False)
    app._request_safe_close()
    app.root.destroy.assert_not_called()
    failed.assert_called_once()
    monkeypatch.setattr(shutdown_safety.messagebox, "askretrycancel", lambda *a, **kw: True)
    monkeypatch.setattr(shutdown_safety.messagebox, "showerror", Mock())
    app._request_safe_close()
    app.root.destroy.assert_not_called()
    assert failed.call_count == 2
    monkeypatch.setattr(
        shutdown_safety, "autosave_result", lambda r: backup.autosave_result(r, tmp_path)
    )
    app._request_safe_close()
    app.root.destroy.assert_called_once()
    assert not backup_preference.pending_backups(app)
    assert load_csv(app._last_backup_path)[0].state == "stopped"


def test_disabled_auto_backup_never_silently_discards_stop_on_close(monkeypatch, tmp_path):
    app = _Window()
    app.settings.auto_save_backup = False
    autosave = Mock()
    monkeypatch.setattr(backup_preference, "autosave_result", autosave)
    app._handle_complete(_result())
    autosave.assert_not_called()
    app.root.destroy.assert_not_called()
    destination = tmp_path / "alternate.csv"
    monkeypatch.setattr(trace_panel.filedialog, "asksaveasfilename", lambda **kw: destination)
    app.save_last_csv()
    app._request_safe_close()
    app.root.destroy.assert_called_once()
    assert load_csv(destination)[0].state == "stopped"


def test_completed_data_persists_true_state_before_close(monkeypatch, tmp_path):
    app = _Window()
    app._stop_requested = False
    app._run_state = "running"
    app._close_after_sweep = False
    monkeypatch.setattr(
        backup_preference, "autosave_result", lambda r: backup.autosave_result(r, tmp_path)
    )
    app._handle_complete(_result())
    assert load_csv(app._last_backup_path)[0].state == "completed"


def test_error_partial_remains_pending_when_new_result_succeeds(monkeypatch, tmp_path):
    app = _Window()
    app._live_config = _result().config
    app._live_points = _result().points
    monkeypatch.setattr(shutdown_safety, "autosave_result", Mock(side_effect=OSError("disk full")))
    partial = app._rescue_partial_result(RuntimeError("read failed\ndetail"))
    assert partial.error == "read failed" and partial.state == "error"
    monkeypatch.setattr(
        backup_preference, "autosave_result", lambda r: backup.autosave_result(r, tmp_path)
    )
    app._handle_complete(_result(2e-6))
    app.root.destroy.assert_not_called()
    assert list(backup_preference.pending_backups(app).values()) == [partial]
    destination = tmp_path / "all.csv"
    monkeypatch.setattr(trace_panel.filedialog, "asksaveasfilename", lambda **kw: destination)
    app.save_all_traces()
    assert not backup_preference.pending_backups(app)
    app._request_safe_close()
    app.root.destroy.assert_called_once()
    assert {r.state for r in load_csv(destination)} == {"error", "stopped"}


def test_successful_stop_on_close_does_not_reschedule_destroyed_tk(monkeypatch, tmp_path):
    app = _Window()
    app._queue = Queue()
    app._queue.put(("complete", _result()))
    monkeypatch.setattr(
        backup_preference, "autosave_result", lambda r: backup.autosave_result(r, tmp_path)
    )
    app._process_queue()
    app.root.destroy.assert_called_once()
    app.root.after.assert_not_called()
    assert load_csv(app._last_backup_path)[0].state == "stopped"


@pytest.mark.parametrize("outcome", ["completed", "stopped", "error"])
def test_idle_close_guards_every_unsaved_nonempty_trace(monkeypatch, outcome):
    app = _Window()
    app._close_after_sweep = False
    app.settings.auto_save_backup = False
    if outcome == "error":
        app._live_config = _result().config
        app._live_points = _result().points
        app._rescue_partial_result(RuntimeError("read failed"))
        app._run_state = "idle"
    else:
        app._stop_requested = outcome == "stopped"
        if not app._stop_requested:
            app._run_state = "running"
        app._handle_complete(_result())
    pending = backup_preference.pending_backups(app)
    assert [r.state for r in pending.values()] == [outcome]
    prompt = Mock(return_value=False)
    monkeypatch.setattr(shutdown_safety.messagebox, "askretrycancel", prompt)
    app._request_safe_close()
    prompt.assert_called_once()
    app.root.destroy.assert_not_called()
    backup_preference.mark_exported(app, app._last_result)
    app._request_safe_close()
    app.root.destroy.assert_called_once()
