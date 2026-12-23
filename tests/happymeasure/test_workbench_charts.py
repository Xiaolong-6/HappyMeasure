"""Contract checks for the review canvas. No serial calls or sample replay."""

from __future__ import annotations

import os
from types import SimpleNamespace
from unittest.mock import patch

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.text import Text
import pytest

from keith_ivt.models import SweepConfig, SweepMode, SweepPoint, SweepResult
from keith_ivt.ui.plot_views import PlotView
from keith_ivt.ui.workbench import cursor
from keith_ivt.ui.workbench.cursor import LinkedCursor, Samples


def test_comparison_uses_only_unambiguous_measured_samples() -> None:
    ax = Figure().subplots()
    for xs in ([1, 2, 1], [1, 1, 2], [1, float("nan")], []):
        (line,) = ax.plot(xs, xs)
        assert Samples.from_line(line, "A", True) is None
    (line,) = ax.plot([2, 1, 0], [1, -3, float("nan")])
    series = Samples.from_line(line, "B", False)
    assert series is not None
    assert series.x[series.nearest(0.75)] == 1
    assert series.value_at(1) == -3
    assert series.value_at(1 + 1e-14) == -3
    assert series.value_at(0.75) is None
    assert series.value_at(0) is None
    assert series.value_at(3) is None


def test_linked_sample_guide_is_transient_and_signed_delta_is_linear_only() -> None:
    fig = Figure(figsize=(10, 4))
    canvas = FigureCanvasAgg(fig)
    guide = LinkedCursor(canvas)
    linear, log = fig.subplots(1, 2)
    for axis, view in [(linear, PlotView.LINEAR), (log, PlotView.LOG_ABS)]:
        axis._happy_view = view
        axis.set_xlabel("Voltage (V)")
        axis.set_ylabel("Current (A)")
        if axis is log:
            axis.set_yscale("log")
        (primary,) = axis.plot([0, 1, 2], [1, -2 if axis is linear else 2, 3])
        (reference,) = axis.plot([1, 2], [3, 5])
        axis._inspectable = [
            Samples.from_line(primary, "#03", True),
            Samples.from_line(reference, "#02", False),
        ]
    canvas.draw()
    palette = dict(fg="black", card="white", grid="grey", muted="grey", plot_bg="white")
    before = bytes(canvas.buffer_rgba())
    for origin in [linear, log]:
        event = SimpleNamespace(inaxes=origin, xdata=1.09, x=400)
        with patch.object(cursor, "_paint", wraps=cursor._paint) as draw:
            assert guide.move(event, palette)
            assert {call.args[1] for call in draw.call_args_list} == {linear, log}
            (label,) = [
                c.args[0].get_text() for c in draw.call_args_list if isinstance(c.args[0], Text)
            ]
            assert label.startswith("1 V")
            assert ("#03 − #02   -5 A" in label) == (origin is linear)
        assert bytes(canvas.buffer_rgba()) != before
        assert all(len(ax.lines) == 2 and not ax.texts for ax in fig.axes)
        guide.clear()
        assert bytes(canvas.buffer_rgba()) == before


@pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1", reason="Requires a desktop session"
)
def test_trace_selection_collapse_and_compact_dual_plot(monkeypatch, tmp_path):
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app,
        "load_settings",
        lambda: AppSettings(
            default_debug=True, check_updates_on_startup=False, auto_save_backup=False
        ),
    )
    app = simple_app.SimpleKeithIVtApp()
    errors = []
    app.root.report_callback_exception = lambda typ, value, tb: errors.append(value)
    try:
        app.root.geometry("1260x760")
        app._show_nav("Plot")
        app.device_name.set("Draft")
        points = [SweepPoint(i, i * 1e-6) for i in range(1, 4)]
        cfg = SweepConfig(SweepMode.VOLTAGE_SOURCE, 1, 3, 1, 0.001)
        first = app._datasets.add_result(SweepResult(cfg, points), name="One")
        app._refresh_and_redraw()
        second = app._datasets.add_result(SweepResult(cfg, points), name="Two")
        app._selected_trace_id = second.trace_id
        app._refresh_and_redraw()
        app.root.update()
        assert app._review_trace() is second
        table = app.trace_tree
        table.selection_set(table.get_children()[1])
        app.root.update()
        assert app._review_trace() is first
        assert app.trace_name.cget("text") == first.name
        assert app.device_name.get() == "Draft"
        app.plot_view_buttons[PlotView.LOG_ABS].invoke()
        app.root.geometry("760x500")
        app.root.update()
        assert len(app._axes) == 2
        assert all(ax.bbox.height > 35 for ax in app._axes)
        assert all(btn.winfo_ismapped() for btn in app.plot_view_buttons.values())
        assert app.chart_menu.winfo_ismapped()
        assert app.trace_tree.column("operator", "width") == 0
        if app.expand_traces.winfo_ismapped():
            app.expand_traces.invoke()
            app.root.update()
        assert app.trace_panel.winfo_ismapped()
        app.collapse_traces.invoke()
        app.root.update()
        assert not app._pane_contains(app.trace_panel)
        assert app.expand_traces.winfo_ismapped()
        app.expand_traces.invoke()
        app.root.geometry("1260x760")
        app.root.update()
        assert app._review_trace() is first
        assert table.column("operator", "width") > 0
        assert not errors
    finally:
        app.root.destroy()


