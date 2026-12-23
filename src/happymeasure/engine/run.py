"""The runner is the only writer of acquired points. Polls copy bounded slices."""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path
import threading
import time
from typing import Any

from keith_ivt.acquisition import resolve_time_acquisition
from keith_ivt.core.current_range import CURRENT_RANGE_OPTIONS_A, CurrentRangeControl
from keith_ivt.data.dataset_store import DeviceTrace
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SweepKind
from keith_ivt.services.hardware_preflight import _output_is_off
from keith_ivt.services.measurement_service import MeasurementService
from keith_ivt.services.power_guard import prevent_system_sleep

from . import storage

HEARTBEAT_S = 10.0
CHUNK = 2048
ACTIVE = ("running", "paused", "stopping")


def verify_off(meter: SourceMeter) -> None:
    if isinstance(meter, Keithley2400Serial) and not _output_is_off(meter.query(":OUTP?")):
        raise RuntimeError("OUTPUT OFF unconfirmed. Verify the instrument front panel.")


class Run:
    def __init__(self, trace: DeviceTrace, total: int | None):
        self.auto_backup = True
        self.id = str(trace.trace_id)
        self.result = trace.result
        self.total = total
        self.state = "completed"
        self.error = ""
        self.output: bool | None = None
        self.control: CurrentRangeControl | None = None
        self._stop = threading.Event()
        self._pause = threading.Event()
        self._lock = threading.Lock()
        self._last_request = time.monotonic()
        self.worker: threading.Thread | None = None

    def start(self, meter: SourceMeter, folder: Path) -> None:
        if self.result.config.measure_scpi == "CURR":
            self.control = CurrentRangeControl()
        self.state = "running"
        self.worker = threading.Thread(target=self._measure, args=(meter, folder), daemon=False)
        self.worker.start()

    def _should_stop(self) -> bool:
        # A blocked transport must neither stop sampling immediately nor allow
        # unattended bias indefinitely. Called during pause and wait loops too.
        if self._stop.is_set():
            return True
        if time.monotonic() - self._last_request > HEARTBEAT_S:
            raise RuntimeError("No desktop heartbeat. Stopping acquisition.")
        return False

    def _manual_pulse(self, meter: SourceMeter) -> None:
        config = self.result.config
        try:
            meter.reset()
            meter.configure_for_sweep(config)
            meter.set_source(config.source_scpi, config.constant_value)
            if not self._should_stop():
                meter.output_on()
                self._stop.wait(0.2)
        finally:
            meter.output_off()

    def _measure(self, meter: SourceMeter, folder: Path) -> None:
        config = self.result.config
        error = ""
        try:
            with prevent_system_sleep():
                if config.sweep_kind is SweepKind.MANUAL_OUTPUT:
                    self._manual_pulse(meter)
                else:
                    MeasurementService.run_source_meter(
                        meter,
                        config,
                        should_stop=self._should_stop,
                        should_pause=self._pause.is_set,
                        current_range_control=self.control,
                        result_buffer=self.result,
                    )
                verify_off(meter)
                self.output = False
        except Exception as exc:
            error = str(exc) or type(exc).__name__
            # Covers errors before the runner's try/finally as well.
            try:
                meter.output_off()
                verify_off(meter)
                self.output = False
            except Exception as off_error:
                error += f" Output OFF unconfirmed. Check front panel. {off_error}"
            self.result.warnings.append(f"Partial measurement: {error}")
        if self._stop.is_set():
            self.result.warnings.append("Acquisition stopped before completion.")
        # A partial trace remains recoverable even when normal autosave is disabled.
        if self.result.points and (self.auto_backup or error or self._stop.is_set()):
            try:
                storage.backup(self.result, folder)
            except Exception as exc:
                self.result.warnings.append(f"Backup failed. Export this trace manually. {exc}")
        with self._lock:
            self.error = error
            self.state = "error" if error else "stopped" if self._stop.is_set() else "completed"

    def request(self, op: str, message: dict[str, Any]) -> None:
        with self._lock:
            if self.state not in ACTIVE:
                if op == "stop":  # An already finished run is safe to stop again.
                    return
                raise ValueError("This run has already finished.")
            if op == "stop":
                self._stop.set()
                self._pause.clear()
                self.state = "stopping"
            elif self.state == "stopping":
                raise ValueError("Stop is pending.")
            elif op == "pause":
                self._pause.set()
                self.state = "paused"
            elif op == "resume":
                self._pause.clear()
                self.state = "running"
            elif op == "range":
                self._range(message)
            self._last_request = time.monotonic()

    def _range(self, message: dict[str, Any]) -> None:
        if self.control is None:
            raise ValueError("Live range control requires current measurement.")
        action = message.get("action")
        telemetry = resolve_time_acquisition(self.result.config).range_telemetry
        if action == "auto":
            self.control.request_autorange(True)
        elif action == "fixed" and message.get("value") in CURRENT_RANGE_OPTIONS_A:
            self.control.request_fixed_range(message["value"])
        elif action == "lock" and telemetry and self.control.snapshot().actual_range_A is not None:
            self.control.request_lock_current()
        else:
            raise ValueError("Invalid range command or no live telemetry.")

    def poll(self, offset: int) -> dict[str, Any]:
        with self._lock:
            # Snapshot state *before* count. A terminal reply always carries
            # the final count. Slicing never consumes points, even on a retry.
            state = self.state
            count = len(self.result.points)
            if type(offset) is not int or not 0 <= offset <= count:
                raise ValueError("Invalid result offset.")
            self._last_request = time.monotonic()
            output = self.output
            if output is None and state in ("running", "paused") and count:
                output = True
        points = self.result.points[offset : min(offset + CHUNK, count)]
        current = None
        if self.control is not None:
            current = asdict(self.control.snapshot())
            current["telemetry"] = resolve_time_acquisition(self.result.config).range_telemetry
        return {
            "runId": self.id,
            "state": state,
            "offset": offset,
            "points": [(p.source_value, p.measured_value, p.elapsed_s) for p in points],
            "count": count,
            "total": self.total,
            "warning": " ".join(self.result.warnings),
            "error": self.error,
            "output": output,
            "range": current,
        }
