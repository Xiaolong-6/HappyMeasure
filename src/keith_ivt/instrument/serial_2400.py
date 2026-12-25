from __future__ import annotations

from collections.abc import Callable
import math
import re
import time
from importlib import import_module
from typing import Any, Optional

from keith_ivt.acquisition import resolve_time_acquisition
from keith_ivt.drivers.base import (
    SUPPORTED_2400_MODELS,
    DriverCapabilities,
    instrument_model_from_idn,
    is_keithley_vendor,
)
from keith_ivt.drivers.series2400 import PROFILES
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.services.serial_safety import (
    SerialCancelled,
    SerialDesync,
    SerialRetryPolicy,
    output_is_off,
)
from keith_ivt.models import SenseMode, SweepConfig, SweepKind

_SERIAL_IMPORT_ERROR: ImportError | None
# Series 2400 User's Manual, section 18, FORMat data elements.
_KEITHLEY_OVERFLOW_SENTINEL = 9.9e37
_KEITHLEY_INVALID_SENTINEL = 9.91e37
_SCPI_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?")
_READ_SLICE_S = 0.05
_MAX_FRAME_BYTES = 4096
try:
    serial: Any = import_module("serial")
except ImportError as exc:  # pragma: no cover
    serial = None
    _SERIAL_IMPORT_ERROR = exc
else:
    _SERIAL_IMPORT_ERROR = None


