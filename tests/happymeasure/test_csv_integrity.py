"""Desktop recovery and import contracts using only synthetic data."""

from __future__ import annotations

import csv
from dataclasses import replace
from io import StringIO
import json

import pytest

from happymeasure.engine import storage
from keith_ivt.data.exporters import result_metadata
from keith_ivt.models import SweepConfig, SweepMode, SweepPoint, SweepResult


def stopped() -> SweepResult:
    cfg = SweepConfig(SweepMode.CURRENT_SOURCE, 0, 0.01, 0.001, 3.0, debug=True)
    return SweepResult(
        cfg,
        [SweepPoint(0.001, 1, 0.01), SweepPoint(0.002, 2, 0.89)],
        ["Acquisition stopped before completion."],
        state="stopped",
        planned_total=11,
        start_time="2026-02-01T10:01:02.103",
        pause_events=[{"start_s": 0.025, "end_s": 0.86}],
        range_events=[{"after_points": 1, "action": "fixed", "value": 1e-5}],
    )


def test_stopped_backup_and_reexport_retain_original_context(tmp_path):
    original = stopped()
    storage.backup(original, tmp_path)
    (name,) = storage.list_backups(tmp_path)
    (loaded,) = storage.restore(tmp_path, name)
    (second,) = storage.import_csv(storage.export_csv([loaded]))
    for result in (loaded, second):
        assert result.state == "stopped"
        assert result.planned_total == 11 and len(result.points) == 2
        assert result.warnings == original.warnings
        assert result.start_time == result.points[0].timestamp == original.start_time
        assert result.pause_events == original.pause_events
        assert result.range_events == original.range_events
        assert result.elapsed_basis == "wall_clock" and result.points[1].elapsed_s == 0.89
        assert storage.trace_identity(result) == storage.trace_identity(original)


def test_failed_backup_is_never_visible_or_marked_saved(monkeypatch, tmp_path):
    def fail(_):
        raise OSError("flush failure")

    monkeypatch.setattr(storage.os, "fsync", fail)
    with pytest.raises(OSError, match="flush failure"):
        storage.backup(stopped(), tmp_path)
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("wide", [False, True])
def test_export_all_preserves_per_trace_states_and_events(wide):
    a = stopped()
    b = replace(
        a,
        config=replace(a.config, device_name="B"),
        state="error",
        error="read failed",
        warnings=["Partial measurement: read failed"],
        pause_events=[],
        range_events=[],
        points=a.points if wide else a.points[:1],
    )
    text = storage.export_csv([a, b])
    assert ("wide-v2" if wide else "long-v2") in text
    left, right = storage.import_csv(text)
    assert (left.state, right.state) == ("stopped", "error")
    assert left.pause_events == a.pause_events and not right.pause_events
    assert left.range_events == a.range_events and not right.range_events
    assert right.error == "read failed"
    assert result_metadata(right)["start_time"] == b.start_time
    assert right.planned_total == 11 and len(right.points) == len(b.points)


def test_zero_point_stop_does_not_break_export_all():
    original = stopped()
    empty = replace(original, points=[], pause_events=[], range_events=[])
    with pytest.raises(ValueError, match="No measurements"):
        storage.export_csv([empty])
    text = storage.export_csv([empty, original, empty])
    results = storage.import_csv(text)
    assert [len(r.points) for r in results] == [0, 2, 0]
    assert all(r.planned_total == 11 and r.state == "stopped" for r in results)


@pytest.mark.parametrize(
    ("warning", "state"),
    [
        ("Acquisition stopped before completion.", "stopped"),
        ("Partial measurement: simulated failure", "error"),
        ("Partial data recovered after measurement error: failed", "error"),
        ("", "unknown"),
    ],
)
def test_legacy_warning_owns_partial_state(warning, state):
    out = StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "# metadata",
            json.dumps({"acquisition_warnings": [warning] if warning else [], "point_count": 1}),
        ]
    )
    writer.writerow(["Elapsed_s", "Current_A", "Voltage_V"])
    writer.writerow(["0", "0.001", "1"])
    (trace,) = storage.import_csv(out.getvalue())
    assert trace.state == state
    assert trace.planned_total is None
    assert trace.elapsed_basis == "unknown"
    assert trace.config.mode == SweepMode.CURRENT_SOURCE
    assert bool(trace.error) == (state == "error")


@pytest.mark.parametrize(
    ("header", "values", "mode"),
    [
        ("Elapsed_s,Current_A,Voltage_V", "1,0.002,2", SweepMode.CURRENT_SOURCE),
        ("Current_A,Voltage_V", "0.002,2", SweepMode.CURRENT_SOURCE),
        ("Voltage_V,Current_A", "2,0.002", SweepMode.VOLTAGE_SOURCE),
        ("Voltage (V),Current (A)", "2,0.002", SweepMode.VOLTAGE_SOURCE),
    ],
)
def test_si_columns_own_source_direction(header, values, mode):
    (trace,) = storage.import_csv(header + "\n" + values + "\n")
    assert trace.config.mode == mode
    p = trace.points[0]
    v, i = (
        (p.source_value, p.measured_value)
        if mode == SweepMode.VOLTAGE_SOURCE
        else (p.measured_value, p.source_value)
    )
    assert v / i == 1000
    assert "Elapsed_s," + ",".join(trace.config.csv_headers) in storage.export_csv([trace])


