"""Headless desktop contracts. No test opens a physical port."""

from __future__ import annotations

from contextlib import contextmanager
import csv
from io import BytesIO, StringIO
import json
import time

import pytest

from happymeasure.engine import serve
from happymeasure.engine import run as worker, storage
from happymeasure.engine import session as engine
from happymeasure.engine.config import preview
from happymeasure.engine.session import Session
from keith_ivt.data.dataset_store import DeviceTrace
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.instrument.simulator import SimulatorFaultProfile, TIMING_MODEL
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult

BASE = dict(
    debug=True,
    mode="VOLT",
    start=0,
    stop=0.1,
    step=0.01,
    compliance=0.001,
    nplc=0.1,
    auto_measure_range=False,
    measure_range=0.001,
)
FAST = dict(
    BASE,
    sweep_kind="TIME",
    constant_value=0.2,
    fast_acquisition=True,
    duration_s=0.25,
    debug_model=TIMING_MODEL,
)


def send(session, op, **fields):
    return session.dispatch({"op": op, **fields})


def wait_run(session, run_id):
    run = session.runs[run_id]
    run.worker.join(timeout=5)
    assert not run.worker.is_alive()
    return send(session, "poll", runId=run_id, offset=0)


def wait_points(session, run_id, count):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        reply = send(session, "poll", runId=run_id, offset=0)
        if reply["count"] >= count:
            return reply
        time.sleep(0.005)
    pytest.fail("No measurement progress")


@pytest.fixture
def session(tmp_path):
    instance = Session(tmp_path)
    try:
        yield instance
    finally:
        instance.shutdown()


def test_stalled_stdout_never_holds_up_runner_and_eof_stops_bias(session):
    messages = [
        {"op": "connect", "config": FAST},
        {"op": "start", "config": {**FAST, "continuous_time": True}},
    ]
    for i, message in enumerate(messages):
        message["id"] = str(i)
    source = BytesIO(b"".join(json.dumps(msg).encode() + b"\n" for msg in messages))

    class StalledReader(BytesIO):
        def write(self, data):
            reply = json.loads(data)
            assert reply["ok"]
            if reply["id"] == "1":
                # No polling, second write still blocked, worker must progress.
                deadline = time.monotonic() + 4
                while len(session.latest.result.points) < 10 and time.monotonic() < deadline:
                    time.sleep(0.01)
                assert len(session.latest.result.points) >= 10
            return super().write(data)

    serve(session, source, StalledReader())
    assert session.latest.state == "stopped"
    assert session.latest.output is False
    assert session.meter is None
    recovered = storage.restore(session.folder, storage.list_backups(session.folder)[0])[0]
    assert len(recovered.points) == len(session.latest.result.points)
    assert "stopped" in recovered.warnings[0]


def test_fast_timestamps_poll_csv_restore_and_restart(session):
    send(session, "connect", config=FAST)
    rid = send(session, "start", config={**FAST, "nplc": 1})["runId"]
    full = wait_run(session, rid)
    assert full["state"] == "completed" and full["output"] is False
    assert full["total"] is None and full["count"] > 0
    assert full["points"][-1][2] >= FAST["duration_s"]
    assert full["range"]["telemetry"] is False
    assert send(session, "poll", runId=rid, offset=0) == full
    assert send(session, "poll", runId=rid, offset=full["count"])["points"] == []
    text = send(session, "export", runIds=[rid])["csv"]
    rows = list(csv.reader(StringIO(text)))
    assert json.loads(rows[2][1])["effective_nplc"] == 0.1
    assert len(rows[5:]) == full["count"]
    previous = -1
    for (x, y, t), row in zip(full["points"], rows[5:], strict=True):
        assert t > previous
        assert row == [f"{t:.17g}", f"{x:.12g}", f"{y:.12g}"]
        previous = t
    saved = send(session, "backups")["names"][0]
    copy = send(session, "restore", name=saved)["runs"][0]
    assert copy["count"] == full["count"]
    assert copy["runId"] != rid
    rid2 = send(session, "start", config=FAST)["runId"]
    assert wait_run(session, rid2)["state"] == "completed"
    combined = send(session, "export", runIds=[rid, rid2])["csv"]
    restored = send(session, "import", csv=combined)["runs"]
    assert len(restored) == 2 and restored[0]["count"] == full["count"]


