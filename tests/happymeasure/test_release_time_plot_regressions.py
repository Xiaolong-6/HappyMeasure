from __future__ import annotations

from unittest.mock import Mock

import matplotlib

matplotlib.use("Agg")
from matplotlib.figure import Figure
from matplotlib.backends.backend_agg import FigureCanvasAgg

from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult
from keith_ivt.ui.plot_optimizer import FastPlotRenderer, extrema_envelope
from keith_ivt.ui.plot_panel import PlotPanelMixin
from keith_ivt.ui.plot_views import PlotView


class _Value:
    def __init__(self, value: object) -> None:
        self.value = value

    def get(self) -> object:
        return self.value


def _large_time_result(point_count: int = 76_677) -> SweepResult:
    config = SweepConfig(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=0.0,
        stop=1.0,
        step=0.1,
        compliance=0.01,
        sweep_kind=SweepKind.CONSTANT_TIME,
    )
    points = [
        SweepPoint(float(index), float(index) * 2.0, elapsed_s=float(index))
        for index in range(point_count)
    ]
    return SweepResult(config, points)


def _panel() -> PlotPanelMixin:
    panel = object.__new__(PlotPanelMixin)
    panel.time_plot_history_mode = _Value("Last N points")
    panel.time_plot_history_points = _Value(5_000)
    panel.plot_x_unit = _Value("Auto")
    panel.plot_y_unit = _Value("Auto")
    panel._swapped_views = set()
    return panel


def _live_panel() -> PlotPanelMixin:
    panel = _panel()
    panel.figure = Figure(figsize=(4, 3))
    panel.canvas = FigureCanvasAgg(panel.figure)
    panel._plot_renderer = FastPlotRenderer(panel.figure, max_points=2_000)
    panel._palette = dict(fg="black", muted="gray", grid="gray", plot_bg="white", accent="blue")
    panel.plot_view_vars = {PlotView.SIGNAL_TIME: _Value(True)}
    panel.arrangement = _Value("Auto")
    panel.time_plot_marker_mode = _Value("Auto")
    panel.time_plot_refresh_ms = _Value(250)
    panel.plot_format = _Value("Lines + markers")
    panel._run_state = "running"
    panel._live_config = _large_time_result(0).config
    panel._live_points = []
    return panel


def test_time_marker_transitions_reuse_the_same_live_line() -> None:
    panel = _live_panel()
    points = _large_time_result(5_003).points
    line = None
    for count, mode, marker in [
        (1_500, "Auto", "."),
        (1_501, "Auto", "None"),
        (5_000, "Auto", "None"),
        (5_001, "On", "."),
        (5_002, "Off", "None"),
        (5_003, "Off", "None"),
    ]:
        panel._live_points = points[:count]
        panel.time_plot_marker_mode = _Value(mode)
        panel._redraw_all_plots(live_only=True, force=True)
        assert not panel.figure.texts
        (ax,) = panel.figure.axes
        assert panel._axes == [ax]
        assert ax._happy_view is PlotView.SIGNAL_TIME
        (current,) = ax.lines
        if line is None:
            line = current
        assert current is line
        assert current.get_marker() == marker
        assert current.get_xdata()[-1] == count - 1
        assert current.get_xdata()[0] == max(0, count - 5_000)
        assert len(panel._live_points) == count


def test_render_error_waits_for_explicit_retry_without_losing_points(monkeypatch) -> None:
    panel = _live_panel()
    panel._live_points = _large_time_result(3).points
    renderer = panel._plot_renderer
    with monkeypatch.context() as patch:
        failed = Mock(side_effect=ValueError("test failure"))
        patch.setattr(renderer, "draw_incremental", failed)
        panel._redraw_all_plots(live_only=True)
        assert not panel._live_plot_refresh_due()
        assert "test failure" in panel.figure.texts[0].get_text()
        panel._live_points.append(SweepPoint(1.0, 2.0, elapsed_s=3.0))
        panel._redraw_all_plots(live_only=True)
        failed.assert_called_once()

    panel._on_time_plot_settings_changed()
    assert not panel.figure.texts
    assert list(panel.figure.axes[0].lines[0].get_xdata()) == [0, 1, 2, 3]
    panel._last_live_plot_refresh_at = None
    assert panel._live_plot_refresh_due()


def test_live_last_n_limits_before_coordinate_preparation(monkeypatch) -> None:
    result = _large_time_result()
    panel = _panel()
    prepared_lengths: list[tuple[PlotView, int]] = []

    def record_xy(view_result, view):
        prepared_lengths.append((view, len(view_result.points)))
        count = len(view_result.points)
        return [0.0] * count, [0.0] * count, "X", "Y", "Time", False

    monkeypatch.setattr("keith_ivt.ui.plot_panel.xy_for_view", record_xy)
    panel._prepare_view_data(result, PlotView.SIGNAL_TIME, live=True)
    panel._prepare_view_data(result, PlotView.SIGNAL_TIME, live=False)

    assert prepared_lengths == [
        (PlotView.SIGNAL_TIME, 5_000),
        (PlotView.SIGNAL_TIME, 76_677),
    ]
    assert len(result.points) == 76_677


def test_live_result_does_not_copy_full_history_when_only_last_n_is_needed() -> None:
    result = _large_time_result()

    class NoFullIterationList(list):
        def __iter__(self):
            raise AssertionError("live Time path copied the complete point history")

    panel = _panel()
    panel._live_config = result.config
    panel._live_points = NoFullIterationList(result.points)
    live_time = panel._live_result_for_view(PlotView.SIGNAL_TIME)

    assert live_time is not None
    assert len(live_time.points) == 5_000
    assert len(panel._live_points) == 76_677


