"""Right-side navigation and independent front-panel preference in a real Tk session."""

from __future__ import annotations

import os

import pytest

pytestmark = pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1",
    reason="Set HAPPYMEASURE_RUN_TK_SMOKE=1 on a desktop session to run Tk smoke tests",
)


COMMANDS = ("Plot", "Sweep", "Preset", "Front panel", "Restore", "Log", "Settings", "About")


@pytest.fixture
def workspace(monkeypatch, tmp_path):
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app,
        "load_settings",
        lambda: AppSettings(default_debug=True, check_updates_on_startup=False),
    )
    app = simple_app.SimpleKeithIVtApp()
    errors = []
    app.root.report_callback_exception = lambda _type, value, _tb: errors.append(value)
    try:
        yield app
    finally:
        app.root.destroy()
    assert not errors


def _visible(buttons):
    return tuple(name for name, button in buttons.items() if button.winfo_ismapped())


def _check_top_bar(app):
    assert tuple(app.nav_buttons) == COMMANDS
    direct = _visible(app.nav_buttons)
    assert direct == COMMANDS[: len(direct)]
    buttons = [app.hardware_button, app.output_label, *(app.nav_buttons[k] for k in direct)]
    assert bool(app.menu_button.winfo_ismapped()) == (direct != COMMANDS)
    if direct != COMMANDS:
        assert app.menu_button.cget("text") == "More"
        buttons.append(app.menu_button)
    edge = app.top_bar.winfo_rootx()
    for button in buttons:
        assert button.winfo_ismapped()
        assert button.winfo_rootx() >= edge
        edge = button.winfo_rootx() + button.winfo_width()
    assert edge <= app.top_bar.winfo_rootx() + app.top_bar.winfo_width()
    return direct


def _check_overflow(app):
    direct = _check_top_bar(app)
    assert direct and direct != COMMANDS
    assert direct + _visible(app.overflow_buttons) == COMMANDS
    popup = app.drawer_frame
    assert popup.winfo_ismapped() and app._drawer_open
    assert popup.winfo_width() == app._nav_drawer_width()
    assert 0 <= popup.winfo_x() <= app.root.winfo_width() - popup.winfo_width()
    assert popup.winfo_y() + popup.winfo_height() <= app.action_bar.winfo_y()
    assert app.stop_btn.winfo_ismapped()
    for key in COMMANDS[len(direct) :]:
        button = app.overflow_buttons[key]
        assert button.winfo_width() >= button.winfo_reqwidth()


def test_tk_drawer_refits_after_font_change_and_preserves_manual_collapse(workspace) -> None:
    app = workspace
    app.root.geometry("760x500")
    app.root.update()
    app.menu_button.invoke()
    app.root.update()
    _check_overflow(app)
    app.ui_font_size.set(14)
    app.ui_theme.set("Dark")
    app.apply_ui_appearance()
    app.root.update()
    _check_overflow(app)
    app.menu_button.invoke()
    app.ui_font_size.set(10)
    app.ui_theme.set("Light")
    app.apply_ui_appearance()
    app.root.update()
    assert not app.drawer_frame.winfo_ismapped() and not app._drawer_open
    app._show_drawer()
    app.root.update()
    _check_overflow(app)
    app._hide_drawer()
    app.root.update()
    assert not _visible(app.overflow_buttons)


def test_tk_more_dismissal_and_command_routing(workspace) -> None:
    app = workspace
    app.root.geometry("760x500")
    app.root.update()
    app.nav_buttons["Plot"].invoke()
    app.root.update()
    assert app._active_nav == "Plot"
    for target, event in ((app.root, "<Escape>"), (app.action_bar, "<ButtonPress-1>")):
        app.menu_button.invoke()
        app.root.update()
        _check_overflow(app)
        target.focus_force()
        target.event_generate(event)
        app.root.update()
        assert not app._drawer_open and not app.drawer_frame.winfo_ismapped()
        assert app._active_nav == "Plot"
    app.menu_button.invoke()
    app.root.update()
    app.overflow_buttons["About"].invoke()
    app.root.update()
    assert app._active_nav == "About" and not app._drawer_open
    app.hardware_button.invoke()
    app.root.update()
    assert app._active_nav == "Hardware"


@pytest.mark.parametrize("theme", ["Light", "Dark"])
def test_tk_widening_restores_all_commands_without_a_second_menu(workspace, theme) -> None:
    app = workspace
    app.root.geometry("760x500")
    app.ui_theme.set(theme)
    app.apply_ui_appearance()
    app.root.update()
    app.menu_button.invoke()
    app.root.update()
    _check_overflow(app)
    for geometry in ("1920x1080", "1360x820"):
        app.root.geometry(geometry)
        app.root.update()
        assert _check_top_bar(app) == COMMANDS
        assert not app._drawer_open and not app.drawer_frame.winfo_ismapped()
        assert not _visible(app.overflow_buttons)
    app.nav_buttons["Sweep"].invoke()
    app.root.update()
    assert app._active_nav == "Sweep"
    app.nav_buttons["Front panel"].invoke()
    app.root.update()
    assert app._front_panel_window.winfo_ismapped()
    assert app._active_nav == "Sweep"
    app._close_front_panel_popup()


def test_tk_front_panel_setting_survives_page_rebuild_without_opening_popup(workspace) -> None:
    from tkinter import ttk

    app = workspace
    app.show_front_panel_on_start.set(False)
    for expected in (True, False):
        app._show_nav("Settings")
        (option,) = (
            child
            for group in app.current_content.winfo_children()
            for child in group.winfo_children()
            if isinstance(child, ttk.Checkbutton)
            and str(child.cget("variable")) == str(app.show_front_panel_on_start)
        )
        assert "separate window" in option.cget("text").lower()
        option.invoke()
        app._show_nav("Hardware")
        assert app._current_settings().show_front_panel_on_start is expected
        assert getattr(app, "_front_panel_window", None) is None
