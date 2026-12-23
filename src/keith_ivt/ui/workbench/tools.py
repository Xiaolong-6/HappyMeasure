"""Secondary workbench pages. Controllers own connection, preset and CSV operations."""

from __future__ import annotations

import tkinter as tk
from tkinter import font, messagebox, ttk

from keith_ivt.data.backup import default_backup_dir
from keith_ivt.ui.workbench.tools_hardware import HardwarePage
from keith_ivt.utils.formatting import format_si


def build_hardware(app, parent) -> None:
    page = HardwarePage(app, parent)
    page.pack(fill="x")
    app._refresh_instrument_indicator()
    page.sync()


def build_preset(app, parent) -> None:
    PresetPage(app, parent).pack(fill="both", expand=True)


def build_restore(app, parent) -> None:
    RestorePage(app, parent).pack(fill="both", expand=True)


def sync_tools(app) -> None:
    """Apply the run lock to the current page without retaining destroyed widgets."""
    parent = getattr(app, "current_content", None)
    if parent is not None and parent.winfo_exists():
        for page in parent.winfo_children():
            if isinstance(page, (HardwarePage, PresetPage, RestorePage)):
                page.sync()


def preset_row(name: str, data: dict) -> tuple[str, ...]:
    """Project the saved snapshot. The current editor may use different units."""
    hw, sweep = data["hardware"], data["sweep"]
    voltage = sweep["mode"] == "VOLT"
    kind = sweep["kind"].title()
    if sweep["kind"] == "TIME":
        kind += " · " + sweep["acquisition"]["profile"]
    route = "Front" if hw["terminal"] in ("FRON", "FRONT") else "Rear"
    return (
        name,
        kind,
        "V → I" if voltage else "I → V",
        format_si(sweep["compliance"], "A" if voltage else "V", 6),
        f"{hw['port']}  ·  {hw['baud_rate']}",
        f"{route}  ·  {hw['sense_mode']}",
    )


def _table(parent, columns) -> ttk.Treeview:
    """Use font-based minimum widths. Both axes stay accessible at high DPI."""
    frame = ttk.Frame(parent)
    frame.pack(fill="both", expand=True, pady=(16, 8))
    frame.columnconfigure(0, weight=1)
    frame.rowconfigure(0, weight=1)
    tree = ttk.Treeview(
        frame, columns=tuple(columns), show="headings", selectmode="browse", height=8
    )
    tree.grid(row=0, column=0, sticky="nsew")
    face = font.nametofont("TkDefaultFont", root=parent)
    first = next(iter(columns))
    for key, (title, sample) in columns.items():
        minimum = max(face.measure(sample), face.measure(title)) + 25
        tree.heading(key, text=title, anchor="w")
        tree.column(key, width=minimum, minwidth=minimum, anchor="w", stretch=key == first)
    y = ttk.Scrollbar(frame, orient="vertical", command=tree.yview)
    y.grid(row=0, column=1, sticky="ns")
    x = ttk.Scrollbar(frame, orient="horizontal", command=tree.xview)
    x.grid(row=1, column=0, sticky="ew")
    tree.configure(yscrollcommand=y.set, xscrollcommand=x.set)
    return tree


class PresetPage(ttk.Frame):
    """Review saved instrument and sweep settings before applying them."""

    def __init__(self, app, parent) -> None:
        super().__init__(parent, padding=(8, 8, 8, 14))
        self.app = app
        bar = ttk.Frame(self)
        bar.pack(fill="x")
        self.load = ttk.Button(
            bar, text="Load", width=0, command=app.load_selected_preset, style="Accent.TButton"
        )
        self.load.pack(side="left")
        self.save = ttk.Button(bar, text="Save as…", width=0, command=app.save_named_preset_dialog)
        self.save.pack(side="left", padx=8)
        self.delete = ttk.Button(bar, text="Delete", width=0, command=app.delete_selected_preset)
        self.delete.pack(side="left")
        ttk.Button(bar, text="Refresh", width=0, command=app.refresh_preset_list).pack(side="right")
        app.preset_list = _table(
            self,
            {
                "name": ("Name", "Saved preset"),
                "kind": ("Sweep", "Time · Standard"),
                "mode": ("Mode", "V → I"),
                "limit": ("Compliance", "100.001 mA"),
                "serial": ("Serial", "COM12  ·  57600"),
                "wiring": ("Wiring", "Front  ·  4W"),
            },
        )
        app.preset_list.bind("<<TreeviewSelect>>", lambda _: self.sync())
        app.preset_list.bind("<Return>", lambda _: self.load.invoke())
        app.refresh_preset_list()
        self.sync()

    def sync(self) -> None:
        tree = self.app.preset_list
        selected = tree.selection()
        busy = self.app.app_state.is_running
        self.load.configure(state="normal" if selected and not busy else "disabled")
        self.save.configure(state="disabled" if busy else "normal")
        removable = selected and tree.set(selected[0], "name") != "Default"
        self.delete.configure(state="normal" if removable and not busy else "disabled")


