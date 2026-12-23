"""One scroll viewport for all tools, independent of the persistent plot canvas."""

from __future__ import annotations

import tkinter as tk
from tkinter import ttk

from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.widgets import add_tip


class UiScaffoldMixin(UiMixinTyping):
    def _build_content_scaffold(self) -> None:
        frame = self.content_frame
        frame.columnconfigure(0, weight=1)
        frame.rowconfigure(1, weight=1)
        header = self.page_header = ttk.Frame(frame, padding=(22, 14, 22, 10))
        header.grid(row=0, column=0, columnspan=2, sticky="ew")
        header.columnconfigure(1, weight=1)
        self.page_title = ttk.Label(header, style="Workspace.TLabel")
        self.page_title.grid(row=0, column=0, sticky="w")
        self.discard_button = ttk.Button(
            header,
            text="Discard",
            style="Quiet.TButton",
            width=0,
            command=self._discard_edits,
        )
        add_tip(
            self.discard_button,
            "Revert setup fields only. Traces you explicitly cleared stay cleared.",
        )
        self.expand_button = ttk.Button(
            header, text="Expand", style="Expand.TButton", width=0, command=self.bench.expand
        )
        add_tip(self.expand_button, "Switch between the full editor and the side panel.")
        self.back_button = ttk.Button(
            header,
            text="Back to plot",
            style="Expand.TButton",
            width=0,
            command=self._return_to_bench,
        )
        self.back_button.grid(row=0, column=3, padx=(8, 0))
        canvas = self.content_canvas = tk.Canvas(
            frame,
            background=self._palette["panel"],
            highlightthickness=0,
            borderwidth=0,
            width=1,
            height=1,
        )
        canvas.grid(row=1, column=0, sticky="nsew")
        self.content_scrollbar = ttk.Scrollbar(
            frame, orient="vertical", command=canvas.yview, style="Vertical.TScrollbar"
        )
        canvas.configure(yscrollcommand=self._scrollbar_changed)
        canvas.bind("<Configure>", self._resize_viewport)
        self._content_window_id: int | None = None
        self.root.bind("<MouseWheel>", self._route_wheel, add="+")
        for seq in ("<Button-4>", "<Button-5>"):
            self.root.bind(seq, self._route_wheel, add="+")

    def _scrollbar_changed(self, top, bottom):
        bar = self.content_scrollbar
        if float(top) <= 0 and float(bottom) >= 1:
            bar.grid_remove()
        elif not bar.winfo_manager():
            bar.grid(row=1, column=1, sticky="ns")
        bar.set(top, bottom)

    def _unmount_page(self) -> None:
        if self._content_window_id is not None:
            self.content_canvas.delete(self._content_window_id)
            self._content_window_id = None
            self.current_content.destroy()

    def _mount_page(self, name: str) -> None:
        from keith_ivt.ui.workbench.editor import build_editor

        setup = name == "Sweep"
        title = ("Run setup" if self._monitor_active else "Setup") if setup else name
        self.page_title.configure(
            text=title, style="Heading.TLabel" if setup else "Workspace.TLabel"
        )
        self.page_header.configure(padding=(16, 11, 12, 4) if setup else (22, 14, 22, 10))
        self.back_button.configure(
            text="Back to setup" if self.bench.return_to == "Sweep" else "Back to plot"
        )
        if name == "Sweep":
            self.back_button.grid_remove()
        else:
            self.back_button.grid()
        if name == "Sweep" and not self._monitor_active:
            self.discard_button.grid(row=0, column=2)
        else:
            self.discard_button.grid_remove()
        canvas = self.content_canvas
        body = self.current_content = ttk.Frame(
            canvas, padding=(8, 0, 8, 10) if setup else (14, 0, 14, 10)
        )
        self._content_window_id = canvas.create_window(
            (0, 0), window=body, anchor="nw", width=max(1, canvas.winfo_width())
        )
        body.bind("<Configure>", lambda _: self._refresh_content_scrollregion())
        if name == "Sweep":
            build_editor(self, body)
            self._set_sweep_fields_state()
            self._set_operator_identity_state()
        else:
            builders = {
                "Hardware": self._build_hardware_panel,
                "Preset": self._build_preset_panel,
                "Restore": self._build_restore_panel,
                "Settings": self._build_settings_panel,
                "Log": self._build_log_panel,
                "About": self._build_about_panel,
            }
            builders[name](body)
        self._update_content_window_height(name)
        self._refresh_content_scrollregion_later()
        canvas.yview_moveto(0)

    def _resize_viewport(self, event) -> None:
        if self._content_window_id is not None:
            self.content_canvas.itemconfigure(self._content_window_id, width=event.width)
            self._update_content_window_height(self._active_nav)
            editor = getattr(self, "_program_editor", None)
            if self._active_nav == "Sweep" and editor is not None:
                from keith_ivt.ui.workbench.editor_layout import fit_program

                fit_program(editor, editor.winfo_width())

    def _update_content_window_height(self, name: str | None = None) -> None:
        if self._content_window_id is not None:
            height = self.content_canvas.winfo_height() if name == "Log" else 0
            self.content_canvas.itemconfigure(self._content_window_id, height=height)

    def _refresh_content_scrollregion(self) -> None:
        if self._content_window_id is not None:
            bbox = self.content_canvas.bbox(self._content_window_id)
            if bbox:
                self.content_canvas.configure(scrollregion=bbox)

    def _refresh_content_scrollregion_later(self) -> None:
        self.root.after_idle(self._refresh_content_scrollregion)

    def _on_content_mousewheel(self, event) -> str:
        steps = (
            -int(event.delta / 120) if getattr(event, "delta", 0) else (1 if event.num == 5 else -1)
        )
        self.content_canvas.yview_scroll(steps, "units")
        return "break"

    def _route_wheel(self, event) -> None:
        if str(event.widget).startswith(str(self.content_canvas)) and not isinstance(
            event.widget, (tk.Text, ttk.Treeview, ttk.Combobox)
        ):
            self._on_content_mousewheel(event)
