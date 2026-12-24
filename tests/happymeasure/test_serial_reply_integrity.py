"""Inject faults at the byte-stream boundary. This module never opens a serial port."""

from collections import deque
from dataclasses import replace
import math
import time

import pytest

from happymeasure.engine.run import Run
from keith_ivt.data.dataset_store import DeviceTrace
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepResult
from keith_ivt.services.hardware_preflight import _output_is_off
from keith_ivt.services.serial_safety import SerialDesync, SerialRetryPolicy

FAST = SweepConfig(
    SweepMode.VOLTAGE_SOURCE,
    0.0,
    0.1,
    0.01,
    0.001,
    constant_value=0.1,
    sweep_kind=SweepKind.CONSTANT_TIME,
    fast_acquisition=True,
    duration_s=0.001,
    auto_measure_range=False,
    measure_range=0.001,
)
ON, OFF, STATUS = ":OUTP ON", ":OUTP OFF", ":OUTP?"
READ, RANGE, ERR = ":READ?", ":SENS:CURR:RANG?", ":SYST:ERR?"
I_LIMIT, V_LIMIT = ":SENS:CURR:PROT?", ":SENS:VOLT:PROT?"


class Wire:
    """A read timeout can leave the preceding reply pending for a different query."""

    def __init__(self):
        self.commands = []
        self.pending = deque()
        self.is_open = True
        self.on = False
        self.reject_off = False
        self.failed_offs = 0
        self.timeout = ""
        self.replies = {
            "*IDN?": b"KEITHLEY INSTRUMENTS INC.,MODEL 2401,SIM,1.0\n",
            READ: b"+1.234000E-06\r\n",
            RANGE: b"0.0001\n",
            I_LIMIT: b"+1.000000E-03\n",
            V_LIMIT: b"+5.000000E+00\n",
            ERR: b'+000,"No error"\n',
        }

    def write(self, data):
        cmd = data.decode("ascii").strip()
        self.commands.append(cmd)
        if cmd == ON:
            self.on = True
        elif cmd == OFF and self.on:
            if self.failed_offs:
                self.failed_offs -= 1
                raise TimeoutError("OFF failed")
            if not self.reject_off:
                self.on = False
        elif cmd == STATUS:
            self.pending.append(b"1\n" if self.on else b"0\n")
        elif cmd.endswith("?"):
            self.pending.append(self.replies[cmd])
        return len(data)

    def read(self, size):
        if self.commands[-1] == self.timeout:
            self.timeout = ""
            raise TimeoutError("No response.")
        if not self.pending:
            return b""
        response = self.pending.popleft()
        if len(response) > size:
            self.pending.appendleft(response[size:])
        return response[:size]

    def close(self):
        self.is_open = False


@pytest.fixture
def peer():
    meter = Keithley2400Serial("FAKE", timeout=0.1, retry_policy=SerialRetryPolicy(base_delay_s=0))
    wire = Wire()
    meter._ser = wire
    meter.identify()
    meter.reset = lambda: meter.write(OFF)
    return meter, wire


def acquire(meter, folder, config=FAST):
    run = Run(DeviceTrace(SweepResult(config, []), "test"), total=None)
    run.start(meter, folder)
    run.worker.join(3)
    assert not run.worker.is_alive()
    return run.poll(0)


@pytest.mark.parametrize("reply", [b"0\n", b"+0.000000E+00\n", b"+1.234000E-06\n"])
def test_late_reply_cannot_verify_shutdown_even_when_off_rejected(peer, tmp_path, reply):
    meter, wire = peer
    wire.timeout = READ
    wire.replies[READ] = reply
    wire.reject_off = True
    result = acquire(meter, tmp_path)
    assert wire.on and list(wire.pending) == [reply]
    assert wire.commands[-3:] == [READ, OFF, OFF]
    assert result["state"] == "error" and "Output OFF unconfirmed" in result["error"]
    assert result["output"] is None and not result["outputVerified"]
    assert not result["points"] and not result["backupSaved"]
    with pytest.raises(SerialDesync):
        meter.query(STATUS)
    with pytest.raises(SerialDesync):
        meter.write("*RST")
    meter.close()
    assert not wire.is_open and wire.commands[-3:] == [READ, OFF, OFF]


@pytest.mark.parametrize("command", [RANGE, I_LIMIT, ERR])
def test_query_timeout_during_setup_never_shifts_into_first_read(peer, tmp_path, command):
    meter, wire = peer
    wire.timeout = command
    result = acquire(meter, tmp_path, replace(FAST, auto_measure_range=True))
    assert result["state"] == "error" and "No response" in result["error"]
    assert not result["outputVerified"] and not result["points"]
    assert wire.commands.count(command) == 1
    assert ON not in wire.commands and READ not in wire.commands
    assert wire.commands[-2:] == [OFF, OFF]


