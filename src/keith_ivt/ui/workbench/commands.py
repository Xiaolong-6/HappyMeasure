"""One ordered set of page commands shared by the toolbar and its overflow."""

from __future__ import annotations

from dataclasses import dataclass
from functools import partial
from tkinter import ttk

from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.icons import icon


@dataclass(frozen=True)
class Command:
    page: str
    caption: str
    glyph: str
    group: int
    locked_during_run: bool = False


COMMANDS = (
    Command("Plot", "Plot", "plot", 0),
    Command("Sweep", "Setup", "setup", 0),
    Command("Preset", "Presets", "preset", 0, True),
    Command("Front panel", "Front panel", "panel", 0),
    Command("Restore", "Restore", "restore", 1, True),
    Command("Log", "Log", "log", 1),
    Command("Settings", "Settings", "settings", 2, True),
    Command("About", "About", "about", 2),
)
LOCKED = frozenset(c.page for c in COMMANDS if c.locked_during_run)
PAGES = tuple(c.page for c in COMMANDS)
POPUP_MIN = 126
POPUP_RIGHT = 12
GAPS = tuple(8 if i and c.group != COMMANDS[i - 1].group else 1 for i, c in enumerate(COMMANDS))


@dataclass(frozen=True)
class Placement:
    brand: bool
    version: bool
    visible: int

    @property
    def overflow(self) -> tuple[str, ...]:
        return PAGES[self.visible :]


def placement(
    available: int, brand: int, version: int, widths: tuple[int, ...], more: int
) -> Placement:
    """Reserve More only after testing the full row. Drop the version before any command."""
    total = sum(widths)
    if total + brand <= available:
        return Placement(True, total + brand + version <= available, len(widths))
    # The wordmark takes priority after the three most frequent commands.
    # This keeps the visible prefix monotone when the window grows.
    budget = available - more
    primary = min(3, len(widths))
    keep_name = sum(widths[:primary]) + brand <= budget
    if keep_name:
        budget -= brand
    for i, width in enumerate(widths):
        if (not keep_name and i == primary) or width > budget:
            return Placement(keep_name, False, i)
        budget -= width
    return Placement(keep_name, False, len(widths))


def build(app) -> None:
    bar = app.top_bar
    app.nav_buttons = {}
    app.overflow_buttons = {}
    app.nav_placement = None
    app.menu_button = ttk.Button(
        bar,
        text="More",
        style="Bar.TButton",
        width=0,
        command=app._toggle_drawer,
    )
    app.menu_button.bind("<Down>", lambda _: app._show_drawer())
    app.drawer_frame = ttk.Frame(
        app.root, style="Overflow.TFrame", padding=5, borderwidth=1, relief="solid"
    )
    app.drawer_frame.columnconfigure(0, weight=1, minsize=POPUP_MIN)
    for i, item in enumerate(COMMANDS):
        action = partial(app._open_command, item.page)
        direct = ttk.Button(bar, text=item.caption, command=action, style="Bar.TButton", width=0)
        direct.grid(row=0, column=5 + i, padx=(GAPS[i], 0))
        add_tip(direct, app.NAV_TIPS[item.page])
        app.nav_buttons[item.page] = direct
        entry = ttk.Button(
            app.drawer_frame, text=item.caption, command=action, style="Overflow.TButton", width=0
        )
        app.overflow_buttons[item.page] = entry
        for direction, delta in (("Down", 1), ("Up", -1)):
            entry.bind(f"<{direction}>", partial(move, app, delta))
        entry.bind("<Return>", lambda e: e.widget.invoke())
    app.preset_button = app.nav_buttons["Preset"]
    app.restore_button = app.nav_buttons["Restore"]
    app.panel_button = app.nav_buttons["Front panel"]
    app.menu_button.grid(row=0, column=5 + len(COMMANDS), padx=(3, 0))


