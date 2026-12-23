"""One persistent plot and an optional setup dock. Neither owns measurement state."""

from __future__ import annotations

from dataclasses import dataclass
from tkinter import font, ttk

from keith_ivt.ui.workbench import styles


@dataclass(frozen=True)
class Placement:
    page: str
    dock: int
    can_split: bool
    expanded: bool

    @classmethod
    def resolve(cls, page: str, width: int, em: int, expanded: bool) -> Placement:
        # Keep a useful axes area even with the editor scroll bar and large Tk fonts.
        minimum = max(374, 43 * em + 32)
        possible = width >= minimum + max(586, em * 61)
        dock = 0
        if page == "Sweep" and possible and not expanded:
            dock = max(minimum, min(470, round(width * 0.293)))
        return cls(page, dock, possible, expanded)


class Workspace:
    """Resize and expand in place. Never recreate the form on a geometry event."""

    def __init__(self, app) -> None:
        self.app = app
        self.divider = ttk.Frame(app.workspace, style="Rule.TFrame", width=1)
        self.expanded = False
        self.placement: Placement | None = None
        self.restore_dock = False
        self.return_to = "Plot"
        self.face = font.nametofont("TkDefaultFont", root=app.root)
        app.workspace.bind("<Configure>", self.arrange)

    def geometry(self) -> Placement:
        a = self.app
        return Placement.resolve(
            a._active_nav, a.workspace.winfo_width(), self.face.measure("0"), self.expanded
        )

    def expand(self) -> None:
        self.expanded = not self.expanded
        self.arrange()

    def arrange(self, _event=None) -> None:
        a = self.app
        place = self.geometry()
        if self.placement == place:
            return
        self.placement = place
        a.workspace.columnconfigure(0, minsize=place.dock)
        if place.dock:
            self.divider.grid(row=1, column=1, sticky="ns")
        else:
            self.divider.grid_remove()
        if place.page == "Plot" or place.dock:
            a.monitor.grid()
            a.review_frame.grid(row=1, column=2, sticky="nsew")
        else:
            a.monitor.grid_remove()
            a.review_frame.grid_remove()
        if place.page == "Plot":
            a.content_frame.grid_remove()
        else:
            a.content_frame.grid(row=1, column=0, columnspan=1 if place.dock else 3, sticky="nsew")
        if place.page == "Sweep" and place.can_split:
            a.expand_button.configure(text="Expand" if place.dock else "Dock")
            a.expand_button.grid(row=0, column=3, padx=(2, 0))
        else:
            a.expand_button.grid_remove()
        if hasattr(a, "action_bar"):
            a._update_operator_bar()

    def acquisition(self, active: bool) -> None:
        """Focus the graph on Start. Restore the editor only alongside the result."""
        a = self.app
        if active:
            self.restore_dock = a._active_nav == "Sweep"
        self.expanded = False
        self.return_to = "Plot"
        restore = not active and self.restore_dock and self.geometry().can_split
        a._show_nav("Sweep" if restore else "Plot")


def mount(app) -> None:
    styles.install(app)
    app.root.columnconfigure(0, weight=1)
    app.root.rowconfigure(1, weight=1)
    app._ensure_acquisition_vars()
    app._build_navigation_drawer()
    app.workspace = ttk.Frame(app.root)
    app.workspace.grid(row=1, column=0, sticky="nsew")
    app.workspace.grid_propagate(False)
    app.workspace.columnconfigure(2, weight=1)
    app.workspace.rowconfigure(1, weight=1)

    app.review_frame = ttk.Frame(app.workspace)
    app.review_frame.columnconfigure(0, weight=1)
    app.review_frame.rowconfigure(1, weight=1)
    app.plot_frame = ttk.Frame(app.review_frame)
    app.plot_frame.grid(row=1, column=0, sticky="nsew")
    app.content_frame = ttk.Frame(app.workspace)
    # Only the dock has a fixed width. The plot always receives the remainder.
    app.content_frame.grid_propagate(False)
    app.bench = Workspace(app)
    app._build_content_scaffold()
    app._build_live_monitor()
    app._build_plot_panel()
    app._build_operator_bar()
    app._build_status_bar()
    styles.decorate(app)
