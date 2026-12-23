"""Non-allocating draft estimates for steps and timed holds.

A valid pasted SI suffix can change a point count by many orders of magnitude.
The estimate is never used as a list of setpoints or a reporting limit.
"""

from __future__ import annotations

import math
from tkinter import messagebox

from keith_ivt.models import SweepConfig, SweepKind, source_grid


def step_count(start: float, stop: float, step: float) -> int:
    if step == 0:
        raise ValueError("Step cannot be zero.")
    if start == stop:
        return 1
    step = abs(step)
    direction = math.copysign(step, stop - start)
    if start + direction == start or stop + direction == stop:
        raise ValueError("Step is too small to advance the source. Check the units.")
    span = abs(stop - start) / step
    if not math.isfinite(span):
        raise ValueError("The requested point count is too large. Check the units.")
    return source_grid(start, stop, step).count


def timed_count(duration: float, interval: float) -> int:
    if duration <= 0 or interval <= 0 or not math.isfinite(duration / interval):
        raise ValueError("Duration and interval must be finite and positive.")
    return math.floor(duration / interval + 1e-12) + 1


def confirm_large_plan(config: SweepConfig) -> bool:
    """Check unexpectedly large allocations before normal validation builds a list."""
    if config.sweep_kind is SweepKind.STEP:
        count = step_count(config.start, config.stop, config.step)
        if config.hysteresis:
            count = 2 * count - 1
    elif config.sweep_kind is SweepKind.CONSTANT_TIME and not (
        config.fast_acquisition or config.continuous_time
    ):
        count = timed_count(config.duration_s, config.interval_s)
    else:
        return True
    if count <= 1_000_000:
        return True
    return messagebox.askokcancel(
        "Check acquisition size",
        f"This program requests approximately {count:,} points. Check the units before starting.\n\n"
        "Building the full sequence can exhaust memory or make the application unresponsive. Continue?",
        default=messagebox.CANCEL,
        icon=messagebox.WARNING,
    )
