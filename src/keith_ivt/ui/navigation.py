from __future__ import annotations

from functools import partial
from tkinter import ttk

from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import add_tip
from keith_ivt.version import APP_NAME

NAV_ITEMS = ("Hardware", "Sweep", "Preset", "Restore", "Settings", "Log", "About")

NAV_TIPS = {
    "Hardware": "Connect to a real Keithley instrument or use the debug simulator; review detected model and terminal/sense settings.",
    "Sweep": "Configure source mode, sweep type, compliance, ranges, and step/time/adaptive sweep parameters before running.",
    "Preset": "Save and restore common measurement setups such as mode, ranges, compliance, and sweep parameters.",
    "Restore": "Recover automatically backed-up sweep data and import previous measurement CSV files.",
    "Settings": "Choose display, front panel, data logging and developer preferences.",
    "Log": "Review recent application events and diagnostics; use this when debugging connection, sweep, or export issues.",
    "About": "View version, release/update status, supported hardware, safety notes, and release-page access.",
}


class NavigationMixin(UiMixinTyping):
    """Persistent push-side navigation rail.

    Contract: navigation changes only the page body and title; connection
    status remains owned by StatusBarMixin.  The rail reserves a real grid
    column when open, so it pushes the workspace instead of floating over it.
    Menu toggles the rail and Escape hides it. Outside clicks leave it alone.
    """

    NAV_ITEMS = NAV_ITEMS
    NAV_TIPS = NAV_TIPS

    def _build_navigation_drawer(self) -> None:
        """Group setup and data pages above the less frequent application tools."""
        self._drawer_open = True
        self._drawer_animating = False
        self.drawer_frame = ttk.Frame(self.root, style="Drawer.TFrame")
        self.drawer_frame.grid(row=0, column=0, rowspan=4, sticky="nsw")
        # Children use pack, so only pack_propagate honours the measured width.
        self.drawer_frame.pack_propagate(False)

        self.drawer_title = ttk.Label(self.drawer_frame, text=APP_NAME, style="DrawerTitle.TLabel")
        self.drawer_title.pack(anchor="w", padx=12, pady=(16, 12))
        self.nav_buttons: dict[str, ttk.Button] = {}
        for name in self.NAV_ITEMS:
            btn = ttk.Button(
                self.drawer_frame,
                text=name,
                width=0,
                style="Drawer.TButton",
                command=partial(self._show_nav, name),
            )
            btn.pack(fill="x", padx=6, pady=(15 if name == "Settings" else 2, 2))
            add_tip(btn, self.NAV_TIPS[name])
            self.nav_buttons[name] = btn
        self.nav_version_label = ttk.Label(
            self.drawer_frame,
            textvariable=self.version_text,
            style="DrawerSubtitle.TLabel",
        )
        self.nav_version_label.pack(side="bottom", anchor="w", padx=12, pady=12)
        self._refresh_nav_scaling()
        self.root.bind("<Escape>", lambda _e: self._hide_drawer(), add="+")

    def _nav_drawer_width(self) -> int:
        """Fit the product name and labels with the user's font and Tk DPI."""
        return max(
            144,
            self.drawer_title.winfo_reqwidth() + 24,
            max(btn.winfo_reqwidth() for btn in self.nav_buttons.values()) + 20,
        )

    def _refresh_nav_scaling(self) -> None:
        if not hasattr(self, "drawer_frame") or not self.drawer_frame.winfo_exists():
            return
        self._drawer_width = self._nav_drawer_width()
        if self._drawer_open:
            self.drawer_frame.configure(width=self._drawer_width)

    def _toggle_drawer(self) -> None:
        if getattr(self, "_drawer_open", False):
            self._hide_drawer()
        else:
            self._show_drawer()

    def _animate_drawer_width(self, start_w: int, end_w: int, final_open: bool) -> None:
        """Compatibility wrapper for the old animated drawer API.

        The push rail used to resize itself over several Tk ``after`` ticks. On
        4K displays that forced a full workspace reflow on every animation
        frame, which made the drawer feel laggy and occasionally delayed UI
        input.  The rail is now committed in one layout transaction: it still
        pushes the workspace, but the click response is immediate and reliable.
        """
        self._commit_drawer_width(end_w, final_open)

    def _commit_drawer_width(self, width: int, final_open: bool) -> None:
        """Open or close the push navigation rail with one Tk layout commit."""
        if not hasattr(self, "drawer_frame"):
            return
        self._drawer_animating = False
        self._drawer_open = final_open
        try:
            if final_open:
                self._drawer_width = max(1, int(width or self._nav_drawer_width()))
                self.drawer_frame.configure(width=self._drawer_width)
                self.drawer_frame.grid()
                self.drawer_frame.focus_set()
            else:
                self.drawer_frame.configure(width=0)
                self.drawer_frame.grid_remove()
        except Exception:
            if not final_open:
                try:
                    self.drawer_frame.grid_remove()
                except Exception:
                    pass

    def _show_drawer(self) -> None:
        self._drawer_width = self._nav_drawer_width()
        self._commit_drawer_width(int(self._drawer_width), True)

    def _hide_drawer(self) -> None:
        self._commit_drawer_width(0, False)

    def _close_drawer_on_outside_click(self, event) -> None:
        """Legacy hook retained as a no-op: the rail no longer auto-hides."""
        return

    def _show_nav(self, name: str) -> None:
        self._active_nav = name
        if hasattr(self, "page_title") and self.page_title.winfo_exists():
            self.page_title.configure(text=name)
            try:
                add_tip(self.page_title, self.NAV_TIPS.get(name, f"Open {name} tools."))
            except Exception:
                pass
        for n, btn in self.nav_buttons.items():
            btn.configure(style="Active.Drawer.TButton" if n == name else "Drawer.TButton")
        for child in self.current_content.winfo_children():
            child.destroy()
        builders = {
            "Hardware": self._build_hardware_panel,
            "Sweep": self._build_sweep_panel,
            "Preset": self._build_preset_panel,
            "Restore": self._build_restore_panel,
            "Settings": self._build_settings_panel,
            "Log": self._build_log_panel,
            "About": self._build_about_panel,
        }
        builders[name](self.current_content)
        self._bind_content_mousewheel_recursive(self.current_content)
        self._update_content_window_height(name)
        # A page rebuild can change the requested height substantially (for
        # example, Settings after UI diagnostics restores).  Commit the Tk
        # geometry and scrollregion before returning so short viewports expose
        # the rebuilt page's complete scrollable extent.  Keep the delayed
        # refresh as a second pass for native/ttk geometry that settles later.
        self.current_content.update_idletasks()
        self._refresh_content_scrollregion()
        self.content_canvas.yview_moveto(0.0)
        self._refresh_content_scrollregion_later()

        if name == "Sweep":
            # _build_sweep_panel() already rebuilds the dynamic and range
            # controls; only refresh the enabled state for the live page.
            # Sweep widgets must never be touched once their page is gone.
            self._set_sweep_fields_state()

    def _update_content_window_height(self, name: str | None = None) -> None:
        """Let full-page panels such as Log/About occupy the visible canvas height."""
        try:
            fill_height = name in {"Log", "About"}
            height = self.content_canvas.winfo_height() if fill_height else 1
            self.content_canvas.itemconfigure(
                self._content_window_id, height=height if fill_height else ""
            )
        except Exception:
            pass
