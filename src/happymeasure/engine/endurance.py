"""Opt-in desktop engine stress checks. Uses only synthetic data and a private simulator."""

from __future__ import annotations

import argparse
from collections.abc import Callable, Sequence
from contextlib import nullcontext
import csv
import hashlib
import io
import json
import math
import platform
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, TextIO

from happymeasure.engine import Session, storage
from happymeasure.engine.config import decode_config
from keith_ivt.data.exporters import save_csv
from keith_ivt.models import SweepPoint, SweepResult
from happymeasure.engine.run import ACTIVE, CHUNK
from keith_ivt.instrument.simulator import TIMING_MODEL
from keith_ivt.version import VERSION

BASE = dict(
    debug=True,
    debug_model=TIMING_MODEL,
    mode="VOLT",
    start=0.01,
    stop=0.03,
    step=0.01,
    compliance=0.001,
    nplc=0.1,
    auto_measure_range=False,
    measure_range=0.001,
)
FAST = dict(BASE, sweep_kind="TIME", constant_value=0.1, fast_acquisition=True)


HZ = 120
Report = Callable[[str, int], None]
Sample = Callable[[int], tuple[float, float, float]]


def quiet(stage: str, rows: int) -> None:
    pass


def check(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def peak_mib() -> float | None:
    if sys.platform.startswith("linux") or sys.platform == "darwin":
        import resource

        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return round(peak / (1024 if sys.platform.startswith("linux") else 1024**2), 2)
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("faults", wintypes.DWORD),
                ("peak", ctypes.c_size_t),
                ("other", ctypes.c_size_t * 7),
            ]

        counters = Counters()
        current = ctypes.windll.kernel32.GetCurrentProcess
        current.restype = wintypes.HANDLE
        if ctypes.windll.psapi.GetProcessMemoryInfo(
            wintypes.HANDLE(current()), ctypes.byref(counters), ctypes.sizeof(counters)
        ):
            return round(counters.peak / 1024**2, 2)
    return None


def synthetic(i: int) -> tuple[float, float, float]:
    return (i % 401 - 200) / 1000, (i % 401 - 200) / 10_000_000, i / 1000


class Trace:
    """Consume only bounded snapshots, retaining a digest instead of a second full trace."""

    def __init__(self, session: Session, run_id: str):
        self.session = session
        self.id = run_id
        self.count = 0
        self.digest = hashlib.sha256()
        self.last = -1.0
        self.max_gap_s = 0.0
        self.resume_at: int | None = None
        self.long_gaps = {25: 0, 50: 0, 100: 0}

    def send(self, op: str, **kwargs: Any) -> dict[str, Any]:
        return self.session.dispatch(dict(op=op, runId=self.id, **kwargs))

    def poll(self, *, expected: Sample | None = None) -> dict[str, Any]:
        reply = self.send("poll", offset=self.count)
        check(reply["runId"] == self.id and reply["offset"] == self.count, "Unexpected cursor")
        points = reply["points"]
        check(len(points) == min(CHUNK, reply["count"] - self.count), "Invalid page length")
        if expected:
            check(reply == self.send("poll", offset=self.count), "Replayed page changed")
        for x, y, t in points:
            if expected:
                check((x, y, t) == expected(self.count), f"Unexpected sample {self.count}")
            check(
                all(map(math.isfinite, (x, y, t))) and t > self.last and t >= 0,
                f"Invalid reading or time at {self.count}",
            )
            if self.count and self.count != self.resume_at:
                gap = t - self.last
                self.max_gap_s = max(self.max_gap_s, gap)
                for ms in self.long_gaps:
                    if gap * 1000 > ms:
                        self.long_gaps[ms] += 1
            self.digest.update(f"{t:.17g},{x:.12g},{y:.12g}\n".encode())
            self.last = t
            self.count += 1
        check(not reply["error"], reply["error"])
        return reply

    def verify_csv(self, stream: TextIO, state: str, pauses: list[dict] | None = None) -> None:
        reader = csv.reader(stream, strict=True)
        meta = {}
        for row in reader:
            if row and row[0] == "# metadata":
                meta = json.loads(row[1])
            if row and row[0] == "Elapsed_s":
                check(row == ["Elapsed_s", "Voltage_V", "Current_A"], "Unexpected data header")
                break
        check(meta.get("state") == state and meta.get("point_count") == self.count, "CSV metadata")
        if pauses is not None:
            check(meta["pause_events"] == pauses, "Pause history changed")
        digest = hashlib.sha256()
        n = 0
        for n, row in enumerate(reader, 1):
            check(len(row) == 3, "Wrong CSV width")
            digest.update((",".join(row) + "\n").encode())
        check(n == self.count and digest.digest() == self.digest.digest(), "CSV differs from polls")

    def verify_export(
        self, state: str, pauses: list[dict] | None = None, *, to_disk: bool = False
    ) -> None:
        # Keep the text API under test for cycles and scale. For overnight
        # checks stream the same CSV writer to disk without a full-string copy.
        if not to_disk:
            with io.StringIO(self.send("export", runIds=[self.id])["csv"], newline="") as stream:
                self.verify_csv(stream, state, pauses)
            return
        path = self.session.folder / "export.tmp"
        save_csv(self.session.runs[self.id].result, path)
        with path.open(encoding="utf-8", newline="") as stream:
            self.verify_csv(stream, state, pauses)
        path.unlink()


