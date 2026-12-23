"""Small style vocabulary for the measurement workspace. Derive from the active app theme."""

from __future__ import annotations

from tkinter import font as tkfont


from keith_ivt.ui.workbench import commands
from keith_ivt.ui.workbench.editor_styles import install as install_editor
from keith_ivt.ui.workbench.icons import icon


def install(app) -> None:
    palette, style = app._palette, app.style
    family, size = app.settings.ui_font_family, int(app.settings.ui_font_size)
    normal, bold = (family, size), (family, size, "bold")
    small = (family, max(9, size - 1))
    paper, ink, muted = palette["panel"], palette["fg"], palette["muted"]
    accent, tint, line = palette["accent"], palette["nav_active"], palette["border"]
    navbar = paper
    dark = app._theme_dark
    rail = "#0B1A24" if dark else "#ECF2F5"
    mint, snow, cloudy = accent, ink, muted
    display = "#000000" if app._theme_debug else ("#091821" if dark else "#102B3B")
    subtle = "#B7CDD8"
    tools = (family, -14)
    style.configure("Display.TFrame", background=display)
    style.configure("DisplayRule.TFrame", background="#385667")
    for name, color in (("Bar", navbar), ("Rail", rail), ("Rule", line), ("Line", line)):
        style.configure(f"{name}.TFrame", background=color, borderwidth=0, relief="flat")

    for name, bg, fg, face in (
        ("Brand", navbar, ink, (family, -min(20, size + 7), "bold")),
        ("SpecKey", paper, muted, (family, -13)),
        ("SpecValue", paper, ink, (family, -13)),
        ("Version", navbar, muted, (family, -13)),
        ("Output", navbar, muted, small),
        ("Caution", navbar, palette["danger"], (family, max(size - 1, 9), "bold")),
        ("Heading", paper, ink, (family, size + 2, "bold")),
        ("Key", paper, ink, (family, max(9, size - 1), "bold")),
        ("Planned", paper, accent, normal),
        ("Workspace", paper, ink, (family, size + 5, "bold")),
        ("Muted", paper, muted, small),
        ("Detail", paper, ink, normal),
        ("Phase", rail, mint, (family, -12, "bold")),
        ("Hold", rail, "#FFD190" if dark else "#8B4904", (family, -12, "bold")),
        ("Identity", rail, snow, (family, -min(18, size + 5), "bold")),
        ("Program", rail, snow, (family, -min(16, size + 4))),
        ("Limit", rail, cloudy, (family, -min(14, size + 3))),
        ("State", "#164940", "#86F2CD", (family, max(9, size - 1), "bold")),
        ("Review", "#264454", "#D5E6EE", small),
    ):
        style.configure(
            f"{name}.TLabel", background=bg, foreground=fg, font=face, borderwidth=0, padding=0
        )
    style.configure("State.TLabel", padding=(7, 3))
    style.configure("Review.TLabel", padding=(7, 3))
    for name, bg, fg, edge, hover, face in (
        ("Bar", navbar, ink, navbar, tint, tools),
        ("Connection", palette["bg"], ink, palette["bg"], tint, (family, -14, "bold")),
        ("Display", "#1D3D4F", "#E6F3F8", "#1D3D4F", "#30566A", (family, -13)),
        ("Expand", palette["bg"], ink, palette["bg"], tint, (family, -13)),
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
        ("Rail", rail, snow, rail, tint, tools),
        (
            "Start",
            mint,
            "#102839" if dark else "#ffffff",
            mint,
            "#8DF6E3" if dark else "#005953",
            (family, -15, "bold"),
        ),
        ("Pause", paper, ink, line, tint, tools),
        ("Stop", "#B6323A", "#FFFFFF", "#B6323A", "#9E252F", (family, -14, "bold")),
    ):
        on_rail = name in ("Rail", "Start", "Pause", "Stop")
        disabled_bg = display if name == "Display" else (line if on_rail else palette["disabled"])
        disabled_fg = "#92AAB8" if name == "Display" else muted
        disabled_edge = disabled_bg
        key = f"{name}.TButton"
        style.configure(
            key,
            background=bg,
            foreground=fg,
            bordercolor=edge,
            darkcolor=bg,
            lightcolor=bg,
            relief="solid" if name == "Meter" else "flat",
            borderwidth=1 if name == "Meter" else 0,
            padding=(10, 10 if on_rail else 6),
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

    if "Consolas" in tkfont.families(app.root):
        app._readout_mono = "Consolas"
    for name, color in (
        ("DisplayKey", "#D5E8F0"),
        ("DisplayNote", subtle),
        ("DisplayID", "#91D6D1"),
        ("DisplayTitle", "#F2FAFF"),
        ("DisplayValue", "#69EBCF"),
    ):
        style.configure(
            f"{name}.TLabel", background=display, foreground=color, font=small, padding=0
        )
    for name, bg, fg in (
        ("Output", navbar, ink),
        ("Powered", tint, accent),
        ("Caution", "#532D29" if dark else "#FFE9D9", "#FFCA99" if dark else "#943510"),
    ):
        style.configure(
            f"{name}.TLabel",
            background=bg,
            foreground=fg,
            font=(family, -13, "bold"),
            padding=(8, 5),
        )
    install_editor(app)
    _checks(app)
    if hasattr(app, "action_bar"):
        decorate(app)


def decorate(app) -> None:
    palette = app._palette
    ink, muted = palette["fg"], palette["muted"]
    app._brand_mark = icon(app.root, "brand", "#00796E", 29)
    app.brand_mark.configure(image=app._brand_mark)
    commands.decorate(app)
    app._button_icons = {}
    for widget, name, color in (
        (app.monitor_toggle, "dock", ink),
        (app.expand_button, "expand", ink),
        (app.back_button, "back", muted),
    ):
        glyph = icon(app.root, name, color, 17)
        app._button_icons[widget] = glyph
        widget.configure(image=glyph, compound="left")
    app._control_icons = {
        name: (icon(app.root, name, muted), icon(app.root, name, color))
        for name, color in (
            ("play", "#102839" if app._theme_dark else "#FFFFFF"),
            ("pause", ink),
            ("stop", "#FFFFFF"),
        )
    }
    app._control_icons["resume"] = (app._control_icons["play"][0], icon(app.root, "play", ink))
    controls(app)


def controls(app) -> None:
    for button, glyph in (
        (app.start_btn, "play"),
        (app.pause_btn, "resume" if app._run_state == "paused" else "pause"),
        (app.stop_btn, "stop"),
    ):
        off, on = app._control_icons[glyph]
        button.configure(image=(on, "disabled", off), compound="left")


def _checks(app) -> None:
    """Keep the ttk keyboard, focus and disabled state machinery for checkboxes."""
    style, palette = app.style, app._palette
    size = min(22, max(15, int(app.settings.ui_font_size) + 6))
    key = f"PanelCheck{size}{palette['accent'][1:]}.indicator"
    if key not in style.element_names():
        normal = icon(app.root, "unchecked", palette["muted"], size)
        selected = icon(app.root, "checked", palette["accent"], size)
        disabled = icon(app.root, "unchecked", palette["border"], size)
        disabled_set = icon(app.root, "checked", palette["muted"], size)
        if not hasattr(app, "_check_glyphs"):
            app._check_glyphs = {}
        app._check_glyphs[key] = (normal, selected, disabled, disabled_set)
        style.element_create(
            key,
            "image",
            normal,
            ("disabled", "selected", disabled_set),
            ("disabled", disabled),
            ("selected", selected),
            width=size + 5,
            sticky="w",
        )
    style.layout(
        "TCheckbutton",
        [
            (
                "Checkbutton.padding",
                {
                    "sticky": "nswe",
                    "children": [
                        (key, {"side": "left", "sticky": "w"}),
                        (
                            "Checkbutton.focus",
                            {
                                "side": "left",
                                "sticky": "w",
                                "children": [("Checkbutton.label", {"sticky": "nswe"})],
                            },
                        ),
                    ],
                },
            )
        ],
    )
