"""Remembered serial verification, using only an in-process fake meter."""

import json
import re
from types import SimpleNamespace

import pytest
from serial import SerialException
from serial.tools import list_ports

from happymeasure.engine import Session
from happymeasure.engine import session as engine
from keith_ivt.drivers.series2400 import PROFILES
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.services.serial_safety import SerialDesync

SERIAL = {"debug": False, "port": "COM9", "baud_rate": 57600}
AUTO = {"autoVerify": True, "expectedIdentity": "a" * 64}


@pytest.fixture
def bench(monkeypatch, tmp_path):
    events = []
    answers = {"*IDN?": "KEITHLEY INSTRUMENTS INC.,MODEL 2401,LAB-TEST-42,B01", ":OUTP?": "0"}

    def query(self, command):
        events.append(command)
        return answers[command]

    monkeypatch.setattr(
        list_ports,
        "comports",
        lambda: [SimpleNamespace(device="COM9"), SimpleNamespace(device="COM10")],
    )
    monkeypatch.setattr(Keithley2400Serial, "connect", lambda self: events.append(self.port))
    monkeypatch.setattr(Keithley2400Serial, "close", lambda self: events.append("close"))
    monkeypatch.setattr(Keithley2400Serial, "query", query)
    monkeypatch.setattr(Keithley2400Serial, "write", lambda self, cmd: events.append(cmd))
    session = Session(tmp_path)
    try:
        yield session, events, answers
    finally:
        session.shutdown()


def connect(session, **fields):
    return session.dispatch({"op": "connect", "config": SERIAL, **fields})


def test_remembered_meter_requires_fresh_identity_and_off_reply(bench):
    session, events, answers = bench
    verified = connect(session)
    assert events == ["COM9", "*IDN?", ":OUTP?"]
    key = verified["identityKey"]
    assert re.fullmatch("[0-9a-f]{64}", key)
    assert "LAB-TEST-42" not in json.dumps(verified)
    session.dispatch({"op": "disconnect"})
    events.clear()
    answers["*IDN?"] = "Keithley  Instruments Inc., 2401 , lab-test-42 ,B02"
    assert connect(session, autoVerify=True, expectedIdentity=key) == verified
    assert events == ["COM9", "*IDN?", ":OUTP?"]
    draft = dict(SERIAL, mode="VOLT", start=0, stop=0.1, step=0.01, compliance=0.001)
    with pytest.raises(ValueError, match="confirm"):
        session.dispatch({"op": "start", "config": draft})
    assert not session.runs


def test_legacy_pulse_is_rejected_before_serial_verification_or_configuration(bench):
    session, events, _ = bench
    connect(session)
    events.clear()
    request = dict(
        config=dict(
            SERIAL,
            mode="CURR",
            start=0,
            stop=0,
            step=1,
            compliance=0.1,
            sweep_kind="MANUAL_OUTPUT",
            constant_value=0.001,
        ),
        confirmHardware=True,
        confirmManual=True,
        token="ENABLE OUTPUT",
    )
    for op in ("preview", "start"):
        with pytest.raises(ValueError, match="MANUAL_OUTPUT"):
            session.dispatch({"op": op, **request})
    assert not events and not session.runs and session.latest is None


@pytest.mark.parametrize(
    "identity",
    [
        "KEITHLEY INSTRUMENTS INC.,MODEL 2401,LAB-TEST-43,B01",
        "KEITHLEY INSTRUMENTS INC.,MODEL 2400,LAB-TEST-42,B01",
        "KEITHLEY INSTRUMENTS INC.,MODEL 2401,UNKNOWN,B01",
    ],
)
def test_changed_or_missing_identity_never_becomes_a_session(bench, identity):
    session, events, answers = bench
    key = connect(session)["identityKey"]
    session.dispatch({"op": "disconnect"})
    events.clear()
    answers["*IDN?"] = identity
    with pytest.raises(ValueError, match="identity") as err:
        connect(session, autoVerify=True, expectedIdentity=key)
    assert "LAB-TEST" not in str(err.value)
    assert events == ["COM9", "*IDN?", "close"]
    assert session.meter is None and not session.fast and not session.target
    assert connect(session)["label"].startswith("Keithley")


@pytest.mark.parametrize("suffix", ["", ",B02", ",,B02", ",SIM,B02", ",000000,B02", ",N/A,B02"])
def test_missing_or_placeholder_serial_permits_explicit_verification_only(bench, suffix):
    session, _, answers = bench
    answers["*IDN?"] = "KEITHLEY,MODEL 2401" + suffix
    assert "identityKey" not in connect(session)


@pytest.mark.parametrize(
    "fields",
    [
        {"autoVerify": True},
        {"expectedIdentity": "a" * 64},
        {**AUTO, "autoVerify": 1},
        {**AUTO, "autoVerify": False},
        {**AUTO, "expectedIdentity": None},
        {**AUTO, "expectedIdentity": "0" * 63},
        {**AUTO, "expectedIdentity": "A" * 64},
        {**AUTO, "expectedIdentity": "g" * 64},
        {**AUTO, "config": {"debug": True}},
        {"config": {**SERIAL, **AUTO}},
    ],
)
def test_invalid_automatic_requests_do_not_touch_any_port(bench, fields):
    session, events, _ = bench
    with pytest.raises(ValueError, match="automatic verification"):
        connect(session, **fields)
    assert not events and session.meter is None


