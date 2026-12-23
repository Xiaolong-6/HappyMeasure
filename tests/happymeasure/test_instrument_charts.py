"""Instrument display checks. No serial backend or acquisition thread is required."""

from __future__ import annotations

import os
from types import SimpleNamespace

from matplotlib.figure import Figure
import pytest

from keith_ivt.ui.plot_views import PlotView
from keith_ivt.ui.workbench.chart_styles import style_axis
from keith_ivt.ui.workbench.cursor import _inspection_text


def test_axis_styling_preserves_scales_and_coordinates() -> None:
    axis = Figure().subplots()
    (line,) = axis.plot([0, 1, 2], [1e-8, 1e-5, 1e-3], color="purple")
    axis.set_yscale("log")
    axis.set_xlim(1.7, 0.1)
    limits = axis.get_xlim(), axis.get_ylim()
    style_axis(axis, dict(plot_bg="white", grid="grey", muted="black"))
    assert (axis.get_xlim(), axis.get_ylim()) == limits
    assert axis.get_yscale() == "log"
    assert list(axis.lines) == [line] and line.get_color() == "purple"
    assert not axis.spines["right"].get_visible() and axis.spines["left"].get_visible()


def test_cursor_keeps_sample_units_and_skips_difference_with_missing_peer() -> None:
    axis = SimpleNamespace(
        _inspectable=[1, 2],
        _happy_view=PlotView.LINEAR,
        get_xlabel=lambda: "Voltage (mV)",
        get_ylabel=lambda: "Current (µA)",
    )
    assert _inspection_text(axis, 550, [("#01", -2)]) == "550 mV\n#01   -2 µA"
    rows = _inspection_text(axis, 550, [("#01", -2), ("#02", 123)]).splitlines()
    assert rows[-1] == "#01 − #02   -125 µA"
    assert all(len(row) == len(rows[-1]) for row in rows[1:])


@pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1", reason="Requires a desktop session"
)
def test_view_symbols_and_canvas_survive_resize_and_theme_change(monkeypatch, tmp_path):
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
        canvas = app.canvas_widget
        app.root.geometry("1360x820")
        app._show_nav("Plot")
        app.root.update()
        button = app.plot_view_buttons[PlotView.LOG_ABS]
        initial_width = app.views_frame.winfo_reqwidth()
        previous = button.cget("image")
        button.invoke()
        app.root.update()
        assert button.cget("image") != previous
        assert app.views_frame.winfo_reqwidth() == initial_width
        for theme, size in (("Dark", "760x500"), ("Light", "1360x820")):
            app.ui_theme.set(theme)
            app.apply_ui_appearance()
            app.root.geometry(size)
            app.root.update()
            assert app.canvas_widget is canvas and app.chart_menu.winfo_ismapped()
            for view, widget in app.plot_view_buttons.items():
                key = "checked" if app.plot_view_vars[view].get() else "unchecked"
                assert str(app._chart_icons[key]) in str(widget.cget("image"))
                assert widget.winfo_ismapped()
        assert app.fit_axes_button.winfo_ismapped() and app.save_plot_button.winfo_ismapped()
        assert not errors
    finally:
        app.root.destroy()
