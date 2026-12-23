from __future__ import annotations

from tkinter import font as tkfont, ttk

from keith_ivt.data.settings import load_settings
from keith_ivt.ui.mixin_typing import UiMixinTyping


class ThemeMixin(UiMixinTyping):
    def _init_style(self) -> None:
        self.style = ttk.Style(self.root)
        try:
            self.style.theme_use("clam")
        except Exception:
            pass
        settings = getattr(self, "settings", None) or load_settings()
        family = settings.ui_font_family
        size = int(settings.ui_font_size)
        for name in ("TkDefaultFont", "TkTextFont", "TkMenuFont", "TkHeadingFont"):
            try:
                tkfont.nametofont(name, root=self.root).configure(family=family, size=size)
            except Exception:
                pass

        theme = settings.ui_theme
        if theme in {"Nordic Light"}:
            theme = "Light"
        elif theme in {"High contrast", "High Contrast"}:
            theme = "Debug"
        elif theme == "Nordic Dark":
            theme = "Dark"
        if theme not in {"Light", "Dark", "Debug"}:
            theme = "Light"

        dark = theme == "Dark"
        debug = theme == "Debug"
        self._theme_dark = dark
        self._theme_high_contrast = debug
        self._theme_debug = debug

        if debug:
            self._palette = {
                "bg": "#FFFFFF",
                "panel": "#FFFFFF",
                "card": "#FFFFFF",
                "nav": "#FFFFFF",
                "nav_active": "#FFE66D",
                "fg": "#000000",
                "muted": "#000000",
                "border": "#000000",
                "input": "#FFFFFF",
                "button": "#FFFFFF",
                "disabled": "#E0E0E0",
                "button_active": "#FFE66D",
                "accent": "#0057B8",
                "forest": "#008000",
                "danger": "#CC0000",
                "plot_bg": "#FFFFFF",
                "grid": "#555555",
                "splitter": "#9AB0B8",
            }
            frame_border = 2
            frame_relief = "solid"
            status_border = 1
        elif dark:
            self._palette = {
                "bg": "#111F2A",
                "panel": "#1B2833",
                "card": "#1B2833",
                "nav": "#16232E",
                "nav_active": "#1E4144",
                "fg": "#E9F0F5",
                "muted": "#B3C5D1",
                "border": "#354B59",
                "input": "#1B2833",
                "button": "#223443",
                "disabled": "#25313A",
                "button_active": "#2C414F",
                "accent": "#67E5D2",
                "forest": "#54D8C0",
                "danger": "#FF999B",
                "plot_bg": "#192631",
                "grid": "#354B59",
                "splitter": "#2C414F",
            }
            frame_border = 0
            frame_relief = "flat"
            status_border = 0
        else:
            self._palette = {
                "bg": "#F1F5F8",
                "panel": "#FFFFFF",
                "card": "#FFFFFF",
                "nav": "#FFFFFF",
                "nav_active": "#DFF4EF",
                "fg": "#142E40",
                "muted": "#536B7D",
                "border": "#D8E3EA",
                "input": "#FFFFFF",
                "button": "#FFFFFF",
                "disabled": "#EEF3F6",
                "button_active": "#EAF3F5",
                "accent": "#006E68",
                "forest": "#04735E",
                "danger": "#B52F30",
                "plot_bg": "#FFFFFF",
                "grid": "#DFE9ED",
                "splitter": "#D6E2E9",
            }
            frame_border = 0
            frame_relief = "flat"
            status_border = 0

        bg = self._palette["bg"]
        panel = self._palette["panel"]
        nav = self._palette["nav"]
        active = self._palette["nav_active"]
        fg = self._palette["fg"]
        muted = self._palette["muted"]
        disabled_bg = self._palette["disabled"]
        disabled_fg = "#B8C3CA" if dark else ("#000000" if debug else "#586C7D")
        button_bg = self._palette["button"]
        button_active = self._palette["button_active"]
        border = self._palette["border"]
        input_bg = self._palette["input"]
        card = self._palette["card"]
        ink_on_accent = "#101E27" if dark else "#FFFFFF"
        heading_font = (family, size, "bold")
        self.root.configure(bg=bg)

        self.style.configure("TFrame", background=panel, borderwidth=0)
        self.style.configure("App.TFrame", background=bg, borderwidth=0)
        self.style.configure(
            "Card.TFrame",
            background=card,
            borderwidth=frame_border,
            relief=frame_relief,
            bordercolor=border,
        )
        self.style.configure(
            "Toolbar.TFrame",
            background=card,
            borderwidth=frame_border,
            relief=frame_relief,
            bordercolor=border,
        )
        self.style.configure("ToolbarInner.TFrame", background=card, borderwidth=0, relief="flat")
        self.style.configure(
            "Operator.TFrame",
            background=card,
            borderwidth=frame_border,
            relief=frame_relief,
            bordercolor=border,
        )
        self.style.configure("Status.TFrame", background=bg, borderwidth=0)
        self.style.configure(
            "StatusCell.TLabel",
            background=bg,
            foreground=muted,
            padding=(6, 4),
            relief="solid" if debug else "flat",
            borderwidth=status_border,
            bordercolor=border,
        )
        # Status icons are Canvas-rendered in status_bar.py so they do not
        # depend on Windows/Tk emoji fallback or user-selected UI font size.
        self.style.configure(
            "StatusPill.TLabel",
            background=bg if debug else panel,
            foreground=self._palette["forest"],
            padding=(8, 4),
            relief="solid",
            borderwidth=1,
            bordercolor=border,
        )
        # Keep normal labels on the dominant content-card background.
        # The previous Light theme used a grey panel background for labels inside
        # white cards, which produced visible text-background patches.
        label_bg = card if not debug else panel
        self.style.configure("TLabel", background=label_bg, foreground=fg)
        self.style.configure("Card.TLabel", background=card, foreground=fg)
        self.style.configure("Muted.TLabel", background=label_bg, foreground=muted)
        self.style.configure("CardMuted.TLabel", background=card, foreground=muted)
        self.style.configure(
            "AboutStatus.TLabel", background=card, foreground=muted, padding=(0, 2)
        )
        self.style.configure("AboutTitle.TLabel", background=card, foreground=fg)
        self.style.configure("AboutBody.TLabel", background=card, foreground=fg)
        self.style.configure(
            "SectionHeader.TLabel",
            background=bg,
            foreground=fg,
            font=(family, size + 1, "bold"),
        )
        self.style.configure(
            "SettingsHeading.TLabel", background=card, foreground=fg, font=heading_font
        )
        self.style.configure("TCheckbutton", background=label_bg, foreground=fg)
        self.style.map(
            "TCheckbutton",
            background=[("active", button_active), ("focus", button_active)],
            foreground=[("disabled", disabled_fg), ("active", fg)],
        )
        for label_style, label_background in (
            ("TLabel", label_bg),
            ("Card.TLabel", card),
            ("Muted.TLabel", label_bg),
            ("CardMuted.TLabel", card),
            ("AboutStatus.TLabel", card),
            ("AboutTitle.TLabel", card),
            ("AboutBody.TLabel", card),
        ):
            self.style.map(
                label_style,
                background=[("disabled", label_background)],
                foreground=[("disabled", disabled_fg)],
            )

        button_border = 2 if debug else 1
        self.style.configure(
            "TButton",
            background=button_bg,
            foreground=fg,
            padding=(8, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=button_bg,
            focusthickness=0,
        )
        self.style.map(
            "TButton",
            background=[("disabled", disabled_bg), ("active", button_active)],
            foreground=[("disabled", disabled_fg)],
            relief=[("pressed", "solid")],
        )
        self.style.configure(
            "Soft.TButton",
            background=button_bg,
            foreground=fg,
            padding=(8, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=button_bg,
            focusthickness=0,
        )
        self.style.map(
            "Soft.TButton",
            background=[("disabled", disabled_bg), ("active", button_active)],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.configure(
            "TEntry",
            fieldbackground=input_bg,
            foreground=fg,
            insertcolor=fg,
            padding=(6, 4),
            borderwidth=1,
            relief="solid",
            bordercolor=border,
            lightcolor=input_bg,
            darkcolor=input_bg,
        )
        self.style.configure(
            "TCombobox",
            fieldbackground=input_bg,
            background=input_bg,
            foreground=fg,
            selectbackground=input_bg,
            selectforeground=fg,
            padding=(6, 4),
            borderwidth=1,
            relief="solid",
            bordercolor=border,
            lightcolor=input_bg,
            darkcolor=input_bg,
            arrowcolor=muted,
        )
        self.style.map(
            "TEntry",
            bordercolor=[("focus", self._palette["accent"])],
            fieldbackground=[("disabled", disabled_bg)],
            background=[("disabled", disabled_bg)],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.map(
            "TCombobox",
            bordercolor=[("focus", self._palette["accent"])],
            fieldbackground=[("disabled", disabled_bg), ("readonly", input_bg)],
            background=[("disabled", disabled_bg), ("readonly", input_bg)],
            foreground=[("disabled", disabled_fg), ("readonly", fg)],
            arrowcolor=[("disabled", disabled_fg), ("readonly", muted)],
        )
        self.style.configure(
            "Treeview",
            background=card,
            fieldbackground=card,
            foreground=fg,
            rowheight=max(
                25, tkfont.nametofont("TkDefaultFont", root=self.root).metrics("linespace") + 8
            ),
            borderwidth=1 if debug else 0,
            relief="solid" if debug else "flat",
            bordercolor=border,
        )
        self.style.map("Treeview", background=[("selected", active)], foreground=[("selected", fg)])
        self.style.configure(
            "Treeview.Heading",
            font=heading_font,
            padding=(3, 5),
            background=button_bg,
            foreground=fg,
            relief="solid" if debug else "flat",
            borderwidth=1 if debug else 0,
        )

        scrollbar_bg = "#D6E2E9" if not dark else "#344855"
        scrollbar_active = self._palette["accent"]
        scrollbar_trough = bg
        for style_name in ("Vertical.TScrollbar", "Horizontal.TScrollbar"):
            self.style.configure(
                style_name,
                gripcount=0,
                background=scrollbar_bg,
                darkcolor=scrollbar_bg,
                lightcolor=scrollbar_bg,
                troughcolor=scrollbar_trough,
                bordercolor=scrollbar_trough,
                arrowcolor=muted,
                relief="flat",
                width=10,
                arrowsize=10,
            )
            self.style.map(
                style_name, background=[("active", scrollbar_active), ("pressed", scrollbar_active)]
            )

        self.style.configure(
            "Nordic.TPanedwindow",
            background=self._palette["splitter"],
            borderwidth=0,
            relief="flat",
        )
        self.style.configure(
            "TPanedwindow", background=self._palette["splitter"], borderwidth=0, relief="flat"
        )
        self.style.configure("Topbar.TFrame", background=card, borderwidth=0)
        self.style.configure(
            "Topbar.TLabel", background=card, foreground=fg, font=(family, size + 2, "bold")
        )
        self.style.configure("Help.TLabel", background=card, foreground=muted)
        self.style.configure(
            "MenuIcon.TButton",
            background=button_bg,
            foreground=fg,
            padding=(8, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=button_bg,
            focusthickness=0,
        )
        self.style.map(
            "MenuIcon.TButton",
            background=[("active", button_active), ("pressed", button_active)],
            relief=[("pressed", "solid")],
        )
        self.style.configure(
            "Drawer.TFrame",
            background=nav,
            borderwidth=frame_border,
            relief=frame_relief,
            bordercolor=border,
        )
        self.style.configure("Drawer.TLabel", background=nav, foreground=fg)
        self.style.configure(
            "DrawerTitle.TLabel",
            background=nav,
            foreground=fg,
            font=(family, size + 1, "bold"),
        )
        self.style.configure(
            "DrawerSubtitle.TLabel", background=nav, foreground=muted, font=(family, size)
        )
        self.style.configure("DrawerMuted.TLabel", background=nav, foreground=muted)
        for name, selected in (("Drawer.TButton", False), ("Active.Drawer.TButton", True)):
            self.style.configure(
                name,
                background=active if selected else nav,
                foreground=self._palette["accent"] if selected and not debug else fg,
                anchor="w",
                padding=(10, 8),
                relief="solid" if debug else "flat",
                borderwidth=button_border if debug else 0,
                bordercolor=border,
                focuscolor=nav,
                focusthickness=0,
                font=heading_font if selected else (family, size),
            )
            self.style.map(
                name,
                background=[("active", active), ("focus", active), ("pressed", active)],
            )
        self.style.configure(
            "ViewOn.TButton",
            background=self._palette["accent"],
            foreground=ink_on_accent,
            padding=(7, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=self._palette["accent"],
            focusthickness=0,
        )
        self.style.configure(
            "ViewOff.TButton",
            background=button_bg,
            foreground=fg,
            padding=(7, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=button_bg,
            focusthickness=0,
        )
        self.style.map(
            "ViewOn.TButton",
            background=[("active", self._palette["accent"]), ("pressed", self._palette["accent"])],
        )
        self.style.map(
            "ViewOff.TButton", background=[("active", button_active), ("pressed", button_active)]
        )
        self.style.configure(
            "ToggleOn.TButton",
            background=self._palette["accent"],
            foreground=ink_on_accent,
            padding=(8, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=self._palette["accent"],
            focusthickness=0,
        )
        self.style.configure(
            "ToggleOff.TButton",
            background=button_bg,
            foreground=fg,
            padding=(8, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=button_bg,
            focusthickness=0,
        )
        self.style.map(
            "ToggleOn.TButton",
            background=[("disabled", disabled_bg), ("active", self._palette["accent"])],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.map(
            "ToggleOff.TButton",
            background=[("disabled", disabled_bg), ("active", button_active)],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.configure(
            "Start.TButton",
            background=self._palette["forest"],
            foreground=ink_on_accent,
            padding=(10, 7),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
        )
        self.style.map(
            "Start.TButton",
            background=[("disabled", disabled_bg), ("active", "#76EAD2" if dark else "#035B49")],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.configure(
            "Pause.TButton",
            background=button_bg,
            foreground=fg,
            padding=(10, 7),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
        )
        self.style.map(
            "Pause.TButton",
            background=[("disabled", disabled_bg), ("active", button_active)],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.configure(
            "Stop.TButton",
            background="#AC3439" if dark else self._palette["danger"],
            foreground="#FFFFFF",
            padding=(10, 7),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
        )
        self.style.map(
            "Stop.TButton",
            background=[
                ("disabled", disabled_bg),
                ("active", "#C03C42" if dark else "#952326"),
            ],
            foreground=[("disabled", disabled_fg)],
        )
        self.style.configure("OperatorGroup.TFrame", background=card, borderwidth=0)
        self.style.configure(
            "TraceTitle.TLabel",
            background=card,
            foreground=fg,
            font=(family, size + 1, "bold"),
        )
        self.style.configure(
            "TinyIcon.TButton",
            background=button_bg,
            foreground=fg,
            padding=(6, 5),
            relief="solid",
            borderwidth=button_border,
            bordercolor=border,
            focuscolor=button_bg,
            focusthickness=0,
            font=(family, size + 3),
        )
        self.style.map(
            "TinyIcon.TButton",
            background=[("active", button_active), ("pressed", button_active)],
            relief=[("pressed", "solid")],
        )
        self.style.configure(
            "Section.TLabelframe",
            padding=8,
            borderwidth=frame_border,
            relief="solid",
            background=card,
            bordercolor=border,
        )
        self.style.configure(
            "Section.TLabelframe.Label",
            background=card,
            foreground=muted,
            font=heading_font,
        )

    def apply_ui_appearance(self) -> None:
        """Apply font/theme variables to the current session without writing settings.json."""
        self.settings.ui_font_family = self.ui_font_family.get()
        self.settings.ui_font_size = int(self.ui_font_size.get())
        self.settings.ui_theme = self.ui_theme.get()
        self._init_style()
        if hasattr(self, "_apply_monitor_theme"):
            self._apply_monitor_theme()
        try:
            if hasattr(self, "content_canvas"):
                self.content_canvas.configure(background=self._palette["panel"])
            if hasattr(self, "canvas_widget"):
                self.canvas_widget.configure(background=self._palette["plot_bg"])
            if hasattr(self, "log_text") and self.log_text.winfo_exists():
                self.log_text.configure(
                    background=self._palette["input"],
                    foreground=self._palette["fg"],
                    insertbackground=self._palette["fg"],
                )
        except Exception:
            pass
        # ttk updates requested widths after processing the theme change.
        self.root.after_idle(self._refresh_nav_scaling)
        try:
            if hasattr(self, "_refresh_live_measurement_status"):
                self._draw_connection_status_icon(
                    getattr(self.connection_light_text, "get", lambda: "disconnected")()
                )
                self._refresh_live_measurement_status()
        except Exception:
            pass
        self._redraw_all_plots()
        self.log_event(
            f"Applied UI appearance: {self.settings.ui_theme}, {self.settings.ui_font_family} {self.settings.ui_font_size} pt"
        )

    def preview_ui_appearance(self) -> None:
        """Backward-compatible alias for older tests/scripts."""
        self.apply_ui_appearance()
