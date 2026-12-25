from __future__ import annotations

from dataclasses import replace
import math
from typing import TYPE_CHECKING

from keith_ivt.drivers.base import (
    ConnectionProfile,
    DriverCapabilities,
    DriverReadback,
    MeasureMode,
    SourceMode,
)
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SenseMode, SweepConfig, SweepMode, Terminal, validate_config
from keith_ivt.services.serial_discovery import supported_2400_identity
from keith_ivt.services.serial_safety import output_is_off

if TYPE_CHECKING:
    from keith_ivt.sweeps.plan import SweepPlan


class Keithley2400Driver:
    """Bind the driver plan and all its subsequent writes to a verified serial meter."""

    capabilities = DriverCapabilities(
        name="Keithley 2400 series serial",
        vendor="Keithley",
        model_family="2400",
        supports_front_rear=True,
        supports_manual_output=False,
    )

    def __init__(self, meter: Keithley2400Serial | None = None) -> None:
        self._profile = ConnectionProfile(debug=False)
        self._config: SweepConfig | None = None
        self._driver = meter
        self._setpoint = False
        self._active = False

    def connect(self, profile: ConnectionProfile) -> None:
        if self._driver is not None:
            self.close()
        driver = Keithley2400Serial(port=profile.resource, baud_rate=profile.baud_rate)
        self.open_serial(driver, profile)

    def open_serial(self, driver: Keithley2400Serial, profile: ConnectionProfile) -> None:
        """Also used when the generic adapter owns the underlying serial handle."""
        if self._driver is not None and (
            self._driver is not driver or driver.context_idn or self._active
        ):
            self.close()
        self._profile = profile
        self._driver = driver
        try:
            driver.connect()
            identity = self.identify()
            if driver.expected_idn is not None and driver.expected_idn != identity:
                raise RuntimeError("Instrument identity changed. Check and reconnect.")
            if not output_is_off(driver.query(":OUTP?")):
                raise RuntimeError("Verify physical output OFF before connecting.")
        except BaseException:
            self._release()
            raise

    def disconnect(self) -> None:
        self.close()

    def _release(self) -> None:
        driver, self._driver = self._driver, None
        self.capabilities = type(self).capabilities
        self._config = None
        self._setpoint = self._active = False
        if driver is not None:
            driver.close()

    def close(self) -> None:
        try:
            if self._driver is not None and self._active:
                self.output_off()
            elif self._driver is not None and self._driver.context_idn:
                self._driver.verify_idle_target()
                self.output_off()
        finally:
            self._release()

    def identify(self) -> str:
        driver = self._connected_driver()
        self.capabilities = type(self).capabilities
        if self._active:
            raise RuntimeError("Stop output before identifying the instrument.")
        self._config = None
        self._setpoint = False
        if driver.context_idn:
            driver.verify_idle_target()
            idn = driver.context_idn
        else:
            idn = driver.identify()
        supported, model = supported_2400_identity(idn)
        if not supported:
            raise ValueError("Expected a supported Keithley 2400-series instrument.")
        self.capabilities = replace(
            type(self).capabilities,
            name=f"Keithley {model} serial",
            supports_fast_acquisition=model == "2401",
        )
        return idn

    def reset(self) -> None:
        self._config = None
        self._setpoint = False
        driver = self._connected_driver()
        driver.verify_idle_target()
        driver.reset()

    def _validated_config(
        self,
        source_mode: SourceMode,
        measure_mode: MeasureMode,
        compliance: float,
        nplc: float,
        delay_s: float,
        autorange: bool,
        source_range: float | None,
        measure_range: float | None,
        peak: float,
    ) -> SweepConfig:
        if measure_mode is MeasureMode.CAPACITANCE:
            raise NotImplementedError("Keithley 2400 adapter does not support CV mode.")
        if not (
            (source_mode is SourceMode.VOLTAGE and measure_mode is MeasureMode.CURRENT)
            or (source_mode is SourceMode.CURRENT and measure_mode is MeasureMode.VOLTAGE)
        ):
            raise ValueError("Choose complementary voltage and current functions.")
        cfg = SweepConfig(
            mode=SweepMode(source_mode.value),
            start=0.0,
            stop=0.0,
            step=1.0,
            compliance=float(compliance),
            nplc=float(nplc),
            delay_s=delay_s,
            port=self._profile.resource,
            baud_rate=self._profile.baud_rate,
            terminal=Terminal(self._profile.terminal.value),
            sense_mode=SenseMode(self._profile.sense_wiring.value),
            autorange=autorange,
            auto_source_range=autorange and source_range is None,
            auto_measure_range=autorange and measure_range is None,
            source_range=float(source_range or 0.0),
            measure_range=float(measure_range or 0.0),
        )
        validate_config(cfg)
        driver = self._connected_driver()
        if not driver.context_idn or not supported_2400_identity(driver.context_idn)[0]:
            raise ValueError("Identify a supported Keithley before starting a DC program.")
        driver.validate_dc_plan(cfg, peak)
        return cfg

    def validate_plan(self, plan: SweepPlan) -> None:
        """Scan every setpoint before any reset, configuration or enable."""
        self._config = None
        self._setpoint = False
        peak = 0.0
        for value in plan.values:
            if not math.isfinite(value):
                raise ValueError("Source values must be finite.")
            peak = max(peak, abs(value))
        self._validated_config(
            plan.source_mode,
            plan.measure_mode,
            plan.compliance,
            plan.nplc,
            plan.delay_s,
            plan.autorange,
            plan.source_range,
            plan.measure_range,
            peak,
        )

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
        self._config = None
        self._setpoint = False
        cfg = self._validated_config(
            source_mode,
            measure_mode,
            compliance,
            nplc,
            delay_s,
            autorange,
            source_range,
            measure_range,
            0.0,
        )
        driver = self._connected_driver()
        driver.verify_idle_target()
        if not output_is_off(driver.query(":OUTP?")):
            raise RuntimeError("Verify physical output OFF before configuration.")
        driver.configure_for_sweep(cfg)
        self._config = cfg

    def set_source(self, source_mode: SourceMode, value: float) -> None:
        driver = self._connected_driver()
        cfg, self._config = self._config, None
        self._setpoint = False
        if cfg is None or cfg.source_scpi != source_mode.value:
            raise RuntimeError("Configure the selected source function before setting a value.")
        if not math.isfinite(value):
            raise ValueError("Source values must be finite.")
        driver.validate_dc_plan(cfg, abs(value))
        driver.set_source(source_mode.value, value)
        self._config = cfg
        self._setpoint = True

    def read(self) -> DriverReadback:
        source, measured = self._connected_driver().read_source_and_measure()
        return DriverReadback(source_value=source, measured_value=measured)

    def recheck_before_enable(self) -> None:
        if self._config is None or not self._setpoint:
            raise RuntimeError("Missing initial source configuration.")
        self._setpoint = False
        self._connected_driver().recheck_before_enable(self._config)
        self._setpoint = True

    def output_on(self) -> None:
        if not self._setpoint or self._config is None or self._active:
            raise RuntimeError(
                "Configure and verify an initial source value before enabling output."
            )
        self._setpoint = False
        # A transport error can leave the actual state unknown. Always try OFF on close.
        self._active = True
        self._connected_driver().output_on()

    def output_off(self) -> None:
        self._config = None
        self._setpoint = False
        self._connected_driver().output_off()
        self._active = False

    def _connected_driver(self) -> Keithley2400Serial:
        if self._driver is None:
            raise RuntimeError("Keithley2400Driver is not connected.")
        return self._driver

    def __enter__(self) -> "Keithley2400Driver":
        self.connect(self._profile)
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()