@pytest.mark.parametrize(
    "mode,limit,requested",
    [
        (SweepMode.VOLTAGE_SOURCE, I_LIMIT, 0.001),
        (SweepMode.CURRENT_SOURCE, V_LIMIT, 5.0),
    ],
)
@pytest.mark.parametrize("fault", ["wrong_value", "rejected", "bad_reply", "bad_queue"])
def test_refused_or_unconfirmed_compliance_blocks_enable(peer, mode, limit, requested, fault):
    meter, wire = peer
    config = replace(FAST, mode=mode, compliance=requested)
    meter.configure_for_sweep(config)
    if fault == "wrong_value":
        wire.replies[limit] = b"+5.000000E-03\n"
    if fault == "rejected":
        wire.replies[ERR] = b'-222,"Data out of range"\n'
    if fault == "bad_reply":
        wire.replies[limit] = b"nan\n"
    if fault == "bad_queue":
        wire.replies[ERR] = b"0\n"
    with pytest.raises(RuntimeError, match="Compliance readback|Instrument rejected"):
        meter.set_source(config.source_scpi, 0.0)
    assert wire.commands[-2:] == [limit, ERR]
    # Retrying the setpoint alone must never reactivate a rejected configuration.
    meter.set_source(config.source_scpi, 0.0)
    with pytest.raises(RuntimeError, match="verify compliance"):
        meter.output_on()
    assert ON not in wire.commands
    meter.output_off()


def test_checked_enable_is_single_use_and_requires_the_initial_source(peer):
    meter, wire = peer
    meter.configure_for_sweep(FAST)
    with pytest.raises(RuntimeError, match="verify compliance"):
        meter.output_on()
    meter.set_source("VOLT", 0.1)
    meter.output_on()
    assert wire.commands[-4:] == [":SOUR:VOLT 0.1", I_LIMIT, ERR, ON]
    with pytest.raises(RuntimeError, match="verify compliance"):
        meter.output_on()
    meter.output_off()
    assert wire.commands.count(ON) == 1 and not wire.on


@pytest.mark.parametrize("fault", ["write", "refused", "timeout"])
def test_no_fast_restore_before_confirmed_off(peer, fault):
    meter, wire = peer
    meter.configure_for_sweep(FAST)
    meter.set_source("VOLT", 0.1)
    meter.output_on()
    wire.failed_offs = 3 if fault == "write" else 0
    wire.reject_off = fault == "refused"
    wire.timeout = STATUS if fault == "timeout" else ""
    with pytest.raises((TimeoutError, RuntimeError)):
        meter.output_off()
    after_enable = wire.commands.index(ON) + 1
    assert wire.commands[after_enable:] == ([OFF] * 3 if fault == "write" else [OFF, STATUS])
    wire.reject_off = False
    if fault == "timeout":
        with pytest.raises(SerialDesync):
            meter.output_off()
        meter.close()
        assert wire.commands[after_enable:] == [OFF, STATUS, OFF]
    else:
        meter.output_off()
        assert wire.commands[-5:] == [
            OFF,
            STATUS,
            ":SENS:AVER:STAT OFF",
            ":SYST:AZER:STAT ON",
            ":DISP:ENAB ON",
        ]


@pytest.mark.parametrize(
    "bad",
    [
        b"+1.234000",
        b"1e-6\r",
        b"1e-\n",
        b"0.1,1e-6\n",
        b",1e-6\n",
        b"1e-6,\n",
        b"1_0\n",
        b"1;2\n",
        b"1e-6\r0\n",
        b"\n",
        b"\xff\n",
    ],
)
def test_partial_or_malformed_fast_frame_never_reaches_scientific_data(peer, tmp_path, bad):
    meter, wire = peer
    wire.replies[READ] = bad
    result = acquire(meter, tmp_path)
    assert result["state"] == "error" and result["output"] is None
    assert result["count"] == 0 and not result["backupSaved"]
    assert wire.commands[-3:] == [READ, OFF, OFF] and not wire.on


def test_pending_data_blocks_new_query(peer):
    meter, wire = peer
    wire.in_waiting = 2
    with pytest.raises(SerialDesync, match="Unexpected data"):
        meter.query(STATUS)
    assert STATUS not in wire.commands


@pytest.mark.parametrize("bad", [b"0.1,,1e-6\n", b"0.1,1e-6,0\n", b"0.1\n"])
def test_normal_mode_requires_two_complete_numeric_fields(peer, bad):
    meter, wire = peer
    wire.replies[READ] = bad
    with pytest.raises(SerialDesync, match="2 numeric field"):
        meter.read_source_and_measure()


@pytest.mark.parametrize("bad", [b"9.91E37,1e-6\n", b"9.9E37,0\n", b"0,9.905e37\n", b"0,1e999\n"])
def test_missing_source_and_unknown_extreme_values_fail_closed(peer, bad):
    meter, wire = peer
    wire.replies[READ] = bad
    with pytest.raises(ValueError):
        meter.read_source_and_measure()


@pytest.mark.parametrize("value,overflow", [("+9.900000E+37", True), ("+9.910000E+37", False)])
def test_overflow_and_missing_field_use_separate_one_shot_markers(peer, value, overflow):
    meter, wire = peer
    wire.replies[READ] = f"0.1,{value}\r\n".encode()
    source, measured = meter.read_source_and_measure()
    assert source == 0.1 and math.isnan(measured)
    assert meter.consume_measurement_overflow() is overflow
    assert meter.consume_measurement_invalid() is not overflow
    assert not meter.consume_measurement_invalid() and not meter.consume_measurement_overflow()


