"""Instrument panel sizing, menu boundaries and full readout preservation."""

from __future__ import annotations

import os

import pytest

from keith_ivt.ui.workbench.commands import PAGES, placement
from keith_ivt.ui.workbench.meter import DisplayLayout
from keith_ivt.ui.workbench.text_fit import middle_ellipsis, whole_fields


def test_overflow_reserves_its_own_width_only_if_a_command_is_missing():
    widths = (72, 81, 93, 120, 94, 61, 93, 79)
    brand, version, more = 151, 53, 78
    full = brand + sum(widths)
    previous = 0
    for available in range(more, full + version + 2):
        result = placement(available, brand, version, widths, more)
        assert result.overflow == PAGES[result.visible :]
        assert bool(result.overflow) == (available < full)
        assert result.visible >= previous
        previous = result.visible
        used = brand * result.brand + version * result.version + sum(widths[: result.visible])
        assert used + more * bool(result.overflow) <= available
        assert result.version == (available >= full + version)


def test_device_suffixes_and_numeric_units_survive_narrow_fields():
    name = "Sample 17 of wafer 2 bias cycle 14"
    assert middle_ellipsis(name, 13, len) == "Sample…cle 14"
    assert middle_ellipsis(name, 0, len) == ""
    program = "Step   ·   V → I   ·   -100 mV → 700 mV"
    for width in range(60):
        label = whole_fields(program, width, len)
        assert len(label) <= width
        if "mV" in label:
            assert "-100 mV → 700 mV" in label
    assert whole_fields("-500 µA", 6, len) == "…"


@pytest.mark.parametrize("width,height", [(760, 390), (1024, 560), (1360, 710), (1920, 970)])
def test_large_digits_increase_readability_even_in_short_windows(width, height):
    normal = DisplayLayout.resolve(width, height, False)
    large = DisplayLayout.resolve(width, height, True)
    assert large.size > normal.size


@pytest.mark.skipif(
    os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1", reason="Requires a desktop session"
)
def test_enlarge_and_navigation_leave_draft_and_canvas_intact(monkeypatch, tmp_path):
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
        app.root.geometry("1360x820")
        app.root.update()
        app.connect_btn.invoke()
        assert app._connected and app.debug.get()
        app.nav_buttons["Sweep"].invoke()
        app.root.update()
        entry = app._program_editor.step_row[1]
        entry.delete(0, "end")
        entry.insert(0, "1e-")
        app.nav_buttons["Sweep"].invoke()
        app.root.update()
        assert app._program_editor.step_row[1] is entry and entry.get() == "1e-"
        entry.delete(0, "end")
        entry.insert(0, "10 mV")
        app.root.update()
        before, canvas = app._make_config(), app.canvas_widget
        app.nav_buttons["Plot"].invoke()
        for width, height in ((1360, 820), (760, 500), (1024, 680), (1920, 1080)):
            app.root.geometry(f"{width}x{height}")
            app.root.update()
            for enlarged in (True, False):
                app.digit_button.invoke()
                app.root.update()
                assert app.large_digits == enlarged
                assert app.canvas_widget is canvas and canvas.winfo_ismapped()
                if app.menu_button.winfo_ismapped():
                    app.menu_button.invoke()
                    app.root.update()
                    reading = app._monitor_values[0]
                    assert (
                        reading.winfo_rootx() + reading.winfo_width()
                        <= app.drawer_frame.winfo_rootx()
                    )
                    app._hide_drawer()
                for label in app._monitor_values:
                    face = label.cget("font")
                    widest = int(label.tk.call("font", "measure", face, "+100.000 mV"))
                    assert widest <= label.winfo_width()
                assert app.stop_btn.winfo_ismapped()
                assert app._make_config() == before
        assert not errors
    finally:
        app.root.destroy()
