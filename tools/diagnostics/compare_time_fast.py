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


def exercise_controls(app, folder, errors):
    """Measure operator-visible latency separately from the continuous timing cases."""
    from tkinter import messagebox
    from keith_ivt.ui import backup_preference
    from keith_ivt.data.exporters import save_csv

    def wait_for(predicate):
        started = time.monotonic()
        while not predicate():
            if errors or time.monotonic() - started > 15:
                raise RuntimeError(errors or "Control timed out")
            app.root.update()
            time.sleep(0.005)

    wait_for(lambda: len(app._live_points) > 0)
    points = app._fast_run.result.points
    app.pause_btn.invoke()
    pause_started = time.monotonic()
    wait_for(lambda: time.monotonic() - pause_started >= 0.3)
    count = len(points)
    wait_for(lambda: time.monotonic() - pause_started >= 0.6)
    if app._run_state != "paused" or len(points) != count:
        raise RuntimeError("Acquisition did not pause")
    resumed = time.monotonic()
    app.pause_btn.invoke()
    wait_for(lambda: len(points) > count and app._run_state == "running")
    resume_ms = (time.monotonic() - resumed) * 1000
    stopped = time.monotonic()
    app.stop_btn.invoke()
    wait_for(lambda: app._run_state == "stopped")
    stop_ms = (time.monotonic() - stopped) * 1000
    if app._last_result.points != points:
        raise RuntimeError("Stop lost readings")
    with (
        patch.object(messagebox, "askyesno", return_value=True),
        patch.object(
            backup_preference, "autosave_result", lambda r: save_csv(r, folder / "close.csv")
        ),
    ):
        app.start_btn.invoke()
        wait_for(lambda: bool(app._live_points))
        app._request_safe_close()
        wait_for(lambda: getattr(app, "_app_closing", False))
    if app._fast_run is not None or app._run_state != "stopped" or not app._last_result.points:
        raise RuntimeError("Restart/close did not finish cleanly")
    summary = (
        "resume_ms,stop_ms,stopped_points,close_points\n"
        f"{resume_ms:.3f},{stop_ms:.3f},{len(points)},{len(app._last_result.points)}\n"
    )
    (folder / "control-latency.csv").write_text(summary, encoding="utf-8")
    print(summary, flush=True)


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
    make_config = app._make_config

    def simulated_config():
        config = make_config()
        if not config.debug or config.debug_model != TIMING_MODEL:
            raise RuntimeError("The diagnostic requires the timing simulator.")
        return config

    app._make_config = simulated_config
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
        app.constant_until_stop.set(case == "controls")
        app.duration_s.set(duration)
        app.device_name.set("SIM_TIME")
        app.constant_value.set(0)
        app.time_plot_history_mode.set("Last N points")
        app.time_plot_history_points.set(5000)
        app.time_plot_marker_mode.set("Auto")
        app.time_plot_refresh_ms.set(250)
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
        if case.startswith(("legacy", "thread")):
            app._use_fast_process = lambda config: False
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
            if not case.startswith(("legacy", "thread")) and app._fast_run is None:
                raise RuntimeError("The diagnostic did not start an isolated run.")
            if case == "controls":
                exercise_controls(app, folder, errors)
                return
            stalled_points = 0
            deadline = time.monotonic() + duration + 40
            while app._last_result is None and not errors and time.monotonic() < deadline:
                app.root.update()
                if case == "stall" and not stalled_points and draws and app._fast_run:
                    received = app._fast_run.result.points
                    before = len(received)
                    time.sleep(2)  # Deliberately stop servicing all Tk events.
                    stalled_points = len(received) - before
                    if stalled_points < 2:
                        raise RuntimeError("No sustained progress while Tk was blocked.")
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
        if case == "stall" and not stalled_points:
            raise RuntimeError("The Tk stall was not exercised.")
        gaps = sorted(1000 * (b.elapsed_s - a.elapsed_s) for a, b in zip(points, points[1:]))
        if gaps[0] <= 0:
            raise RuntimeError("Non-increasing acquisition time")
        stats = [
            case,
            len(rows),
            len(draws),
            *(round(gaps[int((len(gaps) - 1) * q)], 3) for q in (0.50, 0.99, 1)),
            sum(d > 25 for d in gaps),
            sum(d > 50 for d in gaps),
            sum(d > 100 for d in gaps),
            stalled_points,
        ]
        with (folder / "summary.csv").open("a", newline="") as stream:
            csv.writer(stream).writerow(stats)
        print(*stats, flush=True)
    finally:
        if not getattr(app, "_app_closing", False):
            app._stop_event.set()
            app.root.destroy()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=float, default=10)
    comparisons = ("legacy-plot", "legacy-hidden", "thread-plot", "plot", "hidden", "stall")
    parser.add_argument("--case", choices=(*comparisons, "controls", "all"), default="all")
    args = parser.parse_args()
    if not 5 <= args.seconds <= 600:
        parser.error("Choose 5 to 600 seconds.")
    folder = Path("hardware_smoke_results") / (
        "sim-time-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    )
    folder.mkdir(parents=True)
    print(folder.absolute(), flush=True)
    header = (
        "case,rows,live_frames,median_ms,p99_ms,max_ms,over_25ms,over_50ms,over_100ms,during_stall"
    )
    if args.case != "controls":
        (folder / "summary.csv").write_text(header + "\n", encoding="utf-8")
        print(header, flush=True)
    cases = comparisons if args.case == "all" else (args.case,)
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
    multiprocessing.freeze_support()
    main()
