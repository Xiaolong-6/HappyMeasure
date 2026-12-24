from __future__ import annotations

import pytest
from serial.tools import list_ports

from keith_ivt import hardware_preflight
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.services import serial_discovery
from keith_ivt.services.serial_discovery import (
    SerialDiscoveryResult,
    available_serial_ports,
    discover_supported_serial_hardware,
    probe_serial_identity,
    supported_2400_identity,
)


@pytest.fixture
def serial_open(monkeypatch):
    """Run actual discovery and cleanup with only the OS port replaced."""
    events = []
    identities = []

    class Port:
        def __init__(self, *, port, **kwargs):
            assert port == "MOCK"
            self.is_open = True
            self.buf = bytearray()

        def write(self, data):
            cmd = data.decode().strip()
            events.append(cmd)
            if cmd == "*IDN?":
                self.buf.extend(identities.pop(0).encode() + b"\n")
            elif cmd == ":OUTP?":
                self.buf.extend(b"0\n")
            return len(data)

        def read(self, size):
            data = self.buf[:size]
            del self.buf[:size]
            return bytes(data)

        def close(self):
            self.is_open = False
            events.append("close")

    monkeypatch.setattr(serial_discovery, "available_serial_ports", lambda: ["MOCK"])
    monkeypatch.setattr("keith_ivt.instrument.serial_2400.serial.Serial", Port)
    return identities, events


@pytest.mark.parametrize("option", ["--auto", "MOCK"])
@pytest.mark.parametrize("other", ["OTHER,MODEL 2401,FAKE,KEITHLEY", "KEITHLEY,MODEL 2450,2401,A"])
def test_preflight_unknown_target_only_identified_then_closed(serial_open, option, other):
    identities, events = serial_open
    identities.append(other)
    assert hardware_preflight.main([option]) == 1
    assert events == ["*IDN?", "close"]


def test_preflight_checks_discovery_identity_again_on_reopen(serial_open):
    identities, events = serial_open
    identities.extend(["KEITHLEY,MODEL 2401,FAKE-1,A", "KEITHLEY,MODEL 2401,FAKE-2,A"])
    assert hardware_preflight.main(["--auto"]) == 1
    assert events == ["*IDN?", "close", "*IDN?", "close"]


@pytest.mark.parametrize("expected", [None, "KEITHLEY,MODEL 2401,FAKE-1,A"])
def test_serial_context_rejects_unknown_or_swapped_unit_without_cleanup_writes(
    serial_open, expected
):
    identities, events = serial_open
    identities.append("KEITHLEY,MODEL 2401,FAKE-2,A" if expected else "OTHER,MODEL 2401,FAKE,A")
    with pytest.raises(ValueError):
        with Keithley2400Serial("MOCK", expected_idn=expected):
            pytest.fail("Context opened with unverified identity")
    assert events == ["*IDN?", "close"]


def test_serial_context_reviews_meter_before_run_then_sends_off(serial_open):
    identities, events = serial_open
    expected = "KEITHLEY,MODEL 2401,FAKE-1,A"
    identities.append(expected)
    with Keithley2400Serial("MOCK", expected_idn=expected) as meter:
        assert meter.context_idn == expected
        assert events == ["*IDN?", ":OUTP?"]
    assert events == ["*IDN?", ":OUTP?", ":OUTP OFF", "close"]


def test_available_serial_ports_filters_blanks_and_degrades(monkeypatch) -> None:
    class Port:
        def __init__(self, device: str) -> None:
            self.device = device

    monkeypatch.setattr(list_ports, "comports", lambda: [Port("COM7"), Port(""), Port("COM9")])
    assert available_serial_ports() == ["COM7", "COM9"]

    def fail():
        raise RuntimeError("enumeration unavailable")

    monkeypatch.setattr(list_ports, "comports", fail)
    assert available_serial_ports() == []


