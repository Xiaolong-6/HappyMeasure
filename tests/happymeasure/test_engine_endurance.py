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


def test_replay_roundtrip_is_streamed_and_cannot_reach_hardware(tmp_path, monkeypatch, capsys):
    import json
    from happymeasure.engine import endurance, storage

    def unexpected(*args, **kwargs):
        pytest.fail("Unexpected instrument access or full-text export")

    monkeypatch.setattr(Session, "_connect", unexpected)
    monkeypatch.setattr(storage, "export_csv", unexpected)
    progress = tmp_path / "events.jsonl"
    seconds = CHUNK // endurance.HZ + 1
    endurance.main(["replay", str(seconds), "--progress", str(progress)])
    result = json.loads(capsys.readouterr().out)
    assert result["verified_rows"] == result["recovered_rows"] == seconds * 120
    assert result["backup_and_export_checked"]
    assert result["case"] == "replay" and "active_s" not in result
    events = [json.loads(line) for line in progress.read_text().splitlines()]
    assert [event["stage"] for event in events] == [
        "started",
        "writing_backup",
        "restoring",
        "verifying_rows",
        "verifying_export",
        "passed",
    ]
    assert events[-1]["rows"] == result["verified_rows"]
    with pytest.raises(FileExistsError):
        endurance.main(["replay", "1", "--progress", str(progress)])


def test_recovery_rejects_one_changed_sample_and_records_failure(tmp_path, monkeypatch):
    import json
    from happymeasure.engine import endurance

    original = Session.dispatch

    def tamper(self, request):
        result = original(self, request)
        if request["op"] == "poll":
            x, y, t = result["points"][0]
            result["points"][0] = (x, y + 1e-8, t)
        return result

    monkeypatch.setattr(Session, "dispatch", tamper)
    progress = tmp_path / "events.jsonl"
    with pytest.raises(RuntimeError, match="Unexpected sample 0"):
        endurance.main(["replay", "1", "--progress", str(progress)])
    assert json.loads(progress.read_text().splitlines()[-1])["stage"] == "failed"


def test_simulated_soak_restores_backup_in_another_session(monkeypatch, capsys):
    import json
    from happymeasure.engine import endurance

    original = Session.dispatch
    sessions = {}

    def record(self, request):
        if request["op"] == "start":
            assert request["config"]["debug"] is True
        if request["op"] in {"start", "restore"}:
            sessions[request["op"]] = self
        return original(self, request)

    monkeypatch.setattr(Session, "dispatch", record)
    endurance.main(["soak", "2"])
    result = json.loads(capsys.readouterr().out)
    assert result["active_s"] >= 2
    assert result["state"] == "completed" and len(result["pause_events"]) == 1
    assert result["verified_rows"] == result["recovered_rows"] > 0
    assert result["backup_and_export_checked"]
    assert sessions["start"] is not sessions["restore"]


def test_endurance_waits_for_terminal_backup_before_verifying_rows(tmp_path, monkeypatch):
    from happymeasure.engine import endurance

    original = Session.dispatch
    pending = 0

    def slow_report(self, request):
        nonlocal pending
        reply = original(self, request)
        if request["op"] == "poll" and reply.get("backupSaved") and not pending:
            pending += 1
            reply.update(backupPending=True, backupSaved=False)
        return reply

    monkeypatch.setattr(Session, "dispatch", slow_report)
    result = endurance.exercise(tmp_path, "cycles", 2, endurance.quiet)
    assert pending == 1
    assert result["backups_checked"] == result["exports_checked"] == 2
