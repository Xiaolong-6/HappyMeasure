"""The runner is the only writer of acquired points. Polls copy bounded slices."""

from __future__ import annotations

from bisect import bisect_left
from dataclasses import asdict, replace
from pathlib import Path
import threading
import time
from typing import Any

from keith_ivt.acquisition import resolve_time_acquisition
from keith_ivt.core.current_range import CURRENT_RANGE_OPTIONS_A, CurrentRangeControl
from keith_ivt.core.sweep_runner import ReadingProgress, skip_warnings
from keith_ivt.data.dataset_store import DeviceTrace
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.drivers.series2400 import PROFILES
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.models import SweepKind
from keith_ivt.services.hardware_preflight import _output_is_off
from keith_ivt.services.measurement_service import MeasurementService
from keith_ivt.services.power_guard import prevent_system_sleep

from . import storage
from .checkpoint import Checkpoint
from .config import require_measurement

HEARTBEAT_S = 10.0
BACKUP_WAIT_S = 1.5
CHUNK = 2048
ACTIVE = ("running", "paused", "stopping")


def verify_off(meter: SourceMeter) -> None:
    if isinstance(meter, Keithley2400Serial) and not _output_is_off(meter.query(":OUTP?")):
        raise RuntimeError("OUTPUT OFF unconfirmed. Verify the instrument front panel.")


