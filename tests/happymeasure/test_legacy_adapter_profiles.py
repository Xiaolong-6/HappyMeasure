"""Both legacy plan adapters must enforce the same model constraints without hardware."""

from dataclasses import replace

import pytest

from keith_ivt.drivers.adapter import SourceMeterAdapter
from keith_ivt.drivers.base import ConnectionProfile, MeasureMode, SourceMode
from keith_ivt.drivers.keithley2400_adapter import Keithley2400Driver
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SweepConfig, SweepMode
from keith_ivt.services.measurement_service import MeasurementService
from keith_ivt.sweeps.plan import plan_from_config

CONFIG = SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 0.1, 0.1, 0.001)
PLAN = plan_from_config(CONFIG)
PROFILE = ConnectionProfile(resource="SYNTHETIC", debug=False)
ADAPTERS = (Keithley2400Driver, SourceMeterAdapter)
VOLTAGE, CURRENT = SourceMode.VOLTAGE, MeasureMode.CURRENT


class Peer(Keithley2400Serial):
    """Retain the actual ID parser, pre-enable checks and SCPI command ordering."""

    def __init__(self):
        super().__init__("SYNTHETIC")
        self.model = "2425"
        self.commands = []
        self.off = "0"
        self.closed = False
        self.fail_enable = False

    def connect(self):
        self.context_idn = None
        self.closed = False

    def close(self):
        self.closed = True

    def _query_once(self, command):
        self.commands.append(command)
        return {
            "*IDN?": f"KEITHLEY,MODEL {self.model},TEST,1.0",
            ":OUTP?": self.off,
            ":SENS:CURR:RANG?": "0.001",
            ":SENS:CURR:PROT?": "0.001",
            ":SYST:ERR?": '0,"No error"',
            ":SOUR:FUNC:SHAP?": "DC",
            ":READ?": "0,0.00001",
        }[command]

    def _write_once(self, command):
        self.commands.append(command)
        if self.fail_enable and command == ":OUTP ON":
            raise TimeoutError("Uncertain enable")

    def reset(self):
        self.write("*RST")


@pytest.fixture(params=ADAPTERS)
def pair(request, monkeypatch):
    peer = Peer()
    if request.param is Keithley2400Driver:
        monkeypatch.setattr(
            "keith_ivt.drivers.keithley2400_adapter.Keithley2400Serial",
            lambda **kw: peer,
        )
        return request.param(), peer
    return request.param(peer), peer


@pytest.mark.parametrize(
    "model", ["2400", "2400-LV", "2401", "2410", "2420", "2425", "2430", "2440"]
)
def test_profile_lifetime_and_normal_measurement(pair, model):
    driver, peer = pair
    peer.model = model
    assert not driver.capabilities.supports_fast_acquisition
    driver.connect(PROFILE)
    assert driver.identify() == f"KEITHLEY,MODEL {model},TEST,1.0"
    assert driver.capabilities.supports_fast_acquisition == (model == "2401")
    assert len(MeasurementService(driver).run_plan(PLAN)) == len(PLAN.values)
    assert peer.commands.count(":OUTP ON") == 1
    assert peer.commands[-1] == ":OUTP OFF"
    driver.disconnect()
    assert peer.closed and not driver.capabilities.supports_fast_acquisition
    peer.model = "2425"
    driver.connect(PROFILE)
    assert not driver.capabilities.supports_fast_acquisition
    with pytest.raises(RuntimeError, match="Configure"):
        driver.output_on()
    driver.close()


@pytest.mark.parametrize("model,off", [("2401X", "0"), ("2450", "0"), ("2401", "1")])
def test_bad_identity_or_unknown_output_closes_without_writes(pair, model, off):
    driver, peer = pair
    peer.model = model
    peer.off = off
    with pytest.raises((ValueError, RuntimeError), match="supported|OFF"):
        driver.connect(PROFILE)
    assert peer.closed and not driver.capabilities.supports_fast_acquisition
    with pytest.raises(RuntimeError, match="not connected"):
        driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1)
    with pytest.raises(RuntimeError, match="Configure"):
        driver.output_on()
    assert all(c.endswith("?") for c in peer.commands)


