"""Instrument setup view. Only the hardware controller can open a connection."""

from __future__ import annotations

import tkinter as tk
from tkinter import font, ttk

from keith_ivt.instrument.simulator import debug_model_names
from keith_ivt.ui.app_state import ConnectionState
from keith_ivt.ui.widgets import add_tip


class WiringPreview(tk.Canvas):
    """Show the requested sense topology, never a report of measured wiring."""

    def __init__(self, parent, app) -> None:
        self.app = app
        self.face = font.nametofont("TkDefaultFont", root=parent)
        self.unit = max(15, self.face.metrics("linespace"))
        super().__init__(
            parent,
            width=1,
            height=14 * self.unit,
            highlightthickness=0,
            background=app._palette["bg"],
        )
        self.bind("<Configure>", self.draw)
        self.watches = [
            (var, var.trace_add("write", self.draw)) for var in (app.terminal, app.sense_mode)
        ]

    def destroy(self) -> None:
        for variable, handle in self.watches:
            variable.trace_remove("write", handle)
        super().destroy()

    def draw(self, *_args) -> None:
        w, h = self.winfo_width(), self.winfo_height()
        if w < 100 or h < 100:
            return
        self.delete("all")
        p = self.app._palette
        ink, fill, accent = p["fg"], p["panel"], p["accent"]
        size = self.unit
        sense = self.app.sense_mode.get()
        remote = sense == "4-wire"
        self.create_text(
            size, size * 1.4, anchor="w", fill=ink, text="Selected wiring", font=self.face
        )
        self.create_text(
            w - size,
            size * 1.4,
            anchor="e",
            fill=accent,
            text=f"{self.app.terminal.get()}   ·   {sense}",
            font=self.face,
        )
        y = (h + 2 * size) / 2
        span = min((h - 5 * size) / 2, size * 5)
        width = self.face.measure("SMU") + 2 * size
        x1, x2 = size + width, w - size - width
        for x, name in ((size, "SMU"), (x2, "DUT")):
            self.create_rectangle(x, y - span, x + width, y + span, fill=fill, outline=p["border"])
            self.create_text(x + width / 2, y, text=name, fill=ink, font=self.face)

        # Both remote-sense leads meet their corresponding force lead at the DUT.
        for direction, polarity in ((-1, "HI"), (1, "LO")):
            force = y + direction * span * 0.74
            self.create_line(x1, force, x2, force, fill=accent, width=2)
            self.create_text(
                (x1 + x2) / 2,
                force + direction * size * 0.72,
                text="Force " + polarity,
                font=self.face,
                fill=ink,
            )
            if remote:
                tap = y + direction * span * 0.4
                self.create_line(
                    [(x1, tap), (x2 - size * 0.5, tap), (x2, force)],
                    fill=p["muted"],
                    width=2,
                    dash=(5, 3),
                )
                self.create_text(
                    (x1 + x2) / 2,
                    tap - direction * size * 0.69,
                    text="Sense " + polarity,
                    font=self.face,
                    fill=p["muted"],
                )
                self._contact(x1, tap, p["muted"])
            self._contact(x1, force, accent)
            self._contact(x2, force, accent)

    def _contact(self, x, y, color) -> None:
        self.create_oval(x - 3, y - 3, x + 3, y + 3, fill=color, outline="")


def _choice(parent, column, title, var, choices, tip):
    field = ttk.Frame(parent)
    field.grid(row=0, column=column, sticky="ew", padx=(0 if column == 0 else 8, 8))
    ttk.Label(field, text=title, style="Muted.TLabel").pack(anchor="w", pady=(0, 5))
    combo = ttk.Combobox(field, textvariable=var, values=choices, state="readonly", width=1)
    combo.pack(fill="x")
    return add_tip(combo, tip)


