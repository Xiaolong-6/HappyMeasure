from __future__ import annotations

from tkinter import ttk

from keith_ivt.ui.widgets import add_tip


from keith_ivt.ui.mixin_typing import UiMixinTyping


class OperatorBarMixin(UiMixinTyping):
    """Bottom device/operator/control strip.

    Contract: this strip hosts editable run metadata and Start/Pause/Stop only.
    Connection/run indicators stay in the independent status bar.
    """

    def _build_operator_bar(self) -> None:
        """Bottom device-operation strip shared by all pages."""
        self.action_bar = ttk.Frame(self.root, style="Operator.TFrame", padding=(10, 6))
        self.action_bar.grid(
            row=2, column=getattr(self, "_workspace_column", 0), sticky="ew", padx=8, pady=(2, 4)
        )
        for col, (weight, minsize) in enumerate([(2, 80), (2, 80), (3, 282)]):
            self.action_bar.columnconfigure(col, weight=weight, minsize=minsize)

        device_box = ttk.Frame(self.action_bar, style="OperatorGroup.TFrame")
        device_box.grid(row=0, column=0, sticky="ew", padx=(0, 12))
        device_box.columnconfigure(0, weight=1)
        ttk.Label(device_box, text="Device", style="Muted.TLabel").grid(row=0, column=0, sticky="w")
        self.device_entry = ttk.Entry(device_box, textvariable=self.device_name, width=12)
        self.device_entry.grid(row=1, column=0, sticky="ew", pady=(3, 0))
        add_tip(self.device_entry, "Name attached to the next completed trace.")

        operator_box = ttk.Frame(self.action_bar, style="OperatorGroup.TFrame")
        operator_box.grid(row=0, column=1, sticky="ew", padx=(0, 12))
        operator_box.columnconfigure(0, weight=1)
        ttk.Label(operator_box, text="Operator", style="Muted.TLabel").grid(
            row=0, column=0, sticky="w"
        )
        self.operator_entry = ttk.Entry(operator_box, textvariable=self.operator, width=12)
        self.operator_entry.grid(row=1, column=0, sticky="ew", pady=(3, 0))
        add_tip(self.operator_entry, "Operator name saved in CSV metadata.")

        controls = ttk.Frame(self.action_bar, style="OperatorGroup.TFrame")
        controls.grid(row=0, column=2, sticky="ew")
        controls.columnconfigure(0, weight=1)
        controls.columnconfigure(1, weight=1)
        controls.columnconfigure(2, weight=1)
        ttk.Label(controls, textvariable=self.controls_title_text, style="Muted.TLabel").grid(
            row=0, column=0, columnspan=3, sticky="w"
        )
        self.start_btn = ttk.Button(
            controls, text="Start", style="Start.TButton", command=self.start_sweep
        )
        self.start_btn.grid(row=1, column=0, sticky="ew", padx=(0, 6), pady=(3, 0))
        add_tip(
            self.start_btn,
            "Start the selected sweep. Real hardware output may turn ON after configuration.",
        )
        self.pause_btn = ttk.Button(
            controls,
            text="Pause",
            style="Pause.TButton",
            command=self.toggle_pause,
            state="disabled",
        )
        self.pause_btn.grid(row=1, column=1, sticky="ew", padx=6, pady=(3, 0))
        add_tip(
            self.pause_btn,
            "Pause or resume point collection. Pause holds the current source state; it does not turn output off. Use STOP to request sweep termination and output-off cleanup.",
        )
        self.stop_btn = ttk.Button(
            controls, text="STOP", style="Stop.TButton", command=self.abort_sweep
        )
        self.stop_btn.grid(row=1, column=2, sticky="ew", padx=(6, 0), pady=(3, 0))
        add_tip(
            self.stop_btn,
            "Cooperative STOP: request sweep termination and output-off cleanup at the next safe software point. Active serial I/O cannot be interrupted; use the instrument front panel for immediate physical output-off.",
        )

        # Leave STOP reachable even on a narrow workspace or at large font sizes.
        for button in (self.start_btn, self.pause_btn, self.stop_btn):
            button.configure(width=7)
        self.action_bar.columnconfigure(2, minsize=max(282, controls.winfo_reqwidth()))
