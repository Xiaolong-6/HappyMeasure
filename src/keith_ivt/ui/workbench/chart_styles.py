"""Palette-aware styles for plot tools and the trace tray."""

from __future__ import annotations

from tkinter import font


def style_charts(app) -> None:
    styles, p = app.style, app._palette
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    paper, ink, muted = p["card"], p["fg"], p["muted"]
    line, accent, tint = p["border"], p["accent"], p["nav_active"]
    small = (family, max(9, size - 1))
    # View buttons have equal metrics when toggled. Avoid moving adjacent
    # targets (or wrapping the toolbar) as curves are added and removed.
    for name, bg, fg, edge, hover, face in (
        ("View.TButton", p["bg"], muted, p["bg"], tint, (family, size, "bold")),
        ("CurrentView.TButton", tint, accent, accent, tint, (family, size, "bold")),
        ("ChartTool.TButton", paper, ink, line, p["button_active"], small),
        ("Chart.TMenubutton", paper, ink, line, p["button_active"], small),
        ("Tray.TButton", paper, accent, paper, tint, (family, size, "bold")),
        ("TraceTool.TButton", paper, muted, paper, p["button_active"], small),
        ("TraceExport.TButton", tint, accent, tint, p["button_active"], small),
    ):
        styles.configure(
            name,
            background=bg,
            foreground=fg,
            bordercolor=edge,
            lightcolor=bg,
            darkcolor=bg,
            arrowcolor=fg,
            relief="solid",
            padding=(8, 5),
            borderwidth=1,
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
            bordercolor=[("active", accent), ("!active", edge)],
        )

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
        rowheight=font.nametofont("TkDefaultFont", root=app.root).metrics("linespace") + 10,
    )
    styles.configure(
        "Traces.Treeview.Heading",
        foreground=muted,
        background=p["bg"],
        font=small,
        padding=(3, 4),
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
