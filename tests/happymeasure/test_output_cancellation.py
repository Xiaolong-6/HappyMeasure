"""Deterministic worker/serial races. No port is opened in these tests."""

from dataclasses import replace
from threading import Event

import pytest

from happymeasure.engine.run import Run
from keith_ivt.core import sweep_runner
from keith_ivt.core.current_range import CurrentRangeControl
from keith_ivt.core.sweep_runner import SweepRunner
from keith_ivt.data.dataset_store import DeviceTrace
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepResult
from keith_ivt.services.serial_safety import SerialCancelled, SerialRetryPolicy

STEP = SweepConfig(
    SweepMode.VOLTAGE_SOURCE,
    0.1,
    0.2,
    0.1,
    0.001,
    range_settle_delay_ms=0,
    discard_after_range_change=0,
)
FAST = replace(
    STEP,
    sweep_kind=SweepKind.CONSTANT_TIME,
    fast_acquisition=True,
    duration_s=0.025,
    constant_value=0.1,
    measure_range=0.01,
)
CONTINUOUS = replace(
    STEP, sweep_kind=SweepKind.CONSTANT_TIME, continuous_time=True, constant_value=0.1
)
ON = ":OUTP ON"
OFF = ":OUTP OFF"
READ = ":READ?"
AUTO = ":SENS:CURR:RANG:AUTO?"
RANGE = ":SENS:CURR:RANG?"


class Port:
    """Pause one transaction at a known point while a control request arrives."""

    def __init__(self):
        self.commands = []
        self.responses = {
            "*IDN?": b"KEITHLEY INSTRUMENTS INC.,MODEL 2401,SIM,1.0",
            ":OUTP?": b"0",
            ":SOUR:FUNC?": b"VOLT",
            ":ROUT:TERM?": b"REAR",
            ":SYST:RSEN?": b"+0",
            ":SENS:CURR:PROT?": b"+1.000000E-03",
            ":SYST:ERR?": b'0,"No error"',
            READ: b"0.1,0.00001",
            AUTO: b"1",
            RANGE: b"0.001",
        }
        self.entered = Event()
        self.release = Event()
        self.block = ""
        self.timeout = False

    def write(self, data):
        command = data.decode().strip()
        self.commands.append(command)
        if command == self.block and not self.entered.is_set():
            self.entered.set()
            assert self.release.wait(3)
            if self.timeout:
                raise TimeoutError("mock timeout")
        return len(data)

    def read(self, size):
        if not getattr(self, "_pending", b""):
            self._pending = self.readline()
        chunk, self._pending = self._pending[:size], self._pending[size:]
        return chunk

    def readline(self):
        return self.responses[self.commands[-1]] + b"\n"


@pytest.fixture
def serial_meter():
    port = Port()
    meter = Keithley2400Serial("FAKE", retry_policy=SerialRetryPolicy(base_delay_s=0.01))
    meter._ser = port
    meter.identify()
    meter.reset = lambda: meter.write(OFF)
    yield meter, port
    port.release.set()


def start(config, meter, folder):
    run = Run(DeviceTrace(SweepResult(config, []), "test"), total=2)
    run.start(meter, folder)
    return run


def finish(run):
    run.worker.join(3)
    assert not run.worker.is_alive()
    return run.poll(0)


def test_legacy_record_cannot_start_a_worker_or_send_serial_commands(serial_meter, tmp_path):
    meter, port = serial_meter
    before = list(port.commands)
    config = replace(STEP, sweep_kind=SweepKind.MANUAL_OUTPUT)
    run = Run(DeviceTrace(SweepResult(config, []), "archived"), total=0)
    with pytest.raises(ValueError, match="MANUAL_OUTPUT"):
        run.start(meter, tmp_path)
    assert run.worker is None and port.commands == before


