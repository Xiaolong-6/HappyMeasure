"""Standard series DC tests. The fake serial peer has no hardware access."""

from dataclasses import replace
from types import SimpleNamespace

import pytest

from happymeasure.engine import session as engine
from happymeasure.engine.session import Session
from keith_ivt.core.current_range import CurrentRangeControl
from keith_ivt.core.sweep_runner import SweepRunner
from keith_ivt.drivers.base import SUPPORTED_2400_MODELS, supports_fast_acquisition_for_idn
from keith_ivt.drivers.series2400 import PROFILES
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SweepConfig, SweepMode, SweepResult
from keith_ivt.services.serial_discovery import supported_2400_identity

MODELS = ("2400", "2400-LV", "2401", "2410", "2420", "2425", "2430", "2440")
BASE = dict(
    mode="VOLT",
    start=0.0,
    stop=0.1,
    step=0.1,
    compliance=1e-3,
    debug=False,
    port="COM8",
    baud_rate=9600,
)
CFG = SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 0.1, 0.1, 1e-3)


@pytest.fixture
def peer(tmp_path, monkeypatch):
    state = SimpleNamespace(model="2425", calls=[], shape="DC", measured_range="0.001")

    def reply(_meter, cmd):
        state.calls.append(cmd)
        return {
            "*IDN?": f"KEITHLEY INSTRUMENTS INC.,MODEL {state.model},FAKE-456,A",
            ":OUTP?": "0",
            ":SOUR:FUNC:SHAP?": state.shape,
            ":SENS:CURR:RANG?": state.measured_range,
            ":SENS:CURR:RANG:AUTO?": "1",
            ":SENS:CURR:PROT?": "0.001",
            ":SYST:ERR?": '0,"No error"',
            ":SOUR:FUNC?": "VOLT",
            ":ROUT:TERM?": "REAR",
            ":SYST:RSEN?": "0",
            ":SOUR:VOLT:LEV?": "0",
            ":READ?": "0,1e-6",
        }[cmd]

    monkeypatch.setattr(engine, "available_serial_ports", lambda: ["COM8"])
    monkeypatch.setattr(Keithley2400Serial, "connect", lambda self: None)
    monkeypatch.setattr(Keithley2400Serial, "query", reply)
    monkeypatch.setattr(Keithley2400Serial, "reset", lambda self: state.calls.append("*RST"))
    monkeypatch.setattr(
        Keithley2400Serial, "_write_once", lambda self, cmd: state.calls.append(cmd)
    )
    session = Session(tmp_path)
    state.session = session
    state.connect = lambda: session.dispatch(dict(op="connect", config=BASE))
    yield state
    session.shutdown()


@pytest.mark.parametrize("model", MODELS)
def test_standard_run_and_range_controls_are_bound_to_identified_model(peer, model):
    assert set(MODELS) == SUPPORTED_2400_MODELS
    peer.model = model
    device = peer.connect()
    assert device["model"] == model and "FAKE" not in str(device)
    assert device["fast"] == (model == "2401")
    assert device["currentRangesA"] == list(PROFILES[model].amps)
    assert device["voltageRangesV"] == list(PROFILES[model].volts)
    assert peer.calls == ["*IDN?", ":OUTP?"]
    start = peer.session.dispatch(dict(op="start", config=BASE, confirmHardware=True))
    run = peer.session.runs[start["runId"]]
    run.worker.join(2)
    result = run.poll(0)
    assert result["state"] == "completed" and result["count"] == 2, result
    assert result["outputVerified"] and not result["output"]
    assert result["range"]["allowedRangesA"] == ([1e-6] if model in MODELS[:4] else []) + [
        1e-5,
        1e-4,
        1e-3,
    ]
    assert peer.calls.count(":OUTP ON") == 1 and peer.calls[-1] == ":OUTP?"
    assert (":SOUR:FUNC:SHAP?" in peer.calls) == (model == "2430")


@pytest.mark.parametrize("bad", ["2425A", "2400-LV2", "2401-C", "2450", "2430 PULSE", "2425/2401"])
def test_unrecognized_suffixes_do_not_enable_a_profile(bad):
    for idn in (f"KEITHLEY,MODEL {bad},2401,1", "OTHER,MODEL 2425,KEITHLEY,1"):
        assert not supported_2400_identity(idn)[0] and not supports_fast_acquisition_for_idn(idn)


@pytest.mark.parametrize(
    "overrides",
    [
        dict(stop=106, step=106),
        dict(sweep_kind="TIME", continuous_time=True, constant_value=-106),
        dict(sweep_kind="TIME", duration_s=1, constant_value=22, compliance=2),
        dict(sweep_kind="ADAPTIVE", adaptive_logic="values = [0, -110, 0]"),
        dict(compliance=1e-9),
        dict(auto_source_range=False, source_range=10),
        dict(auto_source_range=False, source_range=100, compliance=2),
        dict(auto_measure_range=False, measure_range=1e-6),
        dict(auto_measure_range=False, measure_range=1e-2),
        dict(sweep_kind="TIME", fast_acquisition=True),
        dict(sweep_kind="TIME", custom_acquisition=True),
    ],
)
def test_bad_plan_cannot_reach_serial_or_create_a_trace(peer, overrides):
    peer.connect()
    peer.calls.clear()
    config = dict(BASE, **overrides)
    for op in ("preview", "start"):
        with pytest.raises(ValueError, match="Keithley 2425|MODEL 2401"):
            peer.session.dispatch(dict(op=op, config=config, confirmHardware=True))
    assert not peer.calls and not peer.session.runs