@pytest.mark.parametrize("adapter", ADAPTERS)
def test_open_but_unidentified_transport_never_configures_or_enables(adapter):
    peer = Peer()
    driver = adapter(peer)
    with pytest.raises(ValueError, match="Identify"):
        driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1)
    with pytest.raises(RuntimeError, match="Configure"):
        driver.output_on()
    assert not peer.commands


@pytest.mark.parametrize(
    "values,limit",
    [((0, -106, 0), 0.001), ((0, 22, 0), 2), ((0, float("nan")), 0.001)],
)
def test_late_bad_point_prevents_reset_and_first_output(pair, values, limit):
    driver, peer = pair
    driver.connect(PROFILE)
    peer.commands.clear()
    with pytest.raises(ValueError, match="cannot combine|finite"):
        MeasurementService(driver).run_plan(replace(PLAN, values=values, compliance=limit))
    assert peer.commands == []


@pytest.mark.parametrize(
    "failure", ["range", "source", "nonfinite", "function", "measure", "reset"]
)
def test_failed_change_invalidates_last_verified_setpoint(pair, failure):
    driver, peer = pair
    driver.connect(PROFILE)
    driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1)
    driver.set_source(VOLTAGE, 0.1)
    peer.commands.clear()
    if failure == "reset":
        driver.reset()
    else:
        with pytest.raises(
            (ValueError, RuntimeError), match="range|combine|finite|Configure|complementary"
        ):
            if failure == "range":
                driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1, measure_range=1e-6)
            elif failure == "source":
                driver.set_source(VOLTAGE, -106)
            elif failure == "nonfinite":
                driver.set_source(VOLTAGE, float("nan"))
            elif failure == "function":
                driver.set_source(SourceMode.CURRENT, 0)
            else:
                driver.configure_source_measure(VOLTAGE, MeasureMode.VOLTAGE, 0.001, 1)
        assert not peer.commands
    with pytest.raises(RuntimeError, match="Configure"):
        driver.output_on()
    with pytest.raises(RuntimeError, match="Missing"):
        driver.recheck_before_enable()
    assert ":OUTP ON" not in peer.commands


def test_uncertain_enable_attempts_off_on_disconnect(pair):
    driver, peer = pair
    driver.connect(PROFILE)
    driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1)
    driver.set_source(VOLTAGE, 0.1)
    peer.fail_enable = True
    with pytest.raises(TimeoutError, match="Uncertain"):
        driver.output_on()
    driver.close()
    assert peer.closed and peer.commands[-2:] == [":OUTP ON", ":OUTP OFF"]


def test_reconnect_discards_previous_authorization(pair):
    driver, peer = pair
    driver.connect(PROFILE)
    driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1)
    driver.set_source(VOLTAGE, 0.1)
    driver.connect(PROFILE)
    with pytest.raises(RuntimeError, match="Configure"):
        driver.output_on()
    with pytest.raises(RuntimeError, match="Configure"):
        driver.set_source(VOLTAGE, 0.1)
    assert ":OUTP ON" not in peer.commands


def test_busy_meter_blocks_reconfiguration(pair):
    driver, peer = pair
    driver.connect(PROFILE)
    peer.off = "1"
    with pytest.raises(RuntimeError, match="OFF"):
        driver.configure_source_measure(VOLTAGE, CURRENT, 0.001, 1)
    with pytest.raises(RuntimeError, match="Configure"):
        driver.output_on()
    assert all(c.endswith("?") for c in peer.commands)


def test_expected_identity_mismatch_never_commands_replacement(pair):
    driver, peer = pair
    peer.expected_idn = "KEITHLEY,MODEL 2425,OTHER,1.0"
    with pytest.raises(RuntimeError, match="identity"):
        driver.connect(PROFILE)
    assert peer.commands == ["*IDN?"]
    assert peer.closed and not driver.capabilities.supports_fast_acquisition
