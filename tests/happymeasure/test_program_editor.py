"""New setup editor contracts. All Tk tests use synthetic, disconnected state."""

from __future__ import annotations

import os

import pytest

from keith_ivt.models import make_hysteresis_values, source_values_for_config
from keith_ivt.ui.workbench.editor_preview import SourcePreview


def test_source_preview_downsamples_only_the_display() -> None:
    sequence = [0.0] * 10000
    sequence[4], sequence[7354] = -7.0, 8.0
    sweep = make_hysteresis_values(sequence)
    preview = SourcePreview.sweep(sweep, "V")
    assert len(preview.x) <= 1200
    assert (preview.x[0], preview.x[-1]) == (1, len(sweep))
    assert min(preview.y) == -7.0 and max(preview.y) == 8.0
    assert len(sweep) == 19999
    assert [sweep[int(i) - 1] for i in preview.x] == preview.y


def test_constant_time_preview_never_invents_a_sample_count() -> None:
    hold = SourcePreview.hold(0.0, 10.0, "A")
    assert hold.time and not hold.continuous
    assert hold.x == [0, 10] and hold.y == [0, 0]
    assert SourcePreview.hold(-0.2, None, "V").continuous
    with pytest.raises(ValueError):
        SourcePreview.hold(float("nan"), 10, "A")


@pytest.fixture
def editor_app(monkeypatch, tmp_path):
    if os.environ.get("HAPPYMEASURE_RUN_TK_SMOKE") != "1":
        pytest.skip("Set HAPPYMEASURE_RUN_TK_SMOKE=1 in a desktop session")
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
        app.app_state.dispatch(AppAction.CONNECT_SIMULATED, device_id="SIM", device_model="sim")
        app._refresh_capability_widgets()
        app._show_nav("Sweep")
        app.root.update()
        yield app
        app.root.update()
    finally:
        app.root.destroy()
    assert not errors


def test_program_tracks_mode_reverse_segments_and_validation(editor_app) -> None:
    app = editor_app
    editor = app._program_editor
    app.mode.set("CURR")
    app.hysteresis_check.invoke()
    app.root.update()
    preview = editor.preview_canvas.program
    assert preview.unit == "A" and preview.y == source_values_for_config(app._make_config())
    assert preview.y[0] == preview.y[-1]
    editor.kind_buttons["ADAPTIVE"].invoke()
    app.adaptive_text.delete("1.0", "end")
    app.adaptive_text.insert("1.0", "0, .002, .001\n.002, 0, -.001")
    app.adaptive_remove_duplicates.set(False)
    app.root.update()
    assert editor.preview_canvas.program.y == source_values_for_config(app._make_config())
    app.adaptive_text.insert("end", "\n1,2,0")
    app.root.update()
    invalid_preview = editor.preview_canvas.program
    assert invalid_preview is None
    assert app.adaptive_validation_text.get().startswith("Invalid:")
    app.adaptive_text.delete("3.0", "end")
    app.root.update()
    assert editor.preview_canvas.program.y == source_values_for_config(app._make_config())


def test_custom_interlocks_and_page_cleanup(editor_app) -> None:
    from keith_ivt.ui.app_state import AppAction

    app = editor_app
    editor = app._program_editor
    editor.kind_buttons["TIME"].invoke()
    app.acquisition_profile_combo.set("Custom")
    app.acquisition_profile_combo.event_generate("<<ComboboxSelected>>")
    app.advanced_acquisition_button.invoke()
    app.digital_filter.set(True)
    app.root.update()
    assert editor.section == "Custom"
    assert app.digital_filter_count_entry.instate(["!disabled"])
    app.app_state.dispatch(AppAction.PREPARE_SWEEP)
    app._set_sweep_fields_state()
    app._set_operator_identity_state()
    for control in (
        app.device_entry,
        app.mode_combo,
        app.digital_filter_count_entry,
        app.trigger_delay_entry,
        *editor.kind_buttons.values(),
        *editor.custom_checks,
    ):
        assert control.instate(["disabled"])
    app.app_state.force_idle()
    app._show_nav("Hardware")
    app.root.update()
    assert not editor.winfo_exists() and not editor.selector.winfo_exists()
    assert app._program_editor is None
    app._show_nav("Sweep")
    assert app._program_editor is not editor
    assert app.acquisition_profile.get() == "Custom"
    assert app.digital_filter.get()


