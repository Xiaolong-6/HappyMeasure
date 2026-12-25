from __future__ import annotations

import pytest

from tools.validation.fast_backup import summarize


def test_checkpoint_benchmark_compares_each_pair_in_its_actual_order() -> None:
    runs = [
        {"auto_backup": False, "mean_hz": 100},
        {"auto_backup": True, "mean_hz": 90},
        {"auto_backup": True, "mean_hz": 202},
        {"auto_backup": False, "mean_hz": 200},
    ]
    report = summarize(runs)
    assert report["paired_hz_change_pct"] == [-10, 1]
    assert report["median_paired_hz_change_pct"] == pytest.approx(-4.5)
    assert report["median_hz_by_mode"] == {"on": 146, "off": 150}
