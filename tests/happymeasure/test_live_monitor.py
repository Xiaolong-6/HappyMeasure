"""Embedded monitor statistics and desktop transitions, without instrument access."""

from __future__ import annotations

import os
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from keith_ivt.models import SweepPoint, SweepResult
from keith_ivt.ui.live_monitor import LiveMonitorMixin
from keith_ivt.ui.plot_views import PlotView


def test_window_counts_and_rate_use_acquisition_timestamps_without_scanning_buffer():
    class IndexedOnly(list):
        def __iter__(self):
            raise AssertionError("A UI refresh must not traverse all samples")

    monitor = LiveMonitorMixin()
    monitor._live_config = object()
    monitor._live_points = IndexedOnly([SweepPoint(0, i, 4 + i / 2) for i in range(10)])
    monitor._time_history_count = lambda: 3
    monitor.plot_view_vars = {PlotView.SIGNAL_TIME: SimpleNamespace(get=lambda: True)}
    monitor.monitor_stats_text = Mock()
    monitor._refresh_monitor_stats()
    assert (
        monitor.monitor_stats_text.set.call_args.args[0]
        == "Time 3 / 10 pts  ·  8.50 s  ·  Avg 2.0 Sa/s"
    )
    monitor._live_points = [SweepPoint(0, 0), SweepPoint(0, 1)]
    monitor._refresh_monitor_stats()
    assert "Sa/s" not in monitor.monitor_stats_text.set.call_args.args[0]


@pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1", reason="Requires a desktop session"
)
def test_monitor_run_pause_review_and_restart(monkeypatch, tmp_path):
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app,
        "load_settings",
        lambda: AppSettings(
            default_debug=True,
            default_sweep_kind="TIME",
            check_updates_on_startup=False,
            auto_save_backup=False,
        ),
    )
    app = simple_app.SimpleKeithIVtApp()
    errors = []
    app.root.report_callback_exception = lambda typ, value, tb: errors.append(value)
    try:
        # Keep the real Start/UI/queue paths. Submit deterministic simulator
        # samples in place of running a timed worker on the CI machine.
        monkeypatch.setattr(app, "_run_sweep_thread", lambda config: None)
        app.root.geometry("1360x820")
        app.root.update_idletasks()
        app._show_nav("Plot")
        app.root.update_idletasks()
        assert app.empty_plot.winfo_ismapped()
        assert not app._pane_contains(app.trace_panel)
        assert app._selected_views() == [PlotView.SIGNAL_TIME]
        app.connect_or_check()
        assert app._connected and app.debug.get()
        app._show_nav("Sweep")
        app.constant_value.set(0.5)
        app.time_plot_history_points.set(2)
        app.root.update_idletasks()
        canvas = app.canvas_widget
        app.start_sweep()
        app.root.update_idletasks()
        assert app._active_nav == "Plot" and not app._drawer_open
        assert app._front_panel_window is None and not app.empty_plot.winfo_ismapped()
        assert app.monitor.winfo_ismapped()
        app.details_button.invoke()
        app.root.update_idletasks()
        assert app.monitor_setup.winfo_ismapped()
        app.details_button.invoke()
        assert app.stop_btn.instate(["!disabled"])
        points = [SweepPoint(0.5, (i + 1) * 1e-6, i * 0.1) for i in range(5)]
        for index, point in enumerate(points):
            app._on_point_thread(point, index, 5)
        app._process_queue()
        assert "Time 2 / 5 pts" in app.monitor_stats_text.get()
        assert len(app._live_result_for_view(PlotView.SIGNAL_TIME).points) == 2
        app.monitor_toggle.invoke()
        app.toggle_pause()
        assert app._active_nav == "Sweep" and app.device_entry.instate(["disabled"])
        assert app.pause_btn.cget("text") == "Resume"
        assert app._monitor_labels[0].cget("text") == "Last current"
        app.monitor_toggle.invoke()
        app.toggle_pause()
        app.abort_sweep()
        assert app._active_nav == "Plot"
        assert app._monitor_values[0].cget("text") == "+5.0000 μA"
        app._handle_complete(SweepResult(app._live_config, points))
        app.root.update_idletasks()
        assert app._run_state == "stopped"
        assert not app._drawer_open and app._active_nav == "Sweep"
        assert app.canvas_widget is canvas
        assert app.content_frame.winfo_ismapped() and app.review_frame.winfo_ismapped()
        assert app.content_frame.winfo_width() < app.review_frame.winfo_width()
        assert app.device_entry.instate(["!disabled"])
        assert app.trace_panel.winfo_ismapped()
        assert app._datasets.all()[0].result.points == points
        assert app.monitor_stats_text.get().startswith("5 pts")
        assert app._monitor_values[1].cget("text") == "+500.00 mV"
        assert "Simulator" in app.status_label.cget("text")
        assert app._monitor_values[0].cget("text") == "+5.0000 μA"
        app.monitor_toggle.invoke()
        assert app._active_nav == "Plot"
        app.root.geometry("760x500")
        app.root.update_idletasks()
        assert app.trace_panel.winfo_height() >= 95
        assert (
            app.stop_btn.winfo_rootx() + app.stop_btn.winfo_width() <= app.root.winfo_rootx() + 760
        )
        app.start_sweep()
        app.root.update_idletasks()
        assert not app._pane_contains(app.trace_panel)
        assert app.time_history_live_frame.winfo_ismapped()
        assert app._monitor_values[0].cget("text") == "-- A"
        app._handle_complete(SweepResult(app._live_config, points))
        assert app._run_state == "completed" and app._active_nav == "Plot"
        app.disconnect_hardware()
        # Historical values remain attached to the explicitly selected trace.
        assert app._live_readout().measured == "-- A"
        assert app.output_label.cget("text") == "Disconnected"
        assert app._monitor_values[0].cget("text") == "+5.0000 μA"
        assert app.monitor_stats_text.get().startswith("5 pts")
        assert app._monitor_values[1].cget("text") == "+500.00 mV"
        assert "Simulator" in app.status_label.cget("text")
        assert not errors
    finally:
        app.root.destroy()
