"""Spawned TIME Fast meter owner and the desktop's per-run IPC bridge.

The acquisition loop only appends to the runner's result. A separate sender
streams bounded slices of that list. A slow reader can block the sender but
cannot fill a queue on the acquisition thread. Only the monitor reads the
pipe in the parent. Tk consumes the received prefix at its own pace.
"""

from __future__ import annotations

import multiprocessing as mp
import threading
import traceback

from keith_ivt.core.current_range import CurrentRangeControl
from keith_ivt.drivers.base import DriverCapabilities
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.instrument.simulator import SimulatedKeithley
from keith_ivt.models import SweepConfig, SweepKind, SweepPoint, SweepResult, validate_config
from keith_ivt.services.measurement_service import MeasurementService

_BLOCK = 128


def _meter(config: SweepConfig, capabilities: DriverCapabilities | None) -> SourceMeter:
    if config.debug:
        return SimulatedKeithley(model_name=config.debug_model)
    if capabilities is None or not capabilities.supports_fast_acquisition:
        raise ValueError("Fast acquisition is not validated for the connected instrument.")
    meter = Keithley2400Serial(port=config.port, baud_rate=config.baud_rate)
    meter.capabilities = capabilities
    return meter


class _Owner:
    """Child-only state. One control reader and one data writer per connection."""

    def __init__(self, pipe, config: SweepConfig):
        self.pipe = pipe
        self.result = SweepResult(config, [])
        self.control = CurrentRangeControl() if config.measure_scpi == "CURR" else None
        self.parent = mp.parent_process()
        self.stopped = False
        self.paused = False
        self.finished = threading.Event()
        self.send_failed = threading.Event()

    def _receive(self) -> None:
        stop, pause, actions = self.pipe.recv()
        self.stopped |= stop
        self.paused = pause
        if self.control is not None:
            for action in actions:
                self.control.enqueue(action)

    def should_stop(self) -> bool:
        if self.send_failed.is_set() or (self.parent is not None and not self.parent.is_alive()):
            raise RuntimeError("Lost communication with the measurement controller.")
        while self.pipe.poll():
            self._receive()
        return self.stopped

    def _stream(self) -> None:
        sent = 0
        previous = None
        try:
            while True:
                final = self.finished.wait(0.04)
                state = self.control.snapshot() if self.control else None
                end = len(self.result.points)
                while sent < end or state != previous:
                    block = self.result.points[sent : min(end, sent + _BLOCK)]
                    self.pipe.send(("data", sent, block, state))
                    sent += len(block)
                    previous = state
                if final:
                    return
        except Exception:
            self.send_failed.set()

    def run(self, capabilities: DriverCapabilities | None) -> None:
        config = self.result.config
        error = None
        # A Stop issued while Windows was spawning must be seen before opening
        # the port. No output is possible until the parent answers.
        self.pipe.send(("ready",))
        self._receive()
        writer = threading.Thread(target=self._stream, name="TIME Fast data")
        writer.start()
        try:
            validate_config(config)
            if config.sweep_kind is not SweepKind.CONSTANT_TIME or not config.fast_acquisition:
                raise ValueError("The acquisition process requires TIME Fast.")
            if not self.should_stop():
                with _meter(config, capabilities) as meter:
                    MeasurementService.run_source_meter(
                        meter,
                        config,
                        should_stop=self.should_stop,
                        should_pause=lambda: self.paused,
                        current_range_control=self.control,
                        result_buffer=self.result,
                    )
        except Exception as exc:
            error = f"{exc}\n{traceback.format_exc()}"
        finally:
            # Never wait for the sender while the instrument is open.
            self.finished.set()
            writer.join()
        if not self.send_failed.is_set():
            self.pipe.send(("end", len(self.result.points), self.result.warnings, error))
            # Keep the control endpoint open for a racing Pause/Stop until
            # the monitor has consumed the terminal record.
            while self.pipe.recv() is not None:
                pass


def _acquire(pipe, config: SweepConfig, capabilities: DriverCapabilities | None) -> None:
    with pipe:
        try:
            _Owner(pipe, config).run(capabilities)
        except (EOFError, BrokenPipeError):
            # No recipient remains. The meter context has already unwound.
            return


class FastRunError(RuntimeError):
    def __init__(self, message: str, partial: SweepResult):
        super().__init__(message)
        self.partial = partial


class FastRun:
    """Parent side. Never passes a Tk object, live driver or thread lock to spawn."""

    def __init__(
        self,
        config: SweepConfig,
        capabilities: DriverCapabilities | None,
        stop: threading.Event,
        pause: threading.Event,
        control: CurrentRangeControl,
    ):
        self.result = SweepResult(config, [])
        self.capabilities = capabilities
        self.stop = stop
        self.pause = pause
        self.control = control
        self._displayed = 0

    def preview(self) -> tuple[int, list[SweepPoint]]:
        # The monitor only extends the list, never mutates an existing point.
        end = len(self.result.points)
        start = max(self._displayed, end - _BLOCK)
        block = self.result.points[start:end]
        self._displayed = end
        return start, block

    def _monitor(self, pipe) -> str | None:
        if pipe.recv() != ("ready",):
            raise RuntimeError("Missing acquisition startup handshake.")
        previous = None
        while True:
            # Python joins non-daemon children at interpreter shutdown. Ask
            # for cooperative Stop if the main thread has already exited.
            flags = (
                self.stop.is_set() or not threading.main_thread().is_alive(),
                self.pause.is_set(),
            )
            actions = self.control.drain_actions()
            if flags != previous or actions:
                pipe.send((*flags, actions))
                previous = flags
            if not pipe.poll(0.01):
                continue
            kind, offset, batch, detail = pipe.recv()
            if offset != len(self.result.points):
                raise RuntimeError("Incomplete acquisition data stream.")
            if kind == "end":
                self.result.warnings.extend(batch)
                pipe.send(None)
                return detail
            if kind != "data" or len(batch) > _BLOCK:
                raise RuntimeError("Invalid acquisition data block.")
            self.result.points.extend(batch)
            if detail is not None:
                self.control.update_state(detail)

    def run(self) -> SweepResult:
        ctx = mp.get_context("spawn")
        parent, child = ctx.Pipe()
        process = ctx.Process(
            target=_acquire,
            args=(child, self.result.config, self.capabilities),
            name="TIME Fast acquisition",
        )
        try:
            with parent:
                with child:
                    process.start()
                error = self._monitor(parent)
        except Exception as exc:
            raise FastRunError(
                "TIME Fast acquisition interrupted. Verify OUTPUT OFF on the instrument. "
                f"{type(exc).__name__}: {exc}",
                self.result,
            ) from exc
        finally:
            # Closing the parent's endpoint also requests fail-safe cleanup on
            # protocol/monitor failure. Never terminate a live meter owner.
            if process.pid is not None:
                process.join()
            code = process.exitcode
            process.close()
        if error or code:
            raise FastRunError(
                error or f"Acquisition exited with code {code}. Verify OUTPUT OFF.",
                self.result,
            )
        return self.result
