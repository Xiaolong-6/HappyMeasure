"""Recovery contracts across the desktop pipe. Only the simulator owns output."""

from __future__ import annotations

from dataclasses import replace
from io import BytesIO
import json
import time

import pytest

from happymeasure.engine import Session, serve, storage
from keith_ivt.instrument.simulator import SimulatorFaultProfile, TIMING_MODEL

CONFIG = dict(
    debug=True,
    mode="VOLT",
    start=0,
    stop=0.02,
    step=0.01,
    compliance=0.001,
    auto_measure_range=False,
    measure_range=0.001,
    nplc=0.1,
)


def send(session, op, **args):
    return session.dispatch({"op": op, **args})


def exchange(session, *requests):
    """Feed all requests to one invocation, including any after a rejected close."""
    frames = [json.dumps({"id": str(i), **msg}).encode() + b"\n" for i, msg in enumerate(requests)]
    sink = BytesIO()
    serve(session, BytesIO(b"".join(frames)), sink)
    replies = list(map(json.loads, sink.getvalue().splitlines()))
    assert [r["id"] for r in replies] == [str(i) for i in range(len(replies))]
    return replies


@pytest.fixture
def session(tmp_path):
    instance = Session(tmp_path / "backups")
    try:
        yield instance
    finally:
        instance.shutdown()


def measure(session, name):
    rid = send(session, "start", config=dict(CONFIG, device_name=name))["runId"]
    session.runs[rid].worker.join(timeout=5)
    assert not session.runs[rid].worker.is_alive()
    return rid


def test_rejected_close_keeps_pipe_and_two_failures_recover_independently(session):
    session.folder.touch()  # A regular file prevents creating the backup directory.
    send(session, "connect", config=CONFIG)
    a, b = measure(session, "A"), measure(session, "B")
    for rid in (a, b):
        poll = send(session, "poll", runId=rid)
        assert poll["state"] == "completed" and poll["count"] == 3
        assert poll["backupError"] and not poll["backupSaved"]
    with pytest.raises(OSError):
        send(session, "backup", runId=b)
    session.folder.unlink()  # Allow a successful manual retry for B.
    close, state, export, pending, ack, retry, remaining, save, final, done = exchange(
        session,
        {"op": "shutdown"},
        {"op": "recovery_state"},
        {"op": "export", "runIds": [a]},
        {"op": "recovery_state"},
        {"op": "export_saved", "runIds": [a]},
        {"op": "shutdown"},
        {"op": "recovery_state"},
        {"op": "backup", "runId": b},
        {"op": "recovery_state"},
        {"op": "shutdown"},
        {"op": "recovery_state"},  # Successful shutdown must actually end the pipe.
    )
    for rejected in (close, retry):
        assert not rejected["ok"] and "Backup failed" in rejected["error"]
    both = state["data"]["pending"]
    assert [(r["runId"], r["name"]) for r in both] == [(a, "A"), (b, "B")]
    assert pending["data"]["pending"] == both  # Creating a CSV isn't a saved file.
    assert ack["ok"] and remaining["data"]["pending"] == [both[1]]
    assert save["data"]["saved"] and final["data"]["pending"] == [] and done["ok"]
    (first,) = storage.import_csv(export["data"]["csv"])
    (name,) = storage.list_backups(session.folder)
    (second,) = storage.restore(session.folder, name)
    for result, rid in ((first, a), (second, b)):
        assert storage.trace_identity(result) == storage.trace_identity(session.runs[rid].result)


