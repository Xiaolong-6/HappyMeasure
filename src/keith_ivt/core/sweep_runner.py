from __future__ import annotations

from collections.abc import Callable
import time
import sys
import math
from datetime import datetime
from typing import Any, NamedTuple

from keith_ivt.acquisition import resolve_time_acquisition
from keith_ivt.core.current_range import CurrentRangeControl, CurrentRangeState
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.services.serial_safety import SerialCancelled, SerialDesync
from keith_ivt.models import (
    SweepConfig,
    SweepKind,
    SweepPoint,
    SweepResult,
    validate_config,
    source_values_for_config,
)

PointCallback = Callable[[SweepPoint, int, int], None]
StopCallback = Callable[[], bool]
PauseCallback = Callable[[], bool]


class StableRead(NamedTuple):
    source: float
    measured: float
    received_ns: int
    timestamp: str


def _fast_capability_ok(instrument: Any) -> bool:
    """Return whether Fast/Custom overrides may run on this instrument.

    Instruments that advertise capabilities must validate Fast support.
    Legacy drivers without capability info cannot be validated and must
    refuse Fast/Custom overrides for the hardened release contract.
    """

    capabilities = getattr(instrument, "capabilities", None)
    if capabilities is None:
        return False
    return bool(getattr(capabilities, "supports_fast_acquisition", False))


class SkippedRead(NamedTuple):
    """Known instrument sentinel in a time slot with no valid measurement."""

    received_ns: int
    overflow: bool


class ReadingProgress(NamedTuple):
    """One immutable snapshot per completed slot, including rejected Time readings."""

    accepted: int = 0
    overflow: int = 0
    invalid: int = 0
    consecutive_skipped: int = 0
    last_valid_ns: int | None = None
    elapsed_s: float = 0.0


def skip_warnings(overflow: int, invalid: int) -> list[str]:
    return [
        f"Skipped {count} Keithley {kind} measurement(s)."
        for kind, count in (("overflow", overflow), ("invalid", invalid))
        if count
    ]


MIN_RANGE_STABILIZATION_ATTEMPTS = 50


def _acquisition_clock_ns() -> int:
    """Return the high-resolution monotonic clock used for acquired samples."""

    return time.perf_counter_ns()


def _interruptible_sleep(seconds: float, should_stop: StopCallback | None = None) -> None:
    deadline_ns = _acquisition_clock_ns() + round(max(0.0, float(seconds)) * 1e9)
    while _acquisition_clock_ns() < deadline_ns:
        if should_stop is not None and should_stop():
            return
        remaining_s = max(0.0, (deadline_ns - _acquisition_clock_ns()) * 1e-9)
        time.sleep(min(0.05, remaining_s))


def wait_until_deadline(
    deadline: float,
    should_stop: StopCallback | None = None,
    should_pause: PauseCallback | None = None,
    *,
    monotonic: Callable[[], float] | None = None,
    sleep: Callable[[float], None] | None = None,
) -> bool:
    """Wait for a Constant Time deadline and report a pause request."""
    clock = time.monotonic if monotonic is None else monotonic
    sleeper = time.sleep if sleep is None else sleep
    while True:
        if should_stop is not None and should_stop():
            return False
        if should_pause is not None and should_pause():
            return True
        remaining = deadline - clock()
        if remaining <= 0:
            return False
        before_sleep = clock()
        sleeper(min(0.05, remaining))
        if clock() <= before_sleep:
            return False


def _wait_until_deadline(
    deadline_ns: int,
    should_stop: StopCallback | None = None,
    should_pause: PauseCallback | None = None,
) -> bool:
    while True:
        if should_stop is not None and should_stop():
            return False
        if should_pause is not None and should_pause():
            return True
        remaining_ns = deadline_ns - _acquisition_clock_ns()
        if remaining_ns <= 0:
            return False
        before_sleep_ns = _acquisition_clock_ns()
        time.sleep(min(0.05, remaining_ns * 1e-9))
        if _acquisition_clock_ns() <= before_sleep_ns:
            return False


