"""Portable workspaces are additive and separate from CSV close protection."""

from __future__ import annotations

import base64
from dataclasses import replace
import io
import json
from struct import pack

import pytest

from happymeasure.engine import Session, experiment, storage
from happymeasure.engine.config import decode_config
from happymeasure.engine.transfer import BLOCK_BYTES, CsvFrames
from keith_ivt.models import SweepPoint, SweepResult

CFG = dict(mode="VOLT", debug=True, start=0, stop=0.01, step=0.01, compliance=1e-3)


def send(session, op, **args):
    return session.dispatch({"op": op, **args})


def layout_for(*records):
    return {
        "traces": [
            {
                "count": len(r.points),
                "name": f"Legend {i}",
                "visible": i == 0,
                "color": "#304050",
            }
            for i, r in enumerate(records)
        ],
        "views": ["Linear", "Time"],
        "selected": 0,
        "reference": len(records) - 1,
        "markers": True,
        "lastN": 200,
        "draft": None,
        "plot": True,
        "setup": True,
    }


def upload(s, data, layout):
    token = send(s, "import_begin", size=len(data))["token"]
    for offset in range(0, len(data), BLOCK_BYTES):
        block = data[offset : offset + BLOCK_BYTES]
        send(
            s,
            "import_block",
            token=token,
            offset=offset,
            data=base64.b64encode(block).decode(),
        )
    return send(s, "import_finish", token=token, workspace=layout)["runs"]


def source(count=3):
    cfg = decode_config(
        dict(CFG, operator="试样 A, Ω", sweep_kind="TIME", fast_acquisition=True, duration_s=10)
    )
    points = storage.new_points()
    for i in range(count):
        points.append(SweepPoint(1.0 / 3, 1 / (i + 13), i * 0.1, f"ts {i}"))
    return SweepResult(
        cfg,
        points,
        ["Partial measurement: unplugged"],
        state="error",
        error="unplugged",
        pause_events=[dict(start_s=0.02, end_s=0.03)],
        range_events=[dict(action="range_detected", after_points=1, range_A=1e-3)],
    )


def test_workspace_stream_and_block_import_keep_all_raw_values_and_records(tmp_path):
    s = Session(tmp_path)
    (legacy,) = storage.import_csv("Current_A,Voltage_V\n1,2\n3,4\n")
    first = source(25001)
    empty = replace(first, points=[], range_events=[], pause_events=[])
    records = [first, legacy, empty]
    layout = layout_for(*records)
    ids = [r["runId"] for r in s._register(records)["runs"]]
    request = dict(op="export_stream", runIds=ids, workspace=layout)
    sink = io.BytesIO()
    result = s.dispatch(request, frames=CsvFrames(sink, "sync"))
    data = bytearray()
    for raw in sink.getvalue().splitlines():
        part = json.loads(raw)
        assert part["id"] == "sync" and len(data) == part["offset"]
        data.extend(part["chunk"].encode())
    assert len(data) == result["bytes"] > BLOCK_BYTES
    assert json.loads(data.splitlines()[0]) == {"format": experiment.FORMAT, "layout": layout}
    rows = upload(s, data, layout)
    assert len(s.runs) == 6 and len(rows) == 3
    assert not s.meter and not s.latest and not s.target
    assert not s._pending_export and s._upload is None
    for old, row in zip(records, rows):
        assert row["runId"] not in ids
        restored = s.runs[row["runId"]].result
        assert old.points[:] == restored.points[:]
        assert old.known_settings == restored.known_settings
        assert old.config_issue == restored.config_issue
        assert (
            old.pause_events == restored.pause_events and old.range_events == restored.range_events
        )
        assert old.state == restored.state and old.error == restored.error
    assert s.runs[rows[0]["runId"]].result.config == first.config
    assert rows[1]["configIssue"] and rows[1]["config"]["record_only"]
    assert rows[2]["count"] == 0


def test_saving_and_opening_workspace_do_not_resolve_csv_or_touch_meter(tmp_path):
    s = Session(tmp_path)
    send(s, "connect", config=CFG)
    rid = send(s, "start", config=CFG, autoBackup=False)["runId"]
    s.latest.worker.join(5)
    before = send(s, "recovery_state")["pending"]
    assert before[0]["runId"] == rid
    meter = s.meter
    events = list(meter.events)
    layout = layout_for(s.latest.result)
    text = send(s, "export", runIds=[rid], workspace=layout)["workspace"]
    (added,) = upload(s, text.encode(), layout)
    assert added["runId"] != rid and not any(tmp_path.iterdir())
    assert s.latest.id == rid and s.meter is meter and s.meter.events == events
    assert send(s, "recovery_state")["pending"] == before
    with pytest.raises(ValueError, match="confirmation"):
        send(s, "export_saved", runIds=[rid])
    with pytest.raises(RuntimeError, match="Unsaved"):
        send(s, "shutdown")
    send(s, "backup", runId=rid)
    send(s, "shutdown")


