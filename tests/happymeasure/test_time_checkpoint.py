"""Time recovery uses the accepted prefix, independent of polls and instrument state."""

from __future__ import annotations

from dataclasses import replace
import errno
from pathlib import Path
import threading
import time

import pytest

from happymeasure.engine import Session, checkpoint, storage
from happymeasure.engine.config import decode_config
from keith_ivt.instrument.simulator import TIMING_MODEL
from keith_ivt.models import SweepPoint, SweepResult

CFG = dict(
    debug=True,
    mode="VOLT",
    start=0,
    stop=0.1,
    step=0.01,
    compliance=0.001,
    constant_value=0.02,
    sweep_kind="TIME",
    fast_acquisition=True,
    continuous_time=True,
    debug_model=TIMING_MODEL,
    device_name="试样 A",
    operator="repeat, #2",
)


def send(session, op, **args):
    return session.dispatch({"op": op, **args})


def until(predicate):
    limit = time.monotonic() + 5
    while not predicate():
        if time.monotonic() > limit:
            pytest.fail("Condition was not reached.")
        time.sleep(0.005)


@pytest.fixture
def session(tmp_path, monkeypatch):
    monkeypatch.setattr(checkpoint, "PERIOD_S", 0.02)
    s = Session(tmp_path / "backups")
    send(s, "connect", config=CFG)
    try:
        yield s
    finally:
        s.shutdown()


def start(session, **options):
    return send(session, "start", config=CFG, **options)["runId"]


def stop(session, rid):
    send(session, "stop", runId=rid)
    session.latest.worker.join(5)
    assert not session.latest.worker.is_alive()
    final = send(session, "poll", runId=rid)
    assert final["state"] == "stopped" and final["output"] is False
    return final


@pytest.mark.parametrize("auto", [False, True])
def test_time_backup_choice_live_lock_and_normal_cleanup(session, auto):
    rid = start(session, autoBackup=auto)
    second = Session(session.folder)
    # No polls until well after the first checkpoint opportunity.
    until(lambda: len(session.latest.result.points) >= 12)
    if auto:
        until(lambda: send(session, "poll", runId=rid)["checkpoint"]["saved"])
        page = send(session, "poll", runId=rid)
        status = page["checkpoint"]
        assert 0 < status["saved"] <= page["count"] and status["ageS"] >= 0
        assert not status["error"] and not status["lagging"]
        (path,) = session.folder.glob("*.hmrecover")
        assert "试样" not in path.name and path.stat().st_size
        assert "interrupted" not in send(second, "hello")
        assert send(second, "backups") == {"names": []}
        with pytest.raises(ValueError, match="existing"):
            send(second, "restore", name=path.name)
        assert path.exists()
    else:
        assert "checkpoint" not in send(session, "poll", runId=rid)
        assert not session.folder.exists()
    final = stop(session, rid)
    # An explicit Stop still preserves the usual partial CSV with autoBackup off.
    assert final["backupSaved"] and not final["backupError"]
    until(lambda: not list(session.folder.glob("*.hmrecover")))
    (csv,) = session.folder.iterdir()
    assert csv.suffix == ".csv" and len(storage.read_csv(csv)[0].points) == final["count"]
    assert "interrupted" not in send(second, "hello")


def test_slow_disk_does_not_hold_acquisition_stop_or_output(session, monkeypatch):
    waiting, release = threading.Event(), threading.Event()

    def hold(stream):
        waiting.set()
        release.wait(10)

    monkeypatch.setattr(checkpoint, "_sync", hold)
    monkeypatch.setattr(checkpoint, "LAG_S", 0.04)
    rid = start(session)
    try:
        assert waiting.wait(5)
        first = send(session, "poll", runId=rid)
        assert not first["checkpoint"]["saved"] and first["checkpoint"]["ageS"] is None
        until(lambda: send(session, "poll", runId=rid)["checkpoint"]["lagging"])
        until(lambda: send(session, "poll", runId=rid)["count"] >= first["count"] + 5)
        final = stop(session, rid)
        assert final["backupSaved"] and not release.is_set()
        assert "output_off" in session.meter.events
    finally:
        release.set()
    until(lambda: not list(session.folder.glob("*.hmrecover")))


def full(*args, **kwargs):
    raise OSError(errno.ENOSPC, "simulated full disk")


def test_sync_failure_is_visible_and_leaves_final_backup_independent(session, monkeypatch):
    sync = checkpoint._sync
    writes = 0

    def fail_second(stream):
        nonlocal writes
        writes += 1
        if writes == 2:
            full()
        sync(stream)

    monkeypatch.setattr(checkpoint, "_sync", fail_second)
    rid = start(session)
    until(lambda: send(session, "poll", runId=rid)["checkpoint"]["error"])
    page = send(session, "poll", runId=rid)
    assert not page["backupError"] and not page["checkpoint"]["lagging"]
    assert 0 < page["checkpoint"]["saved"] < page["count"]
    assert send(Session(session.folder), "backups") == {"names": []}
    final = stop(session, rid)
    assert final["backupSaved"] and final["checkpoint"]["error"] in final["warning"]
    until(lambda: not list(session.folder.glob("*.hmrecover")))
    assert not send(session, "recovery_state")["pending"]


