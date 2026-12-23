from __future__ import annotations

import math
from tkinter import ttk
from keith_ivt.ui.widgets import add_tip
from keith_ivt.ui.workbench.unit_input import QuantityVar, bind_quantity


from keith_ivt.ui.mixin_typing import UiMixinTyping


class WidgetHelperMixin(UiMixinTyping):
    _NUMERIC_INPUT_NAMES = (
        "start",
        "stop",
        "step",
        "constant_value",
        "duration_s",
        "interval_s",
        "compliance",
        "nplc",
        "delay_s",
        "source_range",
        "measure_range",
        "range_settle_delay_ms",
        "discard_after_range_change",
        "log_max_kb",
        "cache_interval_points",
    )

    @staticmethod
    def _display_terminal(value: str) -> str:
        return "FRONT" if str(value).upper() in {"FRON", "FRONT"} else "REAR"

    @staticmethod
    def _terminal_scpi(value: str) -> str:
        return "FRON" if str(value).upper() in {"FRON", "FRONT"} else "REAR"

    @staticmethod
    def _display_sense(value: str) -> str:
        return "4-wire" if str(value).upper() in {"4W", "4-WIRE", "4WIRE"} else "2-wire"

    @staticmethod
    def _sense_scpi(value: str) -> str:
        return "4W" if str(value).lower().startswith("4") else "2W"

    def _wrap_label(self, parent, text: str, **kwargs):
        kwargs.setdefault("style", "Muted.TLabel")
        lab = ttk.Label(parent, text=text, wraplength=360, justify="left", **kwargs)

        def resize_label(event) -> None:
            lab.configure(wraplength=max(180, event.width))

        lab.bind("<Configure>", resize_label)
        return lab

    def _section_title(self, parent, title: str) -> None:
        # The visible section title is the fixed top-bar page title.  Do not add
        # duplicate in-panel headings; they waste vertical space and can mix Tk
        # geometry managers on pages that use grid internally.
        if hasattr(self, "page_title") and self.page_title.winfo_exists():
            self.page_title.configure(text=title)
            try:
                tip_map = getattr(self, "NAV_TIPS", {}) or {}
                add_tip(
                    self.page_title,
                    tip_map.get(title, tip_map.get(str(title).title(), f"Open {title} tools.")),
                )
            except Exception:
                pass

    def _capture_numeric_entry_defaults(self, variables=None) -> None:
        if not hasattr(self, "_numeric_entry_defaults"):
            self._numeric_entry_defaults = {}
        if variables is None:
            variables = (
                getattr(self, name) for name in self._NUMERIC_INPUT_NAMES if hasattr(self, name)
            )
        for var in variables:
            try:
                value = var.get()
                if math.isfinite(float(value)):
                    self._numeric_entry_defaults[str(var)] = value
            except Exception:
                continue

    def _restore_numeric_entry_default(self, var) -> bool:
        if isinstance(var, QuantityVar):
            # Keep invalid user-entered quantities visible. Start must reject them.
            return False
        fallback = getattr(self, "_numeric_entry_defaults", {}).get(str(var))
        if fallback is None:
            return False
        try:
            value = var.get()
            if not math.isfinite(float(value)):
                raise ValueError("numeric value must be finite")
        except Exception:
            var.set(fallback)
            return True
        return False

    def _restore_all_numeric_entry_defaults(self) -> None:
        for name in self._NUMERIC_INPUT_NAMES:
            var = getattr(self, name, None)
            if var is not None:
                self._restore_numeric_entry_default(var)

    def _bind_numeric_entry_fallback(self, entry, var) -> None:
        if isinstance(var, QuantityVar):
            bind_quantity(self, entry, var)
            return
        entry.bind(
            "<FocusOut>",
            lambda _event, var=var: self._restore_numeric_entry_default(var),
            add="+",
        )

    def _entry(self, parent, label, var, row: int, tip: str = ""):
        lab = ttk.Label(parent, style="Card.TLabel")
        if hasattr(label, "get"):
            lab.configure(textvariable=label)
        else:
            lab.configure(text=label)
        if parent in (getattr(self, "common_box", None), getattr(self, "dynamic_box", None)):
            lab.configure(wraplength=128)
        lab.grid(row=row, column=0, sticky="w", padx=(0, 8), pady=3)
        ent = ttk.Entry(parent, textvariable=var)
        ent.grid(row=row, column=1, sticky="ew", pady=3)
        self._bind_numeric_entry_fallback(ent, var)
        add_tip(ent, tip)
        return (lab, ent)

    def _combo(self, parent, label: str, var, values, row: int, tip: str = ""):
        ttk.Label(parent, text=label, style="Card.TLabel").grid(
            row=row, column=0, sticky="w", padx=(0, 8), pady=3
        )
        cb = ttk.Combobox(parent, textvariable=var, values=list(values), state="readonly")
        cb.grid(row=row, column=1, sticky="ew", pady=3)
        cb.bind("<MouseWheel>", self._on_content_mousewheel, add="+")
        cb.bind("<Button-4>", self._on_content_mousewheel, add="+")
        cb.bind("<Button-5>", self._on_content_mousewheel, add="+")
        add_tip(cb, tip)
        return cb

    def _toggle_button_text(self, label: str, value: bool) -> str:
        return f"✓ {label}" if value else f"○ {label}"

    def _sync_toggle_button(self, button, label: str, var) -> None:
        try:
            selected = bool(var.get())
            button.configure(
                text=self._toggle_button_text(label, selected),
                style="ToggleOn.TButton" if selected else "ToggleOff.TButton",
            )
        except Exception:
            pass

    def _check(self, parent, label: str, var, row: int, tip: str = "", command=None):
        """Render boolean options as touch-friendly colored toggle buttons.

        The old native check control looked inconsistent in high-contrast/debug
        layouts.  Use a normal Button so all sweep/settings boolean options
        share the same border language as Connect and view toggles.
        """

        def on_click() -> None:
            try:
                var.set(not bool(var.get()))
                self._sync_toggle_button(btn, label, var)
                if command is not None:
                    command()
            except Exception:
                pass

        btn = ttk.Button(
            parent,
            text=self._toggle_button_text(label, bool(var.get())),
            style="ToggleOn.TButton" if bool(var.get()) else "ToggleOff.TButton",
            command=on_click,
            takefocus=False,
        )
        btn.grid(row=row, column=0, columnspan=2, sticky="ew", pady=3)
        btn.bind("<MouseWheel>", self._on_content_mousewheel, add="+")
        btn.bind("<Button-4>", self._on_content_mousewheel, add="+")
        btn.bind("<Button-5>", self._on_content_mousewheel, add="+")
        try:

            def sync_button(*_args) -> None:
                if btn.winfo_exists():
                    self._sync_toggle_button(btn, label, var)

            trace = var.trace_add("write", sync_button)
            btn.bind("<Destroy>", lambda _: var.trace_remove("write", trace), add="+")
        except Exception:
            pass
        add_tip(btn, tip)
        return btn

    def _range_control_row(self, parent, label: str, value_var, auto_var, row: int, tip: str = ""):
        # Range labels must not size the column shared by Compliance, NPLC and Delay.
        line = ttk.Frame(parent, style="Card.TFrame")
        line.grid(row=row, column=0, columnspan=2, sticky="ew")
        line.columnconfigure(0, weight=1)
        lab = ttk.Label(line, text=label, style="Card.TLabel", wraplength=180)
        lab.grid(row=0, column=0, sticky="ew", padx=(0, 6), pady=3)
        lab.bind("<Configure>", lambda event: lab.configure(wraplength=max(60, event.width - 3)))
        ent = ttk.Entry(line, textvariable=value_var)
        ent.grid(row=1, column=0, sticky="ew", pady=(0, 3))
        unit = ttk.Label(line, style="Card.TLabel")
        unit.grid(row=1, column=1, sticky="w", padx=(6, 0), pady=(0, 3))
        self._bind_numeric_entry_fallback(ent, value_var)

        auto_btn = ttk.Button(
            line,
            command=lambda: auto_var.set(not bool(auto_var.get())),
            width=7,
        )
        auto_btn.grid(row=0, column=1, sticky="e", pady=3)
        trace = auto_var.trace_add("write", lambda *_: self._update_range_state())
        auto_btn.bind("<Destroy>", lambda _: auto_var.trace_remove("write", trace), add="+")
        add_tip(ent, tip)
        add_tip(auto_btn, "Use automatic range selection or enter a fixed range.")
        return (lab, ent, auto_btn, unit)
