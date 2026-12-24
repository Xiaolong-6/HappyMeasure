"""Desktop recovery and import contracts using only synthetic data."""

from __future__ import annotations

import csv
from dataclasses import replace
from io import StringIO
import json

import pytest

from happymeasure.engine import Session, storage
from keith_ivt.data.exporters import result_metadata
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult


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


def _edit_settings(data, edit):
    rows = list(csv.reader(StringIO(data)))
    meta = json.loads(rows[2][1])
    edit(meta)
    rows[2][1] = json.dumps(meta)
    stream = StringIO()
    csv.writer(stream).writerows(rows)
    return stream.getvalue()


@pytest.mark.parametrize("old_v2", [False, True])
def test_restore_preserves_blank_inactive_current_program(tmp_path, old_v2):
    original = stopped()
    cfg = replace(original.config, stop=50e-6, step=1e-6, adaptive_logic="")
    record = replace(original, config=cfg, planned_total=51)
    storage.backup(record, tmp_path)
    (filename,) = storage.list_backups(tmp_path)
    if old_v2:
        path = tmp_path / filename
        path.write_text(
            _edit_settings(
                path.read_text(encoding="utf-8"), lambda m: m.pop("settings_fingerprint")
            ),
            encoding="utf-8",
        )
    session = Session(tmp_path)
    (row,) = session.dispatch({"op": "restore", "name": filename})["runs"]
    assert not row["configIssue"]
    assert row["config"]["adaptive_logic"] == ""
    assert session.dispatch({"op": "preview", "config": row["config"]})["total"] == 51
    with pytest.raises(ValueError):
        session.dispatch({"op": "preview", "config": dict(row["config"], sweep_kind="ADAPTIVE")})


@pytest.mark.parametrize(
    "edit",
    [
        lambda m: m.pop("adaptive_logic"),
        lambda m: m.update(compliance=10),
        lambda m: m.pop("config_fingerprint"),
        lambda m: m.update(terminal="FRON"),
        lambda m: m.update(port="OTHER"),
        lambda m: m.update(adaptive_logic="values = [1]"),
    ],
)
def test_incomplete_or_changed_program_preserves_measurements_but_cannot_replay(tmp_path, edit):
    session = Session(tmp_path)
    original = stopped()
    config = replace(
        original.config, sweep_kind=SweepKind.ADAPTIVE, adaptive_logic="values = [1e-6, 2e-6]"
    )
    data = storage.export_csv([replace(original, config=config)])
    (reference,) = session.dispatch({"op": "import", "csv": data})["runs"]
    assert session.dispatch({"op": "preview", "config": reference["config"]})["max"] == 2e-6
    data = _edit_settings(data, edit)
    for _ in range(2):
        (row,) = session.dispatch({"op": "import", "csv": data})["runs"]
        assert row["count"] == 2 and row["state"] == "stopped"
        assert row["configIssue"] and row["configIssue"] in row["warning"]
        assert row["config"]["record_only"] is True
        with pytest.raises(ValueError, match="Unverified"):
            session.dispatch({"op": "preview", "config": row["config"]})
        data = session.dispatch({"op": "export", "runIds": [row["runId"]]})["csv"]


def test_inactive_program_edit_cannot_evade_settings_check():
    data = storage.export_csv([stopped()])
    (record,) = storage.import_csv(
        _edit_settings(data, lambda m: m.update(adaptive_logic="values = [1]"))
    )
    assert record.config_issue


def test_imported_columns_do_not_create_recorded_settings_on_reexport(tmp_path):
    session = Session(tmp_path)
    data = "Elapsed_s,Voltage_V,Current_A\n0,0.1,1e-5\n1,0.2,2e-5\n"
    (row,) = session.dispatch({"op": "import", "csv": data})["runs"]
    assert row["configIssue"] and set(row["knownSettings"]) == {"mode", "device_name"}
    original = session.runs[row["runId"]].result
    for extra in ([], [original], [stopped()]):
        csv_text = storage.export_csv([original] + extra)
        restored = storage.import_csv(csv_text)[0]
        assert restored.config_issue and restored.known_settings == original.known_settings
        assert storage.trace_identity(restored) == storage.trace_identity(original)
        metadata = result_metadata(restored)
        for key in (
            "terminal",
            "baud_rate",
            "nplc",
            "compliance",
            "debug",
            "sweep_kind",
            "source_range",
            "effective_interval_s",
            "delay_s",
            "auto_measure_range",
        ):
            assert metadata[key] is None
        if extra:
            rows = list(csv.reader(StringIO(csv_text)))
            header = next(i for i, row in enumerate(rows) if row and row[0] == "trace_index")
            assert rows[header + 1][4] == rows[header + 1][10] == ""
            if extra[0] is not original:
                assert rows[-3][4] == ""


