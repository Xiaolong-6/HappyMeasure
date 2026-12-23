"""Responsive plot and trace area. The same canvas stays mounted through acquisition.

The Tk components here project the trace registry and the existing plot policies.
They have no access to the instrument, acquisition worker or queue.
"""

from __future__ import annotations

from functools import partial
from typing import Literal
from tkinter import BooleanVar, Canvas, StringVar, ttk

from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg
from matplotlib.figure import Figure

from keith_ivt.ui.menu_utils import make_touch_menu
from keith_ivt.ui.plot_optimizer import FastPlotRenderer
from keith_ivt.ui.plot_views import PlotView
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.cursor import LinkedCursor
from keith_ivt.ui.workbench.chart_styles import style_charts, style_tools

VIEWS = {
    PlotView.LINEAR: "Linear",
    PlotView.LOG_ABS: "Log",
    PlotView.V_OVER_I: "V/I",
    PlotView.DV_DI: "dV/dI",
    PlotView.SIGNAL_TIME: "Time",
}


def _tool_icon(app, button, key: str) -> None:
    app._chart_tools[button] = key
    button.configure(image=app._chart_icons[key], compound="left")


def _build_toolbar(app) -> None:
    toolbar = ttk.Frame(app.plot_frame)
    toolbar.grid(row=0, column=0, sticky="ew", padx=14, pady=(9, 7))
    toolbar.columnconfigure(1, weight=1)
    app.views_frame = ttk.Frame(toolbar)
    app.views_frame.grid(row=0, column=1, sticky="w")
    app.plot_view_buttons = {}
    for index, (view, title) in enumerate(VIEWS.items()):
        button = ttk.Button(
            app.views_frame,
            text=title,
            compound="left",
            width=0,
            command=partial(app._toggle_plot_view, view),
        )
        add_tip(button, f"Show or hide {view.value}. Multiple plots can be displayed together.")
        button.grid(row=0, column=index, padx=(0, 2))
        app.plot_view_buttons[view] = button
    app._refresh_plot_view_buttons()
    app._build_history_controls(toolbar)
    actions = app.chart_actions = ttk.Frame(toolbar)
    actions.grid(row=0, column=3, sticky="e")
    app.fit_axes_button = ttk.Button(
        actions, text="Fit", width=0, style="ChartTool.TButton", command=app.autoscale_plots
    )
    _tool_icon(app, app.fit_axes_button, "fit")
    app.fit_axes_button.grid(row=0, column=0, padx=(0, 5))
    add_tip(app.fit_axes_button, "Reset zoom and fit all visible plots to the data.")
    app.save_plot_button = ttk.Button(
        actions, text="Save plot", width=0, style="ChartTool.TButton", command=app.save_figure
    )
    _tool_icon(app, app.save_plot_button, "save")
    app.save_plot_button.grid(row=0, column=1, padx=(0, 5))
    add_tip(app.save_plot_button, "Save this plot as a PNG, SVG or PDF.")
    app.chart_menu = ttk.Menubutton(actions, text="Options", width=0, style="Chart.TMenubutton")
    app.chart_menu.grid(row=0, column=2)
    add_tip(app.chart_menu, "Plot layout, full screen and Time display settings.")
    menu = make_touch_menu(app.chart_menu, app.ui_font_family.get(), app.ui_font_size.get())
    app.chart_menu.configure(menu=menu)
    for label in ("Auto", "Horizontal", "Vertical"):
        menu.add_radiobutton(
            label=f"Layout · {label}",
            variable=app.arrangement,
            value=label,
            command=app._redraw_all_plots,
        )
    menu.add_separator()
    menu.add_command(label="Autoscale all", command=app.autoscale_plots)
    menu.add_command(label="Open fullscreen", command=app.open_plot_fullscreen)
    menu.add_command(label="Save plot image…", command=app.save_figure)
    menu.add_command(label="Time plot settings…", command=app._show_time_plot_settings)
    for child in (toolbar, app.views_frame, actions, app.time_history_live_frame):
        child.bind("<Configure>", lambda _: layout_tools(app), add="+")