def test_remembered_meter_with_output_on_does_not_connect(bench):
    session, events, answers = bench
    key = connect(session)["identityKey"]
    session.dispatch({"op": "disconnect"})
    events.clear()
    answers[":OUTP?"] = "1"
    with pytest.raises(RuntimeError, match="OFF unconfirmed"):
        connect(session, autoVerify=True, expectedIdentity=key)
    assert events == ["COM9", "*IDN?", ":OUTP?", "close"]
    assert session.meter is None and not session.target


@pytest.mark.parametrize(
    "identity",
    [
        "KEITHLEY INSTRUMENTS INC.,MODEL 2401,LAB-TEST-43,B01",
        "KEITHLEY INSTRUMENTS INC.,MODEL 2400,LAB-TEST-42,B01",
        "OTHER,MODEL 2401,LAB-TEST-42,KEITHLEY",
    ],
)
def test_start_checks_open_handle_before_reset_and_drops_changed_target(bench, identity):
    session, events, answers = bench
    assert connect(session)["fast"]
    events.clear()
    answers["*IDN?"] = identity
    cfg = dict(
        SERIAL,
        mode="VOLT",
        start=0,
        stop=0.1,
        step=0.01,
        compliance=0.001,
        sweep_kind="TIME",
        fast_acquisition=True,
    )
    with pytest.raises(RuntimeError, match="Instrument verification failed"):
        session.dispatch({"op": "start", "config": cfg, "confirmHardware": True})
    session.shutdown()
    assert events == ["*IDN?", "close"]
    assert session.meter is None and not session.fast and not session.target and not session.runs


def test_previously_verified_off_is_not_a_permanent_start_permission(bench):
    session, events, answers = bench
    connect(session)
    events.clear()
    answers[":OUTP?"] = "1"
    cfg = dict(SERIAL, mode="VOLT", start=0, stop=0.1, step=0.01, compliance=0.001)
    with pytest.raises(RuntimeError, match="OFF unconfirmed"):
        session.dispatch({"op": "start", "config": cfg, "confirmHardware": True})
    session.shutdown()
    assert events == ["*IDN?", ":OUTP?", "close"]
    assert session.meter is None and not session.runs


@pytest.mark.parametrize("op", ["disconnect", "shutdown", "connect"])
def test_idle_cleanup_never_writes_to_a_replacement(bench, op):
    session, events, answers = bench
    connect(session)
    events.clear()
    answers["*IDN?"] = "KEITHLEY INSTRUMENTS INC.,MODEL 2401,LAB-TEST-43,B01"
    answers[":OUTP?"] = "1"
    with pytest.raises(RuntimeError, match="identity changed"):
        session.dispatch({"op": op, "config": SERIAL})
    assert events == ["*IDN?", "close"]
    assert session.meter is None and session.output_alert


@pytest.mark.parametrize("verified", [True, False])
def test_removing_an_error_trace_retains_the_shutdown_policy(bench, monkeypatch, verified):
    session, events, answers = bench
    connect(session)
    monkeypatch.setattr(engine.Run, "start", lambda *args: None)
    cfg = dict(SERIAL, mode="VOLT", start=0, stop=0.1, step=0.01, compliance=0.001)
    run = session.dispatch({"op": "start", "config": cfg, "confirmHardware": True})
    session.latest.state = "error"
    session.latest.output_verified = verified
    session.dispatch({"op": "remove", "runId": run["runId"]})
    events.clear()
    if verified:
        answers["*IDN?"] = "KEITHLEY INSTRUMENTS INC.,MODEL 2401,LAB-TEST-43,B01"
        with pytest.raises(RuntimeError, match="identity changed"):
            session.dispatch({"op": "disconnect"})
        assert events == ["*IDN?", "close"]
    else:
        session.dispatch({"op": "disconnect"})
        assert events == [":OUTP OFF", ":OUTP?", "close"]


@pytest.mark.parametrize("ports", [[], ["COM8"], ["COM3", "COM10"]])
def test_port_enumeration_never_opens_a_device_or_changes_selection(bench, monkeypatch, ports):
    session, events, _ = bench
    monkeypatch.setattr(list_ports, "comports", lambda: [SimpleNamespace(device=p) for p in ports])
    assert session.dispatch({"op": "ports"}) == {"ports": ports}
    assert session.dispatch({"op": "hello"})["ports"] == ports
    assert not events and session.meter is None and not session.target