def test_workspace_transfer_is_idle_only(tmp_path):
    s = Session(tmp_path)
    cfg = dict(CFG, sweep_kind="TIME", continuous_time=True)
    send(s, "connect", config=cfg)
    rid = send(s, "start", config=cfg)["runId"]
    try:
        for op in ("export", "export_stream", "import_begin", "import_finish"):
            with pytest.raises(ValueError, match="active run"):
                send(s, op, workspace={}, runIds=[rid])
    finally:
        s.shutdown()


def test_no_partial_registration_on_corrupt_pages_footer_or_changed_layout(tmp_path):
    s = Session(tmp_path)
    records = [source(2), source(4)]
    layout = layout_for(*records)
    buf = io.StringIO()
    experiment.write(records, layout, buf)
    data = buf.getvalue().encode()
    lines = data.splitlines(keepends=True)
    broken = [
        data[:-10],
        data + b"\n",
        data.replace(b'"sha256"', b'"missing"'),
        data.replace(b'"point_count":4', b'"point_count":8'),
        data.replace(b'"ts 3"', b'"ts X"'),
        b"[]\n",
    ]
    for page in [
        {},
        dict(samples="", timestamps=["x"] * 4),
        dict(
            samples=base64.b64encode(pack("<ddd", 0, float("nan"), 0) * 4).decode(),
            timestamps=["x"] * 4,
        ),
    ]:
        broken.append(b"".join([*lines[:4], json.dumps(page).encode() + b"\n", lines[-1]]))
    for payload in broken:
        with pytest.raises(ValueError):
            upload(s, payload, layout)
        assert not s.runs and s._upload is None
    with pytest.raises(ValueError, match="preview changed"):
        upload(s, data, {**layout, "markers": False})
    assert not s.runs


def test_workspace_bounds_rejected_before_registration_or_save(tmp_path, monkeypatch):
    s = Session(tmp_path)
    record = source()
    layout = layout_for(record)
    rid = s._register([record])["runs"][0]["runId"]
    for counts in ([], [1] * 129, [False], [-1], [1], [5_000_001]):
        with pytest.raises(ValueError):
            send(s, "export", runIds=[rid], workspace={"traces": [{"count": n} for n in counts]})
    with pytest.raises(ValueError, match="Repeated"):
        send(s, "export", runIds=[rid, rid], workspace=layout)
    with pytest.raises(ValueError, match="Missing workspace stream"):
        send(s, "export_stream", runIds=[rid], workspace=layout)
    monkeypatch.setattr(experiment, "MAX_BYTES", 1)
    with pytest.raises(ValueError, match="large"):
        send(s, "export", runIds=[rid], workspace=layout)
    with pytest.raises(ValueError, match="512 MiB"):
        upload(s, b"abc", layout)
    assert list(s.runs) == [rid]


def test_workspace_keeps_record_start_separate_from_sample_timestamps(tmp_path):
    record = replace(source(2), start_time="2026-03-15T12:15:00.000")
    layout = layout_for(record)
    path = tmp_path / "session.hmwork"
    with path.open("w", encoding="utf-8", newline="") as stream:
        experiment.write([record], layout, stream)
    (loaded,) = experiment.read(path, layout)
    assert loaded.start_time == record.start_time
    assert loaded.points[:] == record.points[:]


def test_workspace_writer_rejects_unreadable_pages(tmp_path):
    for point in (SweepPoint(1, 2, timestamp="s" * 129), SweepPoint(1, float("inf"))):
        record = replace(source(), points=[point])
        with pytest.raises(ValueError):
            experiment.write([record], layout_for(record), io.StringIO())


def test_workspace_limits_total_metadata_on_both_paths(tmp_path, monkeypatch):
    records = [source(2), source(4)]
    layout = layout_for(*records)
    path = tmp_path / "session.hmwork"
    with path.open("w", encoding="utf-8", newline="") as stream:
        experiment.write(records, layout, stream)
    lines = path.read_bytes().splitlines(keepends=True)
    monkeypatch.setattr(experiment, "_META_LIMIT", max(len(lines[1]), len(lines[3])) + 1)
    with pytest.raises(ValueError):
        experiment.write(records, layout, io.StringIO())
    with pytest.raises(ValueError):
        experiment.read(path, layout)
