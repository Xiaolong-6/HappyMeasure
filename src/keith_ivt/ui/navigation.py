"""Global commands and routing. A menu never owns any measurement state."""

from __future__ import annotations

from functools import partial
from tkinter import ttk

from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench import commands
from keith_ivt.ui.workbench.draft import EditSession
from keith_ivt.version import APP_NAME

NAV_ITEMS = ("Hardware", "Sweep", "Preset", "Restore", "Settings", "Log", "About")

NAV_TIPS = {
    "Plot": "Use the full workspace for measurements and recorded curves.",
    "Front panel": "Open independent readings and current-range controls.",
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
        bar = self.top_bar = ttk.Frame(self.root, style="Bar.TFrame", padding=(18, 8))
        bar.grid(row=0, column=0, sticky="ew")
        bar.columnconfigure(4, weight=1)
        identity = ttk.Frame(bar, style="Bar.TFrame")
        identity.grid(row=0, column=0, padx=(0, 9))
        self.brand_mark = ttk.Label(identity, style="Brand.TLabel")
        self.brand_mark.grid(row=0, column=0)
        self.brand = ttk.Label(identity, text=APP_NAME, style="Brand.TLabel")
        self.brand.grid(row=0, column=1, padx=(10, 4))
        self.top_version = ttk.Label(bar, textvariable=self.version_text, style="Version.TLabel")
        self.top_version.grid(row=0, column=1, padx=(0, 14))
        self.hardware_button = ttk.Button(
            bar,
            text="Hardware",
            style="Connection.TButton",
            width=0,
            command=partial(self._show_nav, "Hardware"),
        )
        self.hardware_button.grid(row=0, column=2, padx=(0, 10))
        add_tip(self.hardware_button, NAV_TIPS["Hardware"])
        self.output_label = ttk.Label(bar, style="Output.TLabel")
        self.output_label.grid(row=0, column=4, sticky="w", padx=(5, 0))
        add_tip(self.output_label, "Command status only. Verify physical output on the instrument.")
        commands.build(self)
        self.root.bind("<Escape>", self._escape, add="+")
        self.root.bind("<ButtonPress-1>", self._close_drawer_on_outside_click, add="+")
        for region in (bar, self.hardware_button, self.output_label):
            region.bind("<Configure>", self._refresh_nav_scaling, add="+")

    def _refresh_nav_scaling(self, *_args) -> None:
        if hasattr(self, "top_bar"):
            commands.layout(self)

    def _open_command(self, name: str) -> None:
        # Choosing the current setup must not remount an unfinished editor.
        if self._active_nav == name:
            self._hide_drawer()
        else:
            self._show_nav(name)

    def _toggle_drawer(self) -> None:
        if self._drawer_open:
            self._hide_drawer()
        else:
            self._show_drawer()

    def _nav_drawer_width(self) -> int:
        return self.drawer_frame.winfo_reqwidth()

    def _show_drawer(self) -> None:
        commands.show(self)

    def _hide_drawer(self) -> None:
        if self._drawer_open:
            if self.root.focus_get() in self.overflow_buttons.values():
                self.menu_button.focus_set()
            self.drawer_frame.place_forget()
            self._drawer_open = False
            commands.highlight(self)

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
        if self._monitor_active and name in commands.LOCKED:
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
        commands.highlight(self)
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
        for page in commands.LOCKED:
            for button in (self.nav_buttons[page], self.overflow_buttons[page]):
                button.configure(state="disabled" if locked else "normal")
        sync_tools(self)
