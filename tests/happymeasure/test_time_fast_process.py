from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import multiprocessing as mp
import threading
import time
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest

from keith_ivt.core.current_range import CurrentRangeControl
from keith_ivt.drivers.base import DriverCapabilities
from keith_ivt.instrument.simulator import SimulatedKeithley, SimulatorFaultProfile, TIMING_MODEL
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult
from keith_ivt.services.measurement_service import MeasurementService
from keith_ivt.ui import time_fast_process as fast
from keith_ivt.ui.shutdown_safety import ShutdownSafetyMixin

CONFIG = SweepConfig(
    mode=SweepMode.VOLTAGE_SOURCE,
    start=0,
    stop=0,
    step=1,
    compliance=0.01,
    constant_value=0.1,
    nplc=0.1,
    debug=True,
    debug_model=TIMING_MODEL,
    sweep_kind=SweepKind.CONSTANT_TIME,
    fast_acquisition=True,
    range_settle_delay_ms=0,
    discard_after_range_change=0,
    duration_s=0.1,
)


def _run(**changes):
    return fast.FastRun(
        replace(CONFIG, **changes),
        None,
        threading.Event(),
        threading.Event(),
        CurrentRangeControl(),
    )


def _until(predicate, timeout=8):
    deadline = time.monotonic() + timeout
    while not predicate():
        if time.monotonic() >= deadline:
            pytest.fail("Timed out waiting for acquisition")
        time.sleep(0.01)


def test_spawn_controls_without_ui_drain_then_immediate_restart():
    run = _run(continuous_time=True)
    with ThreadPoolExecutor() as pool:
        future = pool.submit(run.run)
        try:
            points = run.result.points
            _until(lambda: len(points) > 4)
            run.pause.set()
            time.sleep(0.2)
            count = len(points)
            run.control.request_fixed_range(1e-3)
            time.sleep(0.12)
            assert len(points) == count
            run.pause.clear()
            _until(lambda: run.control.snapshot().fixed_range_A == 1e-3)
            _until(lambda: len(points) > count + 2)
            run.control.request_autorange(True)
            _until(lambda: run.control.snapshot().autorange is True)
            run.pause.set()
            time.sleep(0.15)
        finally:
            run.stop.set()
        result = future.result(timeout=5)
    assert all(b.elapsed_s > a.elapsed_s for a, b in zip(points, points[1:]))
    assert result.points and all(p.timestamp for p in points)
    assert _run(mode=SweepMode.CURRENT_SOURCE).run().points
    assert not any(job.name == "TIME Fast acquisition" for job in mp.active_children())


def test_stop_during_spawn_prevents_meter_creation_and_missing_capabilities_fail_closed():
    # A missing capability would fail immediately if the startup stop were ignored.
    run = _run(debug=False, port="COM_FAKE")
    run.stop.set()
    assert run.run().points == []
    with pytest.raises(fast.FastRunError, match="not validated"):
        _run(debug=False, port="COM_FAKE").run()
    cap = DriverCapabilities("synthetic", supports_fast_acquisition=True)
    meter = fast._meter(replace(CONFIG, debug=False, port="COM_FAKE", baud_rate=57600), cap)
    assert meter.capabilities == cap and meter.port == "COM_FAKE" and meter.baud_rate == 57600
    assert meter._ser is None


class _FaultMeter(SimulatedKeithley):
    def read_source_and_measure(self):
        self._read_count += 1
        if self._read_count == 2:
            return 0.1, float("nan")
        if self._read_count == 305:
            raise TimeoutError("synthetic timeout")
        return 0.1, float(self._read_count)

    def consume_measurement_overflow(self):
        return True


def _faulting_child(pipe, config, capabilities):
    with pipe, patch.object(fast, "_meter", return_value=_FaultMeter()):
        fast._Owner(pipe, config).run(capabilities)


def _cleanup_failure(pipe, config, capabilities):
    meter = SimulatedKeithley(fault_profile=SimulatorFaultProfile(output_off_error="off failed"))
    with pipe, patch.object(fast, "_meter", return_value=meter):
        fast._Owner(pipe, config).run(capabilities)


def _incomplete_child(pipe, config, capabilities):
    with pipe:
        pipe.send(("ready",))
        pipe.recv()
        pipe.send(("data", 0, [SweepPoint(1, 2, 0.03)], None))
        # Exit before cleanup acknowledgement, even though the exit code is zero.


def test_timeout_rescues_every_point_and_overflow_beyond_the_display(monkeypatch):
    monkeypatch.setattr(fast, "_acquire", _faulting_child)
    run = _run(continuous_time=True)
    with pytest.raises(fast.FastRunError, match="synthetic timeout") as failure:
        run.run()
    start, preview = run.preview()
    assert start > 0 and preview == run.result.points[start:] and preview[-1].measured_value == 304
    app = Mock(_live_points=preview, settings=SimpleNamespace(auto_save_backup=True))
    with patch("keith_ivt.ui.shutdown_safety.autosave_result") as save:
        result = ShutdownSafetyMixin._rescue_partial_result(app, failure.value)
    save.assert_called_once_with(result)
    assert "partial" in app._datasets.add_result.call_args.args[1]
    assert [p.measured_value for p in result.points] == [1, *range(3, 305)]
    assert "synthetic timeout" in result.warnings[0]
    assert result.warnings[1] == "Skipped 1 Keithley overflow measurement(s)."


