"""Small style vocabulary for the measurement workspace. Derive from the active app theme."""

from __future__ import annotations

from tkinter import font as tkfont


def install(app) -> None:
    palette, style = app._palette, app.style
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    normal, bold = (family, size), (family, size, "bold")
    small = (family, max(9, size - 1))
    paper, ink, muted = palette["panel"], palette["fg"], palette["muted"]
    accent, tint, line = palette["accent"], palette["nav_active"], palette["border"]
    navbar = palette["bg"]
    dark = app._theme_dark
    rail = "#0A1924" if dark else "#11293A"
    mint, snow, cloudy = "#8CE6CB", "#F2F9FF", "#B6CDDA"
    for name, color in (("Bar", navbar), ("Rail", rail), ("Rule", line), ("Line", "#405868")):
        style.configure(f"{name}.TFrame", background=color, borderwidth=0, relief="flat")

    for name, bg, fg, face in (
        ("Brand", navbar, ink, (family, size + 2, "bold")),
        ("Version", navbar, muted, small),
        ("Output", navbar, muted, small),
        ("Caution", navbar, palette["danger"], (family, max(size - 1, 9), "bold")),
        ("Heading", paper, ink, (family, size + 2, "bold")),
        ("Key", paper, ink, (family, max(9, size - 1), "bold")),
        ("Planned", paper, accent, normal),
        ("Workspace", paper, ink, (family, size + 5, "bold")),
        ("Muted", paper, muted, small),
        ("Detail", paper, ink, normal),
        ("Phase", rail, mint, (family, max(9, size - 1), "bold")),
        ("Hold", rail, "#FFD190", (family, max(9, size - 1), "bold")),
        ("Identity", rail, snow, (family, size + 1, "bold")),
        ("Program", rail, snow, normal),
        ("Limit", rail, cloudy, small),
        ("State", tint, accent, (family, max(9, size - 1), "bold")),
        ("Review", navbar, muted, small),
    ):
        style.configure(
            f"{name}.TLabel", background=bg, foreground=fg, font=face, borderwidth=0, padding=0
        )
    style.configure("State.TLabel", padding=(7, 3))
    style.configure("Review.TLabel", padding=(7, 3))
    for name, bg, fg, edge, hover, face in (
        ("Bar", navbar, ink, navbar, tint, normal),
        ("Meter", paper, ink, line, tint, normal),
        ("Quiet", paper, muted, paper, tint, small),
        (
            "Accent",
            accent,
            "#142435" if dark else "#ffffff",
            accent,
            "#88EFDD" if dark else "#005C52",
            bold,
        ),
        ("Rail", rail, snow, "#809AAA", "#29495D", normal),
        ("Start", mint, "#102839", mint, "#A6F4DD", bold),
        ("Pause", rail, snow, "#829DAE", "#29495D", normal),
        ("Stop", "#B6323A", "#FFFFFF", "#B6323A", "#9E252F", bold),
    ):
        on_rail = name in ("Rail", "Start", "Pause", "Stop")
        disabled_bg = rail if on_rail else palette["disabled"]
        disabled_fg = "#8399A9" if on_rail else muted
        disabled_edge = "#344D5C" if on_rail else line
        key = f"{name}.TButton"
        style.configure(
            key,
            background=bg,
            foreground=fg,
            bordercolor=edge,
            darkcolor=bg,
            lightcolor=bg,
            relief="solid" if name in ("Meter", "Rail", "Pause", "Stop", "Start") else "flat",
            borderwidth=1,
            padding=(10, 9 if on_rail else 6),
            font=face,
            anchor="center",
            focuscolor=fg,
            focusthickness=1,
        )

        def states(off, over, idle):
            return [("disabled", off), ("active", over), ("!disabled", idle)]

        surfaces = states(disabled_bg, hover, bg)
        style.map(
            key,
            background=surfaces,
            lightcolor=surfaces,
            darkcolor=surfaces,
            bordercolor=states(disabled_edge, hover, edge),
            foreground=states(disabled_fg, fg, fg),
        )
    app._readout_mono = tkfont.nametofont("TkFixedFont", root=app.root).actual("family")

    for name, color in (
        ("MeterNote", muted),
        ("MeterLabel", muted),
        ("Eyebrow", accent),
        ("Reading", accent),
    ):
        style.configure(f"{name}.TLabel", background=paper, foreground=color, font=small, padding=0)
    for name, bg, fg in (
        ("Output", navbar, ink),
        ("Powered", tint, accent),
        ("Caution", "#532D29" if dark else "#FFE9D9", "#FFCA99" if dark else "#943510"),
    ):
        style.configure(
            f"{name}.TLabel",
            background=bg,
            foreground=fg,
            font=(family, max(9, size - 1), "bold"),
            padding=(8, 5),
        )