def acquire(
    session: Session, config: dict, *, stop: bool = False, soak: int = 0, report: Report = quiet
) -> dict:
    run = Trace(session, session.dispatch(dict(op="start", config=config))["runId"])
    started = time.monotonic()
    deadline = started + soak + 30 + soak * 0.05
    report_at = started + 60
    stop_at = None
    while True:
        reply = run.poll()
        now = time.monotonic()
        if reply["state"] not in ACTIVE and reply["count"] == run.count:
            break
        check(now < deadline, "Run timed out")
        if stop and run.count and stop_at is None:
            stop_at = now
            run.send("stop")
        if soak and run.resume_at is None and run.count and run.last >= min(1.0, soak / 4):
            run.send("pause")
            while run.poll()["state"] != "paused":
                check(time.monotonic() - now < 5, "Pause was not acknowledged")
                time.sleep(0.01)
            run.resume_at = run.count
            time.sleep(0.25)
            check(
                run.poll()["state"] == "paused" and run.resume_at == run.count, "Read during pause"
            )
            run.send("resume")
        if now >= report_at:
            report("acquiring", run.count)
            report_at = now + 60
        time.sleep(0.05 if soak else 0.003)
    state = "stopped" if stop else "completed"
    check(reply["state"] == state and reply["output"] is False, "Unexpected final state")
    # Large Time files can outlive the worker's bounded wait. Verify the
    # actual file only once the final writer has synced and renamed it.
    if reply.get("backupPending"):
        report("writing_backup", run.count)
        while reply.get("backupPending"):
            check(time.monotonic() < deadline, "Automatic backup timed out")
            time.sleep(0.05)
            reply = run.poll()
    check(reply["backupSaved"] and not reply["backupError"], "Automatic backup missing")
    check(run.count > 0 and reply["count"] == run.count, "Wrong terminal count")
    if not stop and not soak:
        check(run.count == reply["total"] == 3, "Incomplete Step run")
    pauses = reply["pauseEvents"]
    if soak:
        check(
            run.resume_at is not None and run.count > run.resume_at and len(pauses) == 1,
            "No resume",
        )
        check(reply["activeElapsedS"] >= soak - 1e-6, "Short acquisition")
        report("verify_backup", run.count)
    (backup,) = session.folder.glob("*.csv")
    with backup.open("r", encoding="utf-8", newline="") as f:
        run.verify_csv(f, state, pauses)
    if not soak:
        run.verify_export(state, pauses)
        backup.unlink()
    return dict(
        state=state,
        verified_rows=run.count,
        active_s=reply["activeElapsedS"],
        max_gap_ms_excluding_pause=round(run.max_gap_s * 1000, 3),
        gaps_over_ms_excluding_pause=run.long_gaps,
        rows_sha256=run.digest.hexdigest(),
        pause_events=pauses,
        stop_to_terminal_ms=round((now - stop_at) * 1000, 2) if stop_at else None,
    )


def scale(session: Session, count: int) -> dict:
    with io.StringIO(newline="") as source:
        writer = csv.writer(source)
        writer.writerow(["Elapsed_s", "Voltage_V", "Current_A"])
        for i in range(count):
            x, y, t = synthetic(i)
            writer.writerow([t, x, y])
        started = time.monotonic()
        (record,) = session.dispatch(dict(op="import", csv=source.getvalue()))["runs"]
    imported = time.monotonic()
    check(record["count"] == count, "Import count mismatch")
    trace = Trace(session, record["runId"])
    pages = 0
    while trace.count < count:
        reply = trace.poll(expected=synthetic)
        check(reply["count"] == count, "Count changed during paging")
        pages += 1
    paged = time.monotonic()
    trace.verify_export(record["state"])
    return dict(
        verified_rows=count,
        pages_read_twice=pages,
        import_s=round(imported - started, 3),
        paging_and_checks_s=round(paged - imported, 3),
        export_and_check_s=round(time.monotonic() - paged, 3),
    )


