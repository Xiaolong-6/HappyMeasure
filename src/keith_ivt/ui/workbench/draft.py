"""Editor boundary. No hardware variables, acquired traces or disk settings are rolled back."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import tkinter as tk

from keith_ivt.ui.workbench.presentation import Program


def read_program(app) -> Program | None:
    """Read the editor without triggering validation, mutation or hardware activity."""
    try:
        return Program(
            app.device_name.get().strip() or "Device",
            app._mode_from_ui(),
            app._sweep_kind_from_ui(),
            app.compliance.get(),
            app.start.get(),
            app.stop.get(),
            app.step.get(),
            app.hysteresis.get(),
            app.constant_value.get(),
            app.duration_s.get(),
            app.constant_until_stop.get(),
            app.acquisition_profile.get(),
        )
    except (ValueError, tk.TclError):
        return None  # An intermediate edit may just be a minus sign.


_FIELDS = (
    "device_name",
    "operator",
    "mode",
    "sweep_kind",
    "start",
    "stop",
    "step",
    "compliance",
    "nplc",
    "delay_s",
    "hysteresis",
    "constant_value",
    "duration_s",
    "interval_s",
    "constant_until_stop",
    "adaptive_segments",
    "adaptive_remove_duplicates",
    "adaptive_logic",
    "auto_source_range",
    "auto_measure_range",
    "source_range",
    "measure_range",
    "debug_model",
    "acquisition_profile",
    "acquisition_advanced_visible",
)
_MEMORY = (
    "_last_acquisition_profile",
    "_pre_fast_nplc",
    "_pre_fast_delay_s",
    "_custom_acquisition_snapshot",
)


@dataclass
class EditSession:
    fields: dict[str, object]
    acquisition: dict[str, object]
    views: dict

    @classmethod
    def begin(cls, app) -> EditSession:
        app._restore_all_numeric_entry_defaults()
        names = _FIELDS + app._ADVANCED_VAR_NAMES
        # Preserve Tk's exact text, including precision and an unfinished custom field.
        return cls(
            {k: app.root.getvar(str(getattr(app, k))) for k in names},
            {k: deepcopy(getattr(app, k)) for k in _MEMORY},
            {view: var.get() for view, var in app.plot_view_vars.items()},
        )

    def restore(self, app) -> None:
        # The page must be unmounted before rollback. Its dynamic widgets otherwise
        # reapply profile defaults and adaptive text over the restored values.
        app._applying_preset = True
        try:
            for name, value in self.fields.items():
                getattr(app, name).set(value)
            for name, value in self.acquisition.items():
                setattr(app, name, value)
            for view, selected in self.views.items():
                app.plot_view_vars[view].set(selected)
        finally:
            app._applying_preset = False
        app._last_mode_value = app.mode.get()
        app._last_sweep_kind_value = app.sweep_kind.get()
        app._update_units_for_mode()
        app._update_point_count()
        app._refresh_plot_view_buttons()
        app._redraw_all_plots()