def test_process_preview_can_skip_readouts_without_gaps_in_live_history() -> None:
    panel = _live_panel()
    result = _large_time_result(6_001)
    panel._fast_run = Mock(result=result)
    panel._live_points = result.points[-8:]
    recent = panel._live_result_for_view(PlotView.SIGNAL_TIME)
    assert recent.points == result.points[-5_000:]
    panel.time_plot_history_mode = _Value("All data")
    all_data = panel._live_result_for_view(PlotView.SIGNAL_TIME)
    assert all_data.points == result.points
    result.points.append(SweepPoint(1, 2, 6_001))
    assert len(all_data.points) == 6_001


def test_completed_time_trace_ignores_live_last_n_setting() -> None:
    result = _large_time_result(70_000)
    completed = _panel()._prepare_view_data(result, PlotView.SIGNAL_TIME, live=False)
    assert len(completed[0]) == 70_000
    assert completed[0][0] < completed[0][-1]


def test_static_envelope_spans_full_range_and_preserves_narrow_extrema() -> None:
    x = list(range(70_000))
    y = [0.0] * len(x)
    y[12_345] = 10.0
    y[54_321] = -8.0
    shown_x, shown_y = extrema_envelope(x, y)
    assert shown_x[0] == 0
    assert shown_x[-1] == 69_999
    assert max(shown_y) == 10.0
    assert min(shown_y) == -8.0


def test_live_time_axes_remain_stable_until_expansion_is_needed() -> None:
    fig = Figure(figsize=(4, 3), dpi=100)
    renderer = FastPlotRenderer(fig)
    axes = renderer.prepare_axes(num_subplots=1, rows=1, cols=1)
    series = {
        "ax_index": 0,
        "key": "live_Time",
        "x": [0.0, 1.0],
        "y": [0.0, 1.0],
        "time_view": True,
        "style": {"linestyle": "-"},
    }
    renderer.draw_incremental(axes, [series], force=True)
    initial_xlim = axes[0].get_xlim()
    initial_ylim = axes[0].get_ylim()

    series["x"] = [0.0, 1.01]
    series["y"] = [0.0, 1.01]
    renderer.draw_incremental(axes, [series], force=True)
    assert axes[0].get_xlim() == initial_xlim
    assert axes[0].get_ylim() == initial_ylim

    series["x"] = [0.0, 3.0]
    series["y"] = [0.0, 3.0]
    renderer.draw_incremental(axes, [series], force=True)
    assert axes[0].get_xlim()[1] > 3.0
    assert axes[0].get_ylim()[1] > 3.0


def test_force_refresh_bypasses_renderer_rate_limit() -> None:
    fig = Figure(figsize=(4, 3), dpi=100)
    renderer = FastPlotRenderer(fig)
    axes = renderer.prepare_axes(num_subplots=1, rows=1, cols=1)
    series = [
        {
            "ax_index": 0,
            "key": "live_Linear",
            "x": [0.0, 1.0],
            "y": [0.0, 1.0],
            "style": {"linestyle": "-"},
        }
    ]
    renderer.draw_incremental(axes, series)
    fig.canvas.draw_idle = Mock()
    renderer.draw_incremental(axes, series, force=True)
    assert fig.canvas.draw_idle.called


def test_only_time_fast_uses_background_rendering() -> None:
    from dataclasses import replace
    from keith_ivt.ui.live_plot_canvas import LivePlotCanvas

    panel = _live_panel()
    panel.canvas = Mock(spec=LivePlotCanvas)
    panel._live_config = replace(panel._live_config, fast_acquisition=True)
    panel._redraw_all_plots(live_only=True, force=True)
    mode = panel.canvas.set_fast_preview
    mode.assert_called_with(True, reset=True, preparing=True)
    panel._live_points = _large_time_result(4).points
    panel._redraw_all_plots(live_only=True)
    mode.assert_called_with(True, reset=False, preparing=False)
    panel._live_config = replace(panel._live_config, fast_acquisition=False)
    panel._redraw_all_plots(live_only=True)
    mode.assert_called_with(False, reset=False, preparing=False)
    panel._plot_data_on_figure = Mock(return_value=[])
    panel._update_plot_body_layout = Mock()
    panel._redraw_all_plots()
    mode.assert_called_with(False, reset=False, preparing=False)


def test_live_hover_uses_display_coordinates_and_reuses_one_annotation() -> None:
    from types import SimpleNamespace

    panel = _live_panel()
    panel._live_points = _large_time_result(30).points
    panel._redraw_all_plots(live_only=True, force=True)
    (ax,) = panel.figure.axes
    (line,) = ax.lines
    x, y = line.get_xydata()[10]
    px, py = ax.transData.transform((x, y))
    event = SimpleNamespace(inaxes=ax, x=px, y=py)
    assert panel._nearest_visible_plot_point(event) == (ax, line, x, y)
    panel._update_plot_hover_annotation(event)
    original = panel._plot_hover_annotation
    assert original.get_visible()
    panel._redraw_all_plots(live_only=True, force=True)
    assert not original.get_visible()
    panel._update_plot_hover_annotation(event)
    assert panel._plot_hover_annotation is original
    assert len(ax.texts) == 1
    line.set_visible(False)
    assert panel._nearest_visible_plot_point(event) is None