def test_paused_worker_times_out_without_more_polls(session, monkeypatch):
    send(session, "connect", config=FAST)
    rid = send(session, "start", config={**FAST, "continuous_time": True})["runId"]
    wait_points(session, rid, 2)
    send(session, "pause", runId=rid)
    monkeypatch.setattr(worker, "HEARTBEAT_S", 0.05)
    end = wait_run(session, rid)
    assert end["state"] == "error" and "heartbeat" in end["error"]
    assert end["output"] is False
    assert len(storage.list_backups(session.folder)) == 1


def test_controls_and_no_concurrent_meter_use(session):
    send(session, "connect", config=FAST)
    rid = send(session, "start", config={**FAST, "continuous_time": True})["runId"]
    initial = wait_points(session, rid, 3)
    assert initial["output"] is True
    send(session, "pause", runId=rid)
    assert send(session, "poll", runId=rid)["state"] == "paused"
    for op in ("connect", "disconnect", "start", "export"):
        with pytest.raises(ValueError, match="active"):
            send(session, op, config=FAST)
    with pytest.raises(ValueError, match="telemetry"):
        send(session, "range", runId=rid, action="lock")
    send(session, "resume", runId=rid)
    wait_points(session, rid, initial["count"] + 3)
    send(session, "stop", runId=rid)
    final = wait_run(session, rid)
    assert final["state"] == "stopped" and final["output"] is False
    assert final["count"] >= initial["count"] + 3 and final["backupSaved"]
    assert session.meter.events.index("output_on") < session.meter.events.index("output_off")
    new = send(session, "start", config=FAST)["runId"]
    assert wait_run(session, new)["state"] == "completed"


def test_repeated_offset_retrieves_complete_terminal_prefix_without_consuming():
    n = 2 * worker.CHUNK + 1
    points = [SweepPoint(i, -i, float(i)) for i in range(n)]
    result = SweepResult(SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 1, 1, 0.001), points)
    trace = worker.Run(DeviceTrace(result, "test"), None)
    all_points = []
    while len(all_points) < n:
        part = trace.poll(len(all_points))
        assert part["state"] == "completed" and part["count"] == n
        assert part == trace.poll(len(all_points))
        assert 0 < len(part["points"]) <= worker.CHUNK
        all_points.extend(part["points"])
    assert all_points == [(i, -i, float(i)) for i in range(n)]
    for offset in (-1, n + 1, 1.5, True):
        with pytest.raises(ValueError):
            trace.poll(offset)


def test_pause_markers_belong_to_right_endpoint_even_on_retry_and_page_boundaries(monkeypatch):
    monkeypatch.setattr(worker, "CHUNK", 2)
    points = [SweepPoint(i, -i, float(i)) for i in range(1, 6)]
    result = SweepResult(
        SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 1, 1, 0.001), points, state="running"
    )
    result.pause_events.extend(
        {"start_s": a, "end_s": b}
        for a, b in ((0.1, 0.5), (1.1, 1.5), (2, 2.2), (2.4, 3), (3.4, 3.4), (5, 6))
    )
    trace = worker.Run(DeviceTrace(result, "test"), None)
    assert trace.poll(0)["pausedGaps"] == [1]
    assert trace.poll(2)["pausedGaps"] == [2]
    assert trace.poll(1)["pausedGaps"] == [1, 2]
    assert "pauseEvents" not in trace.poll(2)
    assert trace.poll(3)["pausedGaps"] == trace.poll(5)["pausedGaps"] == []
    trace.state = "completed"
    assert trace.poll(2)["pausedGaps"] == [2]
    assert trace.poll(4)["pauseEvents"] == result.pause_events


