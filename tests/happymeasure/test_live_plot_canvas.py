from __future__ import annotations

from concurrent.futures import Future
import pickle
from unittest.mock import Mock

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
import pytest

from keith_ivt.ui.live_plot_canvas import LivePlotCanvas, _render_frame


@pytest.fixture
def canvas(monkeypatch):
    # Exercise the actual Tk draw/poll path with a deterministic event loop
    # and controlled completion of worker jobs, even on headless CI.
    widget = Mock()
    monkeypatch.setattr(LivePlotCanvas, "get_tk_widget", lambda self: widget)
    monkeypatch.setattr(
        "matplotlib.backends.backend_tkagg.FigureCanvasTkAgg.__init__",
        lambda self, figure, master: FigureCanvasAgg.__init__(self, figure),
    )
    figure = Figure(figsize=(3, 2), dpi=100)
    result = LivePlotCanvas(figure, master=None)
    figure.subplots().plot([1, 2], [2, 1])
    result._pool = Mock()
    result._pool.submit.side_effect = lambda *args: Future()
    result.blit = Mock()
    result.draw_idle = Mock()
    result.set_fast_preview(True)
    return result


def test_frame_matches_agg_at_display_resolution(canvas):
    figure = canvas.figure
    figure.set_dpi(125)
    canvas.draw()
    render, snapshot, dpi, trace = canvas._pool.submit.call_args.args
    assert render is _render_frame
    frame = render(snapshot, dpi, trace)
    reference = FigureCanvasAgg(pickle.loads(snapshot))
    reference.figure.set_dpi(dpi)
    reference.draw()
    canvas._frame.set_result(frame)
    canvas._poll_frame()
    assert bytes(canvas.buffer_rgba()) == bytes(reference.buffer_rgba())
    canvas.blit.assert_called_once()
    canvas.draw_idle.assert_not_called()


def test_busy_canvas_coalesces_updates_and_keeps_snapshot_immutable(canvas):
    canvas.draw()
    first = canvas._frame
    line = canvas.figure.axes[0].lines[0]
    for i in range(10):
        line.set_ydata([i, i + 1])
        canvas.draw()
    canvas._poll_frame()
    canvas._pool.submit.assert_called_once()
    snapshot = canvas._pool.submit.call_args.args[1]
    assert list(pickle.loads(snapshot).axes[0].lines[0].get_ydata()) == [2, 1]
    first.set_result(_render_frame(snapshot, canvas.figure.dpi))
    canvas._poll_frame()
    canvas.draw_idle.assert_called_once()
    assert list(line.get_ydata()) == [9, 10]


@pytest.mark.parametrize("reason", ["completion", "resize", "restart", "history"])
def test_stale_frames_never_overwrite_new_view(canvas, reason):
    canvas.draw()
    if reason == "resize":
        canvas.figure.set_size_inches(4, 3)
    elif reason == "history":
        canvas.set_fast_preview(True, reset=True)
    else:
        canvas.set_fast_preview(False)
        if reason == "restart":
            canvas.set_fast_preview(True)
    if reason != "completion":
        canvas.draw()
    canvas._frame.set_result(None)
    canvas._poll_frame()
    canvas.blit.assert_not_called()
    assert not canvas._failed
    assert canvas.draw_idle.call_count == int(reason != "completion")


def test_render_failure_returns_to_local_drawing_and_allows_next_run(canvas, monkeypatch):
    reschedule = Mock()
    monkeypatch.setattr("matplotlib.backends.backend_tkagg.FigureCanvasTkAgg.draw_idle", reschedule)
    pool = canvas._pool
    canvas.draw()
    canvas._frame.set_exception(RuntimeError("worker unavailable"))
    canvas._poll_frame()
    pool.shutdown.assert_called_once_with(wait=False, cancel_futures=True)
    reschedule.assert_called_once()
    canvas.draw()
    canvas.blit.assert_called_once()
    assert canvas._failed
    canvas.set_fast_preview(False)
    assert not canvas._failed


def test_destroy_cancels_poll_and_does_not_wait_for_pending_frame(canvas):
    canvas.draw()
    pool = canvas._pool
    widget = canvas.get_tk_widget()
    canvas._close()
    widget.after_cancel.assert_called_once_with(widget.after.return_value)
    pool.shutdown.assert_called_once_with(wait=False, cancel_futures=True)
    canvas._poll_frame()
    canvas.blit.assert_not_called()


def test_steady_live_line_reuses_layout_but_updates_pixels_limits_and_markers(canvas):
    ax = canvas.figure.axes[0]
    ax._happy_live_axis_signature = ("time", "seconds")
    line = ax.lines[0]
    canvas.draw()
    render, first, dpi, trace = canvas._pool.submit.call_args.args
    original = render(first, dpi, trace)
    canvas._frame.set_result(original)
    canvas._poll_frame()
    line.set_data([3, 4], [1, 2])
    ax.set_xlim(2.5, 4.5)
    canvas.draw()
    _, second, _, update = canvas._pool.submit.call_args.args
    assert second is first
    assert list(update.xy[:, 0]) == [3, 4] and update.xlim == (2.5, 4.5)
    updated = render(second, dpi, update)
    assert updated[0] != original[0]
    canvas._frame.set_result(updated)
    canvas._poll_frame()
    line.set_marker(".")
    canvas.draw()
    assert canvas._pool.submit.call_args.args[1] is not first


def test_preparing_loads_worker_but_draws_placeholder_locally(canvas, monkeypatch):
    pool = canvas._pool
    canvas._pool = None
    monkeypatch.setattr(
        "keith_ivt.ui.live_plot_canvas.ProcessPoolExecutor", Mock(return_value=pool)
    )
    canvas.set_fast_preview(True, preparing=True)
    pool.submit.assert_called_once()
    canvas.draw()
    canvas.blit.assert_called_once()
    canvas.set_fast_preview(True)
    canvas.draw()
    assert pool.submit.call_count == 2
    assert canvas._frame is not None