class RestorePage(ttk.Frame):
    """Keep importing saved data separate from creating optional example files."""

    def __init__(self, app, parent) -> None:
        super().__init__(parent, padding=(8, 8, 8, 14))
        self.app = app
        if not hasattr(app, "backup_folder_var"):
            app.backup_folder_var = tk.StringVar(master=app.root, value=str(default_backup_dir()))
        folder = ttk.Frame(self)
        folder.pack(fill="x")
        folder.columnconfigure(1, weight=1)
        ttk.Label(folder, text="Backup folder", style="Muted.TLabel").grid(row=0, column=0)
        edit = ttk.Entry(folder, textvariable=app.backup_folder_var, width=1)
        edit.grid(row=0, column=1, sticky="ew", padx=10)
        edit.bind("<Return>", lambda _: self._refresh())
        ttk.Button(folder, text="Browse…", width=0, command=self._browse).grid(row=0, column=2)
        ttk.Button(folder, text="Open folder", width=0, command=app.open_backup_folder).grid(
            row=0, column=3, padx=(8, 0)
        )
        bar = ttk.Frame(self)
        bar.pack(fill="x", pady=(16, 0))
        self.load = ttk.Button(
            bar,
            text="Import selected",
            width=0,
            command=lambda: self._import(app.import_selected_backup),
            style="Accent.TButton",
        )
        self.load.pack(side="left")
        self.csv = ttk.Button(
            bar, text="Import CSV…", width=0, command=lambda: self._import(app.import_csv)
        )
        self.csv.pack(side="left", padx=8)
        ttk.Button(bar, text="Refresh", width=0, command=self._refresh).pack(side="right")
        app.backup_tree = _table(
            self,
            {
                "file": ("Backup file", "Measurement backup"),
                "size": ("Size", "10000.0 KB"),
                "modified": ("Modified", "2026-01-01 12:00"),
            },
        )
        app.backup_tree.bind("<<TreeviewSelect>>", lambda _: self.sync())
        app.backup_tree.bind("<Double-1>", self._double_click)
        app.backup_tree.bind("<Return>", lambda _: self.load.invoke())
        app.backup_tree.bind("<Button-3>", self._context_menu)
        self.samples = ttk.Button(self, text="Create sample backups", command=self._samples)
        note = ttk.Label(self, textvariable=app.backup_text, style="Muted.TLabel", wraplength=480)
        note.pack(fill="x", pady=(4, 0))
        note.bind("<Configure>", lambda e: note.configure(wraplength=max(100, e.width - 6)))
        self._refresh()

    def _double_click(self, event) -> None:
        if self.app.backup_tree.identify_row(event.y):
            self.load.invoke()

    def _context_menu(self, event) -> None:
        if not self.app.app_state.is_running:
            self.app._show_backup_context_menu(event)
            self.sync()

    def _browse(self) -> None:
        if self.app.choose_backup_folder():
            self.sync()

    def _refresh(self) -> None:
        try:
            self.app.refresh_backup_list()
        except OSError as exc:
            messagebox.showerror("Backup folder unavailable", str(exc), parent=self)
        self.sync()

    def _import(self, callback) -> None:
        try:
            if callback():
                self.app._return_to_bench()
        except (OSError, ValueError) as exc:
            messagebox.showerror("Cannot import measurement", str(exc), parent=self)

    def _samples(self) -> None:
        if self.app._backup_dir_from_ui() == default_backup_dir():
            self.app.ensure_sample_backups()
            self._refresh()

    def sync(self) -> None:
        busy = self.app.app_state.is_running
        tree = self.app.backup_tree
        self.load.configure(state="normal" if tree.selection() and not busy else "disabled")
        self.csv.configure(state="disabled" if busy else "normal")
        if not tree.get_children() and self.app._backup_dir_from_ui() == default_backup_dir():
            self.samples.pack(anchor="w", pady=6)
            self.samples.configure(state="disabled" if busy else "normal")
        else:
            self.samples.pack_forget()
