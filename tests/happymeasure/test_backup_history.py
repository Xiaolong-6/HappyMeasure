"""Review a backup selection without registering traces or using instruments."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from happymeasure.engine import Session, backup_history, storage
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult


def record(name="Diode", count=5, **changes):
    cfg = SweepConfig(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=0,
        stop=0.1,
        step=0.01,
        compliance=0.001,
        device_name=name,
        debug=True,
        **changes,
    )
    return SweepResult(
        cfg,
        [SweepPoint(i / 100, i * 1e-6, i / 10) for i in range(count)],
        state="stopped",
        planned_total=count + 1,
        start_time="2026-01-02T03:04:05",
    )


def test_backup_preview_and_header_review_do_not_register_or_rewrite(tmp_path):
    session = Session(tmp_path)
    storage.backup(record("测试 · D1"), tmp_path)
    (name,) = session.dispatch({"op": "backups"})["names"]
    path = tmp_path / name
    original = path.read_bytes()
    (item,) = session.dispatch({"op": "backup_summaries", "names": [name]})["items"]
    assert item["name"] == name and item["device"] == "测试 · D1"
    assert item["state"] == "stopped" and item["program"] == "STEP"
    assert item["size"] == len(original) and item["count"] == 5
    assert len(item["saved"]) == 19
    sample = session.dispatch({"op": "backup_preview", "name": name})
    assert sample["count"] == 5 and sample["mode"] == "VOLT"
    assert sample["curve"][0] == [0, 0] and sample["curve"][-1] == [0.04, 4e-6]
    assert not session.runs and session.latest is None and not session.target
    assert path.read_bytes() == original and list(tmp_path.iterdir()) == [path]


def test_preview_is_bounded_and_preserves_signal_extrema_and_elapsed_time(tmp_path):
    result = record(count=10001, sweep_kind=SweepKind.CONSTANT_TIME)
    result.points[4201] = SweepPoint(1, -77, 420.1)
    result.points[4202] = SweepPoint(1, 88, 420.2)
    storage.backup(result, tmp_path)
    (name,) = storage.list_backups(tmp_path)
    preview = backup_history.preview(tmp_path, name)
    assert preview["count"] == 10001
    curve = preview["curve"]
    assert len(curve) <= 600 and curve[-1][0] == 1000
    assert [420.1, -77] in curve and [420.2, 88] in curve
    assert all(a[0] < b[0] for a, b in zip(curve, curve[1:]))
    assert len(storage.restore(tmp_path, name)[0].points) == 10001


def test_long_header_and_old_csv_have_no_invented_program_or_outcome(tmp_path):
    storage.backup(record(operator="a" * 100000), tmp_path)
    (name,) = storage.list_backups(tmp_path)
    path = tmp_path / "old.csv"
    path.write_text("Current_A,Voltage_V\n1,2\n2,3\n")
    for item in backup_history.summaries(tmp_path, [name, path.name]):
        assert item["program"] is None and item["count"] is None
        assert item["state"] == "unknown"
    preview = backup_history.preview(tmp_path, path.name)
    assert preview["program"] is None and preview["state"] == "unknown"
    assert preview["curve"] == [[1, 2], [2, 3]] and preview["mode"] == "CURR"
    assert backup_history.preview(tmp_path, name)["program"] == "STEP"


def test_failed_preview_or_batch_leaves_selection_unregistered(tmp_path):
    session = Session(tmp_path)
    storage.backup(record(), tmp_path)
    (name,) = storage.list_backups(tmp_path)
    bad = tmp_path / "bad.csv"
    bad.write_text("# Header\n# schema,single-v2\n# metadata,not-json\n")
    unknown, good = backup_history.summaries(tmp_path, [bad.name, name])
    assert unknown["program"] is None and good["count"] == 5
    with pytest.raises(ValueError):
        session.dispatch({"op": "backup_preview", "name": bad.name})
    with pytest.raises(ValueError, match="bad.csv"):
        session.dispatch({"op": "restore", "names": [name, bad.name], "review": True})
    assert session.dispatch({"op": "resolve_import", "action": "keep"})["runs"] == []
    assert not session.runs


def test_restore_one_batch_reviews_existing_and_peer_duplicates_before_registration(tmp_path):
    session = Session(tmp_path)
    for result in (record("A"), record("B"), record("B")):
        storage.backup(result, tmp_path)
    names = storage.list_backups(tmp_path)
    request = {"op": "restore", "names": names, "review": True}
    assert session.dispatch(request) == {"duplicates": 1, "runs": []}
    assert (
        not session.runs
        and session.dispatch({"op": "resolve_import", "action": "cancel"})["runs"] == []
    )
    assert not session.runs
    session.dispatch(request)
    rows = session.dispatch({"op": "resolve_import", "action": "skip"})["runs"]
    assert sorted(row["name"] for row in rows) == ["A", "B"]
    assert all(
        row["state"] == "stopped" and row["count"] == 5 and row["total"] == 6 for row in rows
    )
    assert session.dispatch(request) == {"duplicates": 3, "runs": []}
    assert len(session.dispatch({"op": "resolve_import", "action": "keep"})["runs"]) == 3
    assert len(session.runs) == 5
    assert storage.list_backups(tmp_path) == names


@pytest.mark.parametrize(
    "names", [None, "x", [], [False], ["x", "x"], ["../private.csv"], [str(i) for i in range(25)]]
)
def test_untrusted_or_unbounded_backup_requests_are_rejected(tmp_path, names):
    session = Session(tmp_path)
    for op in ("restore", "backup_summaries"):
        with pytest.raises(ValueError, match="Select"):
            session.dispatch({"op": op, "names": names})
    with pytest.raises(ValueError, match="Select"):
        session.dispatch({"op": "backup_preview", "name": "../private.csv"})
    assert not session.runs


def test_listing_handles_unreadable_file_and_large_metadata_page(tmp_path, monkeypatch):
    folder = tmp_path / "backups"
    for i in range(24):
        storage.backup(record("D" + str(i)), folder)
    names = storage.list_backups(folder)
    original = backup_history._header

    def read(path):
        if path.name == names[0]:
            raise OSError("no access")
        return original(path)

    monkeypatch.setattr(backup_history, "_header", read)
    items = backup_history.summaries(folder, names)
    assert items[0]["unavailable"] and len(items) == 24
    assert all(entry["count"] == 5 for entry in items[1:])
    assert items[0]["state"] == "unknown" and items[0]["count"] is None


def test_selecting_a_backup_is_idle_only(tmp_path):
    session = Session(tmp_path)
    session.latest = SimpleNamespace(state="running")
    for op in ("backup_summaries", "backup_preview", "restore"):
        with pytest.raises(ValueError, match="Stop the active run"):
            session.dispatch({"op": op})


def test_batch_can_register_distinct_files_together(tmp_path):
    session = Session(tmp_path)
    for result in (record("A"), record("B", count=4)):
        storage.backup(result, tmp_path)
    names = storage.list_backups(tmp_path)
    runs = session.dispatch({"op": "restore", "names": names, "review": True})["runs"]
    assert sorted((run["name"], run["count"]) for run in runs) == [("A", 5), ("B", 4)]
    assert not session.latest and len(session.runs) == 2