def test_failed_output_off_stays_latched_until_operator_confirms(session):
    session.folder.touch()
    send(session, "connect", config=CONFIG)
    rid = measure(session, "sample")
    meter = session.meter
    meter.fault_profile = SimulatorFaultProfile(output_off_error="off failed")
    with pytest.raises(RuntimeError, match="Output OFF unconfirmed"):
        send(session, "shutdown")
    assert meter.events[-2:] == ["output_off", "close"] and session.meter is None
    alert = send(session, "recovery_state")["outputAlert"]
    assert "off failed" in alert
    for value in (None, False, 1, "true"):
        with pytest.raises(ValueError):
            send(session, "verified_by_operator", confirmed=value)
    for op in ("shutdown", "connect", "start", "diagnostic"):
        with pytest.raises(RuntimeError, match="Output OFF unconfirmed"):
            send(session, op, config=CONFIG)
    assert send(session, "recovery_state")["outputAlert"] == alert
    send(session, "verified_by_operator", confirmed=True)
    recovery = send(session, "recovery_state")
    assert not recovery["outputAlert"] and recovery["pending"][0]["runId"] == rid
    with pytest.raises(RuntimeError, match="Backup failed"):
        send(session, "shutdown")
    session.folder.unlink()
    send(session, "backup", runId=rid)
    assert send(session, "connect", config=CONFIG)["debug"]
    assert send(session, "shutdown") == {}


def test_eof_during_acquisition_stops_output_even_if_recovery_write_fails(session):
    session.folder.touch()
    cfg = dict(
        CONFIG,
        sweep_kind="TIME",
        continuous_time=True,
        duration_s=1,
        constant_value=0.01,
        fast_acquisition=True,
        debug_model=TIMING_MODEL,
    )
    send(session, "connect", config=cfg)
    meter = session.meter
    rid = send(session, "start", config=cfg, autoBackup=False)["runId"]
    deadline = time.monotonic() + 5
    while not send(session, "poll", runId=rid)["count"] and time.monotonic() < deadline:
        time.sleep(0.005)
    assert send(session, "poll", runId=rid)["count"]
    assert exchange(session) == []  # EOF without shutdown.
    final = send(session, "poll", runId=rid)
    assert final["state"] == "stopped" and final["output"] is False
    assert meter.events[-2:] == ["output_off", "close"] and session.meter is None
    assert final["backupError"] and not final["backupSaved"]
    assert not session.runs[rid].worker.is_alive()


def test_import_and_restore_review_are_single_use_and_preserve_partial_traces(session):
    send(session, "connect", config=CONFIG)
    session.meter.fault_profile = SimulatorFaultProfile(read_error_at=3)
    rid = measure(session, "sample")
    result = session.runs[rid].result
    assert result.state == "error" and len(result.points) == 2
    (name,) = storage.list_backups(session.folder)
    review = send(session, "restore", name=name, review=True)
    assert review == {"runs": [], "duplicates": 1}
    assert send(session, "resolve_import", action="cancel")["runs"] == []
    assert send(session, "resolve_import", action="keep")["runs"] == []
    assert list(session.runs) == [rid]

    other = replace(result, config=replace(result.config, device_name="B"))
    mixed = storage.export_csv([result, other])
    assert send(session, "import", csv=mixed, review=True) == review
    assert list(session.runs) == [rid]
    (added,) = send(session, "resolve_import", action="skip")["runs"]
    assert added["name"] == "B" and added["runId"] != rid
    assert send(session, "restore", name=name, review=True) == review
    (kept,) = send(session, "resolve_import", action="keep")["runs"]
    assert kept["runId"] not in (rid, added["runId"]) and kept["name"] != "sample"
    for row in (added, kept):
        assert row["state"] == "error" and row["error"] == result.error
        assert row["total"] == 3 and row["count"] == 2
        assert row["started"] == result.start_time
    assert send(session, "resolve_import", action="keep")["runs"] == []
    assert len(session.runs) == 3


def test_new_import_attempt_invalidates_earlier_review_even_on_parse_error(session):
    data = "Voltage_V,Current_A\n0,0\n"
    send(session, "import", csv=data)
    assert send(session, "import", csv=data, review=True)["duplicates"] == 1
    with pytest.raises(ValueError):
        send(session, "import", csv="malformed", review=True)
    assert send(session, "resolve_import", action="keep")["runs"] == []
    assert len(session.runs) == 1