@pytest.mark.parametrize("config", [STEP, CONTINUOUS])
@pytest.mark.parametrize("command", [OFF, ":SENS:CURR:PROT?", ":SYST:ERR?"])
def test_pause_before_enable_waits_for_worker_and_stop_never_enables(
    serial_meter, tmp_path, config, command
):
    meter, port = serial_meter
    port.block = command
    run = start(config, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("pause", {})
    pending = run.poll(0)
    assert pending["state"] == "running" and pending["pausePending"]
    assert pending["output"] is None
    port.release.set()
    assert run._paused.wait(2)
    acknowledged = run.poll(0)
    assert acknowledged["state"] == "paused" and not acknowledged["pausePending"]
    assert acknowledged["output"] is False and not acknowledged["outputVerified"]
    assert ON not in port.commands
    run.request("stop", {})
    final = finish(run)
    assert final["state"] == "stopped" and final["count"] == 0
    assert final["output"] is False and final["outputVerified"]
    assert ON not in port.commands and port.commands[-2:] == [OFF, ":OUTP?"]


@pytest.mark.parametrize("config", [STEP, CONTINUOUS])
@pytest.mark.parametrize("command", [":SENS:CURR:PROT?", ":SYST:ERR?"])
def test_stop_during_compliance_check_never_enables_output(serial_meter, tmp_path, config, command):
    meter, port = serial_meter
    port.block = command
    run = start(config, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("stop", {})
    port.release.set()
    final = finish(run)
    assert final["state"] == "stopped" and final["outputVerified"]
    assert port.commands[-3:] == [command, OFF, ":OUTP?"] and ON not in port.commands


@pytest.mark.parametrize("stop", [True, False])
def test_ambiguous_enable_never_retried(serial_meter, tmp_path, stop):
    meter, port = serial_meter
    port.block, port.timeout = ON, True
    run = start(STEP, meter, tmp_path)
    assert port.entered.wait(2)
    assert run.poll(0)["output"] is None
    if stop:
        run.request("stop", {})
    port.release.set()
    final = finish(run)
    assert final["state"] == "error" and "mock timeout" in final["error"]
    assert final["output"] is False and final["outputVerified"]
    assert port.commands.count(ON) == 1 and READ not in port.commands
    assert port.commands[-2:] == [OFF, ":OUTP?"]


def test_pending_pause_and_stop_during_first_read_retains_it_without_telemetry(
    serial_meter, tmp_path
):
    meter, port = serial_meter
    port.block = READ
    run = start(STEP, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("pause", {})
    pending = run.poll(0)
    assert pending["count"] == 0 and pending["output"] is True
    assert not pending["outputVerified"] and pending["pausePending"]
    run.request("stop", {})
    assert run.poll(0)["state"] == "stopping"
    port.release.set()
    final = finish(run)
    assert port.commands[-3:] == [READ, OFF, ":OUTP?"]
    assert final["state"] == "stopped" and final["count"] == 1
    assert final["backupSaved"] and final["started"] and not final["backupError"]
    assert final["points"][0][:2] == (0.1, 1e-5)
    assert run.result.state == "stopped" and run.result.planned_total == 2


def test_stop_during_autorange_timeout_prevents_retry_and_followup(serial_meter, tmp_path):
    meter, port = serial_meter
    original = port.readline

    def arm_after_first_read():
        if port.commands[-1] == READ:
            port.block, port.timeout = AUTO, True
        return original()

    port.readline = arm_after_first_read
    run = start(STEP, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("stop", {})
    port.release.set()
    final = finish(run)
    # The query may have reached the instrument. No late reply can verify OFF.
    assert port.commands[-4:] == [READ, AUTO, OFF, OFF]
    assert final["state"] == "error" and final["count"] == 1
    assert final["output"] is None and not final["outputVerified"]
    assert "Output OFF unconfirmed" in final["error"]


@pytest.mark.parametrize("config", [STEP, FAST, CONTINUOUS])
def test_stop_during_configuration_cancels_pending_serial_commands(serial_meter, tmp_path, config):
    meter, port = serial_meter
    port.block = RANGE if config is FAST else ":SOUR:FUNC VOLT"
    port.timeout = True
    run = start(config, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("stop", {})
    port.release.set()
    final = finish(run)
    assert port.commands.count(port.block) == 1 and ON not in port.commands
    if config is FAST:
        assert final["state"] == "error" and not final["outputVerified"]
        assert final["output"] is None and port.commands[-2:] == [OFF, OFF]
    else:
        assert final["state"] == "stopped" and final["outputVerified"]


def test_serial_cancel_always_allows_off_and_rejects_short_write(serial_meter):
    meter, port = serial_meter
    meter.set_cancel_check(lambda: True)
    with pytest.raises(SerialCancelled):
        meter.output_on()
    with pytest.raises(SerialCancelled):
        meter.query(READ)
    with pytest.raises(SerialCancelled):
        meter.query(AUTO)
    meter.output_off()
    assert port.commands == ["*IDN?", OFF]
    meter.set_cancel_check(None)
    meter.configure_for_sweep(STEP)
    meter.set_source("VOLT", STEP.start)
    port.write = lambda data: len(data) - 1
    with pytest.raises(TimeoutError, match="Incomplete"):
        meter.output_on()


def test_retry_delay_is_interruptible(monkeypatch):
    sleeps = []
    monkeypatch.setattr("keith_ivt.services.serial_safety.time.sleep", sleeps.append)

    def timeout():
        raise TimeoutError("mock")

    with pytest.raises(SerialCancelled):
        SerialRetryPolicy(base_delay_s=0.5).run(timeout, cancelled=lambda: bool(sleeps))
    assert sleeps == [0.02]


@pytest.mark.parametrize("continuous", [True, False])
def test_fast_timestamps_include_pause_but_duration_budget_excludes_it(
    serial_meter, monkeypatch, continuous
):
    meter, port = serial_meter
    now = 0

    def advance(seconds):
        nonlocal now
        now += round(seconds * 1e9)

    def read():
        advance(0.01)
        return 0.1, 1e-5

    monkeypatch.setattr(sweep_runner, "_acquisition_clock_ns", lambda: now)
    monkeypatch.setattr(sweep_runner.time, "sleep", advance)
    meter.read_source_and_measure = read
    config = replace(FAST, continuous_time=continuous)
    result = SweepRunner(meter).run(
        config,
        should_pause=lambda: 10_000_000 <= now < 810_000_000,
        should_stop=lambda: now >= 830_000_000 if continuous else now >= 900_000_000,
    )
    assert [p.elapsed_s for p in result.points] == pytest.approx([0.01, 0.82, 0.83])
    assert len(result.pause_events) == 1
    assert result.pause_events[0] == pytest.approx({"start_s": 0.01, "end_s": 0.81})
    poll = Run(DeviceTrace(result, "test"), None).poll(0)
    assert poll["activeElapsedS"] == pytest.approx(0.03)
    assert poll["pauseEvents"] == result.pause_events and poll["elapsedBasis"] == "wall_clock"


@pytest.mark.parametrize("reply, expected", [(b"0.001", 0.001), (b"nan", None), (b"invalid", None)])
def test_fast_auto_snapshot_never_fabricates_live_range(serial_meter, reply, expected):
    meter, port = serial_meter
    port.responses[RANGE] = reply
    port.responses[READ] = b"0.00001"
    control = CurrentRangeControl()
    SweepRunner(meter).run(
        FAST, current_range_control=control, should_stop=lambda: port.commands.count(READ) == 2
    )
    state = control.snapshot()
    assert state.actual_range_A == expected
    assert state.provenance == ("unknown" if expected is None else "cached")
    assert port.commands.count(RANGE) == 1 and AUTO not in port.commands


def test_range_history_records_effective_point_and_invalidates_auto_cache(serial_meter):
    meter, port = serial_meter
    port.responses[READ] = b"0.00001"
    control = CurrentRangeControl()

    def change(point, index, total):
        if index == 1:
            port.responses[AUTO], port.responses[RANGE] = b"0", b"1e-6"
            control.request_fixed_range(1e-6, after_points=0)
        elif index == 2:
            port.responses[AUTO] = b"1"
            control.request_autorange(True, after_points=2)

    result = SweepRunner(meter).run(
        replace(FAST, continuous_time=True),
        current_range_control=control,
        on_point=change,
        should_stop=lambda: port.commands.count(READ) >= 3,
    )
    fixed, auto = result.range_events
    assert fixed["after_points"] == 1 and fixed["requested_after_points"] == 0
    assert fixed["range_A"] == 1e-6 and fixed["provenance"] == "configured"
    assert auto["after_points"] == 2 and auto["action"] == "autorange"
    assert auto["range_A"] is None and auto["provenance"] == "unknown"
    assert port.commands.count(RANGE) == 2  # initial snapshot and explicit fixed change
    port.responses[RANGE] = b"nan"
    with pytest.raises(ValueError, match="Invalid current range"):
        meter.get_current_range()


@pytest.mark.parametrize("command", [":SOUR:VOLT 0.2", READ])
def test_pause_acknowledged_before_next_read_and_resume_keeps_point_order(
    serial_meter, tmp_path, command
):
    meter, port = serial_meter
    port.block = command
    run = start(STEP, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("pause", {})
    assert run.poll(0)["pausePending"]
    port.release.set()
    assert run._paused.wait(2)
    paused = run.poll(0)
    assert paused["state"] == "paused" and paused["output"] is True
    assert paused["count"] == 1 and port.commands.count(READ) == 1
    run.request("resume", {})
    final = finish(run)
    assert final["state"] == "completed" and final["count"] == 2
    assert final["points"][0] == paused["points"][0]
    assert len(final["pauseEvents"]) == 1 and port.commands.count(ON) == 1


def test_explicit_autorange_readback_is_not_logged_as_two_changes(serial_meter):
    meter, port = serial_meter
    control = CurrentRangeControl()

    def switch(point, index, total):
        if index == 1:
            control.request_autorange(True, after_points=index)

    result = SweepRunner(meter).run(
        replace(STEP, auto_measure_range=False, measure_range=1e-5),
        current_range_control=control,
        on_point=switch,
    )
    (event,) = result.range_events
    assert event["after_points"] == 1 and event["action"] == "autorange"
    assert event["range_A"] == 0.001 and event["provenance"] == "telemetry"
    port.responses[AUTO] = b"+1"
    assert meter.get_current_autorange() is True
    port.responses[AUTO] = b"invalid"
    with pytest.raises(ValueError, match="Invalid current autorange"):
        meter.get_current_autorange()


def test_failed_range_command_invalidates_stale_fixed_range(serial_meter):
    meter, port = serial_meter
    control = CurrentRangeControl()
    control.request_fixed_range(1e-6)
    port.responses[READ] = b"0.00001"

    def fail(_):
        raise TimeoutError("mock range timeout")

    meter.set_current_range = fail
    config = replace(FAST, auto_measure_range=False, measure_range=0.001, continuous_time=True)
    result = SweepResult(config, [])
    with pytest.raises(RuntimeError, match="mock range timeout"):
        SweepRunner(meter).run(config, current_range_control=control, result_buffer=result)
    assert READ not in port.commands and OFF in port.commands
    assert control.snapshot().provenance == "unknown"
    assert control.snapshot().actual_range_A is None and not result.range_events
    assert "mock range timeout" in result.warnings[0]


def test_driver_plan_stop_during_initial_source_never_enables_output():
    from unittest.mock import Mock
    from keith_ivt.services.measurement_service import MeasurementService
    from keith_ivt.sweeps.plan import plan_from_config

    driver = Mock()
    result = MeasurementService(driver).run_plan(
        plan_from_config(STEP), should_stop=lambda: driver.set_source.called
    )
    assert not result
    driver.set_source.assert_called_once()
    driver.output_on.assert_not_called()
    driver.output_off.assert_called_once()


@pytest.mark.parametrize(
    "fault", ["", "source", "protection", "queue", "off", "identity", "function", "route", "sense"]
)
def test_resume_before_first_enable_requires_a_fresh_verification(serial_meter, tmp_path, fault):
    meter, port = serial_meter
    port.block = ":SYST:ERR?"
    run = start(STEP, meter, tmp_path)
    assert port.entered.wait(2)
    run.request("pause", {})
    port.release.set()
    assert run._paused.wait(2)
    assert not meter._enable_ready and ON not in port.commands
    n = len(port.commands)
    port.responses[":SOUR:VOLT:LEV?"] = b"0.2" if fault == "source" else b"0.1"
    if fault == "protection":
        port.responses[":SENS:CURR:PROT?"] = b"0.002"
    if fault == "queue":
        port.responses[":SYST:ERR?"] = b'-222,"Data out of range"'
    if fault == "off":
        port.responses[":OUTP?"] = b"1"
    if fault == "identity":
        port.responses["*IDN?"] = b"KEITHLEY INSTRUMENTS INC.,MODEL 2401,SECOND,1.0"
    if fault == "function":
        port.responses[":SOUR:FUNC?"] = b"CURR"
    if fault == "route":
        port.responses[":ROUT:TERM?"] = b"FRON"
    if fault == "sense":
        port.responses[":SYST:RSEN?"] = b"1"
    run.request("resume", {})
    result = finish(run)
    assert port.commands[n] == "*IDN?"
    if fault == "identity":
        assert port.commands[n:] == ["*IDN?"] and "identity" in result["error"]
    if fault:
        assert result["state"] == "error" and ON not in port.commands and not result["points"]
    else:
        assert result["state"] == "completed" and port.commands.count(ON) == 1
        assert port.commands[n : n + 9] == [
            "*IDN?",
            ":OUTP?",
            ":SOUR:FUNC?",
            ":ROUT:TERM?",
            ":SYST:RSEN?",
            ":SOUR:VOLT:LEV?",
            ":SENS:CURR:PROT?",
            ":SYST:ERR?",
            ON,
        ]


@pytest.mark.parametrize("failure", ["queue", "mode", "range", "protection", "stop"])
def test_failed_live_range_cannot_publish_success_or_accept_more_samples(
    serial_meter, tmp_path, failure
):
    from happymeasure.engine import storage

    meter, port = serial_meter
    port.responses[READ] = b"0.00001"
    port.block = READ
    run = start(replace(FAST, continuous_time=True), meter, tmp_path)
    assert port.entered.wait(2)
    run.request("range", {"action": "fixed", "value": 1e-6})
    port.responses[AUTO] = b"1" if failure == "mode" else b"0"
    port.responses[RANGE] = b"0.001" if failure == "range" else b"1e-6"
    if failure == "queue":
        port.responses[":SYST:ERR?"] = b'-222,"Data out of range"'
    if failure == "protection":
        port.responses[":SENS:CURR:PROT?"] = b"0.002"
    if failure == "stop":
        write = port.write

        def stop_after_write(data):
            size = write(data)
            if data.strip() == b":SENS:CURR:RANG 1e-06":
                run.request("stop", {})
            return size

        port.write = stop_after_write
    port.release.set()
    result = finish(run)
    assert result["count"] == port.commands.count(READ) == 1
    assert result["state"] == ("stopped" if failure == "stop" else "error")
    assert result["outputVerified"] and not result["rangeEvents"]
    assert run.control.snapshot().provenance == "unknown"
    (saved,) = storage.restore(tmp_path, storage.list_backups(tmp_path)[0])
    assert len(saved.points) == 1 and not saved.range_events
    assert "range" in " ".join(saved.warnings).lower()
    if failure == "stop":
        idx = port.commands.index(":SENS:CURR:RANG 1e-06")
        assert port.commands[idx + 1] == OFF


@pytest.mark.parametrize("adapter", ["generic", "keithley"])
def test_driver_plan_checks_identity_after_initial_pause(serial_meter, adapter):
    from keith_ivt.drivers.adapter import SourceMeterAdapter
    from keith_ivt.drivers.keithley2400_adapter import Keithley2400Driver
    from keith_ivt.services.measurement_service import MeasurementService
    from keith_ivt.sweeps.plan import plan_from_config

    meter, port = serial_meter
    if adapter == "generic":
        driver = SourceMeterAdapter(meter)
    else:
        driver = Keithley2400Driver()
        driver._driver = meter

    def pause():
        if b"SECOND" in port.responses["*IDN?"]:
            return False
        port.responses["*IDN?"] = b"KEITHLEY INSTRUMENTS INC.,MODEL 2401,SECOND,1.0"
        return True

    with pytest.raises(RuntimeError, match="identity"):
        MeasurementService(driver).run_plan(plan_from_config(STEP), should_pause=pause)
    assert port.commands[-1] == "*IDN?" and ON not in port.commands
