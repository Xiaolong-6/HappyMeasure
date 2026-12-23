"""Palette-aware styles for plot tools and the trace tray."""

from __future__ import annotations

from tkinter import font

from keith_ivt.ui.workbench.icons import icon


def style_axis(ax, palette) -> None:
    """Apply identical low-contrast grid lines on recorded, live and waiting axes."""
    ax.set_facecolor(palette["plot_bg"])
    ax.set_axisbelow(True)
    ax.spines[["top", "right"]].set_visible(False)
    for edge in ("left", "bottom"):
        ax.spines[edge].set_color(palette.get("border", palette["grid"]))
        ax.spines[edge].set_linewidth(0.75)
    ax.tick_params(which="both", colors=palette["muted"], width=0.65, length=3)
    ax.tick_params(which="minor", length=1.5)
    ax.grid(True, linewidth=0.6, alpha=0.86, color=palette["grid"])


def _icons(app, line_height: int) -> None:
    """Keep Tk image references alive, updating both tray states when the theme changes."""
    p = app._palette
    size = max(14, min(22, line_height - 2))
    app._chart_icons = {
        key: icon(app.root, key, p[color], size)
        for key, color in (
            ("fit", "muted"),
            ("save", "muted"),
            ("table", "muted"),
            ("columns", "muted"),
            ("import", "muted"),
            ("export", "accent"),
            ("checked", "accent"),
            ("unchecked", "muted"),
        )
    }
    for button, key in app._chart_tools.items():
        button.configure(image=app._chart_icons[key])
    app._refresh_plot_view_buttons()


def style_tools(app) -> None:
    """Let the plot take priority when the vertical display area is scarce."""
    styles, p = app.style, app._palette
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    paper, ink, muted = p["panel"], p["fg"], p["muted"]
    accent, tint = p["accent"], p["nav_active"]
    short = getattr(app, "_short_chart", False)
    face_size = min(size, 12) if short else size
    small = (family, max(9, face_size - 1))
    view = (*small, "bold")
    if hasattr(app, "time_history_live_frame"):
        for control in app.time_history_live_frame.winfo_children():
            control.configure(font=small if short else "TkDefaultFont")
    # Identical on/off metrics keep targets in place as views are toggled.
    for name, bg, fg, hover, face in (
        ("View.TButton", p["bg"], muted, p["button_active"], view),
        ("CurrentView.TButton", tint, accent, tint, view),
        ("ChartTool.TButton", paper, ink, p["button_active"], small),
        ("Chart.TMenubutton", paper, ink, p["button_active"], small),
        ("Tray.TButton", paper, ink, tint, (family, face_size, "bold")),
        ("TraceTool.TButton", paper, muted, p["button_active"], small),
        ("TraceExport.TButton", paper, accent, tint, (*small, "bold")),
    ):
        styles.configure(
            name,
            background=bg,
            foreground=fg,
            bordercolor=bg,
            lightcolor=bg,
            darkcolor=bg,
            arrowcolor=fg,
            relief="flat",
            padding=(5, 2) if short else (7, 5),
            borderwidth=0,
            font=face,
            focuscolor=fg,
            focusthickness=1,
        )
        surface = [("disabled", p["disabled"]), ("active", hover), ("!disabled", bg)]
        styles.map(
            name,
            background=surface,
            lightcolor=surface,
            darkcolor=surface,
            foreground=[("disabled", muted), ("!disabled", fg)],
            bordercolor=surface,
        )


def style_charts(app) -> None:
    styles, p = app.style, app._palette
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    paper, ink, muted = p["panel"], p["fg"], p["muted"]
    line, accent, tint = p["border"], p["accent"], p["nav_active"]
    small = (family, max(9, size - 1))
    line_height = font.nametofont("TkDefaultFont", root=app.root).metrics("linespace")
    _icons(app, line_height)
    style_tools(app)
    styles.configure(
        "History.TSpinbox",
        background=p["input"],
        fieldbackground=p["input"],
        foreground=ink,
        arrowcolor=muted,
        insertcolor=ink,
        selectbackground=tint,
        selectforeground=ink,
        padding=(5, 4),
        borderwidth=1,
        bordercolor=line,
        darkcolor=p["input"],
        lightcolor=p["input"],
    )
    styles.map(
        "History.TSpinbox",
        bordercolor=[("focus", accent)],
        fieldbackground=[("disabled", p["disabled"]), ("!disabled", p["input"])],
        background=[("disabled", p["disabled"]), ("active", tint), ("!disabled", p["input"])],
        foreground=[("disabled", muted), ("!disabled", ink)],
    )

    styles.layout("Traces.Treeview", [("Treeview.treearea", {"sticky": "nswe"})])
    styles.configure(
        "Traces.Treeview",
        rowheight=line_height + 12,
        background=paper,
        fieldbackground=paper,
        foreground=ink,
    )
    styles.configure(
        "Traces.Treeview.Heading",
        foreground=muted,
        background=p["bg"],
        font=small,
        padding=(3, 5),
        borderwidth=0,
        relief="flat",
    )
    styles.map("Traces.Treeview", background=[("selected", tint)], foreground=[("selected", ink)])
    # Column zero contains line swatches. Remove the tree disclosure indicator.
    styles.layout(
        "Traces.Treeview.Item",
        [
            (
                "Treeitem.padding",
                {"sticky": "nswe", "children": [("Treeitem.image", {"sticky": ""})]},
            )
        ],
    )
