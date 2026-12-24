from __future__ import annotations

import pytest

from keith_ivt.core.adaptive_logic import adaptive_values_from_logic
from keith_ivt.models import (
    SweepConfig,
    SweepKind,
    SweepMode,
    make_constant_time_values,
    make_source_values,
    validate_config,
)


@pytest.mark.parametrize(
    ("start", "stop", "step", "expected"),
    [
        (-1, 1, 1, [-1.0, 0.0, 1.0]),
        (-1, 1, -1, [-1.0, 0.0, 1.0]),
        (1, -1, 1, [1.0, 0.0, -1.0]),
        (1, -1, -1, [1.0, 0.0, -1.0]),
        (1, 1, 1, [1.0]),
    ],
)
def test_make_source_values_uses_step_as_magnitude(
    start: float, stop: float, step: float, expected: list[float]
) -> None:
    assert make_source_values(start, stop, step) == expected


def test_make_source_values_rejects_zero_step() -> None:
    with pytest.raises(ValueError, match="Step cannot be zero"):
        make_source_values(0, 1, 0)


@pytest.mark.parametrize("step", [1e-15, 1e-18, -1e-18])
def test_small_steps_never_turn_the_endpoint_tolerance_into_extra_points(step: float) -> None:
    assert make_source_values(0, 2 * step, step) == [0, step, 2 * step]


def test_unrepresentable_step_fails_instead_of_repeating_the_same_point() -> None:
    with pytest.raises(ValueError, match="too small to advance"):
        make_source_values(1, 1.0000000000000002, 1e-18)


@pytest.mark.parametrize(
    ("start", "stop", "step"),
    [
        (float("nan"), 1.0, 0.1),
        (0.0, float("inf"), 0.1),
        (0.0, 1.0, float("-inf")),
    ],
)
def test_make_source_values_rejects_non_finite_inputs(
    start: float, stop: float, step: float
) -> None:
    with pytest.raises(ValueError, match="Start, stop, and step must be finite"):
        make_source_values(start, stop, step)


def test_constant_time_values_and_validation() -> None:
    assert make_constant_time_values(0.5, 1.0, 0.5) == [0.5, 0.5, 0.5]
    assert len(make_constant_time_values(0.5, 0.3, 0.1)) == 4
    assert len(make_constant_time_values(0.5, 0.7, 0.1)) == 8
    with pytest.raises(ValueError):
        make_constant_time_values(0.5, 0.0, 0.5)
    with pytest.raises(ValueError, match="must be finite"):
        make_constant_time_values(0.5, float("inf"), 0.5)
    cfg = SweepConfig(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=0,
        stop=1,
        step=1,
        compliance=0.01,
        sweep_kind=SweepKind.CONSTANT_TIME,
        duration_s=1,
        interval_s=0.2,
    )
    validate_config(cfg)


def test_validate_config_rejects_bad_ranges_and_compliance() -> None:
    cfg = SweepConfig(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=0,
        stop=1,
        step=1,
        compliance=0.01,
        auto_source_range=False,
        source_range=0,
    )
    with pytest.raises(ValueError):
        validate_config(cfg)
    cfg = SweepConfig(mode=SweepMode.VOLTAGE_SOURCE, start=0, stop=1, step=1, compliance=0)
    with pytest.raises(ValueError):
        validate_config(cfg)


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"compliance": float("nan")}, "Compliance must be finite"),
        ({"nplc": float("inf")}, "NPLC must be finite"),
        ({"delay_s": float("-inf")}, "Delay must be finite"),
        (
            {"auto_source_range": False, "source_range": float("nan")},
            "Fixed source range must be finite",
        ),
        (
            {"auto_measure_range": False, "measure_range": float("inf")},
            "Fixed measure range must be finite",
        ),
        ({"range_settle_delay_ms": float("nan")}, "Range settle delay must be finite"),
        (
            {"discard_after_range_change": float("inf")},
            "Discard readings after range change must be finite",
        ),
        (
            {"sweep_kind": SweepKind.CONSTANT_TIME, "constant_value": float("nan")},
            "Constant value must be finite",
        ),
        (
            {"sweep_kind": SweepKind.CONSTANT_TIME, "duration_s": float("inf")},
            "Duration must be finite",
        ),
        (
            {"sweep_kind": SweepKind.CONSTANT_TIME, "interval_s": float("nan")},
            "Interval must be finite",
        ),
        (
            {"sweep_kind": SweepKind.MANUAL_OUTPUT, "constant_value": float("inf")},
            "Manual output value must be finite",
        ),
    ],
)
def test_validate_config_rejects_non_finite_active_values(changes, message: str) -> None:
    values = dict(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=0.0,
        stop=1.0,
        step=0.1,
        compliance=0.01,
        nplc=0.1,
    )
    values.update(changes)

    with pytest.raises(ValueError, match=message):
        validate_config(SweepConfig(**values))