def test_export_confirmation_matches_one_complete_successful_export(session):
    session.folder.touch()
    send(session, "connect", config=CONFIG)
    a, b = measure(session, "A"), measure(session, "B")
    both = send(session, "recovery_state")["pending"]
    assert len(both) == 2

    def reject(ids):
        with pytest.raises(ValueError, match="confirmation"):
            send(session, "export_saved", runIds=ids)
        assert send(session, "recovery_state")["pending"] == both

    reject([a])
    send(session, "export", runIds=[a])
    with pytest.raises(ValueError):
        send(session, "export", runIds=["missing"])
    reject([a])
    send(session, "export", runIds=[a, b])
    for ids in ([a], [a, "missing"], [a, a], a, None):
        reject(ids)
    send(session, "export_saved", runIds=[a, b])
    assert not send(session, "recovery_state")["pending"]
    with pytest.raises(ValueError, match="confirmation"):
        send(session, "export_saved", runIds=[a, b])


@pytest.mark.parametrize("recovery", ["backup", "export"])
def test_removing_unsaved_trace_requires_successful_recovery(session, recovery):
    session.folder.touch()
    send(session, "connect", config=CONFIG)
    rid = measure(session, "A")
    if recovery == "export":
        send(session, "export", runIds=[rid])
    with pytest.raises(ValueError, match="Retry backup or save the CSV"):
        send(session, "remove", runId=rid)
    assert send(session, "recovery_state")["pending"][0]["runId"] == rid
    trace_id = session.runs[rid].trace_id
    assert session.store.get(trace_id) is not None
    if recovery == "export":
        send(session, "export_saved", runIds=[rid])
    else:
        session.folder.unlink()
        send(session, "backup", runId=rid)
    send(session, "remove", runId=rid)
    assert session.store.get(trace_id) is None and rid not in session.runs
    assert not send(session, "recovery_state")["pending"]


def test_export_survives_unavailable_backup_and_system_temp(session, monkeypatch, tmp_path):
    import errno

    def unavailable(*args, **kwargs):
        raise OSError(errno.ENOSPC, "simulated storage full")

    monkeypatch.setattr(storage, "backup", unavailable)
    monkeypatch.setattr(storage, "TemporaryDirectory", unavailable)
    send(session, "connect", config=CONFIG)
    ids = [measure(session, "A"), measure(session, "B")]
    for export_ids in (ids[:1], ids):
        text = send(session, "export", runIds=export_ids)["csv"]
        assert len(send(session, "recovery_state")["pending"]) == 2
        with pytest.raises(RuntimeError, match="Backup failed"):
            send(session, "shutdown")
        alternate = tmp_path / "alternate.csv"
        alternate.write_bytes(text.encode("utf-8"))
        results = storage.read_csv(alternate)
        assert len(results) == len(export_ids)
        for rid, result in zip(export_ids, results):
            assert storage.trace_identity(result) == storage.trace_identity(
                session.runs[rid].result
            )
    send(session, "export_saved", runIds=ids)
    assert not send(session, "recovery_state")["pending"]
    send(session, "shutdown")


def test_launch_token_orders_cancellation_and_does_not_stop_a_new_run(session):
    send(session, "connect", config=CONFIG)
    token = "early-cancel-test"
    for bad in (None, {}, "", "x"):
        with pytest.raises(ValueError, match="Invalid launch ID"):
            send(session, "abort_start", launchId=bad)
    assert send(session, "abort_start", launchId=token) == {"runId": None}
    with pytest.raises(ValueError, match="cancelled"):
        send(session, "start", config=CONFIG, launchId=token)
    assert not session.runs
    launch = "stop-during-start"
    cfg = dict(CONFIG, sweep_kind="TIME", continuous_time=True, duration_s=1, interval_s=0.1)
    first = send(session, "start", config=cfg, launchId=launch)
    assert send(session, "abort_start", launchId=launch) == first
    session.latest.worker.join(5)
    assert session.latest.state == "stopped"
    with pytest.raises(ValueError, match="already handled"):
        send(session, "start", config=CONFIG, launchId=launch)
    second = send(session, "start", config=cfg, launchId="second-start-test")
    assert send(session, "abort_start", launchId=launch) == first
    assert session.latest.id == second["runId"] and session.latest.state == "running"
    send(session, "stop", runId=second["runId"])
    session.latest.worker.join(5)
    assert session.latest.state == "stopped"


