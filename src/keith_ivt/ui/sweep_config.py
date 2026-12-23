from __future__ import annotations

import math
from tkinter import messagebox

from keith_ivt.ui.fast_acquisition import PROFILE_FAST
from keith_ivt.ui.workbench.editor_preview import SourcePreview
from keith_ivt.ui.workbench.presentation import quantity
from keith_ivt.ui.workbench.plan_size import step_count, timed_count

from keith_ivt.core.adaptive_logic import MAX_ADAPTIVE_POINTS
from keith_ivt.models import (
    SweepKind,
    SweepMode,
    estimate_point_seconds,
    make_hysteresis_values,
    make_source_values,
)
from keith_ivt.sweeps.table_sweep import parse_segment_text


from keith_ivt.ui.mixin_typing import UiMixinTyping


class SweepConfigMixin(UiMixinTyping):
    def _refresh_time_config(self, *_args) -> None:
        self._update_time_duration_state()
        self._update_point_count()

    def _mode_from_ui(self) -> SweepMode:
        value = str(self.mode.get()).strip()
        aliases = {
            SweepMode.VOLTAGE_SOURCE.value: SweepMode.VOLTAGE_SOURCE,
            SweepMode.CURRENT_SOURCE.value: SweepMode.CURRENT_SOURCE,
            "Voltage": SweepMode.VOLTAGE_SOURCE,
            "Voltage source": SweepMode.VOLTAGE_SOURCE,
            "V-source": SweepMode.VOLTAGE_SOURCE,
            "Current": SweepMode.CURRENT_SOURCE,
            "Current source": SweepMode.CURRENT_SOURCE,
            "I-source": SweepMode.CURRENT_SOURCE,
        }
        try:
            return aliases[value]
        except KeyError:
            return SweepMode(value)

    def _sweep_kind_from_ui(self) -> SweepKind:
        value = str(self.sweep_kind.get()).strip()
        aliases = {
            SweepKind.STEP.value: SweepKind.STEP,
            SweepKind.CONSTANT_TIME.value: SweepKind.CONSTANT_TIME,
            SweepKind.ADAPTIVE.value: SweepKind.ADAPTIVE,
            SweepKind.MANUAL_OUTPUT.value: SweepKind.MANUAL_OUTPUT,
            "Step": SweepKind.STEP,
            "Time": SweepKind.CONSTANT_TIME,
            "Constant time": SweepKind.CONSTANT_TIME,
            "Adaptive": SweepKind.ADAPTIVE,
            "Manual output": SweepKind.MANUAL_OUTPUT,
        }
        try:
            return aliases[value]
        except KeyError:
            return SweepKind(value)

    def _bind_variables(self) -> None:
        self.mode.trace_add("write", self._on_mode_changed)
        self.sweep_kind.trace_add("write", self._on_sweep_kind_changed)
        for var in [
            self.start,
            self.stop,
            self.step,
            self.constant_value,
            self.duration_s,
            self.interval_s,
            self.nplc,
            self.delay_s,
            self.debug_model,
        ]:
            var.trace_add("write", lambda *_: self._update_point_count())
        self.hysteresis.trace_add("write", lambda *_: self._update_point_count())
        self.adaptive_remove_duplicates.trace_add(
            "write", lambda *_: self._adaptive_input_changed()
        )
        self.constant_until_stop.trace_add("write", self._refresh_time_config)
        self.debug.trace_add("write", self._on_debug_changed)

    def _on_mode_changed(self, *_):
        new_value = self.mode.get()
        if getattr(self, "_applying_preset", False):
            self._last_mode_value = new_value
            return
        if new_value == self._last_mode_value:
            return
        if not self._confirm_clear_existing_data("changing source mode"):
            self.mode.set(self._last_mode_value)
            return
        self._last_mode_value = new_value
        self._apply_mode_safe_defaults(new_value)
        self._update_units_for_mode()
        self._update_dynamic_sweep_fields()
        self._update_point_count()

    def _on_sweep_kind_changed(self, *_):
        new_value = self.sweep_kind.get()
        if getattr(self, "_applying_preset", False):
            self._last_sweep_kind_value = new_value
            return
        if new_value == self._last_sweep_kind_value:
            return
        if not self._confirm_clear_existing_data("changing sweep type"):
            self.sweep_kind.set(self._last_sweep_kind_value)
            return
        self._last_sweep_kind_value = new_value
        self._apply_default_views_for_sweep_kind(new_value)
        self._update_dynamic_sweep_fields()
        self._update_hysteresis_state()
        self._update_point_count()

    def _confirm_clear_existing_data(self, reason: str) -> bool:
        if not self._datasets.all():
            return True
        answer = messagebox.askyesnocancel(
            "Save or clear existing data?",
            f"Existing device traces are present. Before {reason}, save or clear them.\n\nYes = Export Data, then clear\nNo = Clear without saving\nCancel = Do not change",
        )
        if answer is None:
            return False
        if answer is True:
            if not self.save_all_traces():
                return False
        self._datasets.clear()
        self._refresh_trace_list()
        self._redraw_all_plots()
        self.log_event(f"Existing traces cleared before {reason}.")
        return True

    def _apply_mode_safe_defaults(self, mode_value: str) -> None:
        """Apply unit-consistent debug-safe defaults when switching source mode.

        Without this, switching from voltage-source defaults (-1..1 V) to
        current-source keeps -1..1 A with a 0.01 V compliance, so a linear
        resistor looks flat because the simulated measurement correctly hits
        voltage compliance.  These defaults keep the first debug curve readable.
        """
        try:
            if mode_value == SweepMode.CURRENT_SOURCE.value:
                self.start.set(-1e-3)
                self.stop.set(1e-3)
                self.step.set(1e-4)
                self.constant_value.set(1e-4)
                self.compliance.set(10.0)
                if not self.auto_source_range.get():
                    self.source_range.set(max(float(self.source_range.get()), 1e-3))
                if not self.auto_measure_range.get():
                    self.measure_range.set(max(float(self.measure_range.get()), 10.0))
            else:
                self.start.set(-1.0)
                self.stop.set(1.0)
                self.step.set(0.1)
                self.constant_value.set(0.1)
                self.compliance.set(0.01)
                if not self.auto_source_range.get():
                    self.source_range.set(max(float(self.source_range.get()), 1.0))
                if not self.auto_measure_range.get():
                    self.measure_range.set(max(float(self.measure_range.get()), 0.01))
        except Exception:
            pass
        self._capture_numeric_entry_defaults(
            (
                self.start,
                self.stop,
                self.step,
                self.constant_value,
                self.compliance,
                self.source_range,
                self.measure_range,
            )
        )

    def _update_units_for_mode(self) -> None:
        if self.mode.get() == SweepMode.VOLTAGE_SOURCE.value:
            self.start_label.set("Start (V)")
            self.stop_label.set("Stop (V)")
            self.step_label.set("Step (V)")
            self.const_label.set("Set voltage (V)")
            source_unit, measure_unit = "V", "A"
            self.compliance_label.set("Compliance (A)")
            source_label = "Voltage source range"
            measure_label = "Current measurement range"
        else:
            self.start_label.set("Start (A)")
            self.stop_label.set("Stop (A)")
            self.step_label.set("Step (A)")
            self.const_label.set("Set current (A)")
            source_unit, measure_unit = "A", "V"
            self.compliance_label.set("Compliance (V)")
            source_label = "Current source range"
            measure_label = "Voltage measurement range"
        quantity = getattr(self, "measure_quantity", None)
        if quantity is not None and quantity.winfo_exists():
            quantity.configure(text=f"→ {measure_unit}")
        for row, label, unit in (
            (getattr(self, "source_range_row", None), source_label, source_unit),
            (getattr(self, "measure_range_row", None), measure_label, measure_unit),
        ):
            try:
                if row and row[0].winfo_exists():
                    row[0].configure(text=label)
                    row[3].configure(text=unit)
                    row[1].event_generate("<<QuantityUnitChanged>>")
            except Exception:
                pass

    def _update_hysteresis_state(self) -> None:
        enabled_kind = self.sweep_kind.get() in {SweepKind.STEP.value, SweepKind.ADAPTIVE.value}
        if not enabled_kind and self.hysteresis.get():
            self.hysteresis.set(False)
        btn = getattr(self, "hysteresis_check", None)
        try:
            if btn and btn.winfo_exists():
                run_state = getattr(self, "_run_state", "idle")
                editable = bool(
                    getattr(self, "_connected", False)
                    and run_state in {"idle", "stopped", "completed", "aborted"}
                )
                btn.configure(state="normal" if enabled_kind and editable else "disabled")
                if enabled_kind:
                    btn.grid()
                else:
                    btn.grid_remove()
        except Exception:
            self.hysteresis_check = None

    def _update_dynamic_sweep_fields(self) -> None:
        editor = getattr(self, "_program_editor", None)
        if editor is not None:
            editor.reload()

    def _update_time_duration_state(self) -> None:
        pair = getattr(self, "duration_row", None)
        try:
            if pair and len(pair) > 1 and pair[0].winfo_exists() and pair[1].winfo_exists():
                editable = bool(
                    getattr(self, "_connected", False)
                    and getattr(self, "_run_state", "idle")
                    in {"idle", "stopped", "completed", "aborted"}
                )
                disabled = bool(self.constant_until_stop.get()) or not editable
                state = ["disabled"] if disabled else ["!disabled"]
                pair[0].state(state)
                pair[1].state(state)
        except Exception:
            self.duration_row = None

    def _adaptive_segment_text(self) -> str:
        editor = getattr(self, "adaptive_text", None)
        if editor is not None and editor.winfo_exists():
            return editor.get("1.0", "end-1c")
        return self.adaptive_segments.get()

    def _resize_adaptive_editor(self, text: str) -> None:
        editor = getattr(self, "adaptive_text", None)
        if editor is None or not editor.winfo_exists():
            return
        line_count = max(4, min(12, text.count("\n") + 1))
        if int(editor.cget("height")) != line_count:
            editor.configure(height=line_count)
            self._refresh_content_scrollregion_later()

    def _adaptive_values_from_rows(self) -> list[float]:
        """Backward-compatible name for generated Adaptive values."""
        return parse_segment_text(
            self._adaptive_segment_text(),
            remove_duplicates=bool(self.adaptive_remove_duplicates.get()),
        )

    def _adaptive_logic_from_table(self) -> str:
        values = self._adaptive_values_from_rows()
        return "values = " + repr([float(v) for v in values])

    def _sync_adaptive_logic_text(self) -> None:
        text = self._adaptive_segment_text()
        self.adaptive_segments.set(text)
        self.adaptive_logic.set(self._adaptive_logic_from_table())

    def _adaptive_input_changed(self, _event=None) -> None:
        def refresh() -> None:
            self._adaptive_refresh = None
            text = self._adaptive_segment_text()
            self.adaptive_segments.set(text)
            self._resize_adaptive_editor(text)
            try:
                values = parse_segment_text(
                    text,
                    remove_duplicates=bool(self.adaptive_remove_duplicates.get()),
                )
            except ValueError as exc:
                self.adaptive_validation_text.set(f"Invalid: {exc}")
            else:
                unit = "V" if self._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A"
                self.adaptive_validation_text.set(
                    f"Forward: {len(values)} points  ·  {quantity(values[0],unit)} → {quantity(values[-1],unit)}"
                )
                self.adaptive_logic.set("values = " + repr([float(v) for v in values]))
            self._update_point_count()

        root = getattr(self, "root", None)
        if root is not None:
            if getattr(self, "_adaptive_refresh", None) is None:
                self._adaptive_refresh = root.after_idle(refresh)
        else:
            refresh()

    def _open_adaptive_logic_dialog(self):
        messagebox.showinfo(
            "Adaptive segment syntax",
            "Enter one start, stop, step segment per line.\n\n"
            "Step is a magnitude; Start and Stop determine direction.\n"
            "Ascending: 1, 20, 1\n"
            "Descending: 20, 1, 1 (or 20, 1, -1)",
        )

    def validate_adaptive_logic(self, use_existing_logic: bool = False) -> bool:
        try:
            values = parse_segment_text(
                self._adaptive_segment_text(),
                remove_duplicates=bool(self.adaptive_remove_duplicates.get()),
                max_points=MAX_ADAPTIVE_POINTS,
            )
            self._sync_adaptive_logic_text()
        except ValueError as exc:
            messagebox.showerror("Adaptive sweep error", str(exc))
            self.log_event(f"Adaptive sweep validation failed: {exc}")
            return False
        messagebox.showinfo(
            "Adaptive sweep valid",
            f"Generated {len(values)} source values.\nFirst: {values[0]:.6g}\nLast: {values[-1]:.6g}",
        )
        self.log_event(f"Adaptive sweep validated: {len(values)} points.")
        self._update_point_count()
        return True

    def _update_range_state(self) -> None:
        pairs = (
            ("source_range_row", self.auto_source_range),
            ("measure_range_row", self.auto_measure_range),
        )
        busy = getattr(self, "_run_state", "idle") not in {
            "idle",
            "stopped",
            "completed",
            "aborted",
        }
        editable = bool(self._connected and not busy)
        for attr, auto_var in pairs:
            pair = getattr(self, attr, None)
            try:
                is_auto = bool(auto_var.get())
                if pair and len(pair) > 1 and pair[1].winfo_exists():
                    pair[1].configure(state="disabled" if (is_auto or not editable) else "normal")
                if pair and len(pair) > 2 and pair[2].winfo_exists():
                    pair[2].configure(
                        state="normal" if editable else "disabled",
                        text="✓ Auto" if is_auto else "Fixed",
                        style="ToggleOn.TButton" if is_auto else "ToggleOff.TButton",
                    )
                    if is_auto:
                        pair[1].grid_remove()
                    else:
                        pair[1].grid()
            except Exception:
                setattr(self, attr, None)

    def _update_point_count(self) -> None:
        editor = getattr(self, "_program_editor", None)
        preview = None
        try:
            kind = self.sweep_kind.get()
            if kind == SweepKind.CONSTANT_TIME.value:
                if editor is not None:
                    preview = SourcePreview.hold(
                        self.constant_value.get(),
                        None if self.constant_until_stop.get() else self.duration_s.get(),
                        "V" if self._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A",
                    )
                profile = getattr(self, "acquisition_profile", None)
                if profile is not None and profile.get() == PROFILE_FAST:
                    # Fast reads are host-paced. The saved Standard interval cannot
                    # predict a sample count, a period, or a time to completion.
                    duration = "Until stop"
                    if not self.constant_until_stop.get():
                        seconds = self.duration_s.get()
                        if not math.isfinite(seconds) or seconds <= 0:
                            raise ValueError("Invalid acquisition duration")
                        duration = f"{seconds:g} s"
                    self.points_text.set(f"Fast · {duration} · No fixed interval")
                    self.controls_title_text.set(f"Fast · {duration}")
                    return
                if self.constant_until_stop.get():
                    per_point = estimate_point_seconds(
                        self.nplc.get(),
                        kind,
                        self.interval_s.get(),
                        self.delay_s.get(),
                        int(self.baud_rate.get()),
                    )
                    self.points_text.set(f"Points: continuous · Interval: {per_point:.2f}s")
                    self.controls_title_text.set(f"Controls (continuous, {per_point:.2f} s/pt)")
                    return
                # A mistyped SI prefix can temporarily imply billions of samples.
                # Counting a uniform hold should never allocate a list during editing.
                count = timed_count(self.duration_s.get(), self.interval_s.get())
                per_point = estimate_point_seconds(
                    self.nplc.get(),
                    kind,
                    self.interval_s.get(),
                    self.delay_s.get(),
                    int(self.baud_rate.get()),
                )
            elif kind == SweepKind.ADAPTIVE.value:
                values = parse_segment_text(
                    self._adaptive_segment_text(),
                    remove_duplicates=bool(self.adaptive_remove_duplicates.get()),
                )
                if self.hysteresis.get():
                    values = make_hysteresis_values(values)
                per_point = estimate_point_seconds(
                    self.nplc.get(), delay_s=self.delay_s.get(), baud_rate=int(self.baud_rate.get())
                )
            else:
                start, stop, step = self.start.get(), self.stop.get(), abs(self.step.get())
                # Keep the draft responsive. The Start path still plans the full run.
                forward = step_count(start, stop, step)
                if forward > MAX_ADAPTIVE_POINTS:
                    size = 2 * forward - 1 if self.hysteresis.get() else forward
                    unit = "V" if self._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A"
                    end = start + math.copysign((forward - 1) * step, stop - start)
                    preview = (
                        SourcePreview([1, forward, size], [start, end, start], unit)
                        if self.hysteresis.get()
                        else SourcePreview([1, forward], [start, end], unit)
                    )
                    self.points_text.set(f"Approx. {size:,} pts")
                    self.controls_title_text.set(f"Controls (~{size:,} pts)")
                    return
                values = make_source_values(start, stop, step)
                if self.hysteresis.get():
                    values = make_hysteresis_values(values)
                per_point = estimate_point_seconds(
                    self.nplc.get(), delay_s=self.delay_s.get(), baud_rate=int(self.baud_rate.get())
                )
            if kind != SweepKind.CONSTANT_TIME.value:
                count = len(values)
                if editor is not None:
                    preview = SourcePreview.sweep(
                        values, "V" if self._mode_from_ui() is SweepMode.VOLTAGE_SOURCE else "A"
                    )
            total_s = count * per_point
            self.points_text.set(f"Points: {count} · Est: {total_s:.1f}s")
            self.controls_title_text.set(f"Controls ({count} pts, {total_s:.1f} sec)")
        except Exception:
            self.points_text.set("Points: invalid · Est: --")
            self.controls_title_text.set("Controls (--)")
            preview = None
        finally:
            if editor is not None:
                editor.preview_canvas.set_program(preview)
            self._set_sweep_fields_state()
