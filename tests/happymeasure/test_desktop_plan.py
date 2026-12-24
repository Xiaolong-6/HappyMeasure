"""Plan sizing and validation operate on base SI values before any output request."""

from dataclasses import replace

import pytest

from happymeasure.engine.config import preview
from keith_ivt.models import (
    SweepConfig,
    SweepKind,
    SweepMode,
    make_source_values,
    source_grid,
    source_values_for_config,
    timed_count,
    validate_config,
)

STEP = SweepConfig(SweepMode.VOLTAGE_SOURCE, -0.2, 0.65, 0.01, 0.001)
TIME = replace(STEP, sweep_kind=SweepKind.CONSTANT_TIME, custom_acquisition=True)


@pytest.mark.parametrize(
    ("config", "error"),
    [
        (replace(TIME, duration_s=0.0), "Duration must be positive"),
        (replace(TIME, interval_s=-0.001), "Interval must be positive"),
        (replace(TIME, trigger_delay_s=-10e-6), "Trigger delay"),
        (replace(TIME, digital_filter_count=0), "Digital filter count"),
        (replace(TIME, sweep_kind=SweepKind.STEP), "only for Time"),
    ],
)
def test_bad_timing_or_profile_never_passes_config_validation(config, error):
    with pytest.raises(ValueError, match=error):
        validate_config(config)


def test_estimates_match_stepped_and_scheduled_programs():
    assert source_grid(0.65, -0.2, -0.01).count == len(source_values_for_config(STEP))
    assert timed_count(TIME.duration_s, TIME.interval_s) == len(source_values_for_config(TIME))
    single = replace(STEP, start=0.65, hysteresis=True)
    assert source_grid(single.start, single.stop, single.step).count == 1
    assert source_values_for_config(single) == [0.65]
    assert preview(single)["values"] == [0.65]
    with pytest.raises(ValueError, match="too small"):
        make_source_values(1, 1.0000000000000002, 1e-18)


def test_preview_rejects_oversized_plans_before_allocating_and_never_guesses_fast_count(
    monkeypatch,
):
    from happymeasure.engine import config as engine_config
    from keith_ivt import models

    def unexpected_allocation(*args):
        pytest.fail("A bad plan or open-ended hold cannot allocate a source sequence")

    monkeypatch.setattr(models, "source_values_for_config", unexpected_allocation)
    monkeypatch.setattr(engine_config, "source_values_for_config", unexpected_allocation)
    for config in (replace(STEP, step=1e-9), replace(TIME, duration_s=1e7)):
        with pytest.raises(ValueError, match="1,000,000"):
            preview(config)
    for hold in (
        replace(TIME, continuous_time=True, interval_s=0.1),
        replace(TIME, custom_acquisition=False, fast_acquisition=True, interval_s=1e-12),
    ):
        result = preview(hold)
        assert result["total"] is None
        assert result["values"] == [hold.constant_value] * 2