def test_last_seven_time_readings_leave_all_10001_points_replayable_for_csv():
    n = 10_001
    points = storage.new_points()
    for i in range(n):
        points.append(SweepPoint(0.0, -i, float(i)))
    config = SweepConfig(
        SweepMode.VOLTAGE_SOURCE,
        0,
        1,
        1,
        0.001,
        sweep_kind=SweepKind.CONSTANT_TIME,
        continuous_time=True,
        debug=True,
    )
    result = SweepResult(config, points, state="completed")
    trace = worker.Run(DeviceTrace(result, "test"), None)
    # A display window may inspect just the latest readings. The complete
    # ordered history must still be readable for paging, retry and CSV.
    assert trace.poll(n - 7)["points"] == [(0.0, -i, float(i)) for i in range(n - 7, n)]
    all_points = [
        point for offset in range(0, n, worker.CHUNK) for point in trace.poll(offset)["points"]
    ]
    assert all_points == [(0.0, -i, float(i)) for i in range(n)]
    (restored,) = storage.import_csv(storage.export_csv([result]))
    assert restored.state == "completed"
    assert [(p.source_value, p.measured_value, p.elapsed_s) for p in restored.points] == all_points


def test_partial_result_survives_read_and_output_errors(session):
    send(session, "connect", config=BASE)
    fault = SimulatorFaultProfile(read_error_at=4, output_off_error="off failed")
    session.meter.fault_profile = fault
    rid = send(session, "start", config=BASE)["runId"]
    result = wait_run(session, rid)
    assert result["count"] == 3 and result["state"] == "error"
    assert result["output"] is None
    assert "read failure" in result["error"] and "off failed" in result["error"]
    assert "Output OFF unconfirmed" in result["error"]
    partial = storage.restore(session.folder, storage.list_backups(session.folder)[0])[0]
    assert len(partial.points) == 3 and "Partial measurement" in partial.warnings[0]
    session.meter.fault_profile = SimulatorFaultProfile()
    new = send(session, "start", config=BASE)["runId"]
    assert wait_run(session, new)["state"] == "completed"


def test_preview_validation_and_adaptive_execution(session):
    with pytest.raises(ValueError, match="Connect"):
        send(session, "start", config=BASE)
    send(session, "connect", config=BASE)
    for bad in (
        dict(compliance=0),
        dict(compliance=float("nan")),
        dict(stop=float("inf")),
        dict(start=float("inf")),
        dict(auto_source_range=False, source_range=0),
        dict(auto_measure_range=False, measure_range=0),
        dict(step=0),
        dict(nplc=11),
        dict(delay_s=-0.1),
        dict(range_settle_delay_ms=-1),
        dict(discard_after_range_change=-1),
        dict(sweep_kind="TIME", duration_s=0, interval_s=0.2),
        dict(sweep_kind="ADAPTIVE", adaptive_segments="invalid"),
        dict(debug="false"),
        dict(step=1e-14),
        dict(output_off_after_run=False),
        dict(debug_model=TIMING_MODEL),
        dict(sweep_kind="ADAPTIVE", adaptive_logic="values = exec('1')"),
        dict(sweep_kind="MANUAL_OUTPUT"),
    ):
        with pytest.raises(ValueError):
            send(session, "start", config={**BASE, **bad})
        assert not session.runs and session.latest is None
    assert "output_on" not in session.meter.events
    segments = "0, .1, .05\n.1, .2, .1"
    cfg = dict(BASE, sweep_kind="ADAPTIVE", adaptive_segments=segments, hysteresis=True)
    plan = send(session, "preview", config=cfg)
    assert plan["total"] == 7
    rid = send(session, "start", config=cfg)["runId"]
    assert [p[0] for p in wait_run(session, rid)["points"]] == plan["values"]
    send(session, "remove", runId=rid)
    with pytest.raises(ValueError):
        send(session, "poll", runId=rid)