def test_closed_editor_drops_fast_when_reconnecting_to_standard_only_instrument(editor_app) -> None:
    from keith_ivt.drivers.base import DriverCapabilities

    app = editor_app
    app.sweep_kind.set("TIME")
    app.nplc.set(1.5)
    app.acquisition_profile.set("Fast")
    app._on_acquisition_profile_changed()
    assert app.nplc.get() == 0.1
    app._show_nav("Hardware")
    app.debug.set(False)
    app._connected = True
    app._active_capabilities = DriverCapabilities(
        name="Standard-only", vendor="Example", model_family="synthetic"
    )
    app._refresh_capability_widgets()
    assert app.acquisition_profile.get() == "Standard"
    assert app.nplc.get() == 1.5
    assert not app._make_config().fast_acquisition


def test_large_font_reflow_keeps_profile_and_range_fields_legible(editor_app) -> None:
    app = editor_app
    app.root.geometry("760x500")
    app.ui_font_size.set(18)
    app.apply_ui_appearance()
    app._show_nav("Sweep")
    editor = app._program_editor
    editor.kind_buttons["TIME"].invoke()
    app.root.update()

    for widget in (
        editor.selector,
        editor.source_title,
        app.compliance_row[0],
        app.constant_row[0],
        app.duration_row[0],
        app.interval_row[0],
    ):
        assert widget.winfo_width() >= widget.winfo_reqwidth()
    editor.select("Ranges")
    app.root.update()
    assert app.nplc_row[0].winfo_width() >= app.nplc_row[0].winfo_reqwidth()
    assert app.delay_row[1].winfo_width() >= 80
    assert app.content_canvas.yview()[1] < 1

    # Resize should retain both the field and the in-progress entry text.
    delay = app.delay_row[1]
    delay.delete(0, "end")
    delay.insert(0, "0.025")
    app.root.geometry("1360x820")
    app.root.update()
    assert app.delay_row[1] is delay
    assert delay.get() == "0.025"


def test_discard_restores_profile_memory_and_plot_choices(editor_app) -> None:
    from keith_ivt.ui.workbench.draft import EditSession

    app = editor_app
    app.device_name.set("Before")
    app.operator.set("Operator A")
    app.nplc.set(0.5)
    app.delay_s.set(0.125)
    app._show_nav("Plot")
    baseline = EditSession.begin(app)
    app.monitor_toggle.invoke()
    app._program_editor.kind_buttons["TIME"].invoke()
    app.device_name.set("Discard me")
    app.operator.set("Operator B")
    app.acquisition_profile_combo.set("Custom")
    app.acquisition_profile_combo.event_generate("<<ComboboxSelected>>")
    app.digital_filter.set(True)
    app.acquisition_profile_combo.set("Fast")
    app.acquisition_profile_combo.event_generate("<<ComboboxSelected>>")
    app.root.update()
    assert app._last_acquisition_profile == "Fast"
    app._discard_edits()
    app.root.update()
    assert app._active_nav == "Plot"
    assert EditSession.begin(app) == baseline
    app.monitor_toggle.invoke()
    app.device_name.set("Kept")
    app.monitor_toggle.invoke()
    app.root.update()
    assert app._make_config().device_name == "Kept"
    assert app._make_config().nplc == 0.5
    assert app._make_config().delay_s == 0.125


def test_table_edits_keep_base_unit_text_and_inline_comments():
    from keith_ivt.ui.workbench.segments import replace_cell, row_indices

    assert row_indices("# first\n\n1,2,1\n3,4,1 # second") == [2, 3]
    assert row_indices("0, 3, 1\n4, 5") is None
    assert row_indices("# comment\r1, 2, 1") is None
    line = "  0.00000, 1.0, 0.005   # fine"
    assert replace_cell(line, 2, "1 mV", "V") == "  0.00000, 1.0, 0.001   # fine"
    assert replace_cell(line, 1, "1 mA", "V") == "  0.00000, 1 mA, 0.005   # fine"