@pytest.mark.parametrize("raw", ["+0.000000E+00", "0.0", "0,0", "1", "nan", ""])
def test_only_discrete_status_can_confirm_output_off(raw):
    assert not _output_is_off(raw)


def test_pending_cancel_never_blocks_fast_output_check(peer):
    meter, wire = peer
    meter.configure_for_sweep(FAST)
    meter.set_source("VOLT", 0.1)
    meter.output_on()
    meter.set_cancel_check(lambda: True)
    meter.output_off()
    assert not wire.on and wire.commands[-2:] == [OFF, STATUS]


def test_wrong_source_cannot_reuse_previous_approval(peer):
    meter, wire = peer
    meter.configure_for_sweep(FAST)
    meter.set_source("VOLT", 0.1)
    with pytest.raises(ValueError, match="Source function"):
        meter.set_source("CURR", 0.1)
    with pytest.raises(RuntimeError, match="verify compliance"):
        meter.output_on()
    assert ON not in wire.commands


@pytest.mark.parametrize("timeout", [float("inf"), float("nan"), -1, 0])
def test_driver_rejects_unbounded_frame_timeouts(timeout):
    with pytest.raises(ValueError, match="timeout"):
        Keithley2400Serial("FAKE", timeout=timeout)


def test_trickle_without_lf_has_absolute_deadline_and_abandons_query(peer, monkeypatch):
    from keith_ivt.instrument import serial_2400

    meter, wire = peer
    now = 0.0
    monkeypatch.setattr(serial_2400.time, "monotonic", lambda: now)

    def trickle(size):
        nonlocal now
        now += 0.01
        assert now < 0.25
        return b"1"

    wire.read = trickle
    with pytest.raises(SerialDesync, match="Incomplete response"):
        meter.query(READ)
    with pytest.raises(SerialDesync):
        meter.output_off()
    assert wire.commands[-2:] == [READ, OFF]
    assert meter.timeout <= now < 0.12


def test_oversize_response_never_reaches_elapsed_deadline_or_off_verification(peer):
    meter, wire = peer
    wire.replies[READ] = b"1" * 4100 + b"\n"
    with pytest.raises(SerialDesync, match="oversized"):
        meter.query(READ)
    with pytest.raises(SerialDesync):
        meter.query(STATUS)
    assert wire.commands[-1] == READ


def test_continuous_noise_with_stop_abandons_frame_and_writes_off(peer, tmp_path):
    meter, wire = peer
    meter.timeout = 5
    reading = wire.read

    def noise(size):
        if wire.commands[-1] == READ:
            run.request("stop", {})
            time.sleep(0.001)
            return b"5"
        return reading(size)

    wire.read = noise
    run = Run(DeviceTrace(SweepResult(FAST, []), "test"), total=None)
    run.start(meter, tmp_path)
    run.worker.join(1)
    assert not run.worker.is_alive()
    assert wire.commands[-3:] == [READ, OFF, OFF] and not wire.on
    result = run.poll(0)
    assert result["state"] == "error" and result["output"] is None
    assert "Output OFF unconfirmed" in result["error"] and not result["outputVerified"]
    assert "Cancelled with an unfinished serial reply" in result["error"]


@pytest.mark.parametrize("kind", [SweepKind.STEP, SweepKind.ADAPTIVE])
def test_rejected_second_source_change_preserves_verified_prefix(peer, tmp_path, kind):
    meter, wire = peer
    cfg = replace(FAST, sweep_kind=kind, fast_acquisition=False, adaptive_segments="0,0.1,0.01")
    wire.replies[READ] = b"0.0,0.00001\n"
    send = wire.write

    def reject_second(data):
        if data.startswith(b":SOUR:VOLT 0.01\r"):
            wire.replies[ERR] = b'-222,"Data out of range"\n'
        return send(data)

    wire.write = reject_second
    result = acquire(meter, tmp_path, cfg)
    assert (
        result["state"] == "error" and "setpoint 2" in result["error"] and "-222" in result["error"]
    )
    assert result["count"] == wire.commands.count(READ) == 1
    assert result["backupSaved"] and result["outputVerified"]
    assert wire.commands.count(ON) == 1 and not wire.on


def test_terminal_queue_error_after_fast_off_cannot_report_success(peer, tmp_path):
    meter, wire = peer
    send = wire.write

    def fail_last(data):
        if data.startswith(b":READ?"):
            wire.replies[ERR] = b'-222,"Data out of range"\n'
        return send(data)

    wire.write = fail_last
    result = acquire(meter, tmp_path)
    assert result["state"] == "error" and "-222" in result["error"]
    assert result["count"] > 0 and result["backupSaved"] and not wire.on
    assert wire.commands.count(ERR) == 2
    i = wire.commands.index(ON) + 1
    j = wire.commands.index(OFF, i)
    assert wire.commands[i:j] == [READ] * result["count"]
    assert ERR in wire.commands[j + 1 :]
