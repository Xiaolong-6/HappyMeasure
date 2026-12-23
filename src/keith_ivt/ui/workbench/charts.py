"""Full-width review surface. The same canvas stays mounted through acquisition.

The Tk components here project the trace registry and the existing plot policies.
They have no access to the instrument, acquisition worker or queue.
"""

from __future__ import annotations

from functools import partial
from typing import Literal
from tkinter import BooleanVar, StringVar, font, ttk

from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg
from matplotlib.figure import Figure

from keith_ivt.ui.menu_utils import make_touch_menu
from keith_ivt.ui.plot_optimizer import FastPlotRenderer
from keith_ivt.ui.plot_views import PlotView
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.cursor import LinkedCursor

VIEWS = {
    PlotView.LINEAR: "Linear",
    PlotView.LOG_ABS: "Log",
    PlotView.V_OVER_I: "V/I",
    PlotView.DV_DI: "dV/dI",
    PlotView.SIGNAL_TIME: "Time",
}


def style_charts(app) -> None:
    """Rebuild the chart-local styles after changing Tk font or theme."""
    s, p = app.style, app._palette
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    for name, active in (("View", False), ("CurrentView", True)):
        style = f"{name}.TButton"
        s.configure(
            style,
            padding=(12, 6),
            borderwidth=0,
            relief="flat",
            font=(family, size, "bold" if active else "normal"),
            background=p["card"],
            foreground=p["accent"] if active else p["muted"],
        )
        s.map(style, background=[("active", p["button_active"]), ("focus", p["nav_active"])])
        s.configure(f"{name}.TFrame", background=p["accent"] if active else p["grid"])
    s.configure("ChartTool.TButton", padding=(9, 4), font=(family, size))
    s.configure(
        "Chart.TMenubutton",
        foreground=p["muted"],
        background=p["card"],
        borderwidth=0,
        arrowcolor=p["muted"],
        padding=(7, 5),
        font=(family, size),
    )
    s.map(
        "Chart.TMenubutton", background=[("active", p["button_active"]), ("focus", p["nav_active"])]
    )
    s.layout("Traces.Treeview", [("Treeview.treearea", {"sticky": "nswe"})])
    s.configure(
        "Traces.Treeview", rowheight=font.nametofont("TkDefaultFont").metrics("linespace") + 12
    )
    s.configure(
        "Traces.Treeview.Heading",
        foreground=p["muted"],
        background=p["card"],
        font=(family, size),
        padding=(2, 4),
        borderwidth=0,
    )
    s.map(
        "Traces.Treeview",
        background=[("selected", p["nav_active"])],
        foreground=[("selected", p["fg"])],
    )
    # This flat list uses the first column for actual line swatches. Suppress
    # the native tree disclosure knob so it doesn't indent the color sample.
    s.layout(
        "Traces.Treeview.Item",
        [
            (
                "Treeitem.padding",
                {"sticky": "nswe", "children": [("Treeitem.image", {"sticky": ""})]},
            )
        ],
    )


def _build_toolbar(app) -> None:
    toolbar = ttk.Frame(app.plot_frame)
    toolbar.grid(row=0, column=0, sticky="ew", padx=18, pady=(0, 6))
    toolbar.columnconfigure(1, weight=1)
    app.views_frame = ttk.Frame(toolbar)
    app.views_frame.grid(row=0, column=1, sticky="w")
    app.plot_view_buttons = {}
    app.view_underlines = {}
    for index, (view, title) in enumerate(VIEWS.items()):
        button = ttk.Button(
            app.views_frame, text=title, width=0, command=partial(app._toggle_plot_view, view)
        )
        add_tip(button, f"Show or hide {view.value}. Multiple plots can be displayed together.")
        button.grid(row=0, column=index)
        app.plot_view_buttons[view] = button
        rule = ttk.Frame(app.views_frame, height=2)
        rule.grid(row=1, column=index, sticky="ew")
        app.view_underlines[view] = rule
    app._refresh_plot_view_buttons()
    app._build_history_controls(toolbar)
    app.chart_menu = ttk.Menubutton(toolbar, text="Plot options", style="Chart.TMenubutton")
    app.chart_menu.grid(row=0, column=3, padx=(10, 0), sticky="e")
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
    toolbar.bind("<Configure>", lambda _: layout_tools(app), add="+")