@pytest.mark.parametrize(
    "difference",
    [
        dict(start_time="2026-03-01T10:01:02.103"),
        dict(state="error", error="Output OFF unconfirmed"),
        dict(warnings=["Delayed response."]),
        dict(range_events=[]),
        dict(pause_events=[]),
    ],
)
def test_skip_duplicate_preserves_distinct_history_of_identical_points(tmp_path, difference):
    session = Session(tmp_path)
    original = stopped()
    other = replace(original, **difference)
    session.dispatch({"op": "import", "csv": storage.export_csv([original])})
    review = session.dispatch(
        {"op": "import", "csv": storage.export_csv([original, other]), "review": True}
    )
    assert review == {"runs": [], "duplicates": 1}
    (added,) = session.dispatch({"op": "resolve_import", "action": "skip"})["runs"]
    restored = session.runs[added["runId"]].result
    for key, value in difference.items():
        assert getattr(restored, key) == value


@pytest.mark.parametrize("axis", ["elapsed_s", "source_value"])
@pytest.mark.parametrize("first", [0.0, -0.0])
def test_shared_axes_preserve_signed_zero(axis, first):
    import math

    def signed(value):
        result = stopped()
        point = replace(result.points[0], **{axis: value})
        return replace(result, points=[point, result.points[1]])

    left = signed(first)
    right = signed(-first)
    assert "# format,wide-v2" in storage.export_csv([left, left])
    data = storage.export_csv([left, right])
    assert "# format,long-v2" in data
    for original, restored in zip((left, right), storage.import_csv(data), strict=True):
        assert math.copysign(1, getattr(original.points[0], axis)) == math.copysign(
            1, getattr(restored.points[0], axis)
        )
        assert (
            result_metadata(original)["data_fingerprint"]
            == result_metadata(restored)["data_fingerprint"]
        )


def test_invalid_metadata_remains_distinct_from_unknown_through_reexport(tmp_path):
    malformed = dict(
        compliance="1 mA",
        terminal="frost",
        sense_mode="4?",
        sweep_kind="unknown",
        nplc="?",
        delay_s=False,
        continuous_time=0.5,
        digital_filter_count=2.5,
        trigger_delay_s=-1,
        adaptive_logic=["0.1"],
        debug="maybe",
    )

    def edit(meta):
        meta.update(malformed)
        meta.pop("constant_value")
        meta["zero_refresh_before_run"] = True

    session = Session(tmp_path)
    data = _edit_settings(storage.export_csv([stopped()]), edit)
    for _ in range(2):
        (row,) = session.dispatch({"op": "import", "csv": data})["runs"]
        assert row["count"] == 2
        assert row["config"]["record_only"] is True
        assert "constant_value" not in row["knownSettings"]
        assert "constant_value" not in row["configIssue"]
        with pytest.raises(ValueError, match="Unverified"):
            session.dispatch({"op": "preview", "config": row["config"]})
        record = session.runs[row["runId"]].result
        assert record.points[1].measured_value == 2
        metadata = result_metadata(record)
        assert metadata["constant_value"] is None
        assert metadata["zero_refresh_before_run"] is True
        assert set(metadata["invalid_settings"]) == set(malformed)
        for key in malformed:
            assert key not in row["knownSettings"] and key in row["configIssue"]
            assert metadata[key] is None
        data = storage.export_csv([record])


def test_legacy_valid_spellings_are_known_and_missing_bias_stays_unknown():
    def edit(meta):
        meta.update(
            terminal="FRONT",
            sense_mode="4-wire",
            sweep_kind="CONSTANT_TIME",
            continuous_time="false",
            nplc="1.5",
            digital_filter_count="3",
        )
        meta.pop("constant_value")

    data = _edit_settings(storage.export_csv([stopped()]), edit)
    (record,) = storage.import_csv(data)
    assert not record.invalid_settings
    assert "constant_value" not in record.known_settings
    assert "terminal" in record.known_settings and record.config.terminal.value == "FRON"
    assert record.config.sense_mode.value == "4W"
    assert record.config.sweep_kind is SweepKind.CONSTANT_TIME
    assert not record.config.continuous_time
    assert record.config.nplc == 1.5
    assert result_metadata(record)["digital_filter_count"] == 3


def test_invalid_active_time_parameters_cannot_become_recorded_defaults():
    def edit(meta):
        meta.update(
            sweep_kind="TIME", interval_s=0, duration_s=-1, auto_source_range=False, source_range=0
        )

    data = _edit_settings(storage.export_csv([stopped()]), edit)
    (result,) = storage.import_csv(data)
    assert set(result.invalid_settings) == {"duration_s", "interval_s", "source_range"}
    assert "measure_range" in result.known_settings
    (restored,) = storage.import_csv(storage.export_csv([result]))
    assert restored.invalid_settings == result.invalid_settings
    assert storage.trace_identity(restored) == storage.trace_identity(result)


def test_inactive_interval_and_duration_remain_recorded_for_fast_continuous():
    def edit(meta):
        meta.update(
            sweep_kind="TIME",
            interval_s=0,
            duration_s=0,
            continuous_time=True,
            fast_acquisition=True,
        )

    data = _edit_settings(storage.export_csv([stopped()]), edit)
    (result,) = storage.import_csv(data)
    assert not result.invalid_settings
    assert result.config.interval_s == result.config.duration_s == 0