def test_adaptive_logic_values() -> None:
    vals = adaptive_values_from_logic("values = [0, 0.5, 1]")
    assert vals == [0.0, 0.5, 1.0]
    vals = adaptive_values_from_logic("values = linspace(0, 1, 3)")
    assert vals == [0.0, 0.5, 1.0]


@pytest.mark.parametrize(
    "logic",
    [
        "import os\nvalues = [0]",
        "values = __import__('os').getcwd()",
        "values = [x for x in range(3)]",
        "other = [0]",
        "values = [float('nan')]",
    ],
)
def test_adaptive_logic_rejects_executable_python(logic: str) -> None:
    with pytest.raises(ValueError):
        adaptive_values_from_logic(logic)


def test_adaptive_logic_rejects_huge_generated_plan_before_allocation() -> None:
    with pytest.raises(ValueError, match="must not exceed"):
        adaptive_values_from_logic("values = linspace(0, 1, 100001)")


@pytest.mark.parametrize(
    "low,high,step,expected",
    [
        (1.0, 1.002, 0.00001, 201),
        (2.0, 2.05, 0.0001, 501),
        (10.0, 10.5, 0.0005, 1001),
        (0.0, 0.3, 0.1, 4),
        (0.0, 0.3, 0.1 + 1e-17, 4),
        (0.0, 2e-18, 1e-18, 3),
    ],
)
def test_step_and_adaptive_include_every_reachable_endpoint(low, high, step, expected):
    from keith_ivt.sweeps.table_sweep import parse_segment_text

    for start, stop in ((low, high), (high, low)):
        values = make_source_values(start, stop, step)
        assert len(values) == expected
        assert values[0] == start and values[-1] == stop
        assert len(set(values)) == expected
        assert (
            parse_segment_text(
                f"{start},{stop},{step}", remove_duplicates=False, max_points=expected
            )
            == values
        )
        with pytest.raises(ValueError, match="exceeds"):
            parse_segment_text(f"{start},{stop},{step}", max_points=expected - 1)


def test_step_keeps_off_grid_last_point_and_zero_crossing():
    assert make_source_values(0, 1, 0.3) == [0, 0.3, 0.6, 0.9]
    assert make_source_values(1, 0, 0.3) == [1, 0.7, 0.4, 0.1]
    assert make_source_values(-0.3, 0.3, 0.1)[3] == 0
    assert make_source_values(1, 1.000009999999, 0.00001) == [1]


@pytest.mark.parametrize(
    "expression",
    [
        "[0, True, 0]",
        "[-False]",
        "linspace(False, 1, 3)",
        "logspace(1, True, 3)",
        "linspace(0, 1, True)",
        "logspace(1, 10, 3.8)",
        "linspace(0, 1, 3.0)",
        "linspace(0, 1, 1e300)",
        "[1e500]",
        "[" + "9" * 400 + "]",
    ],
)
def test_logic_rejects_non_numeric_or_unrepresentable_programs(expression):
    with pytest.raises(ValueError):
        adaptive_values_from_logic("values = " + expression)


def test_logic_rejects_invalid_api_types_without_changing_return_sweep():
    from keith_ivt.core.adaptive_logic import linspace, logspace

    for function in (linspace, logspace):
        for args in ((True, 1, 2), ("1", 1, 2), (1, 2, True), (1, 2, 3.8)):
            with pytest.raises(ValueError):
                function(*args)
    with pytest.raises(ValueError):
        adaptive_values_from_logic(1)
    with pytest.raises(ValueError):
        adaptive_values_from_logic("values = [1]", remove_duplicates="false")
    assert adaptive_values_from_logic("values = [0,1,1,0]") == [0, 1, 0]