def test_manual_save_must_finish_or_be_explicitly_waived_per_trace(session):
    send(session, "connect", config=CONFIG)
    ids = []
    for name in ["A", "B", "C"]:
        rid = send(session, "start", config=dict(CONFIG, device_name=name), autoBackup=False)[
            "runId"
        ]
        session.latest.worker.join(5)
        ids.append(rid)
    with pytest.raises(RuntimeError, match="Unsaved measurements"):
        send(session, "shutdown")
    a, b, c = ids
    assert [r["runId"] for r in send(session, "recovery_state")["pending"]] == ids
    send(session, "export", runIds=[a])
    with pytest.raises(RuntimeError, match="Unsaved measurements"):
        send(session, "shutdown")
    send(session, "export_saved", runIds=[a])
    for rid, confirmed in [(a, True), (c, 1)]:
        with pytest.raises(ValueError, match="Confirm"):
            send(session, "discard_unsaved", runId=rid, confirmed=confirmed)
    send(session, "backup", runId=b)
    assert send(session, "recovery_state")["pending"] == [{"runId": c, "name": "C", "error": ""}]
    send(session, "discard_unsaved", runId=c, confirmed=True)
    assert not session.runs[c].backup_saved
    assert send(session, "shutdown") == {}


def test_removing_latest_releases_buffer_and_preserves_reconnect(session):
    import gc
    import weakref

    send(session, "connect", config=CONFIG)
    token = "delete-last-trace"
    rid = send(session, "start", config=CONFIG, launchId=token)["runId"]
    session.latest.worker.join(5)
    old = weakref.ref(session.latest)
    session.latest.state = "error"
    session.latest.result = replace(
        session.latest.result, config=replace(session.latest.result.config, debug=False)
    )
    cfg = session.latest.result.config
    send(session, "remove", runId=rid)
    gc.collect()
    assert session.latest is None and old() is None
    assert send(session, "abort_start", launchId=token) == {"runId": None}
    session.target = ("serial", cfg.port, str(cfg.baud_rate))
    with pytest.raises(ValueError, match="reconnect"):
        session._start(cfg, {"confirmHardware": True})
    send(session, "connect", config=CONFIG)
    assert not session._reconnect_required


def test_new_engine_cannot_resolve_old_handle_or_export_a_column_twice(session, monkeypatch):
    from itertools import count
    from keith_ivt.data import dataset_store

    def first(s):
        monkeypatch.setattr(dataset_store, "_id_counter", count(1))
        send(s, "connect", config=CONFIG)
        return measure(s, "curve")

    a = first(session)
    initial = send(session, "hello")["engineId"]
    assert send(session, "recovery_state")["engineId"] == initial
    send(session, "shutdown")
    replacement = Session(session.folder)
    try:
        b = first(replacement)
        assert a != b and send(replacement, "hello")["engineId"] != initial
        for op in ("export", "export_stream"):
            for ids, reason in (([a], "Unknown"), ([a, b], "Unknown"), ([b, b], "Repeated")):
                with pytest.raises(ValueError, match=reason):
                    send(replacement, op, runIds=ids)
        with pytest.raises(ValueError, match="Unknown"):
            send(replacement, "remove", runId=a)
        assert send(replacement, "export", runIds=[b])["csv"]
    finally:
        replacement.shutdown()


