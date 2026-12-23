"""Small checks that the opt-in endurance probe detects bad results."""

import io
import runpy
from pathlib import Path

import pytest

from happymeasure.engine import Session
from happymeasure.engine.run import CHUNK

PROBE = runpy.run_path(
    str(Path(__file__).resolve().parents[2] / "tools" / "validation" / "engine_endurance.py")
)


def test_partial_last_page_is_checked_twice(tmp_path):
    result = PROBE["scale"](Session(tmp_path), CHUNK + 1)
    assert result["verified_rows"] == CHUNK + 1
    assert result["pages_read_twice"] == 2


def test_replayed_page_change_is_detected(tmp_path, monkeypatch):
    session = Session(tmp_path)
    dispatch = session.dispatch
    polls = 0

    def change_second_poll(request):
        nonlocal polls
        reply = dispatch(request)
        if request["op"] == "poll":
            polls += 1
            if polls == 2:
                reply["points"].reverse()
        return reply

    monkeypatch.setattr(session, "dispatch", change_second_poll)
    with pytest.raises(RuntimeError, match="Replayed page changed"):
        PROBE["scale"](session, 10)


def test_csv_reordering_preserves_count_but_fails_fidelity_check(tmp_path):
    session = Session(tmp_path)
    PROBE["scale"](session, 10)
    (run_id,) = session.runs
    trace = PROBE["Trace"](session, run_id)
    state = trace.poll()["state"]
    text = trace.send("export", runIds=[run_id])["csv"]
    rows = text.splitlines()
    rows[-2:] = reversed(rows[-2:])
    with pytest.raises(RuntimeError, match="CSV differs"):
        trace.verify_csv(io.StringIO("\n".join(rows)), state)


def test_cycles_keep_completed_and_stopped_traces(tmp_path):
    session = Session(tmp_path)
    try:
        session.dispatch(dict(op="connect", config=PROBE["BASE"]))
        result = PROBE["cycles"](session, 4)
        assert result["completed"] == result["stopped"] == 2
        assert result["backups_checked"] == result["exports_checked"] == 4
    finally:
        session.shutdown()
