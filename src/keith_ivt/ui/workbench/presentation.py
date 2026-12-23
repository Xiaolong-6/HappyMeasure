"""Pure presentation functions. Do not query instruments or generate sweep values here."""

from __future__ import annotations

from dataclasses import dataclass
from math import isfinite

from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint


def quantity(value: float, unit: str) -> str:
    """Short unambiguous SI labels for a program, without readback precision."""
    if not isfinite(value):
        return "—"
    if 0 < abs(value) < 1:
        for divisor, prefix in ((1e-3, "m"), (1e-6, "μ"), (1e-9, "n"), (1e-12, "p")):
            if abs(value) >= divisor:
                return f"{value / divisor:g} {prefix}{unit}"
    return f"{value:g} {unit}"


def direction(mode: SweepMode) -> str:
    return "V → I" if mode is SweepMode.VOLTAGE_SOURCE else "I → V"


def profile(config: SweepConfig) -> str:
    if config.fast_acquisition:
        return "Fast"
    return "Custom" if config.custom_acquisition else "Standard"


@dataclass(frozen=True)
class Program:
    """A projection shared by draft, immutable acquisition and historical trace."""

    name: str
    mode: SweepMode
    kind: SweepKind
    compliance: float
    start: float
    stop: float
    step: float
    reverse: bool
    level: float
    duration: float
    continuous: bool
    pacing: str

    @classmethod
    def from_config(cls, config: SweepConfig) -> Program:
        return cls(
            config.device_name,
            config.mode,
            config.sweep_kind,
            config.compliance,
            config.start,
            config.stop,
            config.step,
            config.hysteresis,
            config.constant_value,
            config.duration_s,
            config.continuous_time,
            profile(config),
        )

    @property
    def units(self) -> tuple[str, str]:
        return ("V", "A") if self.mode is SweepMode.VOLTAGE_SOURCE else ("A", "V")

    @property
    def description(self) -> str:
        source, _ = self.units
        if self.kind is SweepKind.CONSTANT_TIME:
            time = "Until STOP" if self.continuous else f"{self.duration:g} s"
            detail = f"{quantity(self.level, source)}   ·   {time}"
        elif self.kind is SweepKind.STEP:
            arrow = "⇄" if self.reverse else "→"
            detail = f"{quantity(self.start,source)} {arrow} {quantity(self.stop,source)}"
        elif self.kind is SweepKind.ADAPTIVE:
            detail = "Forward + reverse" if self.reverse else "Segments"
        else:
            detail = quantity(self.level, source)
        return f"{self.kind.value.title()}   ·   {direction(self.mode)}   ·   {detail}"

    @property
    def limit(self) -> str:
        return "Limit " + quantity(self.compliance, self.units[1])


def statistics(points: list[SweepPoint], window: int | None = None) -> str:
    """O(1) even for a long continuous acquisition. Use real sample timestamps."""
    count = len(points)
    text = f"{count:,} pts"
    if window is not None and count > window:
        text = f"Time {window:,} / {text}"
    if points:
        text += f"  ·  {points[-1].elapsed_s:.2f} s"
        span = points[-1].elapsed_s - points[0].elapsed_s
        if count > 1 and span > 0:
            text += f"  ·  Avg {(count - 1) / span:.1f} Sa/s"
    return text


def settings_lines(config: SweepConfig) -> list[tuple[str, str]]:
    """Describe only the sampled run, including the effective Time profile."""
    p = Program.from_config(config)
    src, measured = p.units
    source_range = "Auto" if config.auto_source_range else quantity(config.source_range, src)
    measure_range = (
        "Auto" if config.auto_measure_range else quantity(config.measure_range, measured)
    )
    lines = [
        ("Operator", config.operator or "—"),
        (
            "Connection",
            ("Simulator" if config.debug else "Serial")
            + "   ·   "
            + ("Front" if config.terminal.value == "FRON" else "Rear")
            + "   ·   "
            + config.sense_mode.value[0]
            + "-wire",
        ),
        ("Initial ranges", f"Source {source_range}   ·   Measure {measure_range}"),
        ("Timing", f"{config.nplc:g} NPLC   ·   {config.delay_s:g} s delay"),
    ]
    if p.kind is SweepKind.STEP:
        lines.append(("Step", quantity(config.step, src)))
    if p.kind is SweepKind.CONSTANT_TIME:
        period = (
            "No fixed interval" if config.fast_acquisition else f"{config.interval_s:g} s interval"
        )
        lines.append(("Acquisition", p.pacing + "   ·   " + period))
    if config.debug:
        lines.append(("Simulator load", config.debug_model))
    return lines


def range_caption(
    config: SweepConfig, *, recorded: bool, telemetry: bool = False, snapshot=None
) -> str:
    """Only live current measurements can report a range from instrument telemetry."""
    unit = "A" if config.measure_scpi == "CURR" else "V"
    setting = "Auto" if config.auto_measure_range else quantity(config.measure_range, unit)
    if recorded:
        return f"Initial range   {setting}"
    if unit == "V" or snapshot is None:
        return f"Range setting   {setting}"
    if telemetry and snapshot.actual_range_A is not None:
        return f"Range   {quantity(snapshot.actual_range_A, unit)}"
    if snapshot.autorange is False and snapshot.fixed_range_A is not None:
        return f"Fixed range   {quantity(snapshot.fixed_range_A, unit)}"
    if snapshot.autorange:
        return "Auto range" if telemetry else "Auto   ·   Unmonitored"
    return f"Range setting   {setting}"