def layout_tools(app) -> None:
    """Allocate a second toolbar row only when the history editor won't fit."""
    tools = app.views_frame.master
    width = tools.winfo_width()
    views = app.views_frame.winfo_reqwidth()
    history = app.time_history_live_frame
    required = views + app.chart_menu.winfo_reqwidth() + 16
    if history.winfo_manager():
        stack = width < required + history.winfo_reqwidth() + 12
        history.grid_configure(
            row=int(stack),
            column=1 if stack else 2,
            columnspan=2 if stack else 1,
            sticky="w" if stack else "e",
            pady=(5 if stack else 0, 0),
        )
    app.chart_menu.grid_configure(row=int(width < required))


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
        ax.tick_params(labelsize=8 if compact else 10, pad=2 if compact else 4)
        ax.xaxis.label.set_size(8 if compact else 10)
        ax.yaxis.label.set_size(8 if compact else 10)
        ax.yaxis.labelpad = 1 if compact else 4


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
    app.plot_body = ttk.Frame(app.plot_trace_pane)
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

    app.empty_plot = ttk.Frame(app.plot_body, padding=(18, 12))
    ttk.Label(app.empty_plot, text="No traces yet", style="Heading.TLabel").pack()
    ttk.Label(
        app.empty_plot, text="Start a measurement or open existing data.", style="Muted.TLabel"
    ).pack(pady=(5, 12))
    ttk.Button(app.empty_plot, text="Import CSV", command=app.import_csv).pack()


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
        "color": ("Line", 54),
        "show": ("Show", 60),
        "name": ("Device", 160),
        "operator": ("Operator", 115),
        "mode": ("Mode", 92),
        "sweep": ("Type", 91),
        "span": ("Source", 182),
        "limit": ("Limit", 108),
        "points": ("Points", 85),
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


def _build_tray(app) -> None:
    app.trace_title_text = StringVar(app.root, "Traces (0)")
    app._traces_collapsed = False
    app.trace_panel = ttk.Frame(app.plot_trace_pane, padding=(18, 3, 18, 7))
    app.trace_panel.columnconfigure(0, weight=1)
    app.trace_panel.rowconfigure(1, weight=1)
    bar = ttk.Frame(app.trace_panel)
    bar.grid(row=0, column=0, columnspan=2, sticky="ew", pady=(0, 3))
    bar.columnconfigure(0, weight=1)
    app.collapse_traces = ttk.Button(
        bar,
        textvariable=app.trace_title_text,
        style="CurrentView.TButton",
        width=0,
        command=lambda: _set_collapsed(app, True),
    )
    app.collapse_traces.grid(row=0, column=0, sticky="w")
    add_tip(app.collapse_traces, "Collapse traces to enlarge the plot.")
    app.expand_traces = ttk.Button(
        app.plot_frame,
        text="Show traces",
        width=0,
        style="CurrentView.TButton",
        command=lambda: _set_collapsed(app, False),
    )
    for index, (label, action) in enumerate(
        (
            ("Import CSV", app.import_csv),
            ("Columns", app._show_trace_column_menu_from_button),
            ("Export all CSV", app.save_all_traces),
        ),
        1,
    ):
        ttk.Button(bar, text=label, width=0, style="ChartTool.TButton", command=action).grid(
            row=0, column=index, padx=(8, 0)
        )
    _build_table(app)


def _fit_review(app, event) -> None:
    """Reclaim horizontal room before offering horizontal scrolling.

    A deliberate operator choice through Columns takes precedence. Remember
    manual expansion while short so a sash change cannot immediately hide it.
    """
    compact = event.width < 950
    if getattr(app, "_compact_traces", False) != compact:
        app._compact_traces = compact
        if not getattr(app, "_operator_chosen", False):
            if compact:
                app._operator_wide = app.trace_column_vars["operator"].get()
            app.trace_column_vars["operator"].set(False if compact else app._operator_wide)
        app._apply_trace_column_visibility()
    short = event.height < 244
    if getattr(app, "_short_chart", False) != short:
        app._short_chart = short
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
        app.expand_traces.configure(text=f"Show {app.trace_title_text.get().lower()}")
        app.expand_traces.grid(row=2, column=0, sticky="w", padx=18)
    else:
        app.expand_traces.grid_remove()
    if not active and not has_traces and app._selected_views():
        app.empty_plot.grid(row=0, column=0)
    else:
        app.empty_plot.grid_remove()
    app._refresh_time_history_live_controls()


def build_charts(app) -> None:
    """Compose the view toggles, synchronized canvas and collapsible trace list."""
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