@pytest.mark.parametrize(
    "data",
    [
        "0,0\n1,0.001\n",
        "x,y\n1,0.001\n",
        "V,V\n1,0.001\n",
        "mA,V\n1,0.001\n",
        "V,A\n1,0.001,3\n",
        "V,A\n1,\n",
        "V,A\n1,nan\n",
        "V,A\n1,inf\n",
        "V,A\n",
        "# metadata,[]\nV,A\n1,0.001\n",
        '# metadata,"{""mode"":""VOLT""}"\nCurrent_A,Voltage_V\n0.002,2\n',
    ],
)
def test_ambiguous_malformed_or_conflicting_input_rejected(data):
    with pytest.raises(ValueError):
        storage.import_csv(data)


def test_counts_fingerprints_and_sequence_checked_before_use():
    a = stopped()
    lines = storage.export_csv([a]).splitlines()
    with pytest.raises(ValueError, match="counts"):
        storage.import_csv("\n".join(lines[:-1]))
    lines[-1] = lines[-2]
    with pytest.raises(ValueError, match="fingerprint"):
        storage.import_csv("\n".join(lines))
    combined = storage.export_csv([a, replace(a, points=a.points[:1])])
    with pytest.raises(ValueError, match="point"):
        storage.import_csv(combined.replace(",STEP,1,", ",STEP,2,"))


def test_long_runtime_history_can_round_trip():
    original = replace(
        stopped(),
        planned_total=5000,
        points=[SweepPoint(0.001, 1, i / 100) for i in range(5000)],
        range_events=[{"after_points": i, "action": "auto"} for i in range(5000)],
    )
    old_limit = csv.field_size_limit()
    (trace,) = storage.import_csv(storage.export_csv([original]))
    assert trace.range_events == original.range_events
    assert csv.field_size_limit() == old_limit


@pytest.mark.parametrize(
    "events",
    [
        [{}],
        [{"start_s": "0", "end_s": 1}],
        [{"start_s": False, "end_s": 1}],
        [{"start_s": 0, "end_s": 10**400}],
        [{"start_s": 0, "end_s": float("inf")}],
        [{"start_s": -0.5, "end_s": 0}],
        [{"start_s": 0.1, "end_s": 0.05}],
        [{"start_s": 0, "end_s": 0.2}, {"start_s": 0.1, "end_s": 0.3}],
    ],
)
def test_invalid_pause_history_cannot_distort_elapsed_time(events):
    original = replace(stopped(), pause_events=events)
    text = storage.export_csv([original])
    with pytest.raises(ValueError):
        storage.import_csv(text)


@pytest.mark.parametrize(
    "event",
    [
        {},
        {"action": []},
        {"action": "invalid"},
        {"provenance": {}},
        {"provenance": "invalid"},
        {"after_points": False},
        {"after_points": -1},
        {"after_points": 1.5},
        {"after_points": 3},
        {"requested_after_points": 2},
        {"autorange": "yes"},
        {"range_A": False},
        {"range_A": 0},
        {"range_A": -1},
        {"range_A": "0.001"},
        {"range_A": 10**400},
        {"value": True},
    ],
)
def test_invalid_range_metadata_cannot_reach_trace_details(event):
    bad = {"after_points": 1, "action": "fixed_range", **event} if event else {}
    text = storage.export_csv([replace(stopped(), range_events=[bad])])
    with pytest.raises(ValueError, match="range_events"):
        storage.import_csv(text)


def test_range_history_retains_optional_readback_and_rejects_reordering():
    events = [
        dict(
            action="fixed_range",
            after_points=0,
            requested_after_points=0,
            value=0.001,
            autorange=False,
            range_A=0.001,
            provenance="configured",
        ),
        dict(action="autorange", after_points=1, value=True, range_A=None, provenance="unknown"),
        dict(action="range_detected", after_points=2, range_A=1e-6, provenance="telemetry"),
    ]
    original = replace(stopped(), range_events=events)
    (restored,) = storage.import_csv(storage.export_csv([original]))
    assert restored.range_events == events
    with pytest.raises(ValueError, match="after_points"):
        storage.import_csv(storage.export_csv([replace(original, range_events=events[::-1])]))


@pytest.mark.parametrize("basis", [{}, 1, "invalid"])
def test_invalid_elapsed_basis_rejected(basis):
    with pytest.raises(ValueError, match="elapsed_basis"):
        storage.import_csv(storage.export_csv([replace(stopped(), elapsed_basis=basis)]))