class Keithley2400Serial(SourceMeter):
    """Minimal RS-232 driver for Keithley 2400-series SourceMeter units."""

    def __init__(
        self,
        port: str,
        baud_rate: int = 9600,
        timeout: float = 5.0,
        retry_policy: SerialRetryPolicy | None = None,
        *,
        expected_idn: str | None = None,
    ):
        self.port = port
        self.expected_idn = expected_idn
        self.context_idn: str | None = None
        self._target_lost = False
        self.baud_rate = baud_rate
        self.timeout = float(timeout)
        if not math.isfinite(self.timeout) or self.timeout <= 0:
            raise ValueError("Serial timeout must be finite and positive.")
        self.retry_policy = retry_policy or SerialRetryPolicy()
        self._ser: Optional["serial.Serial"] = None
        self._measurement_only_read = False
        self._range_telemetry = True
        self._cached_source_cmd = "VOLT"
        self._cached_source_value = 0.0
        self._cached_autorange = True
        self._cached_measure_range: float | None = None
        self._cancelled: Callable[[], bool] | None = None
        self._restore_fast_settings = False
        self._measurement_overflow_pending = False
        self._measurement_invalid_pending = False
        self._desynchronized = False
        self._protection: tuple[str, float] | None = None
        self._enable_ready = False
        self._output_started = False

    def __enter__(self) -> Keithley2400Serial:
        # SourceMeter.__exit__ always writes OFF. Before entering a
        # measurement context, prove this handle belongs to the reviewed unit.
        self.context_idn = None
        try:
            self.connect()
            idn = self.identify()
            if self.capabilities.model_family != "2400-series-smu":
                raise ValueError("Expected a supported Keithley 2400-series instrument.")
            if self.expected_idn is not None:
                if self.expected_idn != idn:
                    raise ValueError("Instrument identity changed. Check and reconnect.")
                if not output_is_off(self.query(":OUTP?")):
                    raise RuntimeError("Verify output OFF before starting.")
            self.context_idn = idn
            return self
        except BaseException:
            self.close()
            raise

    def connect(self) -> None:
        if serial is None:
            raise RuntimeError(
                "pyserial is not installed. Run: pip install pyserial"
            ) from _SERIAL_IMPORT_ERROR
        self.context_idn = None
        self._target_lost = False
        self._ser = serial.Serial(
            port=self.port,
            baudrate=self.baud_rate,
            bytesize=serial.EIGHTBITS,
            parity=serial.PARITY_NONE,
            stopbits=serial.STOPBITS_ONE,
            # Short reads bound cancellation latency. The deadline below
            # covers the entire reply, even for a stream without a terminator.
            timeout=min(_READ_SLICE_S, self.timeout),
            write_timeout=self.timeout,
        )

        self._desynchronized = False
        self._enable_ready = False
        self._output_started = False
        self._protection = None
        self._restore_fast_settings = False

    def close(self) -> None:
        # Cleanup settings may be restored only after a confirmed output-off.
        self._enable_ready = False
        self._protection = None
        if self._ser is not None and self._ser.is_open:
            self._ser.close()

    def set_cancel_check(self, cancelled: Callable[[], bool] | None) -> None:
        """Installed by the worker for acquisition only. Never inhibit cleanup."""
        self._cancelled = cancelled

    def _write_once(self, command: str) -> None:
        if self._ser is None:
            raise RuntimeError("Serial port is not open.")
        data = (command + "\r\n").encode("ascii")
        written = self._ser.write(data)
        if written is not None and written != len(data):
            raise TimeoutError("Incomplete serial command write.")

    def _require_sync(self) -> None:
        if self._desynchronized:
            raise SerialDesync(
                "Serial replies out of sync. Output OFF unconfirmed. "
                "Check the instrument and reconnect."
            )

    def write(self, command: str) -> None:
        if self._target_lost:
            raise RuntimeError("Instrument identity lost. Verify physical output and reconnect.")
        action = command.strip().upper()
        if action != ":OUTP OFF":
            self._require_sync()
        # A check belongs to exactly one enable and no intervening command.
        ready, self._enable_ready = self._enable_ready, False
        if action in {":OUTP OFF", "*RST"}:
            self._protection = None
            self._output_started = False
        if action == ":OUTP ON":
            # The meter may already have accepted a timed-out enable. Replaying
            # that command can turn output back on after the operator stops.
            if self._cancelled is not None and self._cancelled():
                raise SerialCancelled(command)
            if not ready:
                raise RuntimeError(
                    "Set the initial source and verify compliance before enabling output."
                )
            self._write_once(command)
            return
        self.retry_policy.run(
            lambda: self._write_once(command),
            label=f"write {command!r}",
            cancelled=None if action == ":OUTP OFF" else self._cancelled,
        )

    def _query_once(self, command: str) -> str:
        if self._ser is None:
            raise RuntimeError("Serial port is not open.")
        if getattr(self._ser, "in_waiting", 0):
            raise SerialDesync("Unexpected data before query.")
        self._write_once(command)
        # IOBase.readline() can receive a new byte before every per-read
        # timeout and wait forever. Keep one deadline and one bounded frame.
        deadline = time.monotonic() + self.timeout
        cancelled_at = None
        line = bytearray()
        while True:
            available = getattr(self._ser, "in_waiting", 0)
            chunk = self._ser.read(min(max(1, available), _MAX_FRAME_BYTES - len(line)))
            line.extend(chunk)
            now = time.monotonic()
            if now >= deadline:
                raise TimeoutError("Incomplete response (missing LF)." if line else "No response.")
            if line.endswith(b"\n"):
                break
            if b"\n" in chunk or len(line) >= _MAX_FRAME_BYTES:
                raise SerialDesync("Excess or oversized serial response.")
            if command.strip().upper() != ":OUTP?" and self._cancelled and self._cancelled():
                # Let a frame already arriving finish within one read slice.
                # If abandoned, only OFF writes are safe until reconnect.
                if cancelled_at is None:
                    cancelled_at = now
                if not chunk or now - cancelled_at >= _READ_SLICE_S:
                    raise SerialDesync("Cancelled with an unfinished serial reply.")
        raw = line.removesuffix(b"\n").removesuffix(b"\r").decode("ascii")
        if not raw.strip() or "\r" in raw or "\n" in raw:
            raise SerialDesync("Invalid serial frame.")
        return raw.strip()

    def query(self, command: str) -> str:
        # SCPI replies have no request ID. Retrying even a read-only query
        # can shift subsequent measurements and OFF verification by one.
        self._require_sync()
        if (
            command.strip().upper() != ":OUTP?"
            and self._cancelled is not None
            and self._cancelled()
        ):
            raise SerialCancelled(command)
        try:
            return self._query_once(command)
        except Exception as exc:
            self._desynchronized = True
            raise SerialDesync(f"Serial query {command} failed. {exc}") from exc

    def identify(self) -> str:
        idn = self.query("*IDN?")
        model = instrument_model_from_idn(idn)
        vendor_ok = is_keithley_vendor(idn)
        recognized = vendor_ok and model in SUPPORTED_2400_MODELS
        self.capabilities = DriverCapabilities(
            name=f"Keithley {model}" if recognized else "Detected serial source-meter",
            vendor="Keithley" if vendor_ok else "unknown",
            model_family="2400-series-smu" if recognized else "generic-smu",
            supports_front_rear=recognized,
            supports_fast_acquisition=vendor_ok and model == "2401",
        )
        if recognized and self.context_idn is None:
            self.context_idn = idn
        return idn

    @property
    def dc_model(self) -> str:
        # A later identity reply cannot silently rebind a verified connection.
        return instrument_model_from_idn(self.context_idn or "")

    def validate_dc_plan(self, config: SweepConfig, peak: float) -> None:
        model = self.dc_model
        if model not in PROFILES:
            raise ValueError("Identify a supported Keithley before starting a DC program.")
        PROFILES[model].validate(model, config, peak)

    def validate_live_range(self, value: float, compliance: float) -> None:
        model = self.dc_model
        profile = PROFILES.get(model)
        if not profile or value not in profile.measurement_ranges(True, compliance):
            raise ValueError("Current range unavailable for this model and compliance.")

    def _verify_dc(self) -> None:
        if self.dc_model == "2430" and self.query(":SOUR:FUNC:SHAP?").upper() != "DC":
            raise RuntimeError("Keithley 2430 DC mode unconfirmed. Pulse mode is unsupported.")

    def verify_idle_target(self) -> None:
        """Only for a previously verified idle handle, never ahead of emergency OFF."""
        expected = self.context_idn
        try:
            actual = self.identify()
            if not expected or actual != expected:
                raise RuntimeError("Instrument identity changed. Check and reconnect.")
        except SerialCancelled:
            raise
        except Exception:
            # Even ordinary context cleanup must not write to the replacement.
            self._target_lost = True
            raise

    def beep(self, frequency_hz: float = 1000.0, duration_s: float = 0.1) -> None:
        frequency = float(frequency_hz)
        duration = float(duration_s)
        if not math.isfinite(frequency) or frequency <= 0:
            raise ValueError("Beep frequency must be finite and positive.")
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError("Beep duration must be finite and positive.")
        frequency = min(max(frequency, 100.0), 10_000.0)
        duration = min(max(duration, 0.01), 1.0)

        status = self.query(":SYST:BEEP:STAT?").strip().upper()
        if status in {"1", "+1", "ON", "TRUE"}:
            restore_disabled = False
        elif status in {"0", "OFF", "FALSE"}:
            self.write(":SYST:BEEP:STAT ON")
            restore_disabled = True
        else:
            raise ValueError(f"Unexpected beeper status: {status!r}")

        try:
            self.write(f":SYST:BEEP {frequency:.12g},{duration:.12g}")
        finally:
            if restore_disabled:
                self.write(":SYST:BEEP:STAT OFF")

    def reset(self) -> None:
        self.write("*RST")
        time.sleep(1.0)
        self.write(":OUTP OFF")

    def configure_for_sweep(self, config: SweepConfig) -> None:
        self._protection = None
        self._enable_ready = False
        src = config.source_scpi
        meas = config.measure_scpi
        acquisition = resolve_time_acquisition(config)
        self._measurement_only_read = bool(acquisition.measurement_only_read)
        self._range_telemetry = bool(acquisition.range_telemetry)
        self._cached_source_cmd = src
        self._cached_source_value = float(config.constant_value)
        self._cached_autorange = bool(config.auto_measure_range)
        self._cached_measure_range = float(config.measure_range)
        self._restore_fast_settings = bool(acquisition.apply_instrument_overrides)

        self.write(f":ROUT:TERM {config.terminal.value}")
        self.write(
            ":SYST:RSEN ON" if config.sense_mode is SenseMode.FOUR_WIRE else ":SYST:RSEN OFF"
        )
        self.write(f":SOUR:FUNC {src}")
        self.write(f":SENS:FUNC '{meas}'")
        self.write(f":SENS:{meas}:PROT {config.compliance:.12g}")
        self.write(f":SENS:{meas}:NPLC {acquisition.nplc:.12g}")
        self.write(":SOUR:DEL:AUTO OFF")
        self.write(":SOUR:DEL 0")
        if config.auto_source_range:
            self.write(f":SOUR:{src}:RANG:AUTO ON")
        else:
            self.write(f":SOUR:{src}:RANG:AUTO OFF")
            self.write(f":SOUR:{src}:RANG {config.source_range:.12g}")
        if config.auto_measure_range:
            self.write(f":SENS:{meas}:RANG:AUTO ON")
        else:
            self.write(f":SENS:{meas}:RANG:AUTO OFF")
            self.write(f":SENS:{meas}:RANG {config.measure_range:.12g}")

        if acquisition.apply_instrument_overrides:
            self.write(f":TRIG:DEL {acquisition.trigger_delay_s:.12g}")
            self.write(f":SENS:FUNC:CONC {'ON' if acquisition.concurrent_measurement else 'OFF'}")
            self.write(f":SENS:FUNC '{meas}'")
            if acquisition.digital_filter:
                self.write(":SENS:AVER:TCON REP")
                self.write(f":SENS:AVER:COUN {int(acquisition.digital_filter_count)}")
                self.write(":SENS:AVER:STAT ON")
            else:
                self.write(":SENS:AVER:STAT OFF")
            self.write(f":DISP:ENAB {'ON' if acquisition.display_during_run else 'OFF'}")
            if acquisition.zero_refresh_before_run:
                self.write(":SYST:AZER:STAT ONCE")
                self.write("*WAI")
            self.write(f":SYST:AZER:STAT {'ON' if acquisition.autozero_during_run else 'OFF'}")

        if config.sweep_kind is SweepKind.CONSTANT_TIME and acquisition.measurement_only_read:
            self.write(f":FORM:ELEM {meas}")
        else:
            self.write(f":FORM:ELEM {src},{meas}")

        if not self._range_telemetry and config.auto_measure_range:
            # There is no meaningful configured range in Auto. A failed
            # snapshot must never turn a hidden editor default into telemetry.
            self._cached_measure_range = None
            try:
                value = float(self.query(f":SENS:{meas}:RANG?"))
                if math.isfinite(value) and value > 0:
                    self._cached_measure_range = value
            except ValueError:
                pass
        self._protection = (meas, float(config.compliance))

    def set_source(self, source_cmd: str, value: float) -> None:
        # Verify once, after all setup and the initial setpoint, before the
        # worker's final Pause/Stop gate. A failed check cannot be replayed.
        protection, self._protection = self._protection, None
        self._enable_ready = False
        if source_cmd != self._cached_source_cmd:
            raise ValueError("Source function differs from the configured sweep.")
        self.write(f":SOUR:{source_cmd} {value:.12g}")
        self._cached_source_value = float(value)
        if protection is None:
            if self._output_started:
                self.check_run_status()
            return
        self._verify_dc()
        self._verify_protection(*protection)
        self._enable_ready = True

    def check_run_status(self) -> None:
        error = self.query(":SYST:ERR?")
        if not re.fullmatch(r'\+?0+\s*,\s*(?:"No error"|No error)', error, re.IGNORECASE):
            raise RuntimeError(
                f"Instrument rejected configuration or returned an invalid status ({error})."
            )

    def _verify_protection(self, meas: str, expected: float) -> None:
        actual = self.query(f":SENS:{meas}:PROT?")
        self.check_run_status()
        if (
            not _SCPI_NUMBER.fullmatch(actual)
            or not math.isfinite(expected)
            or expected <= 0
            or not math.isclose(float(actual), expected, rel_tol=5e-7)
        ):
            raise RuntimeError(
                f"Compliance readback mismatch for {meas}. Expected {expected:.12g}, got {actual}."
            )

    def invalidate_enable(self) -> None:
        self._enable_ready = False

    def recheck_before_enable(self, config: SweepConfig) -> None:
        """A pre-enable pause invalidates the previously checked setpoint."""
        self.invalidate_enable()
        self.verify_idle_target()
        if not output_is_off(self.query(":OUTP?")):
            raise RuntimeError("Output OFF unconfirmed after pause. Check the instrument.")
        if self.query(":SOUR:FUNC?").upper() != config.source_scpi:
            raise RuntimeError("Source function changed during pause.")
        if self.query(":ROUT:TERM?").upper() != config.terminal.value:
            raise RuntimeError("Output terminals changed during pause.")
        remote = self.query(":SYST:RSEN?").upper()
        expected = (
            {"1", "+1", "ON"} if config.sense_mode is SenseMode.FOUR_WIRE else {"0", "+0", "OFF"}
        )
        if remote not in expected:
            raise RuntimeError("Sense wiring changed during pause.")
        actual = self.query(f":SOUR:{config.source_scpi}:LEV?")
        if not _SCPI_NUMBER.fullmatch(actual) or not math.isclose(
            float(actual), self._cached_source_value, rel_tol=5e-7
        ):
            raise RuntimeError("Initial source setpoint changed during pause.")
        self._verify_dc()
        self._verify_protection(config.measure_scpi, config.compliance)
        self._enable_ready = True

    def read_source_and_measure(self) -> tuple[float, float]:
        self._measurement_overflow_pending = False
        self._measurement_invalid_pending = False
        raw = self.query(":READ?")
        parts = [p.strip() for p in raw.split(",")]
        expected = 1 if self._measurement_only_read else 2
        if len(parts) != expected or not all(_SCPI_NUMBER.fullmatch(p) for p in parts):
            self._desynchronized = True
            raise SerialDesync(f"Malformed :READ? reply. Expected {expected} numeric field(s).")
        source = self._cached_source_value if self._measurement_only_read else float(parts[0])
        if not math.isfinite(source) or abs(source) >= _KEITHLEY_OVERFLOW_SENTINEL:
            raise ValueError("Missing or invalid source field in :READ? reply.")
        return source, self._normalise_measurement(float(parts[-1]))

    def _normalise_measurement(self, value: float) -> float:
        """Distinguish overflow from an unavailable element without a fuzzy boundary."""
        numeric = float(value)
        if abs(numeric) == _KEITHLEY_INVALID_SENTINEL:
            self._measurement_invalid_pending = True
            return math.nan
        if abs(numeric) == _KEITHLEY_OVERFLOW_SENTINEL:
            self._measurement_overflow_pending = True
            return math.nan
        if not math.isfinite(numeric) or abs(numeric) >= _KEITHLEY_OVERFLOW_SENTINEL:
            raise ValueError("Invalid measurement field in :READ? reply.")
        return numeric

    def consume_measurement_invalid(self) -> bool:
        invalid = self._measurement_invalid_pending
        self._measurement_invalid_pending = False
        return invalid

    def consume_measurement_overflow(self) -> bool:
        overflowed = self._measurement_overflow_pending
        self._measurement_overflow_pending = False
        return overflowed

    def output_on(self) -> None:
        self.write(":OUTP ON")
        self._output_started = True

    def _restore_fast_acquisition_settings(self) -> None:
        for command in (
            ":SENS:AVER:STAT OFF",
            ":SYST:AZER:STAT ON",
            ":DISP:ENAB ON",
        ):
            try:
                self.write(command)
            except Exception:
                pass
        self._restore_fast_settings = False
        self._measurement_only_read = False
        self._range_telemetry = True

    def output_off(self) -> None:
        # Safety commands must never be reported as successful when the serial
        # write failed. Let the error propagate to SweepRunner/context cleanup.
        self.write(":OUTP OFF")
        self._output_started = False
        self._require_sync()
        if self._restore_fast_settings:
            if not output_is_off(self.query(":OUTP?")):
                raise RuntimeError("Output OFF unconfirmed. Check the instrument front panel.")
            self._restore_fast_acquisition_settings()

    def get_current_autorange(self) -> bool:
        if not self._range_telemetry:
            return bool(self._cached_autorange)
        return self._read_current_autorange()

    def _read_current_autorange(self) -> bool:
        raw = self.query(":SENS:CURR:RANG:AUTO?")
        token = raw.strip().upper()
        if token not in {"0", "+0", "OFF", "FALSE", "1", "+1", "ON", "TRUE"}:
            raise ValueError("Invalid current autorange readback.")
        value = token in {"1", "+1", "ON", "TRUE"}
        self._cached_autorange = value
        return value

    def set_current_autorange(self, enabled: bool) -> None:
        self.write(f":SENS:CURR:RANG:AUTO {'ON' if enabled else 'OFF'}")
        self._cached_autorange = bool(enabled)
        if enabled:
            self._cached_measure_range = None

    def get_current_range(self) -> float:
        if not self._range_telemetry:
            if self._cached_measure_range is None:
                raise RuntimeError("Live range unavailable while telemetry is disabled.")
            return self._cached_measure_range
        return self._read_current_range()

    def _read_current_range(self) -> float:
        value = float(self.query(":SENS:CURR:RANG?"))
        if not math.isfinite(value) or value <= 0:
            raise ValueError("Invalid current range readback.")
        self._cached_measure_range = value
        return value

    def verify_current_range_change(
        self, autorange: bool, fixed: float | None, compliance: float
    ) -> None:
        """Verify only on explicit changes, even when per-sample telemetry is off."""
        self._cached_measure_range = None
        self.check_run_status()
        actual_auto = self._read_current_autorange()
        actual_range = None if actual_auto else self._read_current_range()
        # A range change can affect protection. This must not arm a new enable.
        self._verify_protection("CURR", compliance)
        if actual_auto != autorange or (
            fixed is not None
            and (actual_range is None or not math.isclose(actual_range, fixed, rel_tol=5e-7))
        ):
            raise RuntimeError("Current range readback mismatch.")

    def set_current_range(self, range_A: float) -> None:
        value = float(range_A)
        self.write(f":SENS:CURR:RANG {value:.12g}")
        self._cached_measure_range = value