def cycles(session: Session, count: int) -> dict:
    runs = [
        acquire(session, dict(FAST, continuous_time=True) if i % 2 else BASE, stop=bool(i % 2))
        for i in range(count)
    ]
    check(len(session.runs) == count, "Run identifiers reused")
    return dict(
        completed=sum(r["state"] == "completed" for r in runs),
        stopped=sum(r["state"] == "stopped" for r in runs),
        verified_rows=sum(r["verified_rows"] for r in runs),
        backups_checked=len(runs),
        exports_checked=len(runs),
        max_stop_to_terminal_ms=max(r["stop_to_terminal_ms"] or 0 for r in runs),
    )


def replay_sample(i: int) -> tuple[float, float, float]:
    # Decimal values fit the CSV precision. Elapsed time is unique for every row.
    return 0.1, (100_000 + i % 401 - 200) / 10_000_000_000, (i + 1) / HZ


def write_replay(folder: Path, seconds: int, report: Report) -> None:
    """Append a deterministic Time fixture, then release it before recovery."""
    points = storage.new_points()
    for i in range(seconds * HZ):
        points.append(SweepPoint(*replay_sample(i)))
        if (i + 1) % (3600 * HZ) == 0:
            report("generating", i + 1)
    report("writing_backup", len(points))
    config = decode_config(dict(FAST, duration_s=seconds))
    storage.backup(SweepResult(config, points, state="completed"), folder)


def recover(folder: Path, result: dict, report: Report) -> None:
    """Read the actual recovery file in a fresh session and compare ordered rows."""
    count = result["verified_rows"]
    report("restoring", count)
    (backup,) = folder.glob("*.csv")
    session = Session(folder)
    try:
        (record,) = session.dispatch(dict(op="restore", name=backup.name))["runs"]
        check(
            record["state"] == "completed" and record["count"] == count, "Wrong recovery metadata"
        )
        check(not record["configIssue"] and record["config"]["debug"], "Simulator settings lost")
        pauses = result["pause_events"]
        check(record["pauseEvents"] == pauses, "Restored pause history changed")
        run = Trace(session, record["runId"])
        expected = replay_sample if "replay_hz" in result else None
        report("verifying_rows", count)
        while run.count < count:
            reply = run.poll(expected=expected)
            check(reply["count"] == count, "Recovery count changed")
        if expected:
            with backup.open(encoding="utf-8", newline="") as stream:
                run.verify_csv(stream, "completed", pauses)
        else:
            check(run.digest.hexdigest() == result["rows_sha256"], "Restored samples changed")
        report("verifying_export", count)
        run.verify_export("completed", pauses, to_disk=True)
        session.dispatch(dict(op="shutdown"))
        result.update(
            backup_and_export_checked=True,
            recovered_rows=run.count,
            rows_sha256=run.digest.hexdigest(),
        )
    finally:
        session.shutdown()


def exercise(folder: Path, case: str, size: int, report: Report) -> dict:
    if case == "replay":
        write_replay(folder, size, report)
        return dict(verified_rows=size * HZ, replay_hz=HZ, pause_events=[])
    session = Session(folder)
    try:
        if case == "scale":
            result = scale(session, size)
        else:
            check(session.dispatch(dict(op="connect", config=BASE))["debug"], "Not simulator")
            if case == "cycles":
                result = cycles(session, size)
            else:
                result = acquire(session, dict(FAST, duration_s=size), soak=size, report=report)
        session.dispatch(dict(op="shutdown"))
        return result
    finally:
        session.shutdown()


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", choices=["cycles", "scale", "soak", "replay"])
    parser.add_argument("size", type=int, help="cycles, rows, active seconds or replay seconds")
    parser.add_argument("--progress", type=Path, help="Create a new JSONL progress log")
    args = parser.parse_args(argv)
    if args.size <= 0:
        parser.error("size must be positive")
    started = time.monotonic()
    info = dict(version=VERSION, case=args.case, size=args.size)

    def report(stage: str, rows: int) -> None:
        event = dict(
            **info,
            stage=stage,
            rows=rows,
            wall_seconds=round(time.monotonic() - started, 3),
            peak_process_mib=peak_mib(),
        )
        print(json.dumps(event), file=progress, flush=True)

    sink = args.progress.open("x", encoding="utf-8") if args.progress else nullcontext(sys.stderr)
    with sink as progress:
        report("started", 0)
        try:
            with TemporaryDirectory() as folder:
                result = exercise(Path(folder), args.case, args.size, report)
                if args.case in ("soak", "replay"):
                    recover(Path(folder), result, report)
        except (Exception, KeyboardInterrupt):
            report("failed", 0)
            raise
        report("passed", result["verified_rows"])
    print(
        json.dumps(
            dict(
                **info,
                platform=sys.platform,
                python=platform.python_version(),
                scope="in-process desktop engine, synthetic only",
                wall_seconds=round(time.monotonic() - started, 3),
                peak_process_mib=peak_mib(),
                **result,
            ),
            indent=2,
            allow_nan=False,
        )
    )


if __name__ == "__main__":
    main()
