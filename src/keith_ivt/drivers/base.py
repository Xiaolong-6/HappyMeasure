from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Protocol, runtime_checkable

from keith_ivt.drivers.series2400 import PROFILES

SUPPORTED_2400_MODELS = frozenset(PROFILES)


class SourceMode(str, Enum):
    VOLTAGE = "VOLT"
    CURRENT = "CURR"


class MeasureMode(str, Enum):
    CURRENT = "CURR"
    VOLTAGE = "VOLT"
    CAPACITANCE = "CAP"
    RESISTANCE = "RES"


class TerminalRoute(str, Enum):
    FRONT = "FRON"
    REAR = "REAR"


class SenseWiring(str, Enum):
    TWO_WIRE = "2W"
    FOUR_WIRE = "4W"


class MeasurementFamily(str, Enum):
    IV = "IV"
    CV = "CV"
    IVCV = "IVCV"


@dataclass(frozen=True)
class ConnectionProfile:
    resource: str = "COM3"
    baud_rate: int = 9600
    timeout_s: float = 5.0
    terminal: TerminalRoute = TerminalRoute.REAR
    sense_wiring: SenseWiring = SenseWiring.TWO_WIRE
    debug: bool = True


@dataclass(frozen=True)
class DriverCapabilities:
    name: str
    vendor: str = "unknown"
    model_family: str = "generic"
    supports_voltage_source: bool = True
    supports_current_source: bool = True
    supports_cv: bool = False
    supports_front_rear: bool = False
    supports_4wire: bool = True
    supports_fixed_range: bool = True
    supports_manual_output: bool = True
    supports_fast_acquisition: bool = False


def is_keithley_vendor(idn: str) -> bool:
    """Only field one identifies the manufacturer. Ignore serial and firmware text."""
    vendor = " ".join(str(idn or "").split(",", 1)[0].upper().split()).rstrip(".")
    return vendor in {"KEITHLEY", "KEITHLEY INSTRUMENTS", "KEITHLEY INSTRUMENTS INC"}


def instrument_model_from_idn(idn: str) -> str:
    """Return the normalized instrument model field from a SCPI ``*IDN?`` reply.

    Keithley replies are comma-separated and place the model in field 2.  Keep
    the parser deliberately conservative: a serial number or firmware field that
    merely contains ``2401`` must never enable the 2401-only Fast profile.
    """

    parts = [part.strip().upper() for part in str(idn or "").split(",")]
    if len(parts) < 2:
        return ""
    model = parts[1]
    if model.startswith("MODEL"):
        model = model[len("MODEL") :].strip()
    return model


def supports_fast_acquisition_for_idn(idn: str) -> bool:
    """Return whether Fast acquisition is validated for an *IDN? identity.

    Validated today: MODEL 2401 and the debug simulator profile. Other
    2400-series family members remain Standard-only until explicitly
    re-validated.
    """

    text = str(idn or "").upper()
    if text.startswith(("SIMULATED ", "SIMULATED,")):
        return True
    if not is_keithley_vendor(idn):
        return False
    return instrument_model_from_idn(idn) == "2401"


@dataclass(frozen=True)
class OutputState:
    enabled: bool
    source_mode: SourceMode | None = None
    source_value: float | None = None


@dataclass(frozen=True)
class DriverReadback:
    source_value: float
    measured_value: float
    timestamp_s: float | None = None


@runtime_checkable
class SMUDriver(Protocol):
    """Small hardware boundary for source-meter-like instruments.

    Future Keithley/Keysight/NI drivers should implement this protocol instead of
    being coupled to a particular UI or to a specific IV sweep runner.
    """

    capabilities: DriverCapabilities

    def connect(self, profile: ConnectionProfile) -> None: ...
    def disconnect(self) -> None: ...
    def identify(self) -> str: ...
    def reset(self) -> None: ...
    def configure_source_measure(
        self,
        source_mode: SourceMode,
        measure_mode: MeasureMode,
        compliance: float,
        nplc: float,
        delay_s: float = 0.0,
        autorange: bool = True,
        source_range: float | None = None,
        measure_range: float | None = None,
    ) -> None: ...
    def set_source(self, source_mode: SourceMode, value: float) -> None: ...
    def read(self) -> DriverReadback: ...
    def output_on(self) -> None: ...
    def output_off(self) -> None: ...
    def close(self) -> None: ...

    def __enter__(self) -> "SMUDriver": ...
    def __exit__(self, exc_type, exc, tb) -> None: ...
