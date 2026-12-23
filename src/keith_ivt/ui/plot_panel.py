from __future__ import annotations

import time
from typing import Any
import warnings
from tkinter import StringVar, Toplevel, filedialog, ttk

from matplotlib.figure import Figure
from matplotlib.ticker import EngFormatter, ScalarFormatter

from keith_ivt.models import SweepKind, SweepResult
from keith_ivt.ui.export_naming import suggested_figure_name
from keith_ivt.ui.plot_views import PlotView, layout_grid, xy_for_view
from keith_ivt.ui.plot_optimizer import extrema_envelope
from keith_ivt.ui.time_plot_settings import (
    TIME_HISTORY_MODES,
    TIME_MARKER_MODES,
    TIME_REFRESH_INTERVALS_MS,
    normalize_history_points,
    normalize_history_mode,
    normalize_refresh_interval_ms,
    time_marker_for,
)
from keith_ivt.ui.workbench.charts import build_charts, export_chart, fit_annotations, sync_charts
from keith_ivt.ui.workbench.chart_styles import style_axis
from keith_ivt.ui.workbench.cursor import Samples


from keith_ivt.ui.mixin_typing import UiMixinTyping


class PlotPanelMixin(UiMixinTyping):
    _axes: list[Any]
    _swapped_views: set[PlotView]
    _plot_pan_state: dict[str, Any] | None
    _plot_hover_annotation: Any | None
    _last_live_plot_refresh_at: float | None
    _live_plot_failed = False

    def _build_plot_panel(self) -> None:
        build_charts(self)

    def _pane_contains(self, widget) -> bool:
        if not hasattr(self, "plot_trace_pane"):
            return False
        try:
            return str(widget) in self.plot_trace_pane.panes()
        except Exception:
            return False

    def _safe_add_plot_trace_pane(self, widget, *, before_trace: bool = False) -> None:
        """Add a plot/trace pane without theme-specific options that can fail on Tcl variants."""
        if self._pane_contains(widget):
            return
        # Some Tcl/Tk builds reject ttk.PanedWindow add/insert options such as
        # weight.  The previous implementation swallowed that error, leaving the
        # whole plot area empty.  Add panes with no non-portable options first,
        # then set the sash position later.
        if before_trace and self._pane_contains(self.trace_panel):
            self.plot_trace_pane.insert(0, widget)
        else:
            self.plot_trace_pane.add(widget)

    def _remember_trace_height(self, _event) -> None:
        pane = self.plot_trace_pane
        if self._pane_contains(self.trace_panel):
            self._trace_height = pane.winfo_height() - pane.sashpos(0)

    def _fit_trace_splitter(self, _event=None) -> None:
        """Give growth to the canvas, retaining the user’s preferred tray height."""
        if not self._pane_contains(self.trace_panel):
            return
        pane = self.plot_trace_pane
        height = pane.winfo_height()
        if height < 110:
            return
        # Leave room for at least one real data row below the header, even
        # when a large font and a horizontal scrollbar consume extra height.
        row = int(self.style.lookup("Traces.Treeview", "rowheight"))
        requested = self.trace_panel.winfo_reqheight() + 8
        minimum = max(108, requested - row)
        preferred = getattr(self, "_trace_height", requested)
        plot_min = max(min(148, height - minimum), int(height * 0.25))
        tray = min(max(minimum, preferred), height - plot_min)
        pane.sashpos(0, height - tray)

    def _ensure_plot_trace_panes(self, show_plot: bool = True, show_trace: bool = True) -> None:
        """Show plot and trace panels in a vertical, draggable splitter."""
        if not hasattr(self, "plot_trace_pane"):
            return
        try:
            # The plot pane is the primary display path and must never be removed;
            # removing it caused a blue empty background on some Windows/Tk builds.
            self._safe_add_plot_trace_pane(self.plot_body, before_trace=True)
            if show_trace:
                if not self._pane_contains(self.trace_panel):
                    self._safe_add_plot_trace_pane(self.trace_panel)
                    self.root.after_idle(self._fit_trace_splitter)
            elif self._pane_contains(self.trace_panel):
                self.plot_trace_pane.forget(self.trace_panel)
        except Exception as exc:
            self.log_event(f"Plot/trace pane update failed: {exc}")

    def _update_plot_body_layout(self) -> None:
        if hasattr(self, "trace_panel"):
            sync_charts(self, self._run_state in {"running", "preparing", "paused", "stopping"})

    def _toggle_plot_view(self, view: PlotView) -> None:
        self.plot_view_vars[view].set(not self.plot_view_vars[view].get())
        self._on_plot_view_changed()

    def _refresh_plot_view_buttons(self) -> None:
        for view, button in getattr(self, "plot_view_buttons", {}).items():
            visible = self.plot_view_vars[view].get()
            button.configure(
                style="CurrentView.TButton" if visible else "View.TButton",
                image=self._chart_icons["checked" if visible else "unchecked"],
            )

    def _on_plot_view_changed(self) -> None:
        self._refresh_plot_view_buttons()
        # A view change may happen while paused. Keep the current acquisition
        # isolated from stored traces even when no further samples are coming.
        live = self._run_state in {"running", "paused", "stopping"}
        self._redraw_all_plots(live_only=live, force=True)
        self.log_event("Plot views updated.")

    def _apply_default_views_for_sweep_kind(self, kind: str | None = None) -> None:
        kind = kind or self.sweep_kind.get()
        defaults = {v: False for v in self.plot_view_vars}
        if kind == SweepKind.CONSTANT_TIME.value:
            defaults[PlotView.SIGNAL_TIME] = True
        else:
            defaults[PlotView.LINEAR] = True
        for view, value in defaults.items():
            if view is PlotView.SPARE:
                value = False
            self.plot_view_vars[view].set(value)
        self._refresh_plot_view_buttons()
        self._redraw_all_plots()

    def _selected_views(self) -> list[PlotView]:
        return [
            v for v, var in self.plot_view_vars.items() if var.get() and v is not PlotView.SPARE
        ]

    @staticmethod
    def _unit_family(label: str) -> str:
        lower = label.lower()
        if "current" in lower or "(a" in lower:
            return "current"
        if "voltage" in lower or "(v" in lower:
            return "voltage"
        if "ohm" in lower or "ω" in lower or "v/i" in lower or "dv/di" in lower:
            return "resistance"
        if "time" in lower or "elapsed" in lower or "(s" in lower:
            return "time"
        return "unknown"

    @staticmethod
    def _unit_choices_for_label(label: str) -> list[str]:
        family = PlotPanelMixin._unit_family(label)
        choices = {
            "current": ["Auto", "A", "mA", "µA", "nA"],
            "voltage": ["Auto", "V", "mV"],
            "resistance": ["Auto", "Ω", "kΩ", "MΩ"],
            "time": ["Auto", "s", "ms"],
        }
        return choices.get(family, ["Auto"])

    def _unit_scale_for_label(self, label: str, unit: str) -> tuple[float, str]:
        if unit == "Auto":
            return 1.0, label
        table = {
            "A": (1.0, "A"),
            "mA": (1e3, "mA"),
            "µA": (1e6, "µA"),
            "nA": (1e9, "nA"),
            "V": (1.0, "V"),
            "mV": (1e3, "mV"),
            "Ω": (1.0, "Ω"),
            "kΩ": (1e-3, "kΩ"),
            "MΩ": (1e-6, "MΩ"),
            "s": (1.0, "s"),
            "ms": (1e3, "ms"),
        }
        if unit not in table or unit not in self._unit_choices_for_label(label):
            return 1.0, label
        scale, label_unit = table[unit]
        base = label.split("(")[0].strip() or label
        return scale, f"{base} ({label_unit})"

    def _format_axis_numbers(self, ax) -> None:
        fmt = self.plot_number_format.get()
        if fmt == "Scientific":
            formatter = ScalarFormatter(useMathText=True)
            formatter.set_scientific(True)
            formatter.set_powerlimits((-3, 3))
            ax.yaxis.set_major_formatter(formatter)
        elif fmt == "Engineering":
            ax.yaxis.set_major_formatter(EngFormatter())

    def _is_view_swapped(self, view) -> bool:
        swapped: set[PlotView] = getattr(self, "_swapped_views", set())
        try:
            return view in swapped
        except Exception:
            return False

    def _swap_xy_for_axis_view(self, view) -> None:
        if view is None:
            return
        swapped = set(getattr(self, "_swapped_views", set()))
        if view in swapped:
            swapped.remove(view)
        else:
            swapped.add(view)
        self._swapped_views = swapped
        self._redraw_all_plots(live_only=bool(getattr(self, "_plot_live_only", False)))

    def _time_history_count(self) -> int | None:
        if normalize_history_mode(self.time_plot_history_mode.get()) == "All data":
            return None
        return normalize_history_points(self.time_plot_history_points.get())

    def _result_for_view(self, result, view, *, live: bool = False):
        """Return a display-only live Time subset without changing static traces."""
        if not live or view is not PlotView.SIGNAL_TIME:
            return result
        count = self._time_history_count()
        if count is None or len(result.points) <= count:
            return result
        return SweepResult(result.config, result.points[-count:], list(result.warnings))

    def _live_result_for_view(self, view):
        """Build only the point sequence needed by this live display view."""
        config = self._live_config
        if config is None:
            return None
        if view is PlotView.SIGNAL_TIME:
            count = self._time_history_count()
            if count is not None:
                points = (
                    self._live_points[-count:]
                    if len(self._live_points) > count
                    else self._live_points
                )
                return SweepResult(config, points)
        return SweepResult(config, list(self._live_points))

    def _prepare_view_data(self, result, view, *, live: bool = False):
        """Return (x, y, xlabel, ylabel, title, y_is_log, swapped) with unit scaling applied."""
        x, y, xlabel, ylabel, title, y_is_log = xy_for_view(
            self._result_for_view(result, view, live=live), view
        )
        swapped = self._is_view_swapped(view)
        if swapped:
            x, y = y, x
            xlabel, ylabel = ylabel, xlabel
        xscale, xlabel = self._unit_scale_for_label(xlabel, self.plot_x_unit.get())
        yscale, ylabel = self._unit_scale_for_label(ylabel, self.plot_y_unit.get())
        x = [v * xscale for v in x]
        y = [v * yscale for v in y]
        return x, y, xlabel, ylabel, title, y_is_log, swapped

    def _marker_for_view(self, view: PlotView, displayed_points: int) -> str | None:
        if view is PlotView.SIGNAL_TIME:
            return time_marker_for(self.time_plot_marker_mode.get(), displayed_points)
        fmt = self.plot_format.get().lower()
        return "." if "marker" in fmt else None

    def _linestyle_for_view(self, view: PlotView, marker: str | None) -> str:
        fmt = self.plot_format.get().lower()
        linestyle = "-" if "line" in fmt else "None"
        # Time Auto/Off must remain a readable line even if the legacy global
        # style was previously set to marker-only.
        if view is PlotView.SIGNAL_TIME and marker is None and linestyle == "None":
            return "-"
        return linestyle

    def _live_plot_refresh_due(self) -> bool:
        if self._live_plot_failed:
            return False
        last = getattr(self, "_last_live_plot_refresh_at", None)
        if last is None:
            return True
        interval_ms = normalize_refresh_interval_ms(self.time_plot_refresh_ms.get())
        return time.monotonic() - last >= interval_ms / 1000.0

    def _show_time_plot_settings(self) -> None:
        existing = getattr(self, "_time_plot_settings_window", None)
        if existing is not None:
            try:
                if existing.winfo_exists():
                    existing.deiconify()
                    existing.lift()
                    return
            except Exception:
                pass

        win = Toplevel(self.root)
        self._time_plot_settings_window = win
        win.title("Time Plot Settings")
        win.resizable(False, False)
        try:
            win.transient(self.root)
        except Exception:
            pass
        frame = ttk.Frame(win, padding=(14, 12))
        frame.grid(row=0, column=0, sticky="nsew")
        frame.columnconfigure(1, weight=1)

        marker_var = StringVar(value=self.time_plot_marker_mode.get())
        history_var = StringVar(value=self.time_plot_history_mode.get())
        points_var = StringVar(value=str(self.time_plot_history_points.get()))
        refresh_var = StringVar(value=f"{self.time_plot_refresh_ms.get()} ms")
        validation_text = StringVar(value="")

        ttk.Label(frame, text="Display style", style="Card.TLabel").grid(
            row=0, column=0, columnspan=2, sticky="w", pady=(0, 6)
        )
        ttk.Label(frame, text="Markers").grid(row=1, column=0, sticky="w", padx=(0, 12), pady=3)
        marker_combo = ttk.Combobox(
            frame, textvariable=marker_var, values=TIME_MARKER_MODES, state="readonly", width=18
        )
        marker_combo.grid(row=1, column=1, sticky="ew", pady=3)

        ttk.Label(frame, text="Live display", style="Card.TLabel").grid(
            row=2, column=0, columnspan=2, sticky="w", pady=(12, 6)
        )
        ttk.Label(frame, text="History").grid(row=3, column=0, sticky="w", padx=(0, 12), pady=3)
        history_combo = ttk.Combobox(
            frame, textvariable=history_var, values=TIME_HISTORY_MODES, state="readonly", width=18
        )
        history_combo.grid(row=3, column=1, sticky="ew", pady=3)

        ttk.Label(frame, text="Points").grid(row=4, column=0, sticky="w", padx=(0, 12), pady=3)
        points_spin = ttk.Spinbox(
            frame,
            from_=1,
            to=10_000_000,
            textvariable=points_var,
            width=18,
            style="History.TSpinbox",
        )
        points_spin.grid(row=4, column=1, sticky="ew", pady=3)

        ttk.Label(frame, text="Refresh interval").grid(
            row=5, column=0, sticky="w", padx=(0, 12), pady=3
        )
        refresh_combo = ttk.Combobox(
            frame,
            textvariable=refresh_var,
            values=[f"{value} ms" for value in TIME_REFRESH_INTERVALS_MS],
            state="readonly",
            width=18,
        )
        refresh_combo.grid(row=5, column=1, sticky="ew", pady=3)
        ttk.Label(frame, textvariable=validation_text, style="Muted.TLabel").grid(
            row=6, column=0, columnspan=2, sticky="w", pady=(5, 0)
        )

        def apply_settings(*_args) -> None:
            self.time_plot_marker_mode.set(marker_var.get())
            self.time_plot_history_mode.set(history_var.get())
            try:
                points = normalize_history_points(points_var.get())
                if str(points) != points_var.get().strip():
                    raise ValueError
            except ValueError:
                validation_text.set("Points must be a positive integer.")
                return
            points_var.set(str(points))
            self.time_plot_history_points.set(points)
            refresh_text = refresh_var.get().split()[0]
            self.time_plot_refresh_ms.set(normalize_refresh_interval_ms(refresh_text))
            validation_text.set("")
            self._on_time_plot_settings_changed()

        def update_points_state(*_args) -> None:
            points_spin.configure(
                state="normal" if history_var.get() == "Last N points" else "disabled"
            )
            apply_settings()

        marker_combo.bind("<<ComboboxSelected>>", apply_settings, add="+")
        history_combo.bind("<<ComboboxSelected>>", update_points_state, add="+")
        refresh_combo.bind("<<ComboboxSelected>>", apply_settings, add="+")
        points_spin.bind("<Return>", apply_settings, add="+")
        points_spin.bind("<FocusOut>", apply_settings, add="+")
        update_points_state()

        ttk.Button(frame, text="Close", command=win.destroy).grid(
            row=7, column=0, columnspan=2, sticky="ew", pady=(12, 0)
        )
        win.protocol("WM_DELETE_WINDOW", win.destroy)

    def _on_time_plot_settings_changed(self) -> None:
        """Apply display-only Time settings without touching acquisition data."""
        try:
            self.settings.time_plot_marker_mode = self.time_plot_marker_mode.get()
            self.settings.time_plot_history_mode = self.time_plot_history_mode.get()
            self.settings.time_plot_history_points = normalize_history_points(
                self.time_plot_history_points.get()
            )
            self.settings.time_plot_refresh_ms = normalize_refresh_interval_ms(
                self.time_plot_refresh_ms.get()
            )
        except Exception:
            pass
        if hasattr(self, "_refresh_monitor_stats"):
            self._refresh_monitor_stats()
        if hasattr(self, "_refresh_time_history_live_controls"):
            self._refresh_time_history_live_controls()
        live = bool(getattr(self, "_run_state", "idle") in {"running", "paused", "stopping"})
        if live:
            self._redraw_all_plots(live_only=True, force=True)
        else:
            self._redraw_all_plots()

    def _apply_figure_layout(self, figure) -> None:
        try:
            figure.set_layout_engine("constrained")
            return
        except Exception:
            pass
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                figure.tight_layout()
        except Exception:
            pass

    def _plot_data_on_figure(self, figure: Figure) -> list:
        # Full redraw invalidates any Line2D objects cached by the live
        # incremental renderer.  Clear the renderer cache before wiping the
        # figure so the next live sweep cannot update a detached, invisible
        # line from a previous run/view/theme state.
        if figure is getattr(self, "figure", None) and hasattr(self, "_plot_renderer"):
            self._plot_renderer.optimizer.clear_cache()
            self._plot_renderer.reset_axis_policy()
        figure.clear()
        figure.set_facecolor(self._palette["plot_bg"])
        views = self._selected_views()
        if not views:
            figure.text(
                0.5,
                0.5,
                "No plot views selected",
                ha="center",
                va="center",
                color=self._palette["muted"],
            )
            return []
        rows, cols = layout_grid(len(views), self.arrangement.get())
        axes = []
        traces = (
            []
            if getattr(self, "_plot_live_only", False)
            else [t for t in self._datasets.all() if t.visible]
        )
        selected_trace_ids = (
            set(self._selected_trace_ids()) if hasattr(self, "_selected_trace_ids") else set()
        )
        if traces and not selected_trace_ids:
            # Default to the first trace (which is now the latest due to reverse ordering)
            selected_trace_ids = {traces[0].trace_id}
        live_full_result = None
        live_config = self._live_config if self._live_points else None
        if not traces and live_config is None:
            if self._datasets.all() and not getattr(self, "_plot_live_only", False):
                figure.text(
                    0.5,
                    0.5,
                    "Select a trace to display",
                    ha="center",
                    va="center",
                    color=self._palette["muted"],
                )
            return []
        for idx, view in enumerate(views, start=1):
            ax = figure.add_subplot(rows, cols, idx)
            setattr(ax, "_happy_view", view)
            ax.set_title(view.value, color=self._palette["fg"])
            live_result = None
            if live_config is not None:
                if view is PlotView.SIGNAL_TIME and self._time_history_count() is not None:
                    live_result = self._live_result_for_view(view)
                else:
                    if live_full_result is None:
                        live_full_result = self._live_result_for_view(view)
                    live_result = live_full_result
            if live_result is not None:
                x, y, xlabel, ylabel, title, y_is_log, swapped = self._prepare_view_data(
                    live_result, view, live=True
                )
                point_count = len(x)
                marker = self._marker_for_view(view, point_count)
                linestyle = self._linestyle_for_view(view, marker)
                ax.plot(x, y, marker=marker, linestyle=linestyle, linewidth=1.1, label="live")
                ax.set_title(title, color=self._palette["fg"])
                ax.set_xlabel(xlabel, color=self._palette["fg"])
                ax.set_ylabel(ylabel, color=self._palette["fg"])
                if y_is_log:
                    if swapped:
                        ax.set_xscale("log")
                    else:
                        ax.set_yscale("log")
            compare = (
                not live_config
                and 1 <= len(traces) <= 4
                and view in (PlotView.LINEAR, PlotView.LOG_ABS)
                and not self._is_view_swapped(view)
                and len({trace.result.config.mode for trace in traces}) == 1
            )
            series = []
            for trace in traces:
                x, y, xlabel, ylabel, title, y_is_log, swapped = self._prepare_view_data(
                    trace.result, view
                )
                point_count = len(x)
                if view is PlotView.SIGNAL_TIME:
                    x, y = extrema_envelope(x, y)
                marker = self._marker_for_view(view, point_count)
                linestyle = self._linestyle_for_view(view, marker)
                is_selected = trace.trace_id in selected_trace_ids
                (line,) = ax.plot(
                    x,
                    y,
                    marker=marker,
                    markersize=4 if is_selected else 3,
                    linestyle="--" if not is_selected and linestyle == "-" else linestyle,
                    linewidth=1.65 if is_selected else 1.25,
                    alpha=1.0 if is_selected else 0.86,
                    zorder=4 if is_selected else 2,
                    label=trace.name,
                    color=getattr(trace, "color", None),
                )
                if compare:
                    samples = Samples.from_line(line, f"#{trace.trace_id:02}", is_selected)
                    if samples is not None:
                        series.append(samples)
                ax.set_title(
                    title if len(views) > 1 else "", color=self._palette["fg"], fontsize=10
                )
                ax.set_xlabel(xlabel, color=self._palette["fg"])
                ax.set_ylabel(ylabel, color=self._palette["fg"])
                if y_is_log:
                    if swapped:
                        ax.set_xscale("log")
                    else:
                        ax.set_yscale("log")
            if series and len(series) == len(traces):
                setattr(ax, "_inspectable", sorted(series, key=lambda s: not s.selected))
            if traces or live_result is not None:
                leg = ax.legend(
                    fontsize=9, frameon=False, handlelength=2.3, labelspacing=0.6, borderpad=0.45
                )
                for text in leg.get_texts():
                    text.set_color(self._palette["fg"])
            self._format_axis_numbers(ax)
            style_axis(ax, self._palette)
            axes.append(ax)
        self._apply_figure_layout(figure)
        fit_annotations(figure)
        return axes

    def _configure_live_axis(
        self,
        ax,
        view: PlotView,
        title: str,
        xlabel: str,
        ylabel: str,
        y_is_log: bool,
        swapped: bool,
    ) -> None:
        """Apply static live-axis presentation only when its signature changes."""

        signature = (
            view,
            title,
            xlabel,
            ylabel,
            y_is_log,
            swapped,
            self._palette["fg"],
            self._palette["muted"],
            self._palette["grid"],
        )
        previous_signature = getattr(ax, "_happy_live_axis_signature", None)
        if previous_signature == signature:
            return
        ax._happy_view = view
        if previous_signature is not None and hasattr(self, "_plot_renderer"):
            self._plot_renderer.reset_axis_policy_for(ax)
        ax.set_title(
            title if len(self._selected_views()) > 1 else "", color=self._palette["fg"], fontsize=10
        )
        ax.set_xlabel(xlabel, color=self._palette["fg"])
        ax.set_ylabel(ylabel, color=self._palette["fg"])
        ax.set_xscale("log" if y_is_log and swapped else "linear")
        ax.set_yscale("log" if y_is_log and not swapped else "linear")
        if hasattr(self, "plot_number_format"):
            self._format_axis_numbers(ax)
        style_axis(ax, self._palette)
        ax._happy_live_axis_signature = signature

    def _update_live_plot_incremental(self, *, force: bool = False) -> None:
        """Update live plot using incremental rendering (much faster than full redraw).

        This method uses the PlotOptimizer to update only the data in existing
        Line2D objects instead of clearing and recreating the entire figure.
        This provides 5-10x performance improvement for real-time sweeps.
        """
        if not self._live_points:
            # No live data yet during a sweep - show empty plot, not historical traces.
            # Clearing the figure also detaches cached Line2D artists; clear the
            # renderer cache at the same time to avoid invisible first-point updates.
            if hasattr(self, "_plot_renderer"):
                self._plot_renderer.optimizer.clear_cache()
                self._plot_renderer.reset_axis_policy()
            self.figure.clear()
            self.figure.set_facecolor(self._palette["plot_bg"])
            views = self._selected_views()
            if views:
                rows, cols = layout_grid(len(views), self.arrangement.get())
                for idx, view in enumerate(views, start=1):
                    ax = self.figure.add_subplot(rows, cols, idx)
                    ax.set_title(view.value, color=self._palette["fg"])
                    ax.text(
                        0.5,
                        0.5,
                        "Waiting for data...",
                        ha="center",
                        va="center",
                        color=self._palette["muted"],
                        fontsize=12,
                    )
                    style_axis(ax, self._palette)
            self._axes = []
            try:
                self.canvas.draw_idle()
                self.canvas.flush_events()
            except Exception:
                self.canvas.draw()
            self._last_live_plot_refresh_at = time.monotonic()
            return

        if not hasattr(self, "_plot_renderer"):
            # No optimizer available - just skip incremental update
            # The caller will handle fallback if needed
            return

        try:
            # Create temporary result from live points
            config = self._live_config
            if config is None:
                return

            views = self._selected_views()
            if not views:
                if force:
                    self._axes = self._plot_data_on_figure(self.figure)
                    self.canvas.draw_idle()
                return

            rows, cols = layout_grid(len(views), self.arrangement.get())

            # Prepare axes
            axes = self._plot_renderer.prepare_axes(len(views), rows, cols)

            # Build data series for incremental drawing
            data_series: list[dict[str, Any]] = []
            live_full_result = None

            for idx, view in enumerate(views):
                if view is PlotView.SIGNAL_TIME and self._time_history_count() is not None:
                    live_result = self._live_result_for_view(view)
                else:
                    if live_full_result is None:
                        live_full_result = self._live_result_for_view(view)
                    live_result = live_full_result
                if live_result is None:
                    return
                x, y, xlabel, ylabel, title, y_is_log, swapped = self._prepare_view_data(
                    live_result, view, live=True
                )

                # Downsample for display if needed
                key = f"live_{view.value}"
                marker = self._marker_for_view(view, len(x))
                linestyle = self._linestyle_for_view(view, marker)
                style = {
                    "marker": marker,
                    "linestyle": linestyle,
                    "linewidth": 1.1,
                    "label": "live",
                    "color": self._palette.get("accent", None),
                }

                data_series.append(
                    {
                        "ax_index": idx,
                        "key": key,
                        "x": x,
                        "y": y,
                        "time_view": view is PlotView.SIGNAL_TIME,
                        "style": style,
                    }
                )

                # Configure axis
                ax = axes[idx]
                self._configure_live_axis(ax, view, title, xlabel, ylabel, y_is_log, swapped)

            if getattr(self, "_axes", None) != axes:
                fit_annotations(self.figure)
            # Draw incrementally
            self._plot_renderer.draw_incremental(axes, data_series, force=force)
            self._axes = axes
            self._last_live_plot_refresh_at = time.monotonic()

        except Exception as e:
            # Keep draining the measurement queue. A broken display must not
            # clear/recreate the figure on every subsequent batch of points.
            import logging

            self._live_plot_failed = True
            self._axes = []
            logger = logging.getLogger(__name__)
            logger.exception("Live plot paused")
            try:
                self._plot_renderer.reset()
                self.figure.set_facecolor(self._palette["plot_bg"])
                self.figure.text(
                    0.5,
                    0.5,
                    f"Live plot paused: {str(e)[:50]}\nChange History or toggle a view to retry.",
                    ha="center",
                    va="center",
                    color=self._palette["muted"],
                )
                self.canvas.draw_idle()
            except Exception:
                logger.exception("Could not display the live plot error")

    def _redraw_all_plots(self, live_only: bool = False, *, force: bool = False) -> None:
        annotation = getattr(self, "_plot_hover_annotation", None)
        if annotation is not None:
            annotation.remove()
        # Context-menu changes during acquisition must keep the same isolated
        # live canvas as view changes and avoid mixing in historical traces.
        if not live_only and getattr(self, "_run_state", None) in {"running", "paused", "stopping"}:
            live_only = force = True
            if hasattr(self, "_plot_renderer"):
                self._plot_renderer.reset()
                self.figure.set_facecolor(self._palette["plot_bg"])
        # A new run or an explicit display change can retry a failed plot.
        if force or not live_only:
            self._live_plot_failed = False
        elif self._live_plot_failed:
            return
        self._plot_live_only = bool(live_only)
        if hasattr(self, "_linked_cursor"):
            self._linked_cursor.invalidate()
        self._plot_hover_annotation = None
        self._plot_pan_state = None

        # Use incremental update for live-only plots (much faster)
        if live_only and hasattr(self, "_plot_renderer"):
            self._update_live_plot_incremental(force=force)
            return

        # Full redraw for non-live plots
        self._update_plot_body_layout()
        self._axes = self._plot_data_on_figure(self.figure)
        try:
            self.canvas.draw_idle()
            self.canvas.flush_events()
        except Exception:
            self.canvas.draw()

    def _on_mpl_plot_click(self, event) -> None:
        button = getattr(event, "button", None)
        if str(button).lower().endswith("right") or button == 3:
            self._show_plot_context_menu(event)
            return
        if getattr(event, "dblclick", False):
            if event.inaxes is None:
                self.open_plot_fullscreen()
                return
            ax = event.inaxes
            bbox = ax.get_window_extent()
            # Double-click close to the bottom/left axis areas for axis-specific input.
            if event.y is not None and event.y < bbox.y0 + 35:
                self.set_axis_range_dialog(axis="x", ax=ax)
            elif event.x is not None and event.x < bbox.x0 + 45:
                self.set_axis_range_dialog(axis="y", ax=ax)
            else:
                self.open_plot_fullscreen()
            return
        if button == 1 or str(button).lower().endswith("left"):
            self._start_plot_pan(event)

    def _on_mpl_plot_release(self, event) -> None:
        self._plot_pan_state = None

    def _start_plot_pan(self, event) -> None:
        if event.inaxes is None or event.xdata is None or event.ydata is None:
            return
        self._plot_pan_state = {
            "ax": event.inaxes,
            "press_x": float(event.xdata),
            "press_y": float(event.ydata),
            "xlim": tuple(event.inaxes.get_xlim()),
            "ylim": tuple(event.inaxes.get_ylim()),
            "xscale": event.inaxes.get_xscale(),
            "yscale": event.inaxes.get_yscale(),
        }
        self._hide_plot_hover_annotation()

    def _on_mpl_plot_motion(self, event) -> None:
        state = getattr(self, "_plot_pan_state", None)
        if state is not None:
            self._drag_pan_plot(event)
            return
        cursor = getattr(self, "_linked_cursor", None)
        if cursor is not None and cursor.move(event, self._palette):
            annotation = getattr(self, "_plot_hover_annotation", None)
            if annotation is not None and annotation.get_visible():
                annotation.set_visible(False)
                self.canvas.draw_idle()
            return
        self._update_plot_hover_annotation(event)

    def _drag_pan_plot(self, event) -> None:
        state = getattr(self, "_plot_pan_state", None)
        if state is None or event.inaxes is not state.get("ax"):
            return
        if event.xdata is None or event.ydata is None:
            return
        ax = state["ax"]
        x0, x1 = state["xlim"]
        y0, y1 = state["ylim"]
        press_x = state["press_x"]
        press_y = state["press_y"]
        try:
            if state.get("xscale") == "log" and press_x > 0 and event.xdata > 0:
                ratio_x = press_x / float(event.xdata)
                ax.set_xlim(x0 * ratio_x, x1 * ratio_x)
            else:
                dx = press_x - float(event.xdata)
                ax.set_xlim(x0 + dx, x1 + dx)
            if state.get("yscale") == "log" and press_y > 0 and event.ydata > 0:
                ratio_y = press_y / float(event.ydata)
                ax.set_ylim(y0 * ratio_y, y1 * ratio_y)
            else:
                dy = press_y - float(event.ydata)
                ax.set_ylim(y0 + dy, y1 + dy)
            self.canvas.draw_idle()
        except Exception:
            self._plot_pan_state = None

    def _format_hover_value(self, value: float) -> str:
        try:
            value = float(value)
        except Exception:
            return str(value)
        if value == 0:
            return "0"
        abs_value = abs(value)
        if abs_value >= 1e4 or abs_value < 1e-3:
            return f"{value:.4e}"
        return f"{value:.6g}"

    def _hide_plot_hover_annotation(self) -> None:
        if hasattr(self, "_linked_cursor"):
            self._linked_cursor.clear()
        annotation = getattr(self, "_plot_hover_annotation", None)
        if annotation is not None and annotation.get_visible():
            try:
                annotation.set_visible(False)
                self.canvas.draw_idle()
            except Exception:
                pass

    def _nearest_visible_plot_point(self, event, max_distance_px: float = 14.0):
        ax = getattr(event, "inaxes", None)
        if ax is None or event.x is None or event.y is None:
            return None
        best = None
        best_d2 = float(max_distance_px) ** 2
        for line in getattr(ax, "lines", []):
            if not line.get_visible():
                continue
            try:
                xdata = list(line.get_xdata(orig=False))
                ydata = list(line.get_ydata(orig=False))
            except Exception:
                continue
            n = min(len(xdata), len(ydata))
            if n <= 0:
                continue
            step = max(1, n // 2000)
            for idx in range(0, n, step):
                try:
                    x = float(xdata[idx])
                    y = float(ydata[idx])
                    px, py = ax.transData.transform((x, y))
                except Exception:
                    continue
                dx = px - float(event.x)
                dy = py - float(event.y)
                d2 = dx * dx + dy * dy
                if d2 <= best_d2:
                    best_d2 = d2
                    best = (ax, line, x, y)
        return best

    def _update_plot_hover_annotation(self, event) -> None:
        nearest = self._nearest_visible_plot_point(event)
        if nearest is None:
            self._hide_plot_hover_annotation()
            return
        ax, line, x, y = nearest
        annotation = getattr(self, "_plot_hover_annotation", None)
        if annotation is None or getattr(annotation, "axes", None) is not ax:
            if annotation is not None:
                annotation.remove()
            annotation = ax.annotate(
                "",
                xy=(x, y),
                xytext=(10, 10),
                textcoords="offset points",
                fontsize=9,
                fontfamily="DejaVu Sans Mono",
                linespacing=1.35,
                color=self._palette.get("fg", "black"),
                bbox={
                    "boxstyle": "round,pad=0.46,rounding_size=0.23",
                    "fc": self._palette.get("card", "white"),
                    "ec": self._palette.get("grid", "0.7"),
                    "alpha": 0.92,
                },
                arrowprops={
                    "arrowstyle": "->",
                    "color": self._palette.get("muted", "0.4"),
                    "lw": 0.8,
                },
                zorder=10,
            )
            annotation.set_in_layout(False)
            self._plot_hover_annotation = annotation
        label = line.get_label()
        if label.startswith("_"):
            label = "point"
        # Float toward the interior so points at the edges remain readable.
        right = event.x > ax.bbox.x0 + ax.bbox.width / 2
        upper = event.y > ax.bbox.y0 + ax.bbox.height / 2
        annotation.set_ha("right" if right else "left")
        annotation.set_va("top" if upper else "bottom")
        annotation.set_multialignment("left")
        annotation.set_position((-12 if right else 12, -12 if upper else 12))
        annotation.xy = (x, y)
        annotation.set_text(
            f"{label}\nX: {self._format_hover_value(x)}\nY: {self._format_hover_value(y)}"
        )
        annotation.set_visible(True)
        self.canvas.draw_idle()

    def autoscale_plots(self) -> None:
        self._redraw_all_plots()
        self.log_event("Plots autoscaled.")

    def save_figure(self) -> bool:
        path = filedialog.asksaveasfilename(
            defaultextension=".png",
            initialfile=suggested_figure_name(),
            filetypes=[("PNG image", "*.png"), ("PDF", "*.pdf"), ("SVG", "*.svg")],
        )
        if not path:
            return False
        self._hide_plot_hover_annotation()
        export_chart(self.figure, path)
        self.log_event(f"Saved figure: {path}")
        return True
