from __future__ import annotations

from queue import Queue
from unittest.mock import Mock, call

import pytest

from keith_ivt.models import SweepPoint
from keith_ivt.ui.app_state import AppState
from keith_ivt.ui.sweep_controller import SweepControllerMixin
from keith_ivt.utils.thread_safe import ThreadSafeXYBuffer


class _QueueHarness(SweepControllerMixin):
    def __init__(self) -> None:
        self.root = Mock()
        self.app_state = AppState()
        self._run_state = "running"
        self._queue: Queue[tuple[str, object]] = Queue()
        self._live_points: list[SweepPoint] = []
        self._x_data: list[float] = []
        self._y_data: list[float] = []
        self._measurement_xy = ThreadSafeXYBuffer()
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
        assert app._x_data == [p.source_value for p in points[:count]]
        assert app._y_data == [p.measured_value for p in points[:count]]
        assert app._measurement_xy.get_snapshot() == (app._x_data, app._y_data)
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