def decorate(app) -> None:
    """Share glyphs and keep active and disabled metrics identical during navigation."""
    p = app._palette
    style = app.style
    style.configure(
        "Overflow.TFrame",
        background=p["panel"],
        bordercolor=p["border"],
        lightcolor=p["border"],
        darkcolor=p["border"],
    )
    size = int(app.settings.ui_font_size)
    for key, padding, anchor in (
        ("Bar.TButton", (7, 7), "center"),
        ("Overflow.TButton", (9, 9), "w"),
    ):
        style.configure(
            key,
            padding=padding,
            borderwidth=0,
            relief="flat",
            anchor=anchor,
            font=(app.settings.ui_font_family, -min(17, size + 4)),
            focuscolor=p["fg"],
        )
        colors = [
            ("disabled", p["panel"]),
            ("selected", p["nav_active"]),
            ("active", p["button_active"]),
            ("!disabled", p["panel"]),
        ]
        style.map(
            key,
            background=colors,
            darkcolor=colors,
            lightcolor=colors,
            foreground=[
                ("disabled", p["muted"]),
                ("selected", p["accent"]),
                ("!disabled", p["fg"]),
            ],
        )
    app._nav_icons = {}
    for item in (*COMMANDS, Command("More", "More", "more", 3)):
        images = [icon(app.root, item.glyph, p[color], 17) for color in ("fg", "accent", "muted")]
        app._nav_icons[item.page] = images
        normal, selected, disabled = images
        buttons = (
            (app.menu_button,)
            if item.page == "More"
            else (app.nav_buttons[item.page], app.overflow_buttons[item.page])
        )
        for button in buttons:
            button.configure(
                image=(normal, "selected", selected, "disabled", disabled), compound="left"
            )


def layout(app) -> None:
    """Measure native button requests, including the current connection and output status."""
    bar = app.top_bar
    if bar.winfo_width() <= 1 or not hasattr(app, "connection_light_canvas"):
        return
    fixed = sum(
        widget.winfo_reqwidth()
        for widget in (
            app.brand_mark,
            app.hardware_button,
            app.connection_light_canvas,
            app.output_label,
        )
    )
    # Outer insets, brand spacing, connection/status margins and space between the two groups.
    available = bar.winfo_width() - fixed - (36 + 9 + 10 + 5 + 12)
    widths = tuple(app.nav_buttons[name].winfo_reqwidth() + gap for name, gap in zip(PAGES, GAPS))
    plan = placement(
        available,
        app.brand.winfo_reqwidth() + 14,
        app.top_version.winfo_reqwidth() + 14,
        widths,
        app.menu_button.winfo_reqwidth() + 3,
    )
    # Reserve room over the display controls, including popup insets and border.
    # Opening More must never place a menu over measurement digits or their units.
    gutter = 0
    if plan.overflow:
        widest = max(app.overflow_buttons[k].winfo_reqwidth() for k in plan.overflow)
        gutter = POPUP_RIGHT + 12 + max(POPUP_MIN, widest)
    if getattr(app, "menu_gutter", 0) != gutter:
        app.menu_gutter = gutter
        app._size_monitor()
    if plan == app.nav_placement:
        return
    app.nav_placement = plan
    for widget, shown in (
        (app.brand, plan.brand),
        (app.top_version, plan.version),
        (app.menu_button, bool(plan.overflow)),
    ):
        if shown:
            widget.grid()
        else:
            widget.grid_remove()
    focus = app.root.focus_get()
    for i, name in enumerate(PAGES):
        button = app.nav_buttons[name]
        if i < plan.visible:
            button.grid()
        else:
            button.grid_remove()
            if button is focus:
                app.menu_button.focus_set()
    if not plan.overflow:
        app._hide_drawer()
        if focus is app.menu_button or focus in app.overflow_buttons.values():
            app.nav_buttons[app._active_nav if app._active_nav in PAGES else "Plot"].focus_set()
    elif app._drawer_open:
        app._show_drawer()
    highlight(app)


def highlight(app) -> None:
    if app.nav_placement is None:
        return
    for name in PAGES:
        state = "selected" if name == app._active_nav else "!selected"
        app.nav_buttons[name].state([state])
        app.overflow_buttons[name].state([state])
    active = app._drawer_open or app._active_nav in app.nav_placement.overflow
    app.menu_button.state(["selected" if active else "!selected"])


def move(app, delta, _event):
    enabled = [
        app.overflow_buttons[key]
        for key in app.nav_placement.overflow
        if app.overflow_buttons[key].instate(["!disabled"])
    ]
    if enabled:
        current = app.root.focus_get()
        index = (enabled.index(current) + delta) % len(enabled) if current in enabled else 0
        enabled[index].focus_set()
    return "break"


def show(app) -> None:
    if not app.nav_placement or not app.nav_placement.overflow:
        app._hide_drawer()
        return
    if not app._drawer_open:
        app.menu_button.focus_set()
    app._drawer_open = True
    menu = app.drawer_frame
    hidden = app.nav_placement.overflow
    for name, button in app.overflow_buttons.items():
        if name not in hidden:
            button.grid_remove()
        else:
            row = hidden.index(name)
            button.grid(
                row=row,
                column=0,
                sticky="ew",
                pady=(4 if row and GAPS[PAGES.index(name)] > 1 else 0, 0),
            )
    menu.place(relx=1.0, x=-POPUP_RIGHT, y=app.top_bar.winfo_height(), anchor="ne")
    menu.lift()
    highlight(app)
    move(app, 0, None)