class SweepRunner:
    def __init__(self, instrument: SourceMeter):
        self.instrument = instrument
        self._range_telemetry = True

    def run(
        self,
        config: SweepConfig,
        on_point: PointCallback | None = None,
        should_stop: StopCallback | None = None,
        should_pause: PauseCallback | None = None,
        current_range_control: CurrentRangeControl | None = None,
        *,
        result_buffer: SweepResult | None = None,
        activate_output: Callable[[], bool] | None = None,
        on_reading: Callable[[ReadingProgress], None] | None = None,
    ) -> SweepResult:
        validate_config(config)
        if config.sweep_kind is SweepKind.MANUAL_OUTPUT:
            raise ValueError("Legacy MANUAL_OUTPUT records cannot be run as sweeps.")
        acquisition = resolve_time_acquisition(config)
        self._range_telemetry = acquisition.range_telemetry
        if acquisition.apply_instrument_overrides and not _fast_capability_ok(self.instrument):
            raise ValueError("Fast acquisition is not validated for the connected instrument.")
        values = (
            []
            if config.sweep_kind is SweepKind.CONSTANT_TIME and acquisition.as_fast_as_possible
            else source_values_for_config(config)
        )
        validate_plan = getattr(self.instrument, "validate_dc_plan", None)
        if validate_plan is not None:
            peak = (
                abs(config.constant_value)
                if config.sweep_kind is SweepKind.CONSTANT_TIME
                else max(map(abs, values))
            )
            validate_plan(config, peak)
        # A process owner can retain the exact prefix even if I/O or output-off
        # raises. Only the runner writes the buffer, always in acquisition order.
        result = result_buffer if result_buffer is not None else SweepResult(config, [])
        if result.config != config or result.points or result.warnings:
            raise ValueError("A sweep needs a fresh result buffer for its configuration.")
        points = result.points
        t0_ns: int | None = None
        paused_ns = 0
        stopped_by_operator = False
        discard_remaining = 0
        last_actual_range_A: float | None = None
        overflow_count = 0
        invalid_count = 0
        consecutive_skipped = 0
        last_valid_ns: int | None = None

        def _should_stop() -> bool:
            nonlocal stopped_by_operator
            if not stopped_by_operator and should_stop is not None and should_stop():
                stopped_by_operator = True
            return stopped_by_operator

        def wait_if_paused() -> int:
            """Return excluded active time without rewriting the sample clock."""
            nonlocal paused_ns
            if should_pause is None or not should_pause():
                return 0
            started = _acquisition_clock_ns()
            try:
                while not _should_stop():
                    _interruptible_sleep(0.02, _should_stop)
                    if not should_pause():
                        break
            finally:
                ended = _acquisition_clock_ns()
                if t0_ns is not None:
                    paused_ns += ended - started
                    result.pause_events.append(
                        {
                            "start_s": (started - t0_ns) * 1e-9,
                            "end_s": (ended - t0_ns) * 1e-9,
                        }
                    )
            return ended - started

        def stop_before_read() -> bool:
            # Pause only between transactions. A READ already in flight must
            # finish and publish its result before the worker can acknowledge.
            wait_if_paused()
            return _should_stop()

        def set_point(index: int, value: float) -> None:
            try:
                self.instrument.set_source(config.source_scpi, value)
            except SerialCancelled:
                raise
            except Exception as exc:
                raise RuntimeError(
                    f"Source setpoint {index} failed ({value:.12g} {config.source_scpi}): {exc}"
                ) from exc

        set_cancel = getattr(self.instrument, "set_cancel_check", None)
        try:
            if set_cancel is not None:
                set_cancel(_should_stop)
            self.instrument.reset()
            self.instrument.configure_for_sweep(config)
            if current_range_control is not None:
                state = self._initialize_current_range_state(
                    config, current_range_control, _should_stop
                )
                last_actual_range_A = state.actual_range_A

            # Never enable output before the first requested source value is
            # loaded. This avoids a transient at a reset/default setpoint and
            # makes Stop-before-first-point a true no-output path.
            if _should_stop():
                return result
            initial_source: float | None
            if config.sweep_kind is SweepKind.CONSTANT_TIME:
                initial_source = float(config.constant_value)
            else:
                initial_source = float(values[0]) if values else None
            if initial_source is None:
                return result
            set_point(1, initial_source)
            if activate_output is None:
                paused_before_enable = wait_if_paused()
                if _should_stop():
                    return result
                recheck = getattr(self.instrument, "recheck_before_enable", None)
                if paused_before_enable and recheck is not None:
                    recheck(config)
                    if _should_stop():
                        return result
                self.instrument.output_on()
            elif not activate_output():
                # Session-owned gate serializes enable intent against Pause/Stop.
                stopped_by_operator = True
                return result

            is_continuous_time = (
                config.sweep_kind is SweepKind.CONSTANT_TIME and config.continuous_time
            )
            if config.sweep_kind is SweepKind.CONSTANT_TIME:
                index = 0
                slot_index = 0
                t0_ns = _acquisition_clock_ns()
                next_deadline_ns = t0_ns
                fast_finite = acquisition.as_fast_as_possible and not is_continuous_time
                duration_ns = round(config.duration_s * 1e9)
                total = 0 if (is_continuous_time or fast_finite) else len(values)
                scheduled_finite = not is_continuous_time and not fast_finite
                while not _should_stop() and (
                    is_continuous_time or fast_finite or slot_index < total
                ):
                    paused = wait_if_paused()
                    if _should_stop():
                        break
                    if paused:
                        next_deadline_ns = _acquisition_clock_ns()
                    paused_at_start = paused_ns
                    if acquisition.source_write_each_sample:
                        set_point(slot_index + 1, config.constant_value)
                    _interruptible_sleep(acquisition.software_delay_s, stop_before_read)
                    if _should_stop():
                        break
                    stable_read, discard_remaining, last_actual_range_A = (
                        self._read_stable_at_source(
                            config,
                            current_range_control,
                            discard_remaining,
                            last_actual_range_A,
                            _should_stop,
                            stop_before_read,
                            result,
                        )
                    )
                    if stable_read is None:
                        break
                    slot_index += 1
                    assert t0_ns is not None
                    elapsed_ns = stable_read.received_ns - t0_ns
                    if isinstance(stable_read, SkippedRead):
                        consecutive_skipped += 1
                        if stable_read.overflow:
                            overflow_count += 1
                        else:
                            invalid_count += 1
                    else:
                        consecutive_skipped = 0
                        last_valid_ns = stable_read.received_ns
                        index += 1
                        point = SweepPoint(
                            source_value=stable_read.source,
                            measured_value=stable_read.measured,
                            elapsed_s=elapsed_ns * 1e-9,
                            timestamp=stable_read.timestamp,
                        )
                        points.append(point)
                        if on_point is not None:
                            on_point(point, index, total)
                    if on_reading is not None:
                        on_reading(
                            ReadingProgress(
                                index,
                                overflow_count,
                                invalid_count,
                                consecutive_skipped,
                                last_valid_ns,
                                elapsed_ns * 1e-9,
                            )
                        )
                    if fast_finite and elapsed_ns - paused_ns >= duration_ns:
                        break
                    if scheduled_finite and slot_index >= total:
                        break
                    if acquisition.as_fast_as_possible:
                        continue
                    # A pause can arrive between setpoint and READ, including
                    # during settling. Do not catch up with back-to-back reads.
                    next_deadline_ns += paused_ns - paused_at_start
                    next_deadline_ns += round(max(0.0, config.interval_s) * 1e9)
                    now_ns = _acquisition_clock_ns()
                    if next_deadline_ns < now_ns:
                        next_deadline_ns = now_ns
                    if _wait_until_deadline(next_deadline_ns, _should_stop, should_pause):
                        continue
            else:
                t0_ns = _acquisition_clock_ns()
                total = len(values)
                for index, source_value in enumerate(values, start=1):
                    if _should_stop():
                        break
                    wait_if_paused()
                    if _should_stop():
                        break
                    if index > 1:
                        set_point(index, source_value)
                    _interruptible_sleep(config.delay_s, stop_before_read)
                    if _should_stop():
                        break
                    stable_read, discard_remaining, last_actual_range_A = (
                        self._read_stable_at_source(
                            config,
                            current_range_control,
                            discard_remaining,
                            last_actual_range_A,
                            _should_stop,
                            stop_before_read,
                            result,
                        )
                    )
                    if stable_read is None:
                        break
                    if isinstance(stable_read, SkippedRead):
                        raise RuntimeError(
                            "Unexpected overflow skip outside Constant Time acquisition."
                        )
                    assert t0_ns is not None
                    point = SweepPoint(
                        source_value=stable_read.source,
                        measured_value=stable_read.measured,
                        elapsed_s=(stable_read.received_ns - t0_ns) * 1e-9,
                        timestamp=stable_read.timestamp,
                    )
                    points.append(point)
                    if on_point is not None:
                        on_point(point, index, total)
                    if on_reading is not None:
                        on_reading(
                            ReadingProgress(
                                index,
                                last_valid_ns=stable_read.received_ns,
                                elapsed_s=point.elapsed_s,
                            )
                        )
        except SerialCancelled:
            stopped_by_operator = True
        finally:
            try:
                try:
                    if set_cancel is not None:
                        set_cancel(None)
                finally:
                    # The last READ or callback can race Stop. Only a successful
                    # final check may opt into holding bias, even if it raises.
                    hold = False
                    try:
                        if not config.output_off_after_run and sys.exc_info()[1] is None:
                            hold = not _should_stop()
                    finally:
                        if not hold:
                            self._safe_output_off_preserving_error()
            finally:
                result.warnings.extend(skip_warnings(overflow_count, invalid_count))

        # Do not delay shutdown for status queries. A late queue error still
        # invalidates completion while preserving the acquired prefix.
        check_status = getattr(self.instrument, "check_run_status", None)
        if config.output_off_after_run and not stopped_by_operator and check_status is not None:
            check_status()
        return result

    def _read_stable_at_source(
        self,
        config: SweepConfig,
        control: CurrentRangeControl | None,
        discard_remaining: int,
        last_actual_range_A: float | None,
        should_stop: StopCallback | None,
        stop_before_read: StopCallback,
        result: SweepResult,
    ) -> tuple[StableRead | SkippedRead | None, int, float | None]:
        max_attempts = max(
            MIN_RANGE_STABILIZATION_ATTEMPTS,
            int(config.discard_after_range_change) + 5,
        )
        for _attempt in range(max_attempts):
            if stop_before_read():
                return None, discard_remaining, last_actual_range_A
            discard_remaining, last_actual_range_A = self._apply_current_range_actions(
                config,
                control,
                discard_remaining,
                last_actual_range_A,
                should_stop,
                result,
            )
            # Source writes and range changes can block. Recheck Pause before
            # every READ, including stabilization retries at the same setpoint.
            if stop_before_read():
                return None, discard_remaining, last_actual_range_A
            reported_source, measured = self.instrument.read_source_and_measure()
            # Timestamp each reply before any telemetry queries or settling.
            # A discarded reading also discards its own timestamps.
            received_ns = _acquisition_clock_ns()
            timestamp = datetime.now().isoformat(timespec="milliseconds")
            if (
                config.sweep_kind is SweepKind.CONSTANT_TIME
                and math.isfinite(float(reported_source))
                and not math.isfinite(float(measured))
            ):
                overflow = getattr(self.instrument, "consume_measurement_overflow", lambda: False)()
                invalid = getattr(self.instrument, "consume_measurement_invalid", lambda: False)()
                if overflow or invalid:
                    return (
                        SkippedRead(received_ns, overflow),
                        discard_remaining,
                        last_actual_range_A,
                    )
            reported_source, measured = self._validated_readback(reported_source, measured)
            discard_remaining, last_actual_range_A, should_discard = self._range_discard_decision(
                config,
                control,
                discard_remaining,
                last_actual_range_A,
                should_stop,
                result,
            )
            if not should_discard:
                return (
                    StableRead(reported_source, measured, received_ns, timestamp),
                    discard_remaining,
                    last_actual_range_A,
                )
        raise RuntimeError(
            "Current range did not stabilize at the active source setpoint "
            f"after {max_attempts} reads."
        )

    def _refresh_current_range_state(
        self, control: CurrentRangeControl, should_stop: StopCallback | None
    ) -> CurrentRangeState:
        previous = control.snapshot()
        warning = None
        autorange = None
        actual = None
        if should_stop is not None and should_stop():
            return previous
        try:
            autorange = bool(self.instrument.get_current_autorange())
        except (SerialCancelled, SerialDesync):
            if should_stop is not None and should_stop():
                return previous
            raise
        except Exception as exc:
            warning = f"Current autorange query failed: {exc}"
        if should_stop is not None and should_stop():
            return previous
        try:
            actual = float(self.instrument.get_current_range())
        except (SerialCancelled, SerialDesync):
            if should_stop is not None and should_stop():
                return previous
            raise
        except Exception as exc:
            warning = f"Current range query failed: {exc}"
        return control.update_state(
            CurrentRangeState(
                autorange=autorange,
                actual_range_A=actual,
                fixed_range_A=actual if autorange is False else None,
                last_change_monotonic_s=previous.last_change_monotonic_s,
                warning=warning,
                provenance=(
                    "unknown"
                    if actual is None
                    else (
                        "telemetry"
                        if self._range_telemetry
                        else "configured" if autorange is False else "cached"
                    )
                ),
            )
        )

    def _initialize_current_range_state(
        self, config: SweepConfig, control: CurrentRangeControl, should_stop: StopCallback | None
    ) -> CurrentRangeState:
        if config.auto_measure_range:
            return self._refresh_current_range_state(control, should_stop)
        previous = control.snapshot()
        actual = (
            float(config.measure_range)
            if config.measure_scpi == "CURR"
            else previous.actual_range_A
        )
        return control.update_state(
            CurrentRangeState(
                autorange=False,
                actual_range_A=actual,
                fixed_range_A=actual,
                last_change_monotonic_s=previous.last_change_monotonic_s,
                warning=None,
                provenance="configured",
            )
        )

    def _mark_range_change(
        self, control: CurrentRangeControl | None, range_A: float | None = None
    ) -> None:
        if control is None:
            return
        state = control.snapshot()
        control.update_state(
            CurrentRangeState(
                autorange=state.autorange,
                actual_range_A=range_A if range_A is not None else state.actual_range_A,
                fixed_range_A=state.fixed_range_A,
                last_change_monotonic_s=time.monotonic(),
                warning=state.warning,
                provenance=state.provenance,
            )
        )

    def _apply_current_range_actions(
        self,
        config: SweepConfig,
        control: CurrentRangeControl | None,
        discard_remaining: int,
        last_actual_range_A: float | None,
        should_stop: StopCallback | None,
        result: SweepResult,
    ) -> tuple[int, float | None]:
        if control is None:
            return discard_remaining, last_actual_range_A
        for action in control.drain_actions():
            if should_stop is not None and should_stop():
                break
            verify = getattr(self.instrument, "verify_current_range_change", None)
            fixed = None
            try:
                if action.kind == "autorange":
                    self.instrument.set_current_autorange(bool(action.value))
                elif action.kind == "fixed_range":
                    if action.value is None:
                        raise ValueError("Fixed current range action is missing a range value.")
                    fixed = float(action.value)
                elif action.kind == "lock_current":
                    fixed = float(self.instrument.get_current_range())
                if fixed is not None:
                    # Re-read Lock on the worker, then check before any range write.
                    validate_range = getattr(self.instrument, "validate_live_range", None)
                    if validate_range is not None:
                        validate_range(fixed, config.compliance)
                    self.instrument.set_current_autorange(False)
                    self.instrument.set_current_range(fixed)
                if verify is not None:
                    verify(
                        action.kind == "autorange" and bool(action.value), fixed, config.compliance
                    )
            except (SerialCancelled, SerialDesync):
                warning = "Current range change interrupted. Application unconfirmed."
                control.update_state(CurrentRangeState(warning=warning))
                result.warnings.append(warning)
                raise
            except Exception as exc:
                warning = f"Current range control failed: {exc}"
                # The first command in a multi-command range change may
                # already have succeeded. Do not retain the old range as live.
                control.update_state(CurrentRangeState(warning=warning))
                result.warnings.append(warning)
                if verify is not None:
                    raise RuntimeError(warning) from exc
                continue
            if action.kind == "autorange" and action.value and not self._range_telemetry:
                # A fixed value from before enabling Auto is no longer a
                # useful snapshot, even on a driver with a local range cache.
                state = control.update_state(CurrentRangeState(autorange=True))
            else:
                state = self._refresh_current_range_state(control, should_stop)
            # Use this readback as the new baseline. A subsequent sample on
            # the same range is not a second autorange transition.
            last_actual_range_A = state.actual_range_A
            self._mark_range_change(control, state.actual_range_A)
            result.range_events.append(
                {
                    "after_points": len(result.points),
                    "requested_after_points": action.requested_after_points,
                    "action": action.kind,
                    "value": action.value,
                    "autorange": state.autorange,
                    "range_A": state.actual_range_A,
                    "provenance": state.provenance,
                }
            )
            _interruptible_sleep(float(config.range_settle_delay_ms) / 1000.0, should_stop)
            discard_remaining = max(discard_remaining, int(config.discard_after_range_change))
        return discard_remaining, last_actual_range_A

    def _range_discard_decision(
        self,
        config: SweepConfig,
        control: CurrentRangeControl | None,
        discard_remaining: int,
        last_actual_range_A: float | None,
        should_stop: StopCallback | None,
        result: SweepResult,
    ) -> tuple[int, float | None, bool]:
        if control is None:
            return discard_remaining, last_actual_range_A, False
        state = control.snapshot()
        if state.autorange is False or not self._range_telemetry:
            if discard_remaining > 0:
                return discard_remaining - 1, last_actual_range_A, True
            return discard_remaining, last_actual_range_A, False
        state = self._refresh_current_range_state(control, should_stop)
        actual = state.actual_range_A
        changed = (
            last_actual_range_A is not None
            and actual is not None
            and abs(actual - last_actual_range_A) > max(1e-15, abs(last_actual_range_A) * 1e-6)
        )
        if changed:
            result.range_events.append(
                {
                    "after_points": len(result.points),
                    "requested_after_points": None,
                    "action": "range_detected",
                    "value": None,
                    "autorange": state.autorange,
                    "range_A": actual,
                    "provenance": state.provenance,
                }
            )
            self._mark_range_change(control, actual)
            _interruptible_sleep(float(config.range_settle_delay_ms) / 1000.0, should_stop)
            discard_remaining = max(discard_remaining, int(config.discard_after_range_change))
        last_actual_range_A = actual if actual is not None else last_actual_range_A
        if discard_remaining > 0:
            return discard_remaining - 1, last_actual_range_A, True
        return discard_remaining, last_actual_range_A, False

    @staticmethod
    def _validated_readback(source_value: float, measured_value: float) -> tuple[float, float]:
        source = float(source_value)
        measured = float(measured_value)
        if not math.isfinite(source) or not math.isfinite(measured):
            raise RuntimeError(
                f"Non-finite measurement readback: source={source!r}, measured={measured!r}"
            )
        return source, measured

    def _safe_output_off_preserving_error(self) -> None:
        active_exc = sys.exc_info()[1]
        try:
            self.instrument.output_off()
        except Exception as off_exc:
            if active_exc is not None:
                raise RuntimeError(
                    "Measurement failed, and the safety output-off command or confirmation also failed. "
                    f"Original error: {active_exc}; output-off error: {off_exc}"
                ) from active_exc
            raise
