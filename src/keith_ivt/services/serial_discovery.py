from __future__ import annotations

from dataclasses import dataclass
import re
from typing import TYPE_CHECKING, Callable, Iterable

from keith_ivt.drivers.base import (
    SUPPORTED_2400_MODELS,
    instrument_model_from_idn,
    is_keithley_vendor,
)
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.services.serial_safety import SerialRetryPolicy

if TYPE_CHECKING:
    from serial.tools.list_ports_common import ListPortInfo

# These are UI choices, not an automatic scan list. HappyMeasure never guesses
# alternate baud rates during discovery; the operator-selected baud is used.
APP_SUPPORTED_BAUD_RATES = (9600, 19200, 38400, 57600)
DISCOVERY_TIMEOUT_S = 0.45


@dataclass(frozen=True)
class SerialDiscoveryResult:
    port: str
    baud_rate: int
    idn: str
    model: str


def _port_description(port: ListPortInfo) -> str:
    """Keep only friendly OS labels. Never fall back to hardware IDs or USB serials."""
    device = str(port.device)
    suffix = f"({device})".casefold()
    serial = (getattr(port, "serial_number", None) or "").casefold()

    def label(value: str | None) -> str:
        text = " ".join((value or "").split())
        if text.casefold().endswith(suffix):
            text = text[: -len(suffix)].rstrip()
        if (
            text.casefold() in {"n/a", device.casefold()}
            or not text.isprintable()
            or (serial and serial in text.casefold())
            or re.search(r"\b(?:VID[_:]|PID[_:]|SER=|LOCATION=|SN[:=])|[\\/]", text, re.I)
        ):
            return ""
        return text[:96]

    name = label(getattr(port, "description", None))
    maker = label(getattr(port, "manufacturer", None))
    if name and maker and maker.casefold() not in name.casefold():
        return f"{name} ({maker})"
    return name or maker


def available_serial_ports(*, descriptions: dict[str, str] | None = None) -> list[str]:
    """Enumerate once, optionally collecting friendly labels from that same snapshot."""

    try:
        from serial.tools import list_ports

        ports = [port for port in list_ports.comports() if str(port.device).strip()]
    except Exception:
        return []
    if descriptions is not None:
        for port in ports:
            if label := _port_description(port):
                descriptions[str(port.device)] = label
    return [str(port.device) for port in ports]


def _ordered_unique(values: Iterable[str], preferred: str | None) -> list[str]:
    ordered: list[str] = []
    if preferred is not None:
        ordered.append(preferred)
    for value in values:
        if value not in ordered:
            ordered.append(value)
    return ordered


def probe_serial_identity(port: str, baud_rate: int) -> str:
    """Perform one short SCPI identity probe at an explicitly chosen baud.

    The probe sends only ``*IDN?``. It does not reset the instrument, alter
    source configuration, enable output, or acquire a reading.
    """

    retry_policy = SerialRetryPolicy(max_attempts=1, base_delay_s=0.0)
    # SourceMeter.__exit__ always writes OFF. Discovery must never run the
    # measurement cleanup path on an unidentified port.
    inst = Keithley2400Serial(
        port=port,
        baud_rate=int(baud_rate),
        timeout=DISCOVERY_TIMEOUT_S,
        retry_policy=retry_policy,
    )
    try:
        inst.connect()
        return inst.identify()
    finally:
        inst.close()


def supported_2400_identity(idn: str) -> tuple[bool, str]:
    model = instrument_model_from_idn(idn)
    return is_keithley_vendor(idn) and model in SUPPORTED_2400_MODELS, model


def discover_supported_serial_hardware(
    *,
    preferred_port: str | None = None,
    preferred_baud: int | None = None,
    ports: Iterable[str] | None = None,
    probe: Callable[[str, int], str] = probe_serial_identity,
) -> SerialDiscoveryResult | None:
    """Find a supported Keithley at one operator-selected baud rate.

    Only COM ports are scanned. HappyMeasure never tries alternative baud rates
    automatically because wrong RS-232 settings can be interpreted by the
    instrument as malformed SCPI and generate front-panel communication errors.
    """

    candidates = list(ports) if ports is not None else available_serial_ports()
    ordered_ports = _ordered_unique(candidates, preferred_port)
    baud_rate = int(preferred_baud) if preferred_baud is not None else 9600

    for port in ordered_ports:
        if not str(port).strip():
            continue
        try:
            idn = probe(str(port), baud_rate)
        except Exception:
            continue
        supported, model = supported_2400_identity(idn)
        if supported:
            return SerialDiscoveryResult(
                port=str(port),
                baud_rate=baud_rate,
                idn=idn,
                model=model,
            )
    return None
