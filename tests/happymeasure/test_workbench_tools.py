"""Instrument, preset and backup tool contracts for the desktop workbench."""

from __future__ import annotations

import os

import pytest

from keith_ivt.data.presets import default_sweep_preset
from keith_ivt.ui.workbench.tools import preset_row


def test_preset_summary_uses_stored_mode_and_profile():
    data = default_sweep_preset()
    data["hardware"].update(port="COM11", baud_rate=19200, terminal="FRON", sense_mode="4W")
    data["sweep"].update(mode="CURR", kind="TIME", compliance=0.25)
    data["sweep"]["acquisition"]["profile"] = "Custom"
    row = preset_row("Current test", data)
    assert row == (
        "Current test",
        "Time · Custom",
        "I → V",
        "250 mV",
        "COM11  ·  19200",
        "Front  ·  4W",
    )
    data["sweep"].update(mode="VOLT", kind="STEP", compliance=1e-6)
    assert preset_row("Voltage test", data)[1:4] == ("Step", "V → I", "1 µA")


@pytest.fixture
def desktop(monkeypatch, tmp_path):
    if os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1":
        pytest.skip("Requires a desktop session")
    from keith_ivt.data.settings import AppSettings
    from keith_ivt.ui import simple_app
    from keith_ivt.instrument.serial_2400 import Keithley2400Serial

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        simple_app, "load_settings", lambda: AppSettings(check_updates_on_startup=False)
    )
    monkeypatch.setattr(
        Keithley2400Serial, "connect", lambda _: pytest.fail("No real serial connection allowed")
    )
    app = simple_app.SimpleKeithIVtApp()
    errors = []
    app.root.report_callback_exception = lambda typ, value, tb: errors.append(value)
    try:
        yield app
        app.root.update()
        assert not errors
    finally:
        app.root.destroy()


def test_hardware_page_changes_wiring_and_locks_connected_transport(desktop, monkeypatch):
    from keith_ivt.ui import serial_auto_detect

    app = desktop
    app._show_nav("Hardware")
    app.root.update()
    (page,) = app.current_content.winfo_children()
    monkeypatch.setattr(serial_auto_detect, "available_serial_ports", lambda: ["COM11"])
    app.baud_rate.set(19200)
    app.detect_btn.invoke()
    assert app.port.get() == "COM11"
    assert app.baud_rate.get() == 19200
    assert "COM11" in app.hardware_profile_text.get()
    assert not app._connected
    app.sense_mode.set("4-wire")
    app.terminal.set("FRONT")
    texts = [
        page.diagram.itemcget(i, "text")
        for i in page.diagram.find_all()
        if page.diagram.type(i) == "text"
    ]
    assert "Sense HI" in texts and "Sense LO" in texts
    assert any("FRONT" in label for label in texts)
    page.sim_btn.invoke()
    app.root.update()
    assert app.debug.get() and not app.detect_btn.winfo_ismapped()
    assert page.load.winfo_ismapped()
    app.connect_btn.invoke()
    assert app._connected
    assert app.terminal_combo.instate(["disabled"])
    page.serial_btn.invoke()
    assert app.debug.get() and app._connected
    app.connect_btn.invoke()
    assert not app._connected
    page.serial_btn.invoke()
    assert not app.debug.get()
    watches = len(app.sense_mode.trace_info())
    app._show_nav("Preset")
    assert len(app.sense_mode.trace_info()) == watches - 1
    app._show_nav("Hardware")
    assert len(app.sense_mode.trace_info()) == watches


def test_restore_needs_explicit_sample_action_and_opens_import(desktop):
    from keith_ivt.data.backup import default_backup_dir

    app = desktop
    app._show_nav("Restore")
    app.root.update()
    (page,) = app.current_content.winfo_children()
    assert not list(default_backup_dir().glob("*.csv"))
    assert not app.backup_tree.get_children()
    assert page.load.instate(["disabled"])
    page.samples.invoke()
    rows = app.backup_tree.get_children()
    assert rows and not page.samples.winfo_manager()
    app.backup_tree.selection_set(rows[0])
    app.root.update()
    page.load.invoke()
    assert app._active_nav == "Plot"
    assert len(app._datasets.all()) == 1
    assert app._datasets.all()[0].result.config.debug
