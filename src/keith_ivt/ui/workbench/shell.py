"""Compose three persistent regions. Only the center switches between results and tools."""

from __future__ import annotations

from tkinter import ttk

from keith_ivt.ui.workbench import styles


def mount(app) -> None:
    styles.install(app)
    app.root.columnconfigure(0, weight=1)
    app.root.rowconfigure(1, weight=1)
    app._ensure_acquisition_vars()
    app._build_navigation_drawer()
    app.workspace = ttk.Frame(app.root)
    app.workspace.grid(row=1, column=0, sticky="nsew")
    app.workspace.columnconfigure(0, weight=1)
    app.workspace.rowconfigure(0, weight=1)

    app.review_frame = ttk.Frame(app.workspace)
    app.review_frame.columnconfigure(0, weight=1)
    app.review_frame.rowconfigure(1, weight=1)
    app.plot_frame = ttk.Frame(app.review_frame)
    app.plot_frame.grid(row=1, column=0, sticky="nsew")
    app.content_frame = ttk.Frame(app.workspace)
    app._build_content_scaffold()
    app._build_live_monitor()
    app._build_plot_panel()
    app._build_operator_bar()
    app._build_status_bar()