class Run:
    def __init__(self, trace: DeviceTrace, total: int | None, *, engine_id: str = ""):
        self.auto_backup = True
        self.checkpoint: Checkpoint | None = None
        self._readings: ReadingProgress | None = None
        # Dataset numbers restart in a replacement sidecar. A run handle
        # must never resolve to the next process's trace with the same number.
        self.trace_id = trace.trace_id
        self.id = f"{engine_id}-{self.trace_id}"
        self._trace = trace
        self.result = trace.result
        planned = self.result.planned_total
        self.total = planned if planned is not None else total
        self.state = self.result.state or "completed"
        self.error = self.result.error
        self.output: bool | None = None
        self.output_verified = False
        self.backup_saved = False
        self.backup_pending = False
        self._exported = False
        self._backup_writer: threading.Thread | None = None
        self.backup_error = ""
        self._finishing = False
        self.control: CurrentRangeControl | None = None
        self._ranges = CURRENT_RANGE_OPTIONS_A
        self._stop = threading.Event()
        self._pause = threading.Event()
        self._paused = threading.Event()
        self._lock = threading.Lock()
        self._last_request = time.monotonic()
        self.worker: threading.Thread | None = None

    def start(self, meter: SourceMeter, folder: Path) -> None:
        require_measurement(self.result.config)
        if self.result.config.measure_scpi == "CURR":
            self.control = CurrentRangeControl()
            if isinstance(meter, Keithley2400Serial):
                profile = PROFILES.get(meter.dc_model)
                self._ranges = (
                    profile.measurement_ranges(True, self.result.config.compliance)
                    if profile
                    else ()
                )
        if self.auto_backup and self.result.config.sweep_kind is SweepKind.CONSTANT_TIME:
            self.checkpoint = Checkpoint()
        self._readings = ReadingProgress()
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

    def _acknowledge_pause(self) -> None:
        # Worker only, called at a safe boundary under the same lock as Stop.
        self.state = "paused"
        self._paused.set()

    def _should_pause(self) -> bool:
        if not self._pause.is_set():
            return False
        with self._lock:
            if self._pause.is_set() and not self._stop.is_set():
                self._acknowledge_pause()
                return True
            return False

    def _activate_output(self, meter: SourceMeter) -> bool:
        # Reset and the first setpoint have finished. Commit exactly one enable
        # under the control lock. Never block a control request on serial I/O.
        recheck = False
        while True:
            with self._lock:
                if self._should_stop():
                    return False
                paused = self._pause.is_set()
                if paused:
                    if isinstance(meter, Keithley2400Serial):
                        meter.invalidate_enable()
                        recheck = True
                    self.output = False
                    self._acknowledge_pause()
                elif not recheck:
                    self.output = None  # enable transaction is in flight
                    break
            if paused:
                self._stop.wait(0.02)
            elif isinstance(meter, Keithley2400Serial):
                meter.recheck_before_enable(self.result.config)
                # Check Stop and any subsequent Pause again after the queries.
                recheck = False
        meter.output_on()
        with self._lock:
            self.output = True  # successful command, not physical verification
        return True

    def _verify_shutdown(self, meter: SourceMeter) -> None:
        with self._lock:
            self.output = None
        verify_off(meter)
        with self._lock:
            self.output = False
            self.output_verified = isinstance(meter, Keithley2400Serial)

    def _publish_reading(self, readings: ReadingProgress) -> None:
        # Publish only after the accepted point (if any). Never wait on the UI or disk.
        self._readings = readings
        if self.checkpoint is not None:
            self.checkpoint.observe(readings)

    def _measure(self, meter: SourceMeter, folder: Path) -> None:
        config = self.result.config
        error = ""
        try:
            if self.checkpoint:
                self.checkpoint.start(folder, self.result, self.total)
            with prevent_system_sleep():
                MeasurementService.run_source_meter(
                    meter,
                    config,
                    should_stop=self._should_stop,
                    should_pause=self._should_pause,
                    activate_output=lambda: self._activate_output(meter),
                    current_range_control=self.control,
                    result_buffer=self.result,
                    on_reading=self._publish_reading,
                )
                self._verify_shutdown(meter)
        except Exception as exc:
            error = str(exc) or type(exc).__name__
            # Covers errors before the runner's try/finally as well.
            with self._lock:
                self.output = None
            try:
                meter.output_off()
                self._verify_shutdown(meter)
            except Exception as off_error:
                if str(off_error) not in error or "Output OFF unconfirmed" not in error:
                    error += f" Output OFF unconfirmed. Check front panel. {off_error}"
            self.result.warnings.append(f"Partial measurement: {error}")
        # Finalize metadata before writing the recovery file. A late Stop while
        # saving cannot relabel a completed acquisition or skip a needed backup.
        with self._lock:
            self._finishing = True
            self.state = "stopping"
            self._pause.clear()
            stopped = self._stop.is_set()
            terminal = "error" if error else "stopped" if stopped else "completed"
            if stopped:
                self.result.warnings.append("Acquisition stopped before completion.")
            self.result = self._trace.result = replace(
                self.result,
                state=terminal,
                planned_total=self.total,
                error=error,
                start_time=self.result.points[0].timestamp if self.result.points else "",
            )
        if self.checkpoint and self.checkpoint.error:
            self.result.warnings.append(self.checkpoint.error)
        # A partial trace remains recoverable even when normal autosave is disabled.
        if self.result.points and (self.auto_backup or error or stopped):
            try:
                self.save_backup(folder)
            except Exception as exc:
                self.backup_error = f"Backup failed. Export this trace manually. {exc}"
                self.result.warnings.append(self.backup_error)
        if self.checkpoint:
            # Successful writers own journal retirement, even if the final
            # CSV outlives this worker. Never unlink from the meter thread.
            self.checkpoint.finish(False)
        with self._lock:
            self.error = error
            self.state = terminal

    def save_backup(self, folder: Path) -> bool:
        # Only called with a frozen measurement. A stuck disk must not hold
        # the meter worker or the command pipe hostage. Closing stays blocked
        # until this file completes or a separate export is acknowledged.
        with self._lock:
            if self.backup_pending:
                raise ValueError("Backup in progress. Use Save CSV as to save another copy.")
            self.backup_pending = True
            self._exported = False
        failure: list[Exception] = []

        def write() -> None:
            try:
                storage.backup(self.result, folder)
            except Exception as exc:
                failure.append(exc)
                with self._lock:
                    if not self._exported and not self.backup_saved:
                        self.backup_error = f"Backup failed. Export this trace manually. {exc}"
                    self.backup_pending = False
            else:
                with self._lock:
                    self.backup_saved = True
                    self.backup_error = ""
                    self.backup_pending = False
                if self.checkpoint:
                    self.checkpoint.discard()

        writer = threading.Thread(target=write, name="Final CSV", daemon=True)
        self._backup_writer = writer
        try:
            writer.start()
        except RuntimeError:
            self._backup_writer = None
            self.backup_pending = False
            raise
        writer.join(BACKUP_WAIT_S)
        if failure:
            raise failure[0]
        with self._lock:
            return self.backup_saved and not self.backup_pending

    def wait_for_unattended_save(self) -> None:
        # Only on pipe loss, after Stop and disconnection. Without a UI
        # there is no alternate Save As for an unresolved measurement.
        if self._backup_writer and self.backup_pending and not self._exported:
            self._backup_writer.join()

    def pending_save(self, resolved: bool) -> dict[str, Any] | None:
        with self._lock:
            if self.state in ACTIVE:
                return None
            writing = self.backup_pending and not self._exported
            if not writing and (
                self.backup_saved
                or resolved
                or not (self.backup_error or (self.worker is not None and self.result.points))
            ):
                return None
            return {
                "runId": self.id,
                "name": self.result.config.device_name,
                "error": self.backup_error,
                **({"writing": True} if writing else {}),
            }

    def acknowledge_export(self) -> None:
        with self._lock:
            self._exported = True
            self.backup_error = ""
        if self.checkpoint:
            # Even unlinking a stale journal on the stalled volume can block.
            cleanup = threading.Thread(target=self.checkpoint.discard, daemon=True)
            try:
                cleanup.start()
            except RuntimeError:
                self.checkpoint.error = "Check for an extra recovery copy."
            else:
                cleanup.join(timeout=0.05)

    def request(self, op: str, message: dict[str, Any]) -> None:
        with self._lock:
            if self.state not in ACTIVE or self._finishing:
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
            elif op == "resume":
                self._pause.clear()
                self._paused.clear()
                self.state = "running"
            elif op == "range":
                self._range(message)
            self._last_request = time.monotonic()
        if op == "pause":
            # A typical fast read acknowledges immediately. If a hardware
            # transaction is still pending, publish pausePending and allow Stop.
            self._paused.wait(0.1)

    def _range(self, message: dict[str, Any]) -> None:
        if self.control is None:
            raise ValueError("Live range control requires current measurement.")
        action = message.get("action")
        count = len(self.result.points)
        telemetry = resolve_time_acquisition(self.result.config).range_telemetry
        if action == "auto":
            self.control.request_autorange(True, after_points=count)
        elif (
            action == "fixed"
            and type(message.get("value")) in (float, int)
            and message["value"] in self._ranges
        ):
            self.control.request_fixed_range(message["value"], after_points=count)
        elif (
            action == "lock"
            and telemetry
            and self.control.snapshot().actual_range_A in self._ranges
        ):
            self.control.request_lock_current(after_points=count)
        else:
            raise ValueError("Invalid range command or no live telemetry.")

    def poll(self, offset: int) -> dict[str, Any]:
        with self._lock:
            # Snapshot state *before* count. A terminal reply always carries
            # the final count. Slicing never consumes points, even on a retry.
            state = self.state
            warnings = list(self.result.warnings)
            readings = self._readings
            live = readings if state in ACTIVE else None
            count = live.accepted if live is not None else len(self.result.points)
            if type(offset) is not int or not 0 <= offset <= count:
                raise ValueError("Invalid result offset.")
            self._last_request = time.monotonic()
            output = self.output
            verified = self.output_verified
            backup_saved = self.backup_saved
            backup_error = self.backup_error
            backup_pending = self.backup_pending and not self._exported
            pause_pending = self._pause.is_set() and state == "running"
        points = self.result.points[offset : min(offset + CHUNK, count)]
        # Time slots count toward the Fast duration even if the meter overflowed.
        # Never synthesize a point or modify stored timestamps for these slots.
        elapsed = (
            readings.elapsed_s
            if readings is not None
            else self.result.points[count - 1].elapsed_s if count else 0.0
        )
        active_elapsed = elapsed
        # Report only the zero-based right endpoints on this page. A pause
        # between two pages belongs to the page containing the next reading.
        # Several pauses before one reading still cost only one index.
        paused_gaps: list[int] = []
        prior = (
            self.result.points[offset - 1].elapsed_s
            if offset and points and self.result.pause_events
            else 0.0
        )
        for pause in self.result.pause_events:
            start, end = pause.get("start_s"), pause.get("end_s")
            if isinstance(start, (int, float)) and isinstance(end, (int, float)):
                if 0 <= start <= end <= elapsed:
                    active_elapsed -= end - start
                    if points and start < end and prior < end <= points[-1].elapsed_s:
                        index = offset + bisect_left(points, end, key=lambda p: p.elapsed_s)
                        if index and (not paused_gaps or index != paused_gaps[-1]):
                            paused_gaps.append(index)
        # Keep terminal metadata off paginated replies until the last slice.
        metadata: dict[str, Any] = {}
        if state not in ACTIVE and offset + len(points) == count:
            metadata = {
                "started": self.result.start_time,
                "rangeEvents": self.result.range_events,
                "pauseEvents": self.result.pause_events,
                "elapsedBasis": self.result.elapsed_basis,
            }
        current = None
        if self.control is not None:
            current = asdict(self.control.snapshot())
            current["telemetry"] = resolve_time_acquisition(self.result.config).range_telemetry
            if not self.result.config.debug:
                current["allowedRangesA"] = list(self._ranges)
        if live is not None:
            for warning in skip_warnings(live.overflow, live.invalid):
                if warning not in warnings:
                    warnings.append(warning)
            metadata["readings"] = {
                "overflow": live.overflow,
                "invalid": live.invalid,
                "consecutiveSkipped": live.consecutive_skipped,
                "lastValidAgeS": (
                    max(0.0, (time.perf_counter_ns() - live.last_valid_ns) * 1e-9)
                    if live.last_valid_ns is not None
                    else None
                ),
            }
        return {
            "runId": self.id,
            "state": state,
            "offset": offset,
            "points": [(p.source_value, p.measured_value, p.elapsed_s) for p in points],
            "count": count,
            "total": self.total,
            "warning": " ".join(warnings),
            "error": self.error,
            "output": output,
            "outputVerified": verified,
            "pausePending": pause_pending,
            "pausedGaps": paused_gaps,
            "activeElapsedS": max(0.0, active_elapsed),
            **metadata,
            **({"checkpoint": self.checkpoint.status(count)} if self.checkpoint else {}),
            "backupSaved": backup_saved,
            "backupError": backup_error,
            "backupPending": backup_pending,
            "range": current,
        }