@pytest.mark.parametrize("eventual_failure", [True, False])
def test_slow_disk_allows_other_save_but_blocks_unresolved_close(
    session, monkeypatch, eventual_failure
):
    from threading import Event
    from happymeasure.engine import run

    entered, release, done = Event(), Event(), Event()

    def stall(*_):
        entered.set()
        try:
            assert release.wait(5)
            if eventual_failure:
                raise OSError("Unreachable drive")
        finally:
            done.set()

    monkeypatch.setattr(storage, "backup", stall)
    monkeypatch.setattr(run, "BACKUP_WAIT_S", 0.02)
    send(session, "connect", config=CONFIG)
    try:
        rid = send(session, "start", config=CONFIG)["runId"]
        assert entered.wait(2)
        session.latest.worker.join(1)
        result = send(session, "poll", runId=rid)
        assert result["state"] == "completed" and result["output"] is False
        assert result["backupPending"] and not result["backupSaved"]
        assert send(session, "recovery_state")["pending"][0]["writing"]
        for op in ("remove", "discard_unsaved", "backup"):
            with pytest.raises(ValueError):
                send(session, op, runId=rid, confirmed=True)
        for op in ("shutdown", "update_ready"):
            with pytest.raises(RuntimeError):
                send(session, op)
        exported = send(session, "export", runIds=[rid])
        assert len(storage.import_csv(exported["csv"])[0].points) == result["count"] == 3
        with pytest.raises(RuntimeError):
            send(session, "shutdown")
        send(session, "export_saved", runIds=[rid])
        assert not send(session, "recovery_state")["pending"]
        assert send(session, "shutdown") == {}
    finally:
        release.set()
    assert done.wait(1)
    for _ in range(100):
        if not session.latest.backup_pending:
            break
        time.sleep(0.01)
    assert not session.latest.backup_pending and not session.latest.backup_error
    assert session.latest.backup_saved != eventual_failure
    assert send(session, "remove", runId=rid) == {}


@pytest.mark.parametrize("repeat", [False, True])
def test_manual_save_never_acknowledges_a_previous_write(session, monkeypatch, repeat):
    from threading import Event
    from happymeasure.engine import run

    rid = send(session, "import", csv="Voltage_V,Current_A\n0,0\n")["runs"][0]["runId"]
    if repeat:
        assert send(session, "backup", runId=rid)["saved"]
    release = Event()
    monkeypatch.setattr(run, "BACKUP_WAIT_S", 0.02)
    monkeypatch.setattr(storage, "backup", lambda *_: release.wait(5))
    try:
        assert not send(session, "backup", runId=rid)["saved"]
        assert send(session, "recovery_state")["pending"][0]["writing"]
        with pytest.raises(RuntimeError, match="Backup in progress"):
            send(session, "shutdown")
    finally:
        release.set()
    session.runs[rid].wait_for_unattended_save()
    assert not send(session, "recovery_state")["pending"]


def test_pipe_loss_preserves_slow_final_save_after_meter_disconnect(session, monkeypatch):
    from threading import Event, Thread
    from happymeasure.engine import run

    release, disconnected = Event(), Event()
    save = storage.backup

    def slow(*args):
        assert release.wait(5)
        save(*args)

    monkeypatch.setattr(run, "BACKUP_WAIT_S", 0.02)
    monkeypatch.setattr(storage, "backup", slow)
    send(session, "connect", config=CONFIG)
    monkeypatch.setattr(session.meter, "close", disconnected.set)
    measure(session, "keep")
    pipe = Thread(target=serve, args=(session, BytesIO(), BytesIO()))
    pipe.start()
    try:
        assert disconnected.wait(1)
        assert pipe.is_alive()
    finally:
        release.set()
        pipe.join(3)
    assert not pipe.is_alive()
    assert len(storage.list_backups(session.folder)) == 1
