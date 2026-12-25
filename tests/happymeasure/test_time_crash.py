"""Simulate abrupt engine loss on a private Time run, never on a physical device."""

from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import time

from happymeasure.engine import Session, storage
from happymeasure.engine.endurance import FAST


def interrupt_simulator(root: Path) -> list[list[float]]:
    """Also used to stage an actual interrupted recording for desktop visual checks."""
    assert not (root / "backups").exists()
    src = str(Path(__file__).resolve().parents[2] / "src")
    config = dict(FAST, debug=True, continuous_time=True, duration_s=1, device_name="Photo 01")
    env = dict(os.environ, HAPPYMEASURE_DATA_DIR=str(root), PYTHONPATH=src)
    with subprocess.Popen(
        [sys.executable, "-u", "-m", "happymeasure.engine"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        env=env,
    ) as engine:

        def request(op, **kwargs):
            assert engine.stdin and engine.stdout
            engine.stdin.write(json.dumps(dict(id=op, op=op, **kwargs)).encode() + b"\n")
            engine.stdin.flush()
            reply = json.loads(engine.stdout.readline())
            assert reply["ok"], reply
            return reply["data"]

        try:
            assert request("connect", config=config)["debug"]
            rid = request("start", config=config, autoBackup=True)["runId"]
            deadline = time.monotonic() + 15
            points: list[list[float]] = []
            first = 0
            while time.monotonic() < deadline:
                poll = request("poll", runId=rid, offset=len(points))
                points.extend(poll["points"])
                assert poll["state"] == "running"
                cp = poll["checkpoint"]
                assert not cp["error"]
                saved = cp["saved"]
                if saved and not first:
                    first = saved
                    assert not storage.list_backups(root / "backups")
                if saved > first and len(points) > saved:
                    return points[:saved]
                time.sleep(0.04)
            raise AssertionError("Expected two synced batches and an unsaved tail")
        finally:
            # No Stop, shutdown or EOF handling. The only possible source is the journal.
            engine.kill()
            engine.wait(timeout=10)


def test_killed_time_engine_restores_only_verified_data(tmp_path):
    saved = interrupt_simulator(tmp_path)
    session = Session(tmp_path / "backups")
    try:
        name = session.dispatch({"op": "hello"})["interrupted"]
        assert session.dispatch({"op": "backups"})["names"] == [name]
        (summary,) = session.dispatch(dict(op="backup_summaries", names=[name]))["items"]
        assert summary["interrupted"] and summary["device"] == "Photo 01"
        (run,) = session.dispatch(dict(op="restore", name=name))["runs"]
        assert run["state"] == "error" and "Interrupted" in run["error"]
        assert session.meter is None
        trace = session.runs[run["runId"]]
        assert trace.worker is None
        assert run["count"] >= len(saved)
        assert [list(p) for p in trace.poll(0)["points"]][: len(saved)] == saved
        exported = session.dispatch(dict(op="export", runIds=[trace.id]))["csv"]
        (copy,) = storage.import_csv(exported)
        assert len(copy.points) == run["count"] and copy.state == "error"
        assert (session.folder / name).is_file()
    finally:
        session.shutdown()
