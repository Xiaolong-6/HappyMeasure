"""Presentation-only setup controls must preserve the draft and the planned values."""

from __future__ import annotations

import os

import pytest

from keith_ivt.models import source_values_for_config


@pytest.fixture
def instrument(monkeypatch, tmp_path):
    if os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1":
        pytest.skip("Needs a desktop")
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app
    from keith_ivt.ui.app_state import AppAction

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
        app.root.geometry("1360x820")
        app.app_state.dispatch(AppAction.CONNECT_SIMULATED, device_id="SIM", device_model="sim")
        app._refresh_capability_widgets()
        app._show_nav("Sweep")
        app.root.update()
        yield app
    finally:
        app.root.destroy()
    assert not errors


def test_preview_size_follows_mode_and_keeps_each_choice(instrument):
    app = instrument
    editor = app._program_editor
    canvas = editor.preview_canvas
    assert not canvas.winfo_ismapped()
    initial = app._make_config()
    assert canvas.program.y == source_values_for_config(initial)
    editor.preview_title.invoke()
    app.root.update()
    assert canvas.winfo_ismapped()
    assert app._make_config() == initial
    editor.kind_buttons["TIME"].invoke()
    app.root.update()
    assert not canvas.winfo_ismapped()
    assert canvas.program.time
    editor.kind_buttons["ADAPTIVE"].invoke()
    app.root.update()
    assert canvas.winfo_ismapped()
    editor.preview_title.invoke()
    app.root.update()
    assert not canvas.winfo_ismapped()
    editor.kind_buttons["STEP"].invoke()
    app.root.update()
    assert canvas.winfo_ismapped()
    editor.kind_buttons["ADAPTIVE"].invoke()
    app.root.update()
    assert not canvas.winfo_ismapped()


def test_hidden_preview_tracks_units_and_never_reuses_a_bad_draft(instrument):
    app = instrument
    editor = app._program_editor
    for mode, unit in (("CURR", "A"), ("VOLT", "V")):
        app.mode.set(mode)
        app.root.update()
        assert editor.preview_canvas.program.unit == unit
        assert unit in editor.tabs["Sweep"].cget("text")
    app.step.set("10 mA")
    app.root.update()
    assert editor.step_row[1].instate(["invalid"])
    assert editor.preview_canvas.program is None
    assert not editor.preview_thumbnail.find_all()
    editor.preview_title.invoke()
    app.root.update()
    assert editor.step_row[1].get() == "10 mA"
    with pytest.raises(ValueError):
        app._make_config()
