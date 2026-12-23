"""Global commands and routing. A menu never owns any measurement state."""

from __future__ import annotations

from functools import partial
from tkinter import ttk

from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.draft import EditSession
from keith_ivt.version import APP_NAME

NAV_ITEMS = ("Hardware", "Sweep", "Preset", "Restore", "Settings", "Log", "About")

NAV_TIPS = {
    "Hardware": "Connect or disconnect, choose terminals, sense and simulator.",
    "Sweep": "Edit the device, operator and measurement program for the next run.",
    "Preset": "Save or load a hardware and sweep preset.",
    "Restore": "Import a CSV or recover an automatic backup.",
    "Settings": "Display, data, logging and developer preferences.",
    "Log": "Review recent events.",
    "About": "Version, updates and help.",
}


class NavigationMixin(UiMixinTyping):
    NAV_ITEMS = NAV_ITEMS
    NAV_TIPS = NAV_TIPS
    _active_nav: str
    _drawer_open = False
    _edit_session: EditSession | None = None

    def _build_navigation_drawer(self) -> None:
        """Keep frequent actions visible and collapse the rest into one anchored menu."""
        bar = self.top_bar = ttk.Frame(self.root, style="Bar.TFrame", padding=(16, 6))
        bar.grid(row=0, column=0, sticky="ew")
        bar.columnconfigure(4, weight=1)
        self.brand = ttk.Label(bar, text=APP_NAME, style="Brand.TLabel")
        if hasattr(self, "_window_icon"):
            self._brand_mark = self._window_icon.subsample(max(1, self._window_icon.width() // 28))
            self.brand.configure(image=self._brand_mark, compound="left", text="  " + APP_NAME)
        self.brand.grid(row=0, column=0, padx=(0, 7))
        self.top_version = ttk.Label(bar, textvariable=self.version_text, style="Version.TLabel")
        self.top_version.grid(row=0, column=1, padx=(0, 17))
        self.hardware_button = ttk.Button(
            bar,
            text="Hardware",
            style="Meter.TButton",
            width=0,
            command=partial(self._show_nav, "Hardware"),
        )
        self.hardware_button.grid(row=0, column=2, padx=(0, 10))
        add_tip(self.hardware_button, NAV_TIPS["Hardware"])
        self.output_label = ttk.Label(bar, style="Output.TLabel")
        self.output_label.grid(row=0, column=4, sticky="w", padx=(5, 0))
        add_tip(self.output_label, "Command status only. Verify physical output on the instrument.")
        self.quick_buttons = []
        for i, name in enumerate(("Preset", "Restore", "Front panel", "Menu")):
            button = ttk.Button(bar, text=name, width=0, style="Bar.TButton")
            button.grid(row=0, column=5 + i, padx=1)
            self.quick_buttons.append(button)
        self.preset_button, self.restore_button, self.panel_button, self.menu_button = (
            self.quick_buttons
        )
        self.preset_button.configure(command=partial(self._show_nav, "Preset"))
        self.restore_button.configure(command=partial(self._show_nav, "Restore"))
        self.panel_button.configure(command=self._open_front_panel_popup)
        self.menu_button.configure(command=self._toggle_drawer, text="Menu  ▾")
        add_tip(self.panel_button, "Open independent readings and current-range controls.")

        # A non-modal overlay leaves the action bar and especially STOP reachable.
        menu = self.drawer_frame = ttk.Frame(
            self.root, style="Card.TFrame", padding=8, borderwidth=1, relief="solid"
        )
        self.drawer_title = ttk.Label(menu, text=APP_NAME, style="Heading.TLabel")
        self.nav_buttons = {}
        for page in ("Plot", *self.NAV_ITEMS, "Front panel"):
            button = ttk.Button(
                menu,
                text={"Plot": "Measurement plot", "Sweep": "Run setup"}.get(page, page),
                style="MenuItem.TButton",
                width=0,
                command=partial(self._show_nav, page),
            )
            self.nav_buttons[page] = button
        self.root.bind("<Escape>", self._escape, add="+")
        self.root.bind("<ButtonPress-1>", self._close_drawer_on_outside_click, add="+")
        bar.bind("<Configure>", self._refresh_nav_scaling, add="+")
        self.root.bind("<Configure>", self._fit_menu, add="+")

    def _fit_menu(self, event) -> None:
        if event.widget is self.root and self._drawer_open:
            self._show_drawer()

    def _refresh_nav_scaling(self, *_args) -> None:
        if not hasattr(self, "top_bar"):
            return
        family = self.settings.ui_font_family
        size = min(int(self.settings.ui_font_size), 13)
        self.style.configure(
            "MenuItem.TButton",
            anchor="w",
            padding=(10, 4),
            font=(family, size),
            background=self._palette["panel"],
            borderwidth=0,
        )
        width = self.top_bar.winfo_width()
        if width <= 1:
            return
        extras = [self.top_version, self.preset_button, self.restore_button, self.panel_button]
        required = (
            self.brand.winfo_reqwidth()
            + self.hardware_button.winfo_reqwidth()
            + self.menu_button.winfo_reqwidth()
            + self.output_label.winfo_reqwidth()
            + 108
        )
        if required > width:
            self.brand.grid_remove()
            required -= self.brand.winfo_reqwidth()
        else:
            self.brand.grid()
        for widget in reversed(extras):
            need = widget.winfo_reqwidth() + 18
            if required + need <= width:
                widget.grid()
                required += need
            else:
                widget.grid_remove()
        if self._drawer_open:
            self._show_drawer()

    def _toggle_drawer(self) -> None:
        if self._drawer_open:
            self._hide_drawer()
        else:
            self._show_drawer()
            self.nav_buttons["Plot"].focus_set()

    def _nav_drawer_width(self) -> int:
        return self.drawer_frame.winfo_reqwidth()

    def _show_drawer(self) -> None:
        self._drawer_open = True
        top = self.top_bar.winfo_height()
        bottom = self.action_bar.winfo_y()
        cols = 2 if bottom - top < 420 else 1
        if getattr(self, "_menu_cols", None) != cols:
            self._menu_cols = cols
            self.drawer_title.grid(row=0, column=0, columnspan=cols, sticky="w", padx=10, pady=4)
            for i, button in enumerate(self.nav_buttons.values()):
                button.grid(row=1 + i // cols, column=i % cols, sticky="ew")
            for c in range(2):
                self.drawer_frame.columnconfigure(
                    c, weight=int(c < cols), minsize=193 if c < cols else 0
                )
        self.drawer_frame.place(relx=1.0, x=-12, y=top, anchor="ne")
        self.drawer_frame.lift()

    def _hide_drawer(self) -> None:
        if self._drawer_open:
            self.drawer_frame.place_forget()
            self._drawer_open = False

    def _close_drawer_on_outside_click(self, event) -> None:
        if not self._drawer_open or event.widget is self.menu_button:
            return
        if not str(event.widget).startswith(str(self.drawer_frame)):
            self._hide_drawer()

    def _escape(self, event) -> None:
        if event.widget.winfo_toplevel() != self.root:
            return
        if self._drawer_open:
            self._hide_drawer()
            self.menu_button.focus_set()
        elif self._active_nav == "Sweep" and self.bench.expanded:
            self.bench.expand()
        elif self._active_nav == "Sweep":
            self._show_nav("Plot")
        elif self._active_nav != "Plot":
            self._return_to_bench()

    def _return_to_bench(self) -> None:
        self._show_nav(self.bench.return_to)

    def _discard_edits(self) -> None:
        session = self._edit_session
        if session is None or self._monitor_active:
            return
        self._edit_session = None
        self._unmount_page()
        session.restore(self)
        self._show_nav("Plot")

    def _show_nav(self, name: str) -> None:
        self._hide_drawer()
        if name == "Front panel":
            self._open_front_panel_popup()
            return
        if self._monitor_active and name in {"Preset", "Restore", "Settings"}:
            return
        previous = self._active_nav
        if previous == "Sweep" and name != "Sweep":
            self._edit_session = None
            if not self._monitor_active:
                self._restore_all_numeric_entry_defaults()
        if name not in ("Plot", "Sweep") and previous in ("Plot", "Sweep"):
            self.bench.return_to = previous
        if name == "Plot":
            self.bench.expanded = False
        self._active_nav = name
        self.bench.arrange()
        if name == "Plot":
            self._refresh_live_monitor()
            return
        if name == "Sweep" and not self._monitor_active and self._edit_session is None:
            self._edit_session = EditSession.begin(self)
        self._unmount_page()
        self._mount_page(name)
        self._refresh_live_monitor()
        self._sync_tool_actions()

    def _sync_tool_actions(self) -> None:
        from keith_ivt.ui.workbench.tools import sync_tools

        locked = self._monitor_active
        for button in (
            self.preset_button,
            self.restore_button,
            *(self.nav_buttons[k] for k in ("Preset", "Restore", "Settings")),
        ):
            button.configure(state="disabled" if locked else "normal")
        sync_tools(self)
