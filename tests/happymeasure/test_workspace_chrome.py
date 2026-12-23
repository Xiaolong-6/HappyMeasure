"""Navigation geometry and independent front-panel preference in a real Tk session."""

from __future__ import annotations

import os

import pytest

pytestmark = pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1",
    reason="Set HAPPYMEASURE_RUN_TK_SMOKE=1 on a desktop session to run Tk smoke tests",
)


def test_tk_drawer_refits_after_font_change_and_preserves_manual_collapse() -> None:
    from keith_ivt.ui.simple_app import SimpleKeithIVtApp

    app = SimpleKeithIVtApp()
    try:
        app.root.geometry("1360x820")
        app.root.update_idletasks()
        app._show_drawer()
        app.ui_font_size.set(14)
        app.ui_theme.set("Dark")
        app.apply_ui_appearance()
        app.root.update_idletasks()
        assert app.drawer_title.winfo_width() >= app.drawer_title.winfo_reqwidth()
        assert app.drawer_frame.winfo_width() == app._nav_drawer_width()
        app.menu_button.invoke()
        app.ui_font_size.set(10)
        app.ui_theme.set("Light")
        app.apply_ui_appearance()
        app.root.update_idletasks()
        assert not app.drawer_frame.winfo_ismapped()
        app.menu_button.invoke()
        app.root.update_idletasks()
        assert app.drawer_frame.winfo_ismapped()
        assert (
            app.drawer_frame.winfo_y() + app.drawer_frame.winfo_height() <= app.action_bar.winfo_y()
        )
        assert app.drawer_frame.winfo_width() == app._nav_drawer_width()
    finally:
        app.root.destroy()


def test_tk_front_panel_setting_survives_page_rebuild_without_opening_popup() -> None:
    from tkinter import ttk

    from keith_ivt.ui.simple_app import SimpleKeithIVtApp

    app = SimpleKeithIVtApp()
    try:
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
    finally:
        app.root.destroy()