def test_adaptive_table_text_roundtrip_preserves_config_and_rejects_bad_cells(editor_app):
    app = editor_app
    app.sweep_kind.set("ADAPTIVE")
    editor = app._program_editor
    table = editor.adaptive
    original = "# Device\n-0.1, 0, .05 # sweep\n\n0, .2, .1"
    app.adaptive_segments.set(original)
    app.root.update()
    assert len(table.cells) == 2 and table.cells[0][0].get() == "-100 mV"
    table.toggle.invoke()
    app.root.update()
    assert app.adaptive_text.winfo_ismapped()
    assert app.adaptive_text.get("1.0", "end-1c") == original
    table.toggle.invoke()
    app.root.update()
    assert table.cells[0][0].winfo_ismapped()
    field = table.cells[0][2]
    field.delete(0, "end")
    field.insert(0, "25 mV")
    # Start may happen in the same Tk turn, before preview validation.
    config = app._make_config()
    assert config.adaptive_segments == original.replace(".05", "0.025")
    app.root.update()
    assert editor.preview_canvas.program.y == source_values_for_config(config)
    table.add.invoke()
    app.root.update()
    assert len(table.cells) == 3
    assert editor.preview_canvas.program is None
    with pytest.raises(ValueError):
        app._make_config()
    for entry, val in zip(table.cells[-1], ("0.2", "300 mV", "25 mA"), strict=True):
        entry.insert(0, val)
    with pytest.raises(ValueError):
        app._make_config()
    assert table.cells[-1][2].instate(["invalid"])
    table.cells[-1][2].delete(0, "end")
    table.cells[-1][2].insert(0, "0.025")
    table.cells[-1][2].event_generate("<FocusOut>")
    assert table.cells[-1][2].get() == "25 mV"
    assert table.cells[-1][2].instate(["!invalid"])
    app.root.update()
    assert editor.preview_canvas.program.y == source_values_for_config(app._make_config())
    table.delete_buttons[-1].invoke()
    app.root.update()
    assert app._make_config().adaptive_segments == config.adaptive_segments


def test_adaptive_table_handles_malformed_text_and_pages_lock_during_run(editor_app):
    from keith_ivt.ui.app_state import AppAction

    app = editor_app
    app.sweep_kind.set("ADAPTIVE")
    table = app._program_editor.adaptive
    app.adaptive_segments.set("1,2")
    app.root.update()
    assert table.toggle.instate(["disabled"]) and app.adaptive_text.winfo_ismapped()
    app.adaptive_text.delete("1.0", "end")
    original = "\n".join(f"{i},{i+1},1" for i in range(11))
    app.adaptive_text.insert("1.0", original)
    app.root.update()
    table.toggle.invoke()
    app.root.update()
    assert len(table.cells) == table.page_size
    table.next.invoke()
    assert table.cells[0][0].get() == "5 V"
    app.app_state.dispatch(AppAction.PREPARE_SWEEP)
    app._set_sweep_fields_state()
    table.next.invoke()
    for w in (*table.cells[0], table.add, *table.delete_buttons):
        assert w.instate(["disabled"])
    assert app.adaptive_text.cget("state") == "disabled"
    assert app.adaptive_segments.get() == original
    app.app_state.force_idle()


def test_malformed_draft_is_read_only_on_disconnected_mount(editor_app):
    from keith_ivt.ui.app_state import AppAction

    app = editor_app
    app.sweep_kind.set("ADAPTIVE")
    app._show_nav("Hardware")
    app.app_state.dispatch(AppAction.DISCONNECT)
    app.adaptive_segments.set("broken")
    app._show_nav("Sweep")
    app.root.update()
    assert app.adaptive_text.winfo_ismapped()
    assert app.adaptive_text.cget("state") == "disabled"
    assert app.adaptive_text.get("1.0", "end-1c") == "broken"
