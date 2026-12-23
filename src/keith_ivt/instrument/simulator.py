from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass

from keith_ivt.drivers.base import (
    ConnectionProfile,
    DriverCapabilities,
    DriverReadback,
    MeasureMode,
    SourceMode,
)
from keith_ivt.core.current_range import CURRENT_RANGE_OPTIONS_A
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.models import SweepConfig


@dataclass(frozen=True)
class SimulatorFaultProfile:
    """Deterministic fault-injection switches for hardware-path tests.

    The default profile is inert. Tests can opt into specific failures without
    changing normal debug simulator behavior seen by users.  One-based call
    indexes are used for read/set-source triggers because they map naturally to
    sweep point numbers.
    """

    connect_error: str | None = None
    reset_error: str | None = None
    configure_error: str | None = None
    output_on_error: str | None = None
    output_off_error: str | None = None
    set_source_error_at: int | None = None
    read_error_at: int | None = None
    nan_read_at: int | None = None
    inf_read_at: int | None = None


@dataclass(frozen=True)
class DebugDeviceModel:
    name: str
    resistance_ohm: float = 10_000.0
    noise_fraction: float = 0.002
    kind: str = "linear"


TIMING_MODEL = "TIME Fast timing (simulated serial)"


DEBUG_DEVICE_MODELS: dict[str, DebugDeviceModel] = {
    "Linear resistor 10 kΩ": DebugDeviceModel("Linear resistor 10 kΩ", 10_000.0, 0.002, "linear"),
    "Low resistance 100 Ω": DebugDeviceModel("Low resistance 100 Ω", 100.0, 0.003, "linear"),
    "High resistance 10 MΩ": DebugDeviceModel(
        "High resistance 10 MΩ", 10_000_000.0, 0.01, "linear"
    ),
    TIMING_MODEL: DebugDeviceModel(TIMING_MODEL),
    "Noisy photodetector": DebugDeviceModel(
        "Noisy photodetector", 250_000.0, 0.05, "photodetector"
    ),
    "Diode-like nonlinear": DebugDeviceModel("Diode-like nonlinear", 1_000.0, 0.01, "diode"),
}


def debug_model_names() -> list[str]:
    return list(DEBUG_DEVICE_MODELS.keys())