def test_compact_export_keeps_identifiers_and_restores_layout(tmp_path):
    from keith_ivt.ui.workbench.charts import export_chart, fit_annotations

    figure = Figure(figsize=(5, 1.4))
    FigureCanvasAgg(figure)
    axis = figure.subplots()
    axis.plot([1, 2], [3, 5], label="Device 24")
    axis.set_xlim(1.2, 1.9)
    legend = axis.legend()
    fit_annotations(figure)
    assert not legend.get_visible()
    path = tmp_path / "plot.svg"
    export_chart(figure, str(path))
    assert "Device 24" in path.read_text(encoding="utf-8")
    assert tuple(figure.get_size_inches()) == (5, 1.4)
    assert tuple(axis.get_xlim()) == (1.2, 1.9)
    assert not legend.get_visible()


@pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1", reason="Requires a desktop session"
)
def test_dock_keeps_draft_while_inspecting_imported_data(monkeypatch, tmp_path):
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.data.exporters import save_csv
    from keith_ivt.ui import simple_app, data_actions, plot_panel

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app,
        "load_settings",
        lambda: AppSettings(
            default_debug=True,
            check_updates_on_startup=False,
            auto_save_backup=False,
            ui_theme="Dark",
        ),
    )
    app = simple_app.SimpleKeithIVtApp()
    errors = []
    app.root.report_callback_exception = lambda typ, value, tb: errors.append(value)
    try:
        app.root.geometry("1360x800")
        app.root.update()
        app._show_nav("Sweep")
        app.device_name.set("Draft device")
        app.root.update()
        original_editor = app._program_editor
        assert original_editor.winfo_ismapped() and app.review_frame.winfo_ismapped()
        spin = app.time_history_live_points
        assert app.style.lookup(spin.cget("style"), "fieldbackground") == app._palette["input"]

        points = [SweepPoint(i, i * 1e-6) for i in range(1, 4)]
        cfg = SweepConfig(SweepMode.VOLTAGE_SOURCE, 1, 3, 1, 0.001, device_name="Imported")
        path = tmp_path / "import.csv"
        save_csv(SweepResult(cfg, points), path)
        monkeypatch.setattr(data_actions.filedialog, "askopenfilename", lambda **kwargs: str(path))
        assert app.import_csv()
        app._datasets.add_result(SweepResult(cfg, points), name="Second")
        app._refresh_and_redraw()
        app.root.update()
        table = app.trace_tree
        table.selection_set(table.get_children()[0])
        app.root.update()
        assert app._review_trace().name == "Second"
        app.toggle_selected_trace_visibility()
        app.root.update()
        assert not app._review_trace().visible
        assert app._active_nav == "Sweep" and app._program_editor is original_editor
        assert app.device_name.get() == "Draft device"
        assert app.plot_frame.winfo_width() < app.root.winfo_width()
        assert app.fit_axes_button.winfo_ismapped() and app.save_plot_button.winfo_ismapped()
        app._axes[0].set_xlim(1.1, 1.5)
        app.fit_axes_button.invoke()
        assert app._axes[0].get_xlim()[1] >= 3
        image = tmp_path / "view.png"
        monkeypatch.setattr(plot_panel.filedialog, "asksaveasfilename", lambda **kw: str(image))
        app.save_plot_button.invoke()
        assert image.stat().st_size > 1000
        assert not errors
    finally:
        app.root.destroy()