def layout_tools(app) -> None:
    """Fit actions to the available chart width, including a docked setup."""
    views = app.views_frame
    width = views.master.winfo_width()
    if width <= 1:
        return
    history = app.time_history_live_frame
    actions = app.chart_actions
    # Fit and Save are also in Options. Reclaim their space before wrapping
    # tools over the data. Use the full requested widths even while hidden,
    # otherwise reflow can oscillate as the individual buttons are unmounted.
    history_width = history.winfo_reqwidth() + 12 if history.winfo_manager() else 0
    views_width = views.winfo_reqwidth() + 8
    menu_width = app.chart_menu.winfo_reqwidth()
    direct = (app.fit_axes_button, app.save_plot_button)
    full_width = menu_width + sum(widget.winfo_reqwidth() + 5 for widget in direct)
    show_direct = views_width + full_width <= width
    if views_width + menu_width + history_width <= width:
        show_direct = views_width + full_width + history_width <= width
    for button in direct:
        if show_direct:
            button.grid()
        else:
            button.grid_remove()
    action_width = full_width if show_direct else menu_width
    split_actions = views_width + action_width > width
    split_history = views_width + action_width + history_width > width
    views.grid_configure(columnspan=3 if split_actions else 2 if split_history else 1)
    if history_width:
        history.grid_configure(
            row=int(split_history),
            column=1 if split_history else 2,
            columnspan=2 if split_actions else 3 if split_history else 1,
            sticky="w" if split_history else "e",
            padx=(0, 10),
            pady=(4 if split_history else 0, 0),
        )
    if split_actions:
        separate = action_width + history_width > width
        actions.grid_configure(
            row=2 if separate else 1,
            column=1 if separate else 3,
            columnspan=3 if separate else 1,
            pady=(4, 0),
        )
    else:
        actions.grid_configure(row=0, column=3, columnspan=1, pady=0)


def fit_annotations(figure) -> None:
    """Let axis labels win over repeated titles and legends in short windows."""
    for ax in figure.axes:
        spec = ax.get_subplotspec()
        if spec is None:
            continue
        rows, cols, *_ = spec.get_geometry()
        compact = figure.bbox.height < 186 * rows or figure.bbox.width < 290 * cols
        ax.title.set_visible(not compact)
        if ax.get_legend() is not None:
            ax.get_legend().set_visible(not compact)
        ax.tick_params(labelsize=8 if compact else 9, pad=2 if compact else 4)
        ax.xaxis.label.set_size(8 if compact else 10)
        ax.yaxis.label.set_size(8 if compact else 10)
        ax.yaxis.labelpad = 1 if compact else 6


def export_chart(figure: Figure, path: str) -> None:
    """Save this exact view, including legends suppressed on short monitors."""
    width, height = figure.get_size_inches()
    target = (width, height)
    spec = figure.axes[0].get_subplotspec() if figure.axes else None
    if spec is not None:
        rows, cols, *_ = spec.get_geometry()
        target = (max(width, cols * 3.6), max(height, rows * 2.7))
    try:
        if target != (width, height):
            figure.set_size_inches(*target, forward=False)
            fit_annotations(figure)
        figure.savefig(path, facecolor=figure.get_facecolor(), bbox_inches="tight")
    finally:
        if target != (width, height):
            figure.set_size_inches(width, height, forward=False)
            fit_annotations(figure)
            figure.canvas.draw_idle()