@pytest.mark.parametrize("op", ["preview", "start"])
def test_legacy_confirmation_cannot_authorize_manual_output(session, monkeypatch, op):
    send(session, "connect", config=BASE)
    meter = session.meter
    events = list(meter.events)
    monkeypatch.setattr(worker.Run, "start", lambda *a, **k: pytest.fail("worker started"))
    with pytest.raises(ValueError, match="MANUAL_OUTPUT"):
        send(
            session,
            op,
            config=dict(BASE, sweep_kind="MANUAL_OUTPUT", constant_value=0.1),
            confirmHardware=True,
            confirmManual=True,
            token="ENABLE OUTPUT",
            launchId="old-manual-output",
        )
    assert session.meter is meter and meter.events == events
    assert not session.runs and session.latest is None and not session.store.all()
    assert not send(session, "backups")["names"]


def test_historical_manual_output_csv_is_read_only_without_losing_metadata(session):
    config = SweepConfig(
        SweepMode.VOLTAGE_SOURCE, 0, 0, 1, 0.001, sweep_kind=SweepKind.MANUAL_OUTPUT, debug=True
    )
    with pytest.raises(ValueError, match="MANUAL_OUTPUT"):
        preview(config)
    result = SweepResult(config, [SweepPoint(0.0, 1e-6)])
    original = storage.export_csv([result])
    (recorded,) = storage.import_csv(original)
    (row,) = send(session, "import", csv=original)["runs"]
    assert row["config"]["sweep_kind"] == "MANUAL_OUTPUT" and row["config"]["record_only"]
    assert "sweep_kind" in row["knownSettings"]
    assert "MANUAL_OUTPUT" in row["configIssue"] and row["configIssue"] in row["warning"]
    send(session, "connect", config=BASE)
    with pytest.raises(ValueError, match="Unverified"):
        send(session, "start", config=row["config"])
    exported = send(session, "export", runIds=[row["runId"]])["csv"]
    (restored,) = storage.import_csv(exported)
    assert restored.config == recorded.config and not restored.config_issue
    assert list(restored.points) == result.points


def test_physical_connection_is_explicit_and_profile_gated(session, monkeypatch):
    events = []
    monkeypatch.setattr(engine, "available_serial_ports", lambda descriptions=None: ["COM9"])
    monkeypatch.setattr(Keithley2400Serial, "connect", lambda self: events.append("connect"))
    monkeypatch.setattr(
        Keithley2400Serial,
        "query",
        lambda self, cmd: "KEITHLEY,MODEL 2400" if cmd == "*IDN?" else "0",
    )
    monkeypatch.setattr(Keithley2400Serial, "write", lambda self, cmd: events.append(cmd))
    cfg = dict(FAST, debug=False, port="COM9", baud_rate=57600)
    assert send(session, "ports")["ports"] == ["COM9"]
    with pytest.raises(ValueError):
        send(session, "connect", config={**cfg, "port": "invalid"})
    assert not events
    assert not send(session, "connect", config=cfg)["fast"]
    with pytest.raises(ValueError, match="confirm"):
        send(session, "start", config=cfg, confirmHardware="true")
    with pytest.raises(ValueError, match="2401"):
        send(session, "start", config=cfg, confirmHardware=True)
    assert events == ["connect"]
    send(session, "disconnect")


def test_malformed_input_and_path_traversal_are_rejected(session):
    with pytest.raises(ValueError):
        send(session, "restore", name="../sensitive.csv")
    for value in ("bad", "NaN", "inf", ""):
        with pytest.raises(ValueError):
            send(session, "import", csv=f"Elapsed_s,Voltage_V,Current_A\n1,2,{value}\n")
    sink = BytesIO()
    source = BytesIO(b'invalid\n{"op":"hello","id":"hello"}\n{"op":"shutdown","id":"exit"}\n')
    serve(session, source, sink)
    error, hello, shutdown = map(json.loads, sink.getvalue().splitlines())
    assert error["ok"] is False
    assert hello["id"] == "hello" and TIMING_MODEL in hello["data"]["models"]
    assert shutdown["ok"] is True


