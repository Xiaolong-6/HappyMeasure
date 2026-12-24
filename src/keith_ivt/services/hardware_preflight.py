from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.services.serial_discovery import supported_2400_identity
from keith_ivt.services.serial_safety import output_is_off as _output_is_off


@dataclass(frozen=True)
class HardwarePreflightResult:
    port: str
    baud_rate: int
    idn: str
    output_off_confirmed: bool


def run_keithley_preflight(
    port: str,
    baud_rate: int = 9600,
    *,
    logger: Callable[[str], None] | None = None,
    expected_idn: str | None = None,
) -> HardwarePreflightResult:
    """Minimal real-hardware safety preflight for Keithley 2400-family units.

    Identify this open handle before writing OFF. An automatic discovery
    result must still match after the port has been reopened.
    """

    def log(msg: str) -> None:
        if logger is not None:
            logger(msg)

    inst = Keithley2400Serial(port=port, baud_rate=baud_rate)
    recognized = False
    try:
        log(f"Opening serial port {port} at {baud_rate} baud")
        inst.connect()
        idn = inst.identify()
        if not supported_2400_identity(idn)[0] or (
            expected_idn is not None and idn != expected_idn
        ):
            raise RuntimeError("Unexpected instrument identity. Check the selected port and model.")
        recognized = True
        log(f"*IDN? -> {idn}")
        inst.output_off()
        output_state = inst.query(":OUTP?")
        if not _output_is_off(output_state):
            raise RuntimeError(
                f"Instrument reported output state {output_state!r} after OUTPUT OFF."
            )
        log(f"Output OFF verified by :OUTP? -> {output_state}")
        return HardwarePreflightResult(
            port=port,
            baud_rate=baud_rate,
            idn=idn,
            output_off_confirmed=True,
        )
    finally:
        try:
            if recognized:
                inst.output_off()
        finally:
            inst.close()