def test_unexpected_child_exit_preserves_received_prefix_and_allows_restart(monkeypatch):
    with monkeypatch.context() as context:
        context.setattr(fast, "_acquire", _incomplete_child)
        with pytest.raises(fast.FastRunError, match="Verify OUTPUT OFF") as failure:
            _run().run()
    assert failure.value.partial.points == [SweepPoint(1, 2, 0.03)]
    assert _run().run().points


def test_cleanup_failure_cancels_pending_close_and_keeps_received_data(monkeypatch):
    class Base:
        def _handle_error(self, exc):
            self.error = exc

    class ClosingApp(ShutdownSafetyMixin, Base):
        _close_after_sweep = True
        root = Mock()
        _datasets = Mock()
        _refresh_trace_list = Mock()
        log_event = Mock()
        backup_text = Mock()
        settings = SimpleNamespace(auto_save_backup=False)

    monkeypatch.setattr(fast, "_acquire", _cleanup_failure)
    with pytest.raises(fast.FastRunError, match="off failed") as failure:
        _run().run()
    app = ClosingApp()
    with patch("keith_ivt.ui.shutdown_safety.messagebox.showwarning") as warn:
        app._handle_error(failure.value)
    assert app.error is failure.value and app._last_result.points
    assert "off failed" in app._last_result.warnings[0]
    assert not app._close_after_sweep
    app.root.destroy.assert_not_called()
    assert "OUTPUT OFF" in warn.call_args.args[1]


def test_reused_result_is_rejected_before_reset():
    meter = SimulatedKeithley()
    with pytest.raises(ValueError, match="fresh result"):
        MeasurementService.run_source_meter(
            meter, CONFIG, result_buffer=SweepResult(CONFIG, [SweepPoint(1, 2)])
        )
    assert meter.events == []


@pytest.mark.parametrize("reason", ["stop", "lost_parent", "disconnected", "send_failure"])
def test_blocked_preview_never_delays_reads_or_output_off(monkeypatch, reason):
    """Stall a real pipe's writer while the runner and control reader keep going."""
    meter = SimulatedKeithley()
    monkeypatch.setattr(fast, "_meter", lambda *_: meter)
    entered = threading.Event()
    release = threading.Event()
    parent, child = mp.Pipe()
    send = child.send

    def blocked_send(record):
        if record[0] == "data":
            entered.set()
            assert release.wait(5)
            if reason == "send_failure":
                raise BrokenPipeError()
        send(record)

    monkeypatch.setattr(child, "send", blocked_send)
    owner = fast._Owner(child, replace(CONFIG, continuous_time=True, output_off_after_run=False))
    owner.parent = Mock()
    owner.parent.is_alive.return_value = True
    with parent, child, ThreadPoolExecutor() as pool:
        future = pool.submit(owner.run, None)
        try:
            assert parent.recv() == ("ready",)
            parent.send((False, False, []))
            assert entered.wait(3)
            count = len(owner.result.points)
            _until(lambda: len(owner.result.points) >= count + 5, timeout=2)
            if reason == "stop":
                parent.send((True, False, []))
            elif reason == "lost_parent":
                owner.parent.is_alive.return_value = False
            elif reason == "disconnected":
                parent.close()
            else:
                release.set()
            _until(lambda: "close" in meter.events, timeout=2)
            assert meter.events[-2:] == ["output_off", "close"]
            assert not meter._output
            if reason in {"stop", "lost_parent"}:
                release.set()
                while (record := parent.recv())[0] != "end":
                    pass
                assert (record[3] is None) == (reason == "stop")
                parent.send(None)
        finally:
            release.set()
            parent.close()
        future.result(timeout=3)


def test_stop_during_io_waits_for_read_then_preserves_it(monkeypatch):
    meter = SimulatedKeithley()
    monkeypatch.setattr(fast, "_meter", lambda *_: meter)
    entered = threading.Event()
    resume = threading.Event()

    def read():
        entered.set()
        assert resume.wait(3)
        return 0.1, 0.00001

    monkeypatch.setattr(meter, "read_source_and_measure", read)
    parent, child = mp.Pipe()
    owner = fast._Owner(child, replace(CONFIG, continuous_time=True, output_off_after_run=False))
    with parent, child, ThreadPoolExecutor() as pool:
        future = pool.submit(owner.run, None)
        try:
            assert parent.recv() == ("ready",)
            parent.send((False, False, []))
            assert entered.wait(2)
            parent.send((True, False, []))
            assert "output_off" not in meter.events
            resume.set()
            while (record := parent.recv())[0] != "end":
                pass
            parent.send(None)
            assert record == ("end", 1, [], None)
            assert meter.events[-2:] == ["output_off", "close"]
        finally:
            resume.set()
            parent.close()
        future.result(timeout=3)