def test_manual_backup_and_stop_recovery_with_normal_autosave_disabled(session):
    send(session, "connect", config=FAST)
    rid = send(session, "start", config=FAST, autoBackup=False)["runId"]
    assert wait_run(session, rid)["state"] == "completed"
    assert not storage.list_backups(session.folder)
    send(session, "backup", runId=rid)
    files = storage.list_backups(session.folder)
    assert len(files) == 1
    continuous = {**FAST, "continuous_time": True}
    rid = send(session, "start", config=continuous, autoBackup=False)["runId"]
    wait_points(session, rid, 4)
    send(session, "stop", runId=rid)
    final = wait_run(session, rid)
    assert final["state"] == "stopped"
    partial = (set(storage.list_backups(session.folder)) - set(files)).pop()
    recovered = storage.restore(session.folder, partial)[0]
    assert len(recovered.points) == final["count"]


def test_update_readiness_is_idle_only_and_never_stops_a_run(session):
    assert send(session, "update_ready") == {}
    send(session, "connect", config=FAST)
    rid = send(session, "start", config=dict(FAST, continuous_time=True))["runId"]
    wait_points(session, rid, 4)
    with pytest.raises(ValueError, match="active run"):
        send(session, "update_ready")
    assert send(session, "poll", runId=rid)["state"] == "running"
    send(session, "pause", runId=rid)
    with pytest.raises(ValueError, match="active run"):
        send(session, "update_ready")
    send(session, "stop", runId=rid)
    wait_run(session, rid)
    assert send(session, "update_ready") == {}
    assert session.meter is not None


def test_update_readiness_rejects_unsaved_data_and_unknown_output(session):
    send(session, "connect", config=FAST)
    rid = send(session, "start", config=FAST, autoBackup=False)["runId"]
    wait_run(session, rid)
    with pytest.raises(RuntimeError, match="unsaved"):
        send(session, "update_ready")
    send(session, "backup", runId=rid)
    assert send(session, "update_ready") == {}
    session.output_alert = "Check output"
    with pytest.raises(RuntimeError, match="Check output"):
        send(session, "update_ready")
    assert session.output_alert == "Check output"
    session.output_alert = ""
    session._pending_import = [session.runs[rid].result]
    with pytest.raises(RuntimeError, match="import"):
        send(session, "update_ready")


@pytest.mark.parametrize("failure", [False, True])
def test_worker_prevents_sleep_through_output_cleanup_and_releases_on_error(
    session, monkeypatch, failure
):
    send(session, "connect", config=BASE)
    meter = session.meter
    if failure:
        meter.fault_profile = SimulatorFaultProfile(read_error_at=2)

    @contextmanager
    def guard():
        meter.events.append("guard-enter")
        try:
            yield
        finally:
            meter.events.append("guard-exit")

    monkeypatch.setattr(worker, "prevent_system_sleep", guard)
    rid = send(session, "start", config=BASE)["runId"]
    end = wait_run(session, rid)
    assert end["state"] == ("error" if failure else "completed")
    assert end["output"] is False
    events = meter.events
    assert events.index("guard-enter") < events.index("output_on")
    assert events.index("output_on") < events.index("output_off") < events.index("guard-exit")


def test_paused_stop_rejects_late_ranges_and_the_next_run_has_a_fresh_control(session):
    cfg = dict(BASE, sweep_kind="TIME", continuous_time=True, interval_s=0.01)
    send(session, "connect", config=cfg)
    rid = send(session, "start", config=cfg)["runId"]
    wait_points(session, rid, 2)
    send(session, "pause", runId=rid)
    paused = send(session, "poll", runId=rid)
    assert paused["state"] == "paused" and paused["range"]["telemetry"]
    send(session, "range", runId=rid, action="lock")
    send(session, "range", runId=rid, action="auto")
    send(session, "stop", runId=rid)
    with pytest.raises(ValueError):
        send(session, "range", runId=rid, action="fixed", value=1e-6)
    final = wait_run(session, rid)
    assert final["state"] == "stopped" and final["output"] is False
    assert final["count"] == paused["count"]
    second = send(session, "start", config=dict(cfg, mode="CURR"))["runId"]
    wait_points(session, second, 2)
    with pytest.raises(ValueError, match="requires current measurement"):
        send(session, "range", runId=second, action="auto")
    send(session, "stop", runId=second)
    end = wait_run(session, second)
    assert end["range"] is None and end["output"] is False