def _build_canvas(app) -> None:
    app.plot_body = ttk.Frame(app.plot_trace_pane, padding=(8, 0))
    app.plot_body.columnconfigure(0, weight=1)
    app.plot_body.rowconfigure(0, weight=1)
    app.figure = Figure(figsize=(7, 4), dpi=100, facecolor=app._palette["plot_bg"])
    app.figure.set_layout_engine("constrained")
    app.canvas = FigureCanvasTkAgg(app.figure, master=app.plot_body)
    app.canvas_widget = app.canvas.get_tk_widget()
    app.canvas_widget.configure(background=app._palette["plot_bg"], highlightthickness=0)
    app.canvas_widget.grid(row=0, column=0, sticky="nsew")
    for event in ("<MouseWheel>", "<Button-4>", "<Button-5>"):
        app.canvas_widget.bind(event, app._on_plot_mousewheel, add="+")
    # TkAgg already translates the secondary mouse button to a Matplotlib
    # click, so registering another Button-3 handler would post two menus.
    app.canvas_widget.bind("<Control-Button-1>", app._show_plot_context_menu_tk, add="+")
    app.canvas.mpl_connect("button_press_event", app._on_mpl_plot_click)
    app.canvas.mpl_connect("button_release_event", app._on_mpl_plot_release)
    app.canvas.mpl_connect("motion_notify_event", app._on_mpl_plot_motion)
    app.canvas.mpl_connect("figure_leave_event", lambda _: app._hide_plot_hover_annotation())
    app.canvas.mpl_connect("resize_event", lambda _: fit_annotations(app.figure))
    app._linked_cursor = LinkedCursor(app.canvas)
    app._plot_renderer = FastPlotRenderer(app.figure, max_points=2000)

    _build_placeholder(app)


def _build_placeholder(app) -> None:
    """Keep the empty grid independent of data, axis controls and image export."""
    area = app.empty_plot = Canvas(
        app.plot_body, width=1, height=1, highlightthickness=0, borderwidth=0
    )
    hint = ttk.Frame(area, padding=(20, 14))
    hint.place(relx=0.5, rely=0.5, anchor="center")
    ttk.Label(hint, text="No traces yet", style="Heading.TLabel").pack()
    ttk.Label(hint, text="Start a measurement or open existing data.", style="Muted.TLabel").pack(
        pady=(5, 12)
    )
    ttk.Button(hint, text="Import CSV", style="Meter.TButton", command=app.import_csv).pack()

    def draw(_event):
        w, h = area.winfo_width() - 1, area.winfo_height() - 1
        area.configure(background=app._palette["panel"])
        area.delete("grid")
        # No sample line, axis labels or ticks until real data arrive.
        cols, rows = max(1, round(w / 76)), max(1, round(h / 60))
        ink = app._palette["grid"]
        for col in range(cols + 1):
            x = col * w / cols
            area.create_line(x, 0, x, h, fill=ink, tags="grid")
        for row in range(rows + 1):
            y = row * h / rows
            area.create_line(0, y, w, y, fill=ink, tags="grid")

    area.bind("<Configure>", draw)
    area.bind("<<ThemeChanged>>", draw, add="+")


def _bind_scrollbar(parent, tree, vertical: bool) -> None:
    orientation: Literal["vertical", "horizontal"] = "vertical" if vertical else "horizontal"
    bar = ttk.Scrollbar(
        parent,
        orient=orientation,
        command=tree.yview if vertical else tree.xview,
        style="Vertical.TScrollbar" if vertical else "Horizontal.TScrollbar",
    )
    bar.grid(
        row=1 if vertical else 2, column=1 if vertical else 0, sticky="ns" if vertical else "ew"
    )

    def update(first, last):
        bar.set(first, last)
        if float(first) <= 0 and float(last) >= 1:
            bar.grid_remove()
        else:
            bar.grid()

    if vertical:
        tree.configure(yscrollcommand=update)
    else:
        tree.configure(xscrollcommand=update)


