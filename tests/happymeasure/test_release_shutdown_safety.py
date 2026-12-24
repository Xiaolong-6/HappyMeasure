from __future__ import annotations

import pytest

from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.services.hardware_preflight import run_keithley_preflight
from keith_ivt.services.serial_safety import SerialRetryPolicy


def test_output_off_write_failure_propagates() -> None:
    meter = Keithley2400Serial("COM_FAKE")

    def fail_off(_command: str) -> None:
        raise RuntimeError("off failed")

    meter.write = fail_off  # type: ignore[method-assign]
    with pytest.raises(RuntimeError, match="off failed"):
        meter.output_off()


def test_read_query_is_not_retried() -> None:
    meter = Keithley2400Serial(
        "COM_FAKE", retry_policy=SerialRetryPolicy(max_attempts=3, base_delay_s=0.0)
    )
    calls = 0

    def fail(_command: str) -> str:
        nonlocal calls
        calls += 1
        raise TimeoutError("read timeout")

    meter._query_once = fail  # type: ignore[method-assign]
    with pytest.raises(TimeoutError, match="read timeout"):
        meter.query(":READ?")
    assert calls == 1


def test_preflight_requires_reported_output_off(monkeypatch) -> None:
    class FakeInstrument:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def connect(self) -> None:
            pass

        def output_off(self) -> None:
            pass

        def query(self, command: str) -> str:
            assert command == ":OUTP?"
            return "1"

        def identify(self) -> str:
            return "KEITHLEY INSTRUMENTS INC.,MODEL 2401,123,B02"

        def close(self) -> None:
            pass

    monkeypatch.setattr("keith_ivt.services.hardware_preflight.Keithley2400Serial", FakeInstrument)
    with pytest.raises(RuntimeError, match="reported output state"):
        run_keithley_preflight("COM9")


def test_preflight_connect_failure_keeps_original_error(monkeypatch) -> None:
    class FakeInstrument:
        def __init__(self, *args, **kwargs) -> None:
            self.closed = False

        def connect(self) -> None:
            raise RuntimeError("port unavailable")

        def output_off(self) -> None:
            raise AssertionError("output_off must not run when connect failed")

        def close(self) -> None:
            self.closed = True

    monkeypatch.setattr("keith_ivt.services.hardware_preflight.Keithley2400Serial", FakeInstrument)
    with pytest.raises(RuntimeError, match="port unavailable"):
        run_keithley_preflight("COM9")
