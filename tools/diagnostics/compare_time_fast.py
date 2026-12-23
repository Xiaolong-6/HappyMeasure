"""Compare live TIME Fast timing with a simulated serial response. Never opens a port."""

from __future__ import annotations

import argparse
import csv
from datetime import datetime
import math
import multiprocessing
from pathlib import Path
import time
from unittest.mock import patch

from keith_ivt.instrument.simulator import SimulatedKeithley, TIMING_MODEL
from keith_ivt.models import SweepKind


def simulated_meter(config=None):
    if config is not None and not (
        config.debug and config.fast_acquisition and config.sweep_kind is SweepKind.CONSTANT_TIME
    ):
        raise ValueError("This diagnostic only accepts simulated TIME Fast runs.")
    return SimulatedKeithley(model_name=TIMING_MODEL)


def run_case(folder: Path, case: str, duration: float) -> None:
    from tkinter import messagebox
    from keith_ivt.data.exporters import save_csv
    from keith_ivt.ui import backup_preference
    from keith_ivt.ui.plot_views import PlotView
    from keith_ivt.ui.simple_app import SimpleKeithIVtApp

    path = folder / f"{case}.csv"
    errors = []
    draws = []
    app = SimpleKeithIVtApp()
    app.root.title(f"HappyMeasure - SIMULATOR ONLY - {case}")
    app._make_instrument = simulated_meter
    try:
        app.debug.set(True)
        app.show_front_panel_on_start.set(True)
        app.debug_model.set(TIMING_MODEL)
        app.connect_or_check()
        if not app._connected:
            raise RuntimeError("Simulator failed to connect")
        app._show_nav("Sweep")
        app.sweep_kind.set("TIME")
        app._ensure_acquisition_vars()
        app.acquisition_profile.set("Fast")
        app._on_acquisition_profile_changed()
        app.constant_until_stop.set(False)
        app.duration_s.set(duration)
        app.device_name.set("SIM_TIME")
        app.constant_value.set(0)
        if case.endswith("hidden"):
            app._toggle_plot_view(PlotView.SIGNAL_TIME)
        if bool(app._selected_views()) == case.endswith("hidden"):
            raise RuntimeError("Unexpected plot selection")
        app.root.update_idletasks()
        blit = app.canvas.blit

        def displayed(*args, **kwargs):
            if app._live_points and app._run_state == "running":
                draws.append(time.monotonic())
            return blit(*args, **kwargs)

        app.canvas.blit = displayed
        if case.startswith("legacy") or case.endswith("hidden"):
            app.canvas.set_fast_preview = lambda *args, **kwargs: None
        with (
            patch.object(
                backup_preference, "autosave_result", lambda result: save_csv(result, path)
            ),
            patch.object(
                messagebox, "showerror", lambda title, message, **kw: errors.append(str(message))
            ),
        ):
            app.start_btn.invoke()
            deadline = time.monotonic() + duration + 40
            while app._last_result is None and not errors and time.monotonic() < deadline:
                app.root.update()
                time.sleep(0.005)
            if errors or app._last_result is None:
                app.abort_sweep()
                raise RuntimeError(errors or "Simulator timed out")
        points = app._last_result.points
        if not path.is_file():
            save_csv(app._last_result, path)
        with path.open(encoding="utf-8-sig", newline="") as stream:
            rows = list(csv.reader(stream))[5:]
        if len(points) < 2 or len(points) != len(rows):
            raise RuntimeError("CSV count mismatch or no samples")
        for p, row in zip(points, rows):
            values = tuple(map(float, row[:3]))
            if not all(map(math.isfinite, values)) or values != (
                p.elapsed_s,
                float(f"{p.source_value:.12g}"),
                float(f"{p.measured_value:.12g}"),
            ):
                raise RuntimeError("Missing or altered CSV reading")
        if not case.endswith("hidden") and not draws:
            raise RuntimeError("No live frames were displayed")
        gaps = sorted(1000 * (b.elapsed_s - a.elapsed_s) for a, b in zip(points, points[1:]))
        stats = [
            case,
            len(rows),
            len(draws),
            *(round(gaps[int((len(gaps) - 1) * q)], 3) for q in (0.50, 0.99, 1)),
            sum(d > 25 for d in gaps),
            sum(d > 50 for d in gaps),
            sum(d > 100 for d in gaps),
        ]
        with (folder / "summary.csv").open("a", newline="") as stream:
            csv.writer(stream).writerow(stats)
        print(*stats, flush=True)
    finally:
        app.root.destroy()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=float, default=10)
    parser.add_argument(
        "--case", choices=("legacy-plot", "legacy-hidden", "plot", "hidden", "all"), default="all"
    )
    args = parser.parse_args()
    if not 5 <= args.seconds <= 600:
        parser.error("Choose 5 to 600 seconds.")
    folder = Path("hardware_smoke_results") / (
        "sim-time-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    )
    folder.mkdir(parents=True)
    print(folder.absolute(), flush=True)
    header = "case,rows,live_frames,median_ms,p99_ms,max_ms,over_25ms,over_50ms,over_100ms"
    (folder / "summary.csv").write_text(header + "\n", encoding="utf-8")
    print(header, flush=True)
    cases = (
        ("legacy-plot", "legacy-hidden", "plot", "hidden") if args.case == "all" else (args.case,)
    )
    for case in cases:
        # A fresh Tk interpreter and worker for each case avoid carrying
        # cached artists or scheduled callbacks across measurements.
        job = multiprocessing.get_context("spawn").Process(
            target=run_case, args=(folder, case, args.seconds)
        )
        job.start()
        job.join()
        if job.exitcode != 0:
            raise SystemExit(f"{case} failed with exit code {job.exitcode}")


if __name__ == "__main__":
    main()