def test_probe_serial_identity_uses_one_short_read_only_session(monkeypatch) -> None:
    captured: dict[str, object] = {}

    class FakeKeithley:
        def __init__(self, **kwargs) -> None:
            captured.update(kwargs)

        def connect(self):
            captured["entered"] = True
            return self

        def close(self) -> None:
            captured["closed"] = True

        def identify(self) -> str:
            return "KEITHLEY INSTRUMENTS INC.,MODEL 2400,123,1.0"

    monkeypatch.setattr(serial_discovery, "Keithley2400Serial", FakeKeithley)
    idn = probe_serial_identity("COM5", 19200)

    assert "MODEL 2400" in idn
    assert captured["port"] == "COM5"
    assert captured["baud_rate"] == 19200
    assert captured["timeout"] == serial_discovery.DISCOVERY_TIMEOUT_S
    assert captured["retry_policy"].max_attempts == 1
    assert captured["entered"] is True
    assert captured["closed"] is True


def test_discovery_prefers_current_port_at_selected_baud() -> None:
    calls: list[tuple[str, int]] = []

    def probe(port: str, baud: int) -> str:
        calls.append((port, baud))
        if (port, baud) == ("COM9", 57600):
            return "KEITHLEY INSTRUMENTS INC.,MODEL 2401,123,1.0"
        raise TimeoutError("no response")

    result = discover_supported_serial_hardware(
        preferred_port="COM9",
        preferred_baud=57600,
        ports=["COM3", "COM9"],
        probe=probe,
    )

    assert result == SerialDiscoveryResult(
        port="COM9",
        baud_rate=57600,
        idn="KEITHLEY INSTRUMENTS INC.,MODEL 2401,123,1.0",
        model="2401",
    )
    assert calls == [("COM9", 57600)]


def test_discovery_never_scans_alternate_baud_rates() -> None:
    calls: list[tuple[str, int]] = []

    def probe(port: str, baud: int) -> str:
        calls.append((port, baud))
        if port == "COM7" and baud == 9600:
            return "KEITHLEY INSTRUMENTS INC.,MODEL 2400,123,1.0"
        return "TEKTRONIX,OTHER,123,1.0"

    result = discover_supported_serial_hardware(
        preferred_baud=19200,
        ports=["COM4", "COM7"],
        probe=probe,
    )

    assert result is None
    assert calls == [("COM4", 19200), ("COM7", 19200)]
    assert supported_2400_identity("KEITHLEY INSTRUMENTS INC.,MODEL 2450,123,1.0") == (
        False,
        "2450",
    )


def test_discovery_uses_enumerated_ports_and_can_return_none(monkeypatch) -> None:
    monkeypatch.setattr(serial_discovery, "available_serial_ports", lambda: ["", "COM6"])
    calls: list[tuple[str, int]] = []

    def probe(port: str, baud: int) -> str:
        calls.append((port, baud))
        return "NOT-KEITHLEY,OTHER,0,0"

    result = discover_supported_serial_hardware(preferred_baud=9600, probe=probe)

    assert result is None
    assert calls == [("COM6", 9600)]


def test_preflight_cli_auto_detect_uses_selected_baud_only(monkeypatch, capsys) -> None:
    match = SerialDiscoveryResult(
        port="COM11",
        baud_rate=57600,
        idn="KEITHLEY INSTRUMENTS INC.,MODEL 2401,123,1.0",
        model="2401",
    )
    discovery_calls: list[dict[str, object]] = []

    class Result:
        port = "COM11"
        baud_rate = 57600
        idn = match.idn
        output_off_confirmed = True

    def discover(**kwargs):
        discovery_calls.append(kwargs)
        return match

    monkeypatch.setattr(hardware_preflight, "discover_supported_serial_hardware", discover)

    def preflight(port, baud, logger=None, expected_idn=None):
        assert expected_idn == match.idn
        return Result()

    monkeypatch.setattr(hardware_preflight, "run_keithley_preflight", preflight)

    code = hardware_preflight.main(["--baud", "57600"])
    out = capsys.readouterr().out

    assert code == 0
    assert discovery_calls == [{"preferred_port": None, "preferred_baud": 57600}]
    assert "Auto-detected Keithley 2401 on COM11 at selected baud 57600" in out
    assert "never auto-scans alternate baud rates" in out
    assert "PASS hardware preflight" in out
