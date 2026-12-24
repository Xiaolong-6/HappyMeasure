"""Compatibility guarantees for legacy CSV backups."""

from dataclasses import replace
from datetime import datetime
from unittest.mock import Mock

import pytest

from happymeasure.engine import Session
from keith_ivt.data import backup
from keith_ivt.data.importers import load_csv
from keith_ivt.models import SweepConfig, SweepMode, SweepPoint, SweepResult


def _result(value=1e-6):
    config = SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 1, 0.1, 0.001, debug=True)
    return SweepResult(config, [SweepPoint(0.0, value)])


def test_identical_clock_reads_create_two_complete_backups(monkeypatch, tmp_path):
    clock = Mock()
    clock.now.return_value = datetime(2026, 1, 1, 12, 30, 1)
    monkeypatch.setattr(backup, "datetime", clock)
    a = backup.autosave_result(_result(), tmp_path)
    b = backup.autosave_result(_result(2e-6), tmp_path)
    assert a != b
    assert set(tmp_path.iterdir()) == {a, b}
    assert [load_csv(p)[0].points[0].measured_value for p in (a, b)] == [1e-6, 2e-6]


def test_failed_classic_flush_leaves_no_visible_or_partial_file(monkeypatch, tmp_path):
    existing = backup.autosave_result(_result(), tmp_path)
    monkeypatch.setattr(backup.os, "fsync", Mock(side_effect=OSError("disk full")))
    with pytest.raises(OSError, match="disk full"):
        backup.autosave_result(_result(2e-6), tmp_path)
    assert list(tmp_path.iterdir()) == [existing]
    assert load_csv(existing)[0].points[0].measured_value == 1e-6


@pytest.mark.parametrize("state", ["stopped", "error"])
def test_desktop_imports_legacy_backups_without_rewriting_partial_measurements(tmp_path, state):
    legacy = replace(
        _result(),
        state=state,
        planned_total=11,
        error="read failed" if state == "error" else "",
        warnings=["retained readings"],
        range_events=[{"after_points": 1, "action": "fixed", "range_A": 1e-6}],
        pause_events=[{"start_s": 0.1, "end_s": 0.5}],
    )
    path = backup.autosave_result(legacy, tmp_path / "legacy")
    before = path.read_bytes()
    session = Session(tmp_path / "desktop")
    try:
        (record,) = session.dispatch({"op": "import", "csv": before.decode("utf-8-sig")})["runs"]
        assert record["state"] == state and record["error"] == legacy.error
        assert record["total"] == 11 and record["count"] == 1
        decoded = session.runs[record["runId"]].result
        assert list(decoded.points) == legacy.points
        assert decoded.warnings == legacy.warnings
        assert decoded.range_events == legacy.range_events
        assert decoded.pause_events == legacy.pause_events
    finally:
        session.shutdown()
    assert path.read_bytes() == before