@pytest.mark.parametrize("retry", ["backup", "save_as"])
def test_failed_final_csv_preserves_checkpoint_until_a_confirmed_save(session, monkeypatch, retry):
    # Reproduce a final batch still locked when Stop returns on a slow disk.
    waiting, release = threading.Event(), threading.Event()
    sync = checkpoint._sync
    writes = 0

    def delay_second(stream):
        nonlocal writes
        writes += 1
        if writes == 2:
            waiting.set()
            assert release.wait(10)
        sync(stream)

    with monkeypatch.context() as patch:
        patch.setattr(checkpoint, "_sync", delay_second)
        patch.setattr(storage, "backup", full)
        rid = start(session)
        try:
            assert waiting.wait(5)
            final = stop(session, rid)
            assert final["backupError"] and not final["backupSaved"]
            assert final["checkpoint"]["saved"] > 0
            assert send(session, "backups") == {"names": []}
        finally:
            release.set()
        until(lambda: send(session, "backups")["names"])
        (name,) = send(session, "backups")["names"]
        assert name.endswith(".hmrecover")
        saved = send(session, "poll", runId=rid)["checkpoint"]["saved"]
        assert final["checkpoint"]["saved"] < saved <= final["count"]
        assert (
            storage.restore(session.folder, name)[0].points[:]
            == session.latest.result.points[:saved]
        )
        with pytest.raises(OSError):
            send(session, "backup", runId=rid)
    if retry == "backup":
        send(session, "backup", runId=rid)
    else:
        send(session, "export", runIds=[rid])
        assert (session.folder / name).is_file()
        send(session, "export_saved", runIds=[rid])
    assert not (session.folder / name).exists()
    assert not send(session, "recovery_state")["pending"]


def journal(tmp_path):
    """Three durable batches, with events crossing a boundary and a pending change."""
    path = tmp_path / "20261225_010000_000123_Interrupted_abcd.hmrecover"
    result = SweepResult(
        decode_config(dict(CFG, fast_acquisition=False, continuous_time=False)),
        storage.new_points(),
        range_events=[
            {"action": "range_detected", "after_points": 2, "range_A": 0.01},
            {"action": "autorange", "after_points": 6, "value": True},
        ],
        pause_events=[{"start_s": 0.06, "end_s": 0.09}, {"start_s": 1.0, "end_s": 2.0}],
    )
    sizes = [0]
    with path.open("xb") as file:
        cursor = checkpoint._Cursor()
        for i in range(6):
            result.points.append(SweepPoint(0.02, 0.333333333 / (i + 1), i / 20, f"sample {i}"))
            if i % 2:
                cursor.append(file, result, 21)
                sizes.append(file.tell())
    return path, result, sizes


def test_interrupted_restore_preserves_metadata_prefix_and_never_arms_instrument(tmp_path):
    path, source, _ = journal(tmp_path)
    original = path.read_bytes()
    session = Session(tmp_path)
    assert send(session, "hello")["interrupted"] == path.name
    assert send(session, "backups") == {"names": [path.name]}
    (item,) = send(session, "backup_summaries", names=[path.name])["items"]
    assert item["interrupted"] and item["program"] == "TIME" and item["state"] == "error"
    assert item["device"] == CFG["device_name"] and item["count"] is None
    curve = send(session, "backup_preview", name=path.name)
    assert curve["count"] == 6 and curve["curve"][-1][0] == 0.25
    assert not session.runs
    (row,) = send(session, "restore", names=[path.name])["runs"]
    assert "Interrupted" in row["error"] and "Later readings" in row["warning"]
    assert row["state"] == "error" and row["count"] == 6 and row["total"] == 21
    assert row["rangeEvents"] == source.range_events[:1]
    assert row["pauseEvents"] == source.pause_events[:1]
    trace = session.runs[row["runId"]].result
    assert trace.config == source.config and trace.points[:] == source.points[:]
    assert session.latest is None and session.meter is None and not session.target
    assert send(session, "restore", name=path.name, review=True)["duplicates"] == 1
    text = send(session, "export", runIds=[row["runId"]])["csv"]
    (copy,) = storage.import_csv(text)
    assert storage.trace_identity(copy) == storage.trace_identity(trace)
    send(session, "export_saved", runIds=[row["runId"]])
    assert path.read_bytes() == original