def _build_table(app) -> None:
    # Extra columns use a horizontal scrollbar on narrow displays. Hidden columns
    # do not change Treeview's stable identifiers for show/hide or recoloring.
    app._trace_columns = {
        "color": ("Line", 52),
        "show": ("Show", 60),
        "name": ("Device", 144),
        "operator": ("Operator", 108),
        "mode": ("Mode", 75),
        "sweep": ("Type", 85),
        "span": ("Source", 157),
        "limit": ("Limit", 88),
        "points": ("Points", 62),
        "start": ("Start", 180),
    }
    for key in ("span", "limit"):
        app.trace_column_vars[key] = BooleanVar(app.root, value=True)
    app.trace_tree = table = ttk.Treeview(
        app.trace_panel,
        columns=[key for key in app._trace_columns if key != "color"],
        style="Traces.Treeview",
        selectmode="extended",
        height=2,
    )
    for key, (title, _) in app._trace_columns.items():
        anchor: Literal["w", "center"] = "w" if key in {"name", "operator", "start"} else "center"
        col = "#0" if key == "color" else key
        table.heading(col, text=title, anchor=anchor)
        table.column(col, anchor=anchor)
    app._apply_trace_column_visibility()
    table.grid(row=1, column=0, sticky="nsew")
    _bind_scrollbar(app.trace_panel, table, vertical=False)
    _bind_scrollbar(app.trace_panel, table, vertical=True)
    for event, action in (
        ("<<TreeviewSelect>>", app._on_trace_selection_changed),
        ("<ButtonRelease-1>", app._on_tree_click),
        ("<Double-1>", app.rename_selected_trace),
        ("<Button-3>", app._show_trace_context_menu),
        ("<Delete>", app.delete_selected_trace),
        ("<BackSpace>", app.delete_selected_trace),
        ("<space>", lambda _: app.toggle_selected_trace_visibility()),
        ("<Return>", lambda _: app.view_selected_trace_data()),
    ):
        table.bind(event, action, add="+")
    add_tip(
        table,
        "Click Show to toggle a curve, or its line to change color. Ctrl or Shift selects multiple rows. Right-click for trace actions.",
    )
    app.trace_menu = None


def _trace_bar(app, parent, collapsed: bool) -> ttk.Frame:
    """Keep CSV actions accessible even when the table is collapsed."""
    bar = ttk.Frame(parent)
    bar.columnconfigure(0, weight=1)
    toggle = ttk.Button(
        bar, style="Tray.TButton", width=0, command=partial(_set_collapsed, app, not collapsed)
    )
    toggle.grid(row=0, column=0, sticky="w")
    if collapsed:
        app.expand_traces = toggle
        add_tip(toggle, "Show recorded traces under the plot.")
    else:
        app.collapse_traces = toggle
        toggle.configure(text="▾  Traces (0)")
        app.trace_title_text.trace_add(
            "write", lambda *_: toggle.configure(text="▾  " + app.trace_title_text.get())
        )
        add_tip(toggle, "Collapse traces to enlarge the plot. Drag the divider to resize.")
    actions = ttk.Frame(bar)
    actions.grid(row=0, column=1, sticky="e")
    extras = []
    more = ttk.Menubutton(actions, text="Actions", width=0, style="Chart.TMenubutton")
    menu = make_touch_menu(more, app.ui_font_family.get(), app.ui_font_size.get())
    more.configure(menu=menu)
    for col, (label, action, tip) in enumerate(
        (
            (
                "View data",
                app.view_selected_trace_data,
                "Inspect measured samples in the selected trace.",
            ),
            ("Columns", app._show_trace_column_menu_from_button, "Choose trace metadata columns."),
            ("Import CSV", app.import_csv, "Add recorded traces to this session."),
            (
                "Export all CSV",
                app.save_all_traces,
                "Export every trace, including hidden ones. Right-click a trace for other export options.",
            ),
        )
    ):
        menu.add_command(label=label, command=action)
        if collapsed and col < 2:
            continue
        button = ttk.Button(
            actions,
            text=label,
            width=0,
            command=action,
            style="TraceExport.TButton" if col == 3 else "TraceTool.TButton",
        )
        _tool_icon(app, button, ("table", "columns", "import", "export")[col])
        button.grid(row=0, column=col, padx=(4, 0))
        add_tip(button, tip)
        if col < 3:
            extras.append(button)
    export = button

    def layout(_event):
        # Keep one tray row even with large Windows fonts. Actions remain
        # accessible by keyboard as well as by right-clicking a trace.
        available = bar.winfo_width() - toggle.winfo_reqwidth() - 8
        compact = available < export.winfo_reqwidth() + sum(b.winfo_reqwidth() + 4 for b in extras)
        if compact:
            more.grid(row=0, column=0, columnspan=3)
            for item in extras:
                item.grid_remove()
        else:
            more.grid_remove()
            for item in extras:
                item.grid()
        if compact and available < export.winfo_reqwidth() + more.winfo_reqwidth():
            export.grid_remove()
        else:
            export.grid()

    for widget in (bar, toggle, actions):
        widget.bind("<Configure>", layout, add="+")
    return bar