class SimulatedKeithley(SourceMeter):
    """Debug device for UI and workflow testing without hardware."""

    def __init__(
        self,
        resistance_ohm: float = 10_000.0,
        noise_fraction: float = 0.002,
        model_name: str | None = None,
        fault_profile: SimulatorFaultProfile | None = None,
    ):
        model = DEBUG_DEVICE_MODELS.get(
            model_name or "", DEBUG_DEVICE_MODELS["Linear resistor 10 kΩ"]
        )
        self.model = model
        self.resistance_ohm = resistance_ohm if model_name is None else model.resistance_ohm
        self.noise_fraction = noise_fraction if model_name is None else model.noise_fraction
        self.fault_profile = fault_profile or SimulatorFaultProfile()
        self.events: list[str] = []
        self._last_source = 0.0
        self._config: SweepConfig | None = None
        self._is_open = False
        self._output = False
        self._set_source_count = 0
        self._read_count = 0
        self._current_autorange = True
        self._current_range_A = 1e-6
        self._last_current_range_change_s: float | None = None
        self._forced_autorange_ranges: dict[int, float] = {}

    def connect(self) -> None:
        self.events.append("connect")
        if self.fault_profile.connect_error:
            raise RuntimeError(self.fault_profile.connect_error)
        self._is_open = True

    def close(self) -> None:
        self.events.append("close")
        self._is_open = False

    def identify(self) -> str:
        return f"SIMULATED,KEITHLEY-2400,DEBUG,{self.model.name},0.1"

    def reset(self) -> None:
        self.events.append("reset")
        if self.fault_profile.reset_error:
            raise RuntimeError(self.fault_profile.reset_error)
        self._last_source = 0.0
        self._output = False
        self._set_source_count = 0
        self._read_count = 0

    def configure_for_sweep(self, config: SweepConfig) -> None:
        self.events.append("configure")
        if self.fault_profile.configure_error:
            raise RuntimeError(self.fault_profile.configure_error)
        self._config = config
        self._current_autorange = bool(config.auto_measure_range)
        if (
            config.measure_scpi == "CURR"
            and not self._current_autorange
            and config.measure_range > 0
        ):
            self._set_current_range_internal(config.measure_range)

    def set_source(self, source_cmd: str, value: float) -> None:
        self._set_source_count += 1
        self.events.append(f"set_source:{value}")
        if self.fault_profile.set_source_error_at == self._set_source_count:
            raise RuntimeError(f"simulated set_source failure at point {self._set_source_count}")
        self._last_source = self._apply_source_range(value)

    def read_source_and_measure(self) -> tuple[float, float]:
        self._read_count += 1
        self.events.append("read")
        if self.fault_profile.read_error_at == self._read_count:
            raise RuntimeError(f"simulated read failure at point {self._read_count}")
        if self.fault_profile.nan_read_at == self._read_count:
            return self._last_source, float("nan")
        if self.fault_profile.inf_read_at == self._read_count:
            return self._last_source, float("inf")
        nplc_delay = 0.03
        if self._config is not None:
            nplc_delay = min(0.25, max(0.005, float(self._config.nplc) / 50.0))
        if self.model.name == TIMING_MODEL:
            # Approximate the repeated waits of a short 57,600 baud ASCII
            # read. A single sleep misses the interpreter contention between
            # successive byte reads. OS scheduling affects the actual delay.
            response_ready = time.perf_counter() + nplc_delay + 0.003
            time.sleep(nplc_delay)
            for _ in range(14):
                remaining = response_ready - time.perf_counter()
                time.sleep(max(0.0, min(10 / 57_600, remaining)))
        else:
            time.sleep(nplc_delay)
        if self._config is None:
            raise RuntimeError("Simulator not configured.")
        self._maybe_update_autorange_current_range()
        if self._config.source_scpi == "VOLT":
            ideal = self._current_from_voltage(self._last_source)
            noise_floor = 1e-9 if self.noise_fraction > 0 else 0.0
            measured = ideal + random.gauss(
                0.0,
                abs(ideal) * self._nplc_noise_fraction() + noise_floor / self._nplc_noise_gain(),
            )
            measured = self._apply_measure_range(measured)
            measured = self._apply_compliance(measured)
        else:
            ideal = self._voltage_from_current(self._last_source)
            noise_floor = 1e-6 if self.noise_fraction > 0 else 0.0
            measured_raw = ideal + random.gauss(
                0.0,
                abs(ideal) * self._nplc_noise_fraction() + noise_floor / self._nplc_noise_gain(),
            )
            measured = self._apply_measure_range(measured_raw)
            measured = self._apply_compliance(measured)
            source_readback = self._last_source
            if self.model.kind == "diode":
                # In current-source mode the simulator should still produce a
                # diode I-V curve.  If a requested current is outside what the
                # diode can support before voltage compliance, report the actual
                # diode current at the measured voltage rather than the impossible
                # command current.  Keep linear/photodetector current-source
                # readback compatible with earlier tests: source_value remains the
                # clipped source command and measured_value carries the voltage.
                source_readback = self._current_from_voltage(measured)
            return source_readback, measured
        return self._last_source, measured

    def _nplc_noise_gain(self) -> float:
        if self._config is None:
            return 1.0
        return max(0.1, math.sqrt(max(float(self._config.nplc), 0.01)))

    def _nplc_noise_fraction(self) -> float:
        return self.noise_fraction / self._nplc_noise_gain()

    def _apply_source_range(self, value: float) -> float:
        if self._config is None or self._config.auto_source_range or self._config.source_range <= 0:
            return value
        limit = abs(float(self._config.source_range))
        return max(-limit, min(limit, value))

    def _apply_measure_range(self, value: float) -> float:
        if self._config is None:
            return value
        if self._config.measure_scpi != "CURR":
            if self._config.auto_measure_range or self._config.measure_range <= 0:
                return value
            limit = abs(float(self._config.measure_range))
            return max(-limit, min(limit, value))
        if self._current_autorange or self._current_range_A <= 0:
            return value
        limit = abs(float(self._current_range_A))
        return max(-limit, min(limit, value))

    def _set_current_range_internal(self, range_A: float) -> None:
        new_range = abs(float(range_A))
        if new_range <= 0:
            raise ValueError("Current range must be positive.")
        if abs(new_range - self._current_range_A) > max(1e-15, abs(self._current_range_A) * 1e-6):
            self._last_current_range_change_s = time.monotonic()
        self._current_range_A = new_range

    def _nearest_supported_current_range(self, current_A: float) -> float:
        target = max(abs(float(current_A)) * 1.2, CURRENT_RANGE_OPTIONS_A[0])
        for option in CURRENT_RANGE_OPTIONS_A:
            if option >= target:
                return option
        return CURRENT_RANGE_OPTIONS_A[-1]

    def _maybe_update_autorange_current_range(self) -> None:
        if not self._current_autorange:
            return
        if self._read_count in self._forced_autorange_ranges:
            self._set_current_range_internal(self._forced_autorange_ranges.pop(self._read_count))
            return
        if self._config is None or self._config.source_scpi != "VOLT":
            return
        self._set_current_range_internal(
            self._nearest_supported_current_range(self._current_from_voltage(self._last_source))
        )

    def _apply_compliance(self, value: float) -> float:
        if self._config is None or self._config.compliance <= 0:
            return value
        limit = abs(float(self._config.compliance))
        return max(-limit, min(limit, value))

    def _diode_current_at_voltage(self, voltage: float) -> float:
        # Smooth toy diode model with a small shunt path.  Keep the exponential
        # numerically safe, but do not clamp the voltage itself: current-source
        # sweeps need the reverse shunt branch to remain invertible until the
        # configured voltage compliance is reached.
        v = float(voltage)
        exponent = max(-50.0, min(50.0, v / 0.055))
        return 1e-9 * (math.exp(exponent) - 1.0) + v / 1_000_000.0

    def _diode_voltage_search_bounds(self) -> tuple[float, float]:
        limit = 10.0
        if self._config is not None and self._config.compliance > 0:
            limit = max(0.1, abs(float(self._config.compliance)))
        return -limit, limit

    def _current_from_voltage(self, voltage: float) -> float:
        if self.model.kind == "diode":
            return self._diode_current_at_voltage(voltage)
        if self.model.kind == "photodetector":
            photocurrent = -2e-6
            return voltage / self.resistance_ohm + photocurrent
        return voltage / self.resistance_ohm

    def _voltage_from_current(self, current: float) -> float:
        if self.model.kind == "diode":
            # Current-source diode simulation must invert the same I(V) curve
            # used by voltage-source mode.  Search only within the configured
            # voltage-compliance window; unreachable command currents are handled
            # by read_source_and_measure() as compliance-limited actual current.
            target = float(current)
            lo, hi = self._diode_voltage_search_bounds()
            for _ in range(80):
                mid = (lo + hi) / 2.0
                if self._diode_current_at_voltage(mid) < target:
                    lo = mid
                else:
                    hi = mid
            return (lo + hi) / 2.0
        if self.model.kind == "photodetector":
            dark_offset = 2e-6
            return (current + dark_offset) * self.resistance_ohm
        return current * self.resistance_ohm

    def output_on(self) -> None:
        self.events.append("output_on")
        if self.fault_profile.output_on_error:
            raise RuntimeError(self.fault_profile.output_on_error)
        self._output = True

    def output_off(self) -> None:
        self.events.append("output_off")
        if self.fault_profile.output_off_error:
            raise RuntimeError(self.fault_profile.output_off_error)
        self._output = False

    def get_current_autorange(self) -> bool:
        return bool(self._current_autorange)

    def set_current_autorange(self, enabled: bool) -> None:
        self.events.append(f"set_current_autorange:{bool(enabled)}")
        self._current_autorange = bool(enabled)

    def get_current_range(self) -> float:
        return float(self._current_range_A)

    def set_current_range(self, range_A: float) -> None:
        self.events.append(f"set_current_range:{float(range_A):.12g}")
        self._current_autorange = False
        self._set_current_range_internal(range_A)

    def force_autorange_current_range_on_read(self, read_index: int, range_A: float) -> None:
        self._forced_autorange_ranges[int(read_index)] = float(range_A)

    @property
    def last_current_range_change_s(self) -> float | None:
        return self._last_current_range_change_s

    # === SMUDriver Protocol Compatibility Methods ===
    # These methods allow SimulatedKeithley to be used with new SMUDriver-based code

    @property
    def capabilities(self) -> DriverCapabilities:
        """SMUDriver compatibility: expose driver capabilities."""
        return DriverCapabilities(
            name="Debug simulator",
            vendor="HappyMeasure",
            model_family="generic-sim",
            supports_voltage_source=True,
            supports_current_source=True,
            supports_cv=False,
            supports_front_rear=False,
            supports_4wire=True,
            supports_fixed_range=True,
            supports_manual_output=True,
            supports_fast_acquisition=True,
        )

    def connect_profile(self, profile: ConnectionProfile) -> None:
        """SMUDriver compatibility: connect with profile (legacy connect() takes no args)."""
        self.connect()

    def disconnect(self) -> None:
        """SMUDriver compatibility: disconnect without closing."""
        # Legacy interface doesn't have separate disconnect
        pass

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
    ) -> None:
        """SMUDriver compatibility: configure with explicit source/measure modes.

        Maps SMUDriver parameters to legacy SweepConfig format internally.
        """
        from keith_ivt.models import SweepMode

        # Map SourceMode to SweepMode
        sweep_mode = (
            SweepMode.VOLTAGE_SOURCE
            if source_mode == SourceMode.VOLTAGE
            else SweepMode.CURRENT_SOURCE
        )

        # Create a minimal SweepConfig from SMUDriver parameters
        config = SweepConfig(
            mode=sweep_mode,
            start=0.0,
            stop=0.0,
            step=0.0,
            compliance=compliance,
            nplc=nplc,
            delay_s=delay_s,
            auto_source_range=autorange and (source_range is None or source_range <= 0),
            auto_measure_range=autorange and (measure_range is None or measure_range <= 0),
            source_range=source_range or 0.0,
            measure_range=measure_range or 0.0,
        )
        self.configure_for_sweep(config)

    def read_smudriver(self) -> DriverReadback:
        """SMUDriver compatibility: read returns DriverReadback instead of tuple."""
        source_val, measured_val = self.read_source_and_measure()
        return DriverReadback(
            source_value=source_val,
            measured_value=measured_val,
            timestamp_s=time.time(),
        )
