"""Paired Time Fast benchmark with real checkpoint writes to a private simulator folder."""

from __future__ import annotations

import argparse
import json
import math
import platform
from pathlib import Path
from statistics import median
import sys
from tempfile import TemporaryDirectory
import time

from happymeasure.engine import Session
from happymeasure.engine.endurance import BASE, FAST, Trace, check
from happymeasure.engine.run import ACTIVE
from keith_ivt.version import VERSION


def measure(seconds: int, enabled: bool) -> dict:
    with TemporaryDirectory() as folder:
        session = Session(Path(folder))
        try:
            check(session.dispatch(dict(op="connect", config=BASE))["debug"], "Not simulator")
            started = session.dispatch(
                dict(op="start", config=dict(FAST, continuous_time=True), autoBackup=enabled)
            )
            trace = Trace(session, started["runId"])
            deadline = time.monotonic() + seconds + 30
            requested = off = None
            previous = None
            intervals = []
            synced = 0
            while True:
                result = trace.poll()
                now = time.monotonic()
                check(now < deadline, "Run timed out")
                for _, _, elapsed in result["points"]:
                    if previous is not None:
                        intervals.append((elapsed - previous) * 1000)
                    previous = elapsed
                check(("checkpoint" in result) == enabled, "Wrong recovery mode")
                if enabled:
                    progress = result["checkpoint"]
                    check(not progress["error"], progress["error"])
                    if requested is None:
                        synced = max(synced, progress["saved"])
                if requested is None and trace.last >= seconds:
                    check(result["state"] == "running" and result["output"] is True, "Not active")
                    requested = time.monotonic()
                    trace.send("stop")
                if requested is not None and result["output"] is False and off is None:
                    off = now
                if (
                    result["state"] not in ACTIVE
                    and trace.count == result["count"]
                    and not result["backupPending"]
                ):
                    break
                time.sleep(0.002 if requested is not None else 0.025)
            check(result["state"] == "stopped" and requested is not None, "Stop failed")
            check(off is not None and off >= requested, "Simulator output not off")
            check(not enabled or synced > 0, "No live checkpoint reached disk")
            check(result["backupSaved"] and not result["backupError"], "Stop backup missing")
            # Stop always saves a partial CSV, including when periodic backup was off.
            (backup,) = session.folder.glob("*.csv")
            with backup.open(encoding="utf-8", newline="") as stream:
                trace.verify_csv(stream, "stopped", [])
            trace.verify_export("stopped", [])
            check(len(intervals) == trace.count - 1 and len(intervals) > 0, "Incomplete trace")
            intervals.sort()
            session.dispatch(dict(op="shutdown"))
            return dict(
                auto_backup=enabled,
                rows=trace.count,
                live_synced_rows=synced,
                mean_hz=round(len(intervals) * 1000 / sum(intervals), 4),
                median_ms=round(median(intervals), 4),
                p99_ms=round(intervals[math.ceil(0.99 * len(intervals)) - 1], 4),
                max_ms=round(intervals[-1], 4),
                stop_to_observed_off_ms=round((off - requested) * 1000, 3),
                stop_to_terminal_ms=round((now - requested) * 1000, 3),
                backup_and_export_checked=True,
            )
        finally:
            session.shutdown()


def summarize(runs: list[dict]) -> dict:
    changes = []
    for i in range(0, len(runs), 2):
        pair = {r["auto_backup"]: r["mean_hz"] for r in runs[i : i + 2]}
        changes.append(round(100 * (pair[True] / pair[False] - 1), 3))
    return dict(
        paired_hz_change_pct=changes,
        median_paired_hz_change_pct=round(median(changes), 3),
        median_hz_by_mode={
            mode: median(r["mean_hz"] for r in runs if r["auto_backup"] == flag)
            for mode, flag in [("off", False), ("on", True)]
        },
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=int, default=30, help="per trial, minimum 3")
    parser.add_argument("--pairs", type=int, default=4, help="minimum 2, order reverses each pair")
    args = parser.parse_args()
    if args.seconds < 3 or args.pairs < 2:
        parser.error("Use at least 3 seconds and 2 pairs.")
    runs = []
    for i in range(args.pairs):
        for enabled in (bool(i % 2), not bool(i % 2)):
            runs.append(measure(args.seconds, enabled))
            print(json.dumps(runs[-1]), file=sys.stderr, flush=True)
    report = dict(
        version=VERSION,
        scope="Time Fast timing simulator only, Stop observed by polling",
        platform=sys.platform,
        python=platform.python_version(),
        seconds_per_trial=args.seconds,
        runs=runs,
        **summarize(runs),
    )
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
