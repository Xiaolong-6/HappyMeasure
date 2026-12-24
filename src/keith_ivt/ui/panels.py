from __future__ import annotations

from pathlib import Path
from tkinter import END, Text
from tkinter import font as tkfont, ttk

from keith_ivt.ui.widgets import add_tip
from keith_ivt.version import APP_NAME, __release_stage__, __version__


from keith_ivt.ui.mixin_typing import UiMixinTyping


class PanelBuilderMixin(UiMixinTyping):

    def _available_ui_fonts(self) -> list[str]:
        """Return installed UI fonts with Verdana preferred when available."""
        try:
            fonts = sorted(
                {str(f) for f in tkfont.families(self.root) if str(f).strip()}, key=str.lower
            )
        except Exception:
            fonts = ["Verdana"]
        if "Verdana" in fonts:
            fonts.remove("Verdana")
            return ["Verdana"] + fonts
        return fonts or ["Verdana"]

    def _on_ui_scale_menu(self) -> None:
        try:
            text = self.ui_scale_choice.get().replace("pt", "").strip()
            size = int(text)
            self.ui_font_size.set(size)
            self.apply_ui_appearance()
        except Exception:
            pass

    def _on_log_max_kb_changed(self) -> None:
        try:
            kb_value = int(self.log_max_kb.get())
            if kb_value < 1:
                return
            new_max_bytes = kb_value * 1024
            if hasattr(self, "app_log"):
                self.app_log.set_max_bytes(new_max_bytes)
            if hasattr(self, "log_max_bytes"):
                self.log_max_bytes.set(new_max_bytes)
        except Exception:
            pass

    def _restart_ui(self) -> None:
        from tkinter import messagebox
        import sys
        import os
        import subprocess

        if not messagebox.askyesno(
            "Restart UI", "Restart the HappyMeasure UI?\n\nAny unsaved changes will be lost."
        ):
            return
        if not self._save_before_close():
            return
        try:
            executable = sys.executable
            script_path = os.path.abspath(sys.argv[0])
            if script_path.endswith(".py"):
                args = [executable, script_path] + sys.argv[1:]
            else:
                args = [script_path] + sys.argv[1:]
            if sys.platform == "win32":
                subprocess.Popen(
                    args,
                    creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
                    close_fds=True,
                )
            else:
                subprocess.Popen(args, start_new_session=True, close_fds=True)
            self.root.quit()
            self.root.destroy()
        except Exception as e:
            messagebox.showerror(
                "Restart Failed", f"Failed to restart UI:\n{e}\n\nPlease restart manually."
            )

    def _build_log_panel(self, parent) -> None:
        try:
            parent.rowconfigure(0, weight=1)
            parent.columnconfigure(0, weight=1)
        except Exception:
            pass
        box = ttk.Frame(parent, style="Card.TFrame", padding=(10, 8))
        box.grid(row=0, column=0, sticky="nsew", padx=10, pady=4)
        box.rowconfigure(1, weight=1)
        box.columnconfigure(0, weight=1)
        btns = ttk.Frame(box, style="Card.TFrame")
        btns.grid(row=0, column=0, columnspan=2, sticky="ew", pady=(0, 8))
        btns.columnconfigure(0, weight=1)
        ttk.Button(btns, text="Open log folder", command=self.open_log_folder).grid(
            row=0, column=0, sticky="w"
        )
        self.log_text = Text(
            box,
            height=10,
            wrap="word",
            background=self._palette["input"],
            foreground=self._palette["fg"],
            insertbackground=self._palette["fg"],
            relief="solid" if getattr(self, "_theme_high_contrast", False) else "flat",
            borderwidth=1,
        )
        self.log_text.grid(row=1, column=0, sticky="nsew")
        y = ttk.Scrollbar(box, orient="vertical", command=self.log_text.yview)
        y.grid(row=1, column=1, sticky="ns")
        self.log_text.configure(yscrollcommand=y.set)
        self._log_font_size = int(getattr(self.settings, "ui_font_size", 10))
        self._update_log_font()
        self.log_text.bind("<Control-MouseWheel>", self._on_log_font_zoom, add="+")

        add_tip(self.log_text, "Ctrl+Scroll to adjust font size")
        try:
            p = Path("logs") / "log.txt"
            if p.exists():
                self.log_text.insert(END, p.read_text(encoding="utf-8")[-6000:])
        except Exception:
            pass

    def _on_log_font_zoom(self, event) -> str:
        delta = int(event.delta / 120)
        new_size = max(8, min(self._log_font_size + delta, 18))
        if new_size != self._log_font_size:
            self._log_font_size = new_size
            self._update_log_font()
        return "break"

    def _update_log_font(self) -> None:
        try:
            font_family = getattr(self.settings, "ui_font_family", "Verdana")
            self.log_text.configure(font=(font_family, self._log_font_size))
        except Exception:
            pass

    def _build_about_panel(self, parent) -> None:
        self._set_update_check_message(self.update_notice_text.get())
        if not self._show_cached_update_check_result():
            self._check_for_updates_async()
        body = ttk.Frame(parent, padding=(8, 6, 8, 12))
        body.pack(fill="x")
        ttk.Label(
            body,
            text=f"{APP_NAME}   ·   v{__version__}   ·   {__release_stage__}",
            style="Heading.TLabel",
        ).pack(anchor="w")
        status = ttk.Label(body, textvariable=self.update_notice_text, style="Muted.TLabel")
        status.pack(fill="x", pady=(6, 12))
        actions = ttk.Frame(body)
        actions.pack(fill="x", pady=(0, 12))
        ttk.Button(actions, text="Check for updates", command=self._check_for_updates).pack(
            side="left"
        )
        ttk.Button(actions, text="Open release page", command=self._open_update_release_page).pack(
            side="left", padx=8
        )
        text_blocks = (
            (
                "Measurement",
                "Source voltage or current, then measure the response with a Step or Adaptive sweep. Use Time to hold a setpoint. Compare traces, restore backups or export CSV data with measurement metadata.",
            ),
            (
                "Instruments",
                "Choose the built-in simulator or an RS-232 connection. Available modes depend on the detected instrument. Check the model, terminals, wiring and compliance before starting.",
            ),
            (
                "Output control",
                "Pause holds the current source setting. STOP waits for active communication to return before cleanup requests output off. For immediate physical output-off, use the instrument front panel.",
            ),
        )
        for heading, copy in text_blocks:
            ttk.Separator(body).pack(fill="x", pady=(12, 10))
            ttk.Label(body, text=heading, style="Heading.TLabel").pack(anchor="w")
            self._wrap_label(body, copy, style="Detail.TLabel").pack(fill="x", pady=(5, 4))
        status.bind(
            "<Configure>", lambda event: status.configure(wraplength=max(200, event.width - 5))
        )

    def _check_for_updates(self) -> None:
        """Compatibility hook for app classes that provide async update checks."""
        if hasattr(self, "_check_for_updates_async"):
            self._check_for_updates_async()