class HardwarePage(ttk.Frame):
    """Two interchangeable transports, one set of controller-owned Tk values."""

    def __init__(self, app, parent) -> None:
        super().__init__(parent, padding=(8, 8, 8, 16))
        self.app = app
        self.columnconfigure(0, weight=1)
        self.form = ttk.Frame(self)
        self.form.grid(row=0, column=0, sticky="nsew")
        self.form.rowconfigure((0, 2), weight=1)
        self.form.columnconfigure(0, weight=1)
        transport = ttk.Frame(self.form)
        transport.grid(row=0, column=0, sticky="new", pady=(0, 16))
        self.serial_btn = ttk.Button(
            transport, text="Serial  ·  RS-232", width=0, command=lambda: self._choose(False)
        )
        self.sim_btn = ttk.Button(
            transport, text="Simulator", width=0, command=lambda: self._choose(True)
        )
        self.serial_btn.pack(side="left")
        self.sim_btn.pack(side="left", padx=5)

        self.serial = ttk.Frame(self.form)
        self.serial.columnconfigure((0, 1), weight=1, uniform="serial")
        ports = app._detect_serial_ports() if app._connected else app._refresh_port_choices()
        app.port_combo = _choice(self.serial, 0, "COM port", app.port, ports, "Serial port")
        app.baud_combo = _choice(
            self.serial,
            1,
            "Baud rate",
            app.baud_rate,
            (9600, 19200, 38400, 57600),
            "Use the rate configured on the instrument.",
        )
        app.detect_btn = ttk.Button(
            self.serial,
            text="Detect COM",
            width=0,
            command=app.auto_detect_hardware,
        )
        app.detect_btn.grid(row=0, column=2, sticky="s", padx=(8, 8))
        add_tip(app.detect_btn, "List system ports without sending commands or testing baud rates.")
        self.sim = ttk.Frame(self.form)
        self.sim.columnconfigure(0, weight=1)
        self.load = _choice(
            self.sim,
            0,
            "Simulated load",
            app.debug_model,
            debug_model_names(),
            "Simulated response for the next measurement.",
        )
        self.hint = ttk.Label(self.form, style="Muted.TLabel", wraplength=360, justify="left")
        self.hint.grid(row=2, column=0, sticky="new", pady=(8, 18))
        terminal = ttk.Frame(self.form)
        terminal.grid(row=3, column=0, sticky="ew", pady=(0, 5))
        terminal.columnconfigure((0, 1), weight=1, uniform="routing")
        app.terminal_combo = _choice(
            terminal,
            0,
            "Terminal",
            app.terminal,
            ("FRONT", "REAR"),
            "Choose the requested front or rear terminals.",
        )
        app.sense_combo = _choice(
            terminal,
            1,
            "Sense",
            app.sense_mode,
            ("2-wire", "4-wire"),
            "Select local (2-wire) or remote (4-wire) sensing.",
        )

        self.diagram = WiringPreview(self, app)
        self.footer = ttk.Frame(self)
        self.footer.grid(row=1, column=0, columnspan=2, sticky="ew", pady=(23, 0))
        self.footer.columnconfigure(0, weight=1)
        ttk.Frame(self.footer, height=1, style="Rule.TFrame").grid(
            row=0, column=0, columnspan=3, sticky="ew", pady=(0, 13)
        )
        self.status = ttk.Label(self.footer, style="Heading.TLabel")
        self.status.grid(row=1, column=0, sticky="w")
        app.hardware_profile_text = tk.StringVar(master=self, value=app._capability_summary())
        self.model = ttk.Label(
            self.footer,
            textvariable=app.hardware_profile_text,
            style="Muted.TLabel",
            wraplength=360,
            justify="left",
        )
        self.model.grid(row=2, column=0, sticky="ew", pady=(3, 0))
        app.connect_btn = ttk.Button(self.footer, command=app.connect_or_disconnect, width=13)
        app.connect_btn.grid(row=1, column=1, rowspan=2, padx=(10, 0))
        self.setup = ttk.Button(
            self.footer,
            text="Set up run",
            style="Accent.TButton",
            width=12,
            command=lambda: app._show_nav("Sweep"),
        )
        self.form.bind(
            "<Configure>", lambda e: self.hint.configure(wraplength=max(100, e.width - 15))
        )
        self.model.bind("<Configure>", lambda e: self.model.configure(wraplength=max(80, e.width)))
        self.bind("<Configure>", self._fit)
        self._layout: tuple[bool, bool] | None = None

    def _fit(self, event) -> None:
        # Stack only when the typography would squeeze the labels. Keep Connect first.
        wide = event.width >= self.diagram.face.measure("0") * 64 + 132
        compact = event.width < 980
        if self._layout == (wide, compact):
            return
        self._layout = (wide, compact)
        self.footer.grid_configure(pady=(8 if compact else 24, 0))
        self.diagram.configure(height=self.diagram.unit * (11 if compact else 15))
        self.columnconfigure(0, weight=6, uniform="hardware" if wide else "")
        self.columnconfigure(1, weight=5 if wide else 0, uniform="hardware" if wide else "")
        if wide:
            self.diagram.grid(row=0, column=1, sticky="nsew", padx=(22, 0), pady=0)
        else:
            self.diagram.grid(row=2, column=0, sticky="ew", padx=0, pady=(18, 0))

    def _choose(self, simulator: bool) -> None:
        if self.app.debug.get() != simulator:
            # The normal debug variable trace resets stale detection results.
            self.app.debug.set(simulator)
            self.sync()

    def sync(self) -> None:
        app = self.app
        state = app.app_state.connection_state
        connected = app.app_state.is_connected
        simulated = bool(app.debug.get())
        busy = app.app_state.is_running or state is ConnectionState.CONNECTING
        for button, selected in ((self.serial_btn, not simulated), (self.sim_btn, simulated)):
            button.configure(
                state="disabled" if (busy or connected) and not selected else "normal",
                style="ToggleOn.TButton" if selected else "ToggleOff.TButton",
            )
        if simulated:
            self.serial.grid_remove()
            self.sim.grid(row=1, column=0, sticky="ew")
            self.load.configure(state="disabled" if busy else "readonly")
            self.hint.configure(text="The simulator runs locally without a physical instrument.")
        else:
            self.sim.grid_remove()
            self.serial.grid(row=1, column=0, sticky="ew")
            self.hint.configure(text="Match the instrument’s baud rate before connecting.")
        self.status.configure(
            text={
                ConnectionState.DISCONNECTED: "Disconnected",
                ConnectionState.CONNECTING: "Connecting",
                ConnectionState.ERROR: "Connection failed",
                ConnectionState.CONNECTED: "Connected",
                ConnectionState.SIMULATED: "Simulator connected",
            }[state]
        )
        if app.hardware_profile_text.get() in ("--", ""):
            self.model.grid_remove()
        else:
            self.model.grid()
        app.connect_btn.configure(style="TButton" if connected else "Accent.TButton")
        if connected and not busy:
            self.setup.grid(row=1, column=2, rowspan=2, padx=(9, 0))
        else:
            self.setup.grid_remove()