@pytest.mark.parametrize("damage", ["cut", "byte", "header", "lost", "trailing"])
def test_recovery_stops_before_first_bad_batch(tmp_path, damage):
    path, result, (_, a, b, _) = journal(tmp_path)
    data = path.read_bytes()
    variants = {
        "cut": data[: b - 2],
        "byte": data[: b - 5] + bytes([data[b - 5] ^ 1]) + data[b - 4 :],
        "header": data[:a] + b"bad!" + data[a + 4 :],
        "lost": data[:a] + data[b:],
        "trailing": data[:a] + b"HMT",
    }
    path.write_bytes(variants[damage])
    (prefix,) = storage.restore(tmp_path, path.name)
    assert prefix.points[:] == result.points[:2]
    assert not prefix.range_events and not prefix.pause_events
    assert prefix.state == "error" and "damaged" in prefix.warnings[-1]
    assert path.read_bytes() == variants[damage]


def test_empty_or_invalid_first_batch_never_registers(tmp_path):
    path, result, _ = journal(tmp_path)
    session = Session(tmp_path)
    path.write_bytes(b"")
    assert send(session, "backups") == {"names": []}
    path.write_bytes(b"broken")
    (item,) = send(session, "backup_summaries", names=[path.name])["items"]
    assert item["unavailable"]
    storage.backup(replace(result, range_events=[], pause_events=[]), tmp_path)
    with pytest.raises(ValueError, match="complete batches"):
        send(session, "restore", name=path.name)
    with pytest.raises(ValueError, match="Cannot restore"):
        send(session, "restore", names=storage.list_backups(tmp_path))
    assert not session.runs


def test_inaccessible_journal_directory_never_prevents_startup_or_stop(session, monkeypatch):
    with monkeypatch.context() as patch:
        patch.setattr(Path, "glob", full)
        assert "interrupted" not in send(session, "hello")
    session.folder.touch()
    rid = start(session)
    until(lambda: send(session, "poll", runId=rid)["checkpoint"]["error"])
    assert stop(session, rid)["backupError"]


def test_slow_initial_read_and_empty_run_do_not_create_empty_backups(tmp_path, monkeypatch):
    monkeypatch.setattr(checkpoint, "PERIOD_S", 0.01)
    writer = checkpoint.Checkpoint()
    writer.start(tmp_path, SweepResult(decode_config(CFG), storage.new_points()), None)
    time.sleep(0.05)
    assert not writer.status(0)["lagging"]
    writer.finish(False)
    assert not list(tmp_path.iterdir())


def test_unavailable_background_thread_is_visible_and_finish_is_safe(tmp_path, monkeypatch):
    def unavailable(self):
        raise RuntimeError("thread unavailable")

    monkeypatch.setattr(threading.Thread, "start", unavailable)
    writer = checkpoint.Checkpoint()
    writer.start(tmp_path, SweepResult(decode_config(CFG), storage.new_points()), None)
    assert writer.status(0)["error"]
    writer.finish(True)


def test_large_backlog_splits_into_bounded_batches_without_rewriting_prefix(tmp_path):
    path = tmp_path / "large.hmrecover"
    result = SweepResult(decode_config(CFG), storage.new_points())
    for i in range(2 * checkpoint.BATCH + 1):
        result.points.append_values(1, i / 13, i / 17)
    with path.open("xb") as stream:
        cursor = checkpoint._Cursor()
        cursor.append(stream, result, None)
        assert cursor.offset == checkpoint.BATCH
        first = path.read_bytes()
        cursor.append(stream, result, None)
        assert cursor.offset == 2 * checkpoint.BATCH
        cursor.append(stream, result, None)
        assert cursor.offset == len(result.points)
    assert path.read_bytes().startswith(first)
    assert checkpoint.restore(path).points[:] == result.points[:]


def test_well_framed_nonfinite_reading_does_not_enter_recovered_data(tmp_path):
    path = tmp_path / "bad-reading.hmrecover"
    result = SweepResult(decode_config(CFG), storage.new_points())
    result.points.append_values(1, 1, 1)
    with path.open("xb") as stream:
        cursor = checkpoint._Cursor()
        cursor.append(stream, result, None)
        result.points.append_values(1, 2, 2)
        result.points.append_values(1, float("nan"), 3)
        cursor.append(stream, result, None)
    recovered = checkpoint.restore(path)
    assert recovered.points[:] == result.points[:1]
    assert "damaged" in recovered.warnings[-1]


def test_unlink_failure_does_not_invalidate_complete_csv(session, monkeypatch):
    rid = start(session)
    until(lambda: send(session, "poll", runId=rid)["checkpoint"]["saved"])
    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", full)
        final = stop(session, rid)
        assert final["backupSaved"] and not final["backupError"]
        until(
            lambda: "could not be removed"
            in send(session, "poll", runId=rid)["checkpoint"]["error"]
        )
    (csv,) = session.folder.glob("*.csv")
    assert len(storage.read_csv(csv)[0].points) == final["count"]