def test_preview_exposes_lower_range_clamp_only_for_matching_meter(peer):
    peer.connect()
    config = dict(BASE, auto_measure_range=False, measure_range=10e-6)
    plan = peer.session.dispatch(dict(op="preview", config=config))
    assert plan["rangeCompliance"] == 10.5e-6 and config["compliance"] == 0.001
    for extra in (dict(port="COM9"), dict(debug=True), dict(auto_measure_range=True)):
        assert "rangeCompliance" not in peer.session.dispatch(
            dict(op="preview", config=dict(config, **extra))
        )
    peer.session.dispatch({"op": "disconnect"})
    assert "rangeCompliance" not in peer.session.dispatch(dict(op="preview", config=config))


@pytest.mark.parametrize(
    "model,volts,amps",
    [
        ("2400", 210, 0.105),
        ("2400-LV", 21, 1.05),
        ("2401", 21, 1.05),
        ("2410", 1100, 0.021),
        ("2420", 63, 1.05),
        ("2425", 105, 1.05),
        ("2430", 21, 3.15),
        ("2440", 10.5, 5.25),
    ],
)
def test_both_polarities_and_both_source_directions(model, volts, amps):
    profile = PROFILES[model]
    for mode, limit, level in (
        (SweepMode.VOLTAGE_SOURCE, amps, volts),
        (SweepMode.CURRENT_SOURCE, volts, amps),
    ):
        cfg = replace(CFG, mode=mode, compliance=limit)
        assert profile.validate(model, cfg, -level) is None
        for sign in (-1, 1):
            with pytest.raises(ValueError):
                profile.validate(model, cfg, sign * (level + 0.001))
        with pytest.raises(ValueError):
            profile.validate(model, replace(cfg, compliance=limit + 0.001), level)


def test_ranges_and_minimum_protection_are_not_interchangeable():
    assert 0.02 in PROFILES["2410"].amps and 0.01 not in PROFILES["2410"].amps
    assert 10 in PROFILES["2440"].volts and 20 not in PROFILES["2440"].volts
    for model in MODELS:
        profile = PROFILES[model]
        for mode, minimum in (
            (SweepMode.CURRENT_SOURCE, 2e-4),
            (SweepMode.VOLTAGE_SOURCE, 1e-9 if model in MODELS[:4] else 1e-8),
        ):
            cfg = replace(CFG, mode=mode, compliance=minimum)
            assert profile.validate(model, cfg, 0) is None
            with pytest.raises(ValueError):
                profile.validate(model, replace(cfg, compliance=minimum * 0.99), 0)
    with pytest.raises(ValueError, match="source range"):
        PROFILES["2401"].validate(
            "2401", replace(CFG, auto_source_range=False, source_range=0.2), 0.21
        )


def test_dc_check_repeated_on_resume_before_output(peer):
    peer.model = "2430"
    peer.connect()
    meter = peer.session.meter
    meter.configure_for_sweep(CFG)
    meter.set_source("VOLT", 0)
    peer.shape = "PULS"
    with pytest.raises(RuntimeError, match="DC mode"):
        meter.recheck_before_enable(CFG)
    with pytest.raises(RuntimeError, match="verify compliance"):
        meter.output_on()
    assert ":OUTP ON" not in peer.calls


def test_unknown_shape_aborts_before_first_enable(peer):
    peer.model = "2430"
    peer.shape = "UNKNOWN"
    peer.connect()
    with pytest.raises(RuntimeError, match="DC mode"):
        SweepRunner(peer.session.meter).run(CFG)
    assert ":OUTP ON" not in peer.calls and ":OUTP OFF" in peer.calls


def test_unidentified_and_over_limit_plans_fail_before_reset(peer):
    meter = Keithley2400Serial("FAKE")
    with pytest.raises(ValueError, match="Identify"):
        SweepRunner(meter).run(CFG)
    peer.connect()
    peer.calls.clear()
    with pytest.raises(ValueError, match="cannot combine"):
        SweepRunner(peer.session.meter).run(replace(CFG, stop=200, step=100))
    assert peer.calls == []


def test_worker_lock_rechecks_latest_readback_before_range_writes(peer):
    peer.connect()
    meter = peer.session.meter
    control = CurrentRangeControl()
    control.request_lock_current()
    peer.measured_range = "0.000001"
    with pytest.raises(RuntimeError, match="unavailable"):
        SweepRunner(meter)._apply_current_range_actions(
            CFG, control, 0, None, None, SweepResult(CFG, [])
        )
    assert peer.calls[-1] == ":SENS:CURR:RANG?"
    meter.validate_live_range(1e-5, 0.001)


def test_live_range_wire_type_and_lock_cannot_bypass_profile(peer, tmp_path, monkeypatch):
    from happymeasure.engine.run import Run
    from keith_ivt.core.current_range import CurrentRangeState
    from keith_ivt.data.dataset_store import DeviceTrace

    peer.connect()
    run = Run(DeviceTrace(SweepResult(replace(CFG, compliance=1.0), []), "test"), total=2)
    # Inspect the incoming commands before the worker gets a chance to drain them.
    monkeypatch.setattr(run, "_measure", lambda *_: None)
    run.start(peer.session.meter, tmp_path)
    run.worker.join(2)
    for value in (True, "1", 1e-6, 3.0, None):
        with pytest.raises(ValueError):
            run._range({"action": "fixed", "value": value})
    run.control.update_state(CurrentRangeState(actual_range_A=1e-6))
    with pytest.raises(ValueError):
        run._range({"action": "lock"})
    assert run.control.drain_actions() == []
    run._range({"action": "fixed", "value": 1})
    assert run.control.drain_actions()[0].value == 1
    run.control.update_state(CurrentRangeState(actual_range_A=1e-3))
    run._range({"action": "lock"})
    assert run.control.drain_actions()[0].kind == "lock_current"
