from __future__ import annotations

from queue import Queue
from unittest.mock import Mock, call

import pytest

from keith_ivt.data.exporters import save_csv
from keith_ivt.data.importers import load_csv
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult
from keith_ivt.ui.plot_panel import PlotPanelMixin
from keith_ivt.ui.plot_views import PlotView, xy_for_view
from keith_ivt.ui.app_state import AppState
from keith_ivt.ui.sweep_controller import SweepControllerMixin


class _QueueHarness(SweepControllerMixin, PlotPanelMixin):
    def __init__(self) -> None:
        self.root = Mock()
        self.app_state = AppState()
        self._run_state = "running"
        self._queue: Queue[tuple[str, object]] = Queue()
        self._live_points: list[SweepPoint] = []
        self._last_source_value = self._last_measured_value = 0.0
        self._refresh_live_measurement_status = Mock()
        self._refresh_run_status_from_state = Mock()
        self._live_plot_refresh_due = Mock(return_value=True)
        self._redraw_all_plots = Mock()


@pytest.mark.parametrize("state", ["running", "paused"])
def test_each_queue_batch_keeps_every_point_and_refreshes_once(state: str) -> None:
    app = _QueueHarness()
    app._run_state = state
    displayed = []
    app._refresh_live_measurement_status.side_effect = lambda: displayed.append(
        (app._last_source_value, app._last_measured_value)
    )
    points = [SweepPoint(i, -i) for i in range(1, 42)]
    for index, point in enumerate(points, start=1):
        app._on_point_thread(point, index, len(points))

    for batch, count in enumerate((40, 41), start=1):
        app._process_queue()
        assert app._live_points == points[:count]
        assert app.app_state.point_count == count
        assert app.app_state.estimated_total == 41
        assert (app._last_source_value, app._last_measured_value) == (count, -count)
        assert displayed == [(40, -40), (41, -41)][:batch]
        assert app._refresh_run_status_from_state.call_count == batch
        assert app._redraw_all_plots.call_count == batch
    assert app.root.after.call_args_list == [
        call(35, app._process_queue),
        call(100, app._process_queue),
    ]


def test_late_point_after_stop_is_preserved_without_reviving_readouts() -> None:
    app = _QueueHarness()
    app._run_state = "stopping"
    point = SweepPoint(1.0, -0.02)
    app._on_point_thread(point, 1, 0)
    app._process_queue()

    assert app._live_points == [point]
    assert (app._last_source_value, app._last_measured_value) == (0.0, 0.0)
    app._refresh_live_measurement_status.assert_not_called()
    app._refresh_run_status_from_state.assert_not_called()


@pytest.mark.parametrize("event", ["complete", "error"])
def test_terminal_message_supersedes_live_updates_in_same_batch(event: str) -> None:
    app = _QueueHarness()
    point = SweepPoint(1.0, -0.02)
    payload = object()

    def finish(_payload: object) -> None:
        assert app._live_points == [point]
        app._run_state = "completed" if event == "complete" else "idle"
        app._last_source_value = app._last_measured_value = 0.0

    handler = Mock(side_effect=finish)
    setattr(app, f"_handle_{event}", handler)
    app._on_point_thread(point, 1, 1)
    app._queue.put((event, payload))
    app._process_queue()

    handler.assert_called_once_with(payload)
    assert (app._last_source_value, app._last_measured_value) == (0.0, 0.0)
    app._refresh_live_measurement_status.assert_not_called()
    app._refresh_run_status_from_state.assert_not_called()
    app._redraw_all_plots.assert_not_called()


def test_time_window_never_truncates_queued_data_or_csv(tmp_path) -> None:
    app = _QueueHarness()
    config = SweepConfig(
        SweepMode.VOLTAGE_SOURCE,
        0,
        0,
        1,
        0.01,
        sweep_kind=SweepKind.CONSTANT_TIME,
        continuous_time=True,
        debug=True,
    )
    app._live_config = config
    app.time_plot_history_mode = Mock()
    app.time_plot_history_mode.get.return_value = "Last N points"
    app.time_plot_history_points = Mock()
    app.time_plot_history_points.get.return_value = 7
    points = [SweepPoint(0.0, -i, i) for i in range(10_001)]
    for i, point in enumerate(points, start=1):
        app._on_point_thread(point, i, 0)
    while not app._queue.empty():
        app._process_queue()
    view = PlotView.SIGNAL_TIME
    x, y, *_ = xy_for_view(app._live_result_for_view(view), view)
    assert x == [p.elapsed_s for p in points[-7:]]
    assert y == [p.measured_value for p in points[-7:]]
    assert app._live_points == points
    result = SweepResult(config, app._live_points, state="stopped")
    path = save_csv(result, tmp_path / "time.csv")
    (restored,) = load_csv(path)
    assert restored.state == "stopped"
    assert restored.points == points
