"""Model-specific DC limits for verified standard Series 2400 serial identities.

Keithley 2400S-900-01 Rev K, tables 3-1, 3-2 and 6-1, figures 6-3 through
6-7 and sections 18-62, 18-68. These bounds cannot qualify a particular
load, wiring, duty cycle, thermal environment or operation as a power sink.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
from types import MappingProxyType
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from keith_ivt.models import SweepConfig


def _full_scale(nominal: float) -> float:
    # 2410's 1 kV range is the only DC exception in table 3-2.
    return 1100.0 if nominal == 1000 else round(nominal * 1.05, 14)


def _nominal(model: str, kind: str, value: float, options: tuple[float, ...], unit: str) -> float:
    # Permit round-off from unit conversion, never round to another range.
    for option in options:
        if math.isclose(value, option, rel_tol=1e-12):
            return option
    choices = ", ".join(f"{r:g}" for r in options)
    raise ValueError(
        f"Keithley {model} fixed {kind} range must be one of {choices} {unit}, or Auto."
    )


@dataclass(frozen=True)
class DCProfile:
    volts: tuple[float, ...]
    amps: tuple[float, ...]
    # Union of source/compliance rectangles in V, A. Independent maxima
    # or a single power limit admit combinations the meter cannot produce.
    limits: tuple[tuple[float, float], ...]

    def measurement_ranges(self, voltage_source: bool, compliance: float) -> tuple[float, ...]:
        choices = self.amps if voltage_source else self.volts
        for i, nominal in enumerate(choices):
            if compliance <= _full_scale(nominal):
                return choices[: i + 1]
        return ()

    def validate(self, model: str, config: SweepConfig, peak: float) -> float | None:
        """Check the entire DC program. Return any tighter fixed-range clamp."""
        if (config.fast_acquisition or config.custom_acquisition) and model != "2401":
            raise ValueError("Fast and Custom require a validated MODEL 2401 or simulator.")
        voltage_source = config.source_scpi == "VOLT"
        source, measure = ("V", "A") if voltage_source else ("A", "V")
        source_options = self.volts if voltage_source else self.amps
        measure_options = self.amps if voltage_source else self.volts
        minimum = measure_options[0] / 1000
        limit = config.compliance
        if not (minimum <= limit <= _full_scale(measure_options[-1])):
            raise ValueError(
                f"Keithley {model} compliance must be between {minimum:g} and "
                f"{_full_scale(measure_options[-1]):g} {measure}."
            )
        required = abs(peak)
        if not config.auto_source_range:
            selected = _nominal(model, "source", config.source_range, source_options, source)
            if required > selected and not math.isclose(required, selected, rel_tol=1e-12):
                raise ValueError(f"Keithley {model} setpoint exceeds the fixed source range.")
            required = selected
        voltage, current = (required, limit) if voltage_source else (limit, required)
        if not any(voltage <= v and current <= a for v, a in self.limits):
            raise ValueError(
                f"Keithley {model} cannot combine {voltage:g} V and {current:g} A in DC mode. "
                "Check source, fixed range and compliance."
            )
        if not config.auto_measure_range:
            feasible = self.measurement_ranges(voltage_source, limit)
            nominal = _nominal(model, "measure", config.measure_range, feasible, measure)
            clamp = _full_scale(nominal)
            if clamp < limit:
                return clamp
        return None


_LOW_I = (1e-6, 10e-6, 100e-6, 1e-3, 10e-3, 100e-3, 1.0)
_HIGH_I = (10e-6, 100e-6, 1e-3, 10e-3, 100e-3, 1.0, 3.0)
_LOW_V = (0.2, 2.0, 20.0)
_LV = DCProfile(_LOW_V, _LOW_I, ((21, 1.05),))
_DC100 = DCProfile((*_LOW_V, 100), _HIGH_I, ((21, 3.15), (105, 1.05)))
PROFILES = MappingProxyType(
    {
        "2400": DCProfile((*_LOW_V, 200), _LOW_I, ((21, 1.05), (210, 0.105))),
        "2400-LV": _LV,
        "2401": _LV,
        "2410": DCProfile(
            (*_LOW_V, 1000),
            (1e-6, 10e-6, 100e-6, 1e-3, 20e-3, 100e-3, 1.0),
            ((21, 1.05), (1100, 0.021)),
        ),
        "2420": DCProfile((*_LOW_V, 60), _HIGH_I, ((21, 3.15), (63, 1.05))),
        "2425": _DC100,
        "2430": _DC100,
        "2440": DCProfile((0.2, 2.0, 10.0, 40.0), (*_HIGH_I[:-1], 5.0), ((10.5, 5.25), (42, 1.05))),
    }
)
