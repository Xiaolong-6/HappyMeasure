"""Instrument setup controls. All surfaces and states follow the application palette."""

from __future__ import annotations


def install(app) -> None:
    palette, style = app._palette, app.style
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    paper, ink, muted = palette["panel"], palette["fg"], palette["muted"]
    field, accent, tint = palette["bg"], palette["accent"], palette["nav_active"]
    edge = palette["border"] if app._theme_debug else field
    disabled = palette["disabled"]
    small = (family, max(9, size - 1))
    strong = (family, size, "bold")
    style.configure("ModeBar.TFrame", background=field)
    style.configure("TabLine.TFrame", background=accent)
    style.configure("Program.TFrame", background=field)
    style.configure("Estimate.TLabel", background=field, foreground=ink, font=small)
    style.configure("Changed.TLabel", background=paper, foreground=accent, font=strong)
    style.configure("Direction.TLabel", background=paper, foreground=accent, font=strong)
    for name in ("Run.TEntry", "Run.TCombobox"):
        style.configure(
            name,
            fieldbackground=field,
            background=field,
            foreground=ink,
            selectforeground=paper,
            selectbackground=accent,
            insertcolor=ink,
            lightcolor=field,
            darkcolor=field,
            bordercolor=edge,
            padding=(7, 5),
            arrowcolor=muted,
            relief="flat",
            borderwidth=1,
        )
        fill = [("disabled", disabled), ("focus", paper), ("!disabled", field)]
        style.map(
            name,
            fieldbackground=fill,
            background=fill,
            darkcolor=fill,
            lightcolor=fill,
            bordercolor=[("invalid", palette["danger"]), ("focus", accent), ("!focus", edge)],
            foreground=[("disabled", muted), ("!disabled", ink)],
        )
    on = "#142435" if app._theme_dark else "#ffffff"
    for name, bg, fg, face, hover in (
        ("Mode", field, muted, strong, tint),
        ("SelectedMode", accent, on, strong, accent),
        ("Section", paper, muted, small, field),
        ("SelectedSection", paper, accent, (*small, "bold"), tint),
        ("Preview", field, accent, (*small, "bold"), tint),
    ):
        key = f"{name}.TButton"
        active = name == "SelectedMode"
        style.configure(
            key,
            relief="flat",
            padding=(5, 6),
            font=face,
            focuscolor=fg,
            anchor="center",
            borderwidth=0,
            focusthickness=1,
        )
        faces = [("disabled", tint if active else bg), ("active", hover), ("!disabled", bg)]
        style.map(
            key,
            background=faces,
            lightcolor=faces,
            darkcolor=faces,
            bordercolor=faces,
            foreground=[("disabled", accent if active else muted), ("!disabled", fg)],
        )