def _build_tray(app) -> None:
    app.trace_title_text = StringVar(app.root, "Traces (0)")
    app._traces_collapsed = False
    app.trace_panel = ttk.Frame(app.plot_trace_pane, padding=(12, 3, 12, 5))
    app.trace_panel.columnconfigure(0, weight=1)
    app.trace_panel.rowconfigure(1, weight=1)
    bar = _trace_bar(app, app.trace_panel, collapsed=False)
    bar.grid(row=0, column=0, columnspan=2, sticky="ew", pady=(1, 4))
    app.collapsed_bar = _trace_bar(app, app.plot_frame, collapsed=True)
    _build_table(app)


def _fit_review(app, event) -> None:
    """Reclaim horizontal room before offering horizontal scrolling.

    A deliberate operator choice through Columns takes precedence. Remember
    manual expansion while short so a sash change cannot immediately hide it.
    """
    compact = event.width < 875
    if getattr(app, "_compact_traces", False) != compact:
        app._compact_traces = compact
        if not getattr(app, "_operator_chosen", False):
            if compact:
                app._operator_wide = app.trace_column_vars["operator"].get()
            app.trace_column_vars["operator"].set(False if compact else app._operator_wide)
        app._apply_trace_column_visibility()
    short = event.height < 300
    if getattr(app, "_short_chart", False) != short:
        app._short_chart = short
        style_tools(app)
        app.views_frame.master.grid_configure(pady=(3, 2) if short else (9, 7))
        app._expand_short = False
        app._update_plot_body_layout()


def _set_collapsed(app, collapsed: bool) -> None:
    app._traces_collapsed = collapsed
    app._expand_short = not collapsed
    app._update_plot_body_layout()


def sync_charts(app, active: bool) -> None:
    """Synchronize layout only. Never redraw or reconfigure the measurement."""
    has_traces = bool(app._datasets.all())
    review = has_traces and not active
    collapsed = app._traces_collapsed or (
        getattr(app, "_short_chart", False) and not app._expand_short
    )
    app._ensure_plot_trace_panes(show_trace=review and not collapsed)
    if review and collapsed:
        app.expand_traces.configure(text=f"▸  {app.trace_title_text.get()}")
        app.collapsed_bar.grid(row=2, column=0, sticky="ew", padx=12, pady=(4, 2))
    else:
        app.collapsed_bar.grid_remove()
    if not active and not has_traces and app._selected_views():
        app.empty_plot.grid(row=0, column=0, sticky="nsew", padx=4, pady=(2, 8))
    else:
        app.empty_plot.grid_remove()
    app._refresh_time_history_live_controls()


def build_charts(app) -> None:
    """Compose the view toggles, synchronized canvas and collapsible trace list."""
    app._chart_tools = {}
    style_charts(app)
    app.plot_frame.columnconfigure(0, weight=1)
    app.plot_frame.rowconfigure(1, weight=1)
    _build_toolbar(app)
    app.plot_trace_pane = ttk.PanedWindow(
        app.plot_frame, orient="vertical", style="Nordic.TPanedwindow"
    )
    app.plot_trace_pane.grid(row=1, column=0, sticky="nsew")
    app.plot_trace_pane.bind("<Configure>", app._fit_trace_splitter, add="+")
    app.plot_trace_pane.bind("<ButtonRelease-1>", app._remember_trace_height, add="+")
    _build_canvas(app)
    _build_tray(app)
    app.plot_frame.bind("<Configure>", partial(_fit_review, app), add="+")
    sync_charts(app, active=False)