def test_friendly_labels_are_optional_private_and_from_the_same_snapshot(bench, monkeypatch):
    session, events, _ = bench
    labels = [
        ("COM9", "USB  Serial Port (COM9)", "FTDI"),
        ("COM10", "Prolific USB-to-Serial (com10)", "Prolific"),
        ("COM11", "通信端口 (COM11)", None),
        ("COM12", "COM12", "n/a"),
        ("COM13", "USB SERIAL LAB-TEST-42", None),
        ("COM14", "USB VID:PID=1234:5678 SER=OTHER", "Vendor"),
        ("COM15", "n/a", None),
        ("COM16", "Bad\u202eText", None),
        ("", "Ignored", None),
    ]
    ports = [
        SimpleNamespace(
            device=device,
            description=description,
            manufacturer=maker,
            serial_number="LAB-TEST-42",
            hwid="PRIVATE",
            location="PRIVATE",
        )
        for device, description, maker in labels
    ]
    calls = []

    def enumerate_once():
        calls.append(True)
        return ports

    monkeypatch.setattr(list_ports, "comports", enumerate_once)
    for op in ("hello", "ports"):
        result = session.dispatch({"op": op})
        assert result["ports"] == [p.device for p in ports if p.device]
        assert result["portDescriptions"] == {
            "COM9": "USB Serial Port (FTDI)",
            "COM10": "Prolific USB-to-Serial",
            "COM11": "通信端口",
            "COM14": "Vendor",
        }
        assert "PRIVATE" not in str(result) and "LAB-TEST" not in str(result)
    ports.clear()
    assert session.dispatch({"op": "ports"}) == {"ports": []}
    assert len(calls) == 3 and not events


@pytest.mark.parametrize(
    ("config", "message"),
    [(dict(port="COM99"), "Reconnect.*Detect COM"), (dict(baud_rate=1234), "baud rate")],
)
def test_unavailable_serial_settings_do_not_open_a_port(bench, config, message):
    session, events, _ = bench
    with pytest.raises(ValueError, match=message):
        connect(session, config={**SERIAL, **config})
    assert not events and session.meter is None


@pytest.mark.parametrize("busy", [True, False])
def test_connection_guidance_preserves_cleanup_and_never_retries(bench, monkeypatch, busy):
    session, events, _ = bench

    def fail(_meter, *commands):
        events.extend(commands)
        if busy:
            raise SerialException("Access denied. PRIVATE")
        raise SerialDesync("No response. PRIVATE")

    monkeypatch.setattr(Keithley2400Serial, "connect" if busy else "query", fail)
    message = "Could not open COM9.*Close other apps" if busy else "reply on COM9.*RS-232.*baud"
    with pytest.raises(RuntimeError, match=message) as err:
        connect(session)
    assert "PRIVATE" not in str(err.value)
    assert events == (["close"] if busy else ["COM9", "*IDN?", "close"])
    assert not session.meter and not session.target and not session.output_alert


@pytest.mark.parametrize(
    ("identity", "detected"),
    [
        ("KEITHLEY,MODEL 2450,TEST,1", "Detected Keithley 2450."),
        ("OTHER,MODEL 2401,TEST,1", "Unrecognized instrument."),
        ("KEITHLEY,MODEL 123456789,TEST,1", "Unrecognized instrument."),
        ("KEITHLEY,MODEL 2450 TEST,TEST,1", "Unrecognized instrument."),
    ],
)
def test_unsupported_identity_receives_no_command_after_identification(bench, identity, detected):
    session, events, answers = bench
    answers["*IDN?"] = identity
    with pytest.raises(ValueError, match="supported Keithley") as err:
        connect(session)
    assert (
        str(err.value) == f"{detected} Select a supported Keithley model ({', '.join(PROFILES)})."
    )
    assert events == ["COM9", "*IDN?", "close"]
    assert session.meter is None and not session.fast


@pytest.mark.parametrize("on_start", [False, True])
def test_unconfirmed_off_is_latched_and_carried_by_pipe_until_manual_review(bench, on_start):
    from io import BytesIO
    from happymeasure.engine import serve

    session, events, answers = bench
    config = dict(SERIAL, mode="VOLT", start=0, stop=0.1, step=0.01, compliance=0.001)
    if on_start:
        connect(session)
    events.clear()
    answers[":OUTP?"] = "1"
    request = dict(op="start" if on_start else "connect", config=config, confirmHardware=True)
    sink = BytesIO()
    serve(session, BytesIO(json.dumps(request).encode()), sink)
    error = json.loads(sink.getvalue())
    assert not error["ok"] and "OFF unconfirmed" in error["outputAlert"]
    assert session.dispatch({"op": "recovery_state"})["outputAlert"] == error["outputAlert"]
    for op in ("start", "diagnostic", "connect", "shutdown", "update_ready"):
        with pytest.raises(RuntimeError, match="OFF unconfirmed"):
            session.dispatch({"op": op, "config": config})
    assert events == ([] if on_start else ["COM9"]) + ["*IDN?", ":OUTP?", "close"]
    session.dispatch({"op": "verified_by_operator", "confirmed": True})
    assert not session.dispatch({"op": "recovery_state"})["outputAlert"]
    assert session.dispatch({"op": "shutdown"}) == {}
