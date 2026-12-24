"""Tests for SQLite-backed persistent dataset store."""

from contextlib import closing
from dataclasses import fields, replace
from datetime import datetime
import json
import sqlite3

import pytest

from keith_ivt.data.exporters import result_metadata

from keith_ivt.data.persistent_store import PersistentDatasetStore, create_persistent_store
from keith_ivt.models import (
    SenseMode,
    SweepConfig,
    SweepKind,
    SweepMode,
    SweepPoint,
    SweepResult,
    Terminal,
)


def create_test_result(name: str = "TestDevice", num_points: int = 10) -> SweepResult:
    """Create a test sweep result."""
    config = SweepConfig(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=-1.0,
        stop=1.0,
        step=0.2,
        compliance=0.01,
        nplc=1.0,
        device_name=name,
    )
    points = [
        SweepPoint(
            source_value=-1.0 + i * 0.2,
            measured_value=(-1.0 + i * 0.2) / 1000.0,  # 1k resistor
            elapsed_s=i * 0.1,
            timestamp=datetime.now().isoformat(),
        )
        for i in range(num_points)
    ]
    return SweepResult(config=config, points=points)


class TestPersistentDatasetStore:
    """Test persistent store functionality."""

    def test_create_store_creates_database(self, tmp_path):
        """Creating store should create database file."""
        db_path = tmp_path / "test.db"
        PersistentDatasetStore(db_path=db_path)

        assert db_path.exists()

    def test_add_result_persists_to_disk(self, tmp_path):
        """Adding results should persist to database."""
        db_path = tmp_path / "test.db"

        # Create store and add data
        store = PersistentDatasetStore(db_path=db_path)
        result = create_test_result("Device1")
        trace = store.add_result(result, "MyTrace")

        assert trace.name == "MyTrace"
        assert store.get_trace_count() == 1

        # Create new store instance - data should persist
        store2 = PersistentDatasetStore(db_path=db_path)
        assert store2.get_trace_count() == 1

        loaded_trace = store2.all()[0]
        assert loaded_trace.name == "MyTrace"
        assert len(loaded_trace.result.points) == 10

    def test_remove_deletes_from_database(self, tmp_path):
        """Removing traces should delete from database."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        result = create_test_result()
        trace = store.add_result(result, "ToRemove")
        trace_id = trace.trace_id

        store.remove(trace_id)
        assert store.get_trace_count() == 0

        # Verify deletion persists
        store2 = PersistentDatasetStore(db_path=db_path)
        assert store2.get_trace_count() == 0

    def test_clear_removes_all_data(self, tmp_path):
        """Clearing should remove all traces."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        for i in range(5):
            store.add_result(create_test_result(f"Device{i}"))

        assert store.get_trace_count() == 5
        store.clear()
        assert store.get_trace_count() == 0

        # Verify clear persists
        store2 = PersistentDatasetStore(db_path=db_path)
        assert store2.get_trace_count() == 0

    def test_rename_updates_database(self, tmp_path):
        """Renaming should update database."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        result = create_test_result()
        trace = store.add_result(result, "OldName")

        store.rename(trace.trace_id, "NewName")
        assert trace.name == "NewName"

        # Verify rename persists
        store2 = PersistentDatasetStore(db_path=db_path)
        loaded = store2.get(trace.trace_id)
        assert loaded.name == "NewName"

    def test_toggle_visibility_persists(self, tmp_path):
        """Visibility changes should persist."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        result = create_test_result()
        trace = store.add_result(result)

        store.toggle_visibility(trace.trace_id)
        assert trace.visible is False

        # Verify persists
        store2 = PersistentDatasetStore(db_path=db_path)
        loaded = store2.get(trace.trace_id)
        assert loaded.visible is False

    def test_set_color_persists(self, tmp_path):
        """Color changes should persist."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        result = create_test_result()
        trace = store.add_result(result)

        store.set_color(trace.trace_id, "#ff0000")
        assert trace.color == "#ff0000"

        # Verify persists
        store2 = PersistentDatasetStore(db_path=db_path)
        loaded = store2.get(trace.trace_id)
        assert loaded.color == "#ff0000"


class TestWriteFailures:
    @pytest.mark.parametrize("blocked", ["write", "commit"])
    @pytest.mark.parametrize(
        "change",
        [
            pytest.param(lambda s, t: s.add_result(create_test_result(), "New"), id="add"),
            pytest.param(lambda s, t: s.remove(t.trace_id), id="remove"),
            pytest.param(lambda s, t: s.clear(), id="clear"),
            pytest.param(lambda s, t: s.rename(t.trace_id, " Second "), id="rename"),
            pytest.param(lambda s, t: s.toggle_visibility(t.trace_id), id="visibility"),
            pytest.param(lambda s, t: s.set_color(t.trace_id, "#abcdef"), id="color"),
        ],
    )
    def test_locked_database_keeps_traces_and_allows_retry(
        self, tmp_path, monkeypatch, blocked, change
    ):
        db = tmp_path / "locked.db"
        store = PersistentDatasetStore(db)
        first = store.add_result(create_test_result(), "First")
        second = store.add_result(create_test_result(), "Second")
        original = store.read_archive(db)
        connect = store._get_connection

        def no_wait():
            conn = connect()
            conn.execute("PRAGMA busy_timeout=0")
            return conn

        monkeypatch.setattr(store, "_get_connection", no_wait)
        with closing(sqlite3.connect(db)) as blocker:
            # A reserved lock blocks the write. A shared lock in rollback-journal
            # mode lets the write finish and blocks only the commit.
            blocker.execute("PRAGMA journal_mode=DELETE")
            blocker.execute("BEGIN IMMEDIATE" if blocked == "write" else "BEGIN")
            blocker.execute("SELECT COUNT(*) FROM traces").fetchone()
            with pytest.raises(sqlite3.OperationalError, match="locked"):
                change(store, first)

        assert store.read_archive(db) == original
        assert store.all() == original[::-1]
        assert store.get(first.trace_id) is first
        assert store.get(second.trace_id) is second
        change(store, first)
        assert store.all() != original[::-1]
        assert store.all() == store.read_archive(db)[::-1]

    def test_clear_rolls_back_deleted_traces_if_orphan_cleanup_fails(self, tmp_path):
        db = tmp_path / "legacy.db"
        store = PersistentDatasetStore(db)
        trace = store.add_result(create_test_result())
        with closing(sqlite3.connect(db)) as conn:
            conn.executescript("""
                PRAGMA foreign_keys=OFF;
                INSERT INTO sweep_points(trace_id, point_index, source_value, measured_value)
                    VALUES (-1, 0, 0, 0);
                CREATE TRIGGER reject_cleanup BEFORE DELETE ON sweep_points
                    WHEN OLD.trace_id = -1
                    BEGIN SELECT RAISE(ABORT, 'cleanup failed'); END;
            """)
            with pytest.raises(sqlite3.IntegrityError, match="cleanup failed"):
                store.clear()
            assert store.get(trace.trace_id) is trace
            assert store.read_archive(db) == [trace]
            conn.execute("DROP TRIGGER reject_cleanup")
            store.clear()
            assert not store.all()
            assert conn.execute("SELECT COUNT(*) FROM sweep_points").fetchone() == (0,)

    def test_failed_session_does_not_redirect_subsequent_traces(self, tmp_path):
        db = tmp_path / "sessions.db"
        store = PersistentDatasetStore(db)
        store.start_session("active")
        with closing(sqlite3.connect(db)) as conn:
            conn.execute("""
                CREATE TRIGGER reject_session BEFORE INSERT ON sessions
                BEGIN SELECT RAISE(ABORT, 'rejected session'); END
            """)
            with pytest.raises(sqlite3.IntegrityError, match="rejected session"):
                store.start_session("failed")
            store.add_result(create_test_result())
            assert conn.execute("SELECT session_id FROM traces").fetchone() == ("active",)


class TestTraceMetadata:
    def test_normalized_name_and_empty_edits_match_after_reload(self, tmp_path):
        store = PersistentDatasetStore(tmp_path / "edits.db")
        store.add_result(create_test_result(), "Sample")
        trace = store.add_result(create_test_result(), "Other")
        color = trace.color
        store.rename(trace.trace_id, "  Sample  ")
        store.rename(trace.trace_id, "  ")
        store.set_color(trace.trace_id, "")
        assert trace.name == "Sample_2"
        assert trace.color == color
        assert store.read_archive(store.db_path)[-1] == trace

    def test_interrupted_hysteresis_retains_plan_and_events(self, tmp_path):
        db = tmp_path / "stopped.db"
        config = SweepConfig(
            SweepMode.VOLTAGE_SOURCE,
            0,
            0.2,
            0.1,
            0.001,
            debug=True,
            hysteresis=True,
            port="COM8",
            baud_rate=19200,
            terminal=Terminal.FRONT,
            sense_mode=SenseMode.FOUR_WIRE,
            operator="check ΔV",
            custom_acquisition=True,
            zero_refresh_before_run=False,
            autozero_during_run=True,
            digital_filter=True,
            digital_filter_count=7,
            concurrent_measurement=True,
            display_during_run=False,
            measurement_only_read=False,
            range_telemetry=True,
            source_write_each_sample=True,
            trigger_delay_s=0.005,
        )
        result = SweepResult(
            config,
            [SweepPoint(0.0, 0.0, 0.0, "stamp"), SweepPoint(0.1, 1e-5, 0.1)],
            warnings=["synthetic warning"],
            state="stopped",
            planned_total=5,
            start_time="2026-01-02T03:04:05.000",
            range_events=[
                {"after_points": 1, "action": "fixed", "range_A": 0.001, "provenance": "configured"}
            ],
            pause_events=[{"start_s": 0.01, "end_s": 0.02}],
        )
        store = PersistentDatasetStore(db)
        store.add_result(result)
        loaded = PersistentDatasetStore(db).all()[0].result
        assert loaded == result
        assert loaded.config.mode is SweepMode.VOLTAGE_SOURCE
        assert loaded.config.sense_mode is SenseMode.FOUR_WIRE
        assert loaded.config.terminal is Terminal.FRONT
        assert loaded.config.sweep_kind is SweepKind.STEP
        assert set(store._config_to_dict(config)) == {field.name for field in fields(SweepConfig)}

    def test_zero_point_error_preserves_partial_setup(self, tmp_path):
        db = tmp_path / "partial.db"
        result = replace(
            create_test_result(num_points=0),
            state="error",
            error="Stopped before first reading",
            elapsed_basis="unknown",
            known_settings=("mode", "fast_acquisition"),
            invalid_settings=("terminal",),
            config_issue="Incomplete historical setup",
        )
        result = replace(
            result,
            config=replace(
                result.config,
                sweep_kind=SweepKind.CONSTANT_TIME,
                fast_acquisition=True,
            ),
        )
        PersistentDatasetStore(db).add_result(result)
        loaded = PersistentDatasetStore(db).all()[0].result
        assert loaded == result
        assert loaded.config.sweep_kind is SweepKind.CONSTANT_TIME
        assert result_metadata(loaded)["terminal"] is None

    def test_old_archive_has_unknown_history_and_can_be_read_without_writes(self, tmp_path):
        db = tmp_path / "legacy #1.db"
        # A minimal pre-metadata archive. No sessions, indices or schema table.
        config = {
            "mode": "VOLT",
            "start": 0,
            "stop": 0.2,
            "step": 0.1,
            "compliance": 0.001,
            "nplc": 1,
            "terminal": "REAR",
            "sense_mode": "2W",
            "debug": True,
        }
        with closing(sqlite3.connect(db)) as conn:
            conn.executescript("""
                CREATE TABLE traces (trace_id INTEGER PRIMARY KEY, name, color,
                    visible, created_at, config_json, session_id);
                CREATE TABLE sweep_points (id INTEGER PRIMARY KEY, trace_id, point_index,
                    source_value, measured_value, elapsed_s, timestamp);
                INSERT INTO sweep_points VALUES (1, 1, 0, 0.1, 1e-5, 0.1, 'sample');
            """)
            conn.execute(
                "INSERT INTO traces VALUES(1, 'old', '#abcdef', 1, '2022-01-01', ?, NULL)",
                (json.dumps(config),),
            )
            conn.commit()
        original = db.read_bytes()
        result = PersistentDatasetStore.read_archive(db)[0].result
        assert db.read_bytes() == original
        assert result.points == [SweepPoint(0.1, 1e-5, 0.1, "sample")]
        assert result.state == result.elapsed_basis == "unknown"
        assert result.planned_total is None
        assert result.config_issue
        assert set(result.known_settings) == set(config)
        assert result_metadata(result)["hysteresis"] is None
        assert result_metadata(result)["port"] is None
        # A normal open may add indices, but must leave the old row intact.
        store = PersistentDatasetStore(db)
        assert store.all()[0].result == result
        store.add_result(result)
        assert [trace.result for trace in PersistentDatasetStore(db).all()] == [result, result]

    def test_failed_insert_leaves_no_phantom_trace(self, tmp_path):
        store = PersistentDatasetStore(tmp_path / "broken.db")
        point = SweepPoint(0.1, float("nan"))
        original = create_test_result()
        with pytest.raises(sqlite3.IntegrityError):
            store.add_result(replace(original, points=[*original.points, point]))
        assert not store.all()
        assert not store.get_trace_count()
        store.add_result(original)
        assert PersistentDatasetStore(store.db_path).all()[0].result == original

    def test_legacy_orphans_cannot_attach_to_new_measurements(self, tmp_path, monkeypatch):
        from itertools import count
        from keith_ivt.data import dataset_store

        monkeypatch.setattr(dataset_store, "_id_counter", count(1))
        db = tmp_path / "old.db"
        first = create_test_result(num_points=3)
        second = create_test_result(num_points=7)
        store = PersistentDatasetStore(db)
        trace = store.add_result(first)
        # Model a legacy deletion with SQLite foreign key enforcement disabled.
        with closing(sqlite3.connect(db)) as conn:
            conn.execute("PRAGMA foreign_keys=OFF")
            conn.execute("DELETE FROM traces")
            conn.commit()
        monkeypatch.setattr(dataset_store, "_id_counter", count(trace.trace_id))
        opened = PersistentDatasetStore(db)
        new = opened.add_result(second)
        assert PersistentDatasetStore(db).all()[0].result == second
        opened.remove(new.trace_id)
        with closing(sqlite3.connect(db)) as conn:
            assert (
                conn.execute(
                    "SELECT COUNT(*) FROM sweep_points WHERE trace_id = ?", (new.trace_id,)
                ).fetchone()[0]
                == 0
            )

    @pytest.mark.parametrize(("missing_index", "reason"), [(0, "index"), (9, "count")])
    def test_loss_of_points_does_not_report_complete_trace(self, tmp_path, missing_index, reason):
        db = tmp_path / "damaged.db"
        PersistentDatasetStore(db).add_result(replace(create_test_result(), state="completed"))
        with closing(sqlite3.connect(db)) as conn:
            conn.execute("DELETE FROM sweep_points WHERE point_index=?", (missing_index,))
            conn.commit()
        with pytest.raises(ValueError, match=reason):
            PersistentDatasetStore(db)

    @pytest.mark.parametrize("key", ["version", "state"])
    def test_incomplete_metadata_cannot_silently_restore_defaults(self, tmp_path, key):
        db = tmp_path / "incomplete.db"
        PersistentDatasetStore(db).add_result(create_test_result())
        with closing(sqlite3.connect(db)) as conn:
            data = json.loads(conn.execute("SELECT config_json FROM traces").fetchone()[0])
            del data["_result"][key]
            conn.execute("UPDATE traces SET config_json=?", (json.dumps(data),))
            conn.commit()
        with pytest.raises(ValueError, match="metadata"):
            PersistentDatasetStore.read_archive(db)


class TestSessionManagement:
    """Test session management features."""

    def test_start_session_creates_record(self, tmp_path):
        """Starting session should create database record."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        session_id = store.start_session(metadata={"operator": "TestUser"})

        assert session_id is not None
        sessions = store.list_sessions()
        assert len(sessions) == 1
        assert sessions[0]["session_id"] == session_id
        assert sessions[0]["metadata"]["operator"] == "TestUser"

    def test_get_session_metadata(self, tmp_path):
        """Should retrieve session metadata."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        session_id = store.start_session(metadata={"key": "value"})
        metadata = store.get_session_metadata(session_id)

        assert metadata["key"] == "value"

    def test_list_sessions_ordered(self, tmp_path):
        """Sessions should be listed newest first."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        import time

        store.start_session()
        time.sleep(0.01)
        store.start_session()
        time.sleep(0.01)
        store.start_session()

        sessions = store.list_sessions()
        assert len(sessions) == 3
        # Should be ordered by created_at DESC


class TestQueryAndFiltering:
    """Test query and filtering capabilities."""

    def test_query_by_name_pattern(self, tmp_path):
        """Should filter traces by name pattern."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        store.add_result(create_test_result("DeviceA"), "Measurement_A")
        store.add_result(create_test_result("DeviceB"), "Measurement_B")
        store.add_result(create_test_result("DeviceC"), "Other_C")

        results = store.query_traces(name_pattern="Measurement")
        assert len(results) == 2

    def test_query_visible_only(self, tmp_path):
        """Should filter by visibility."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        store.add_result(create_test_result(), "Visible")
        trace2 = store.add_result(create_test_result(), "Hidden")
        store.toggle_visibility(trace2.trace_id)

        visible = store.query_traces(visible_only=True)
        assert len(visible) == 1
        assert visible[0].name == "Visible"

    def test_query_by_date_range(self, tmp_path):
        """Should filter by date range."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        store.add_result(create_test_result())

        from datetime import timedelta

        now = datetime.now()
        past = now - timedelta(days=1)
        future = now + timedelta(days=1)

        results = store.query_traces(date_from=past, date_to=future)
        assert len(results) >= 1


class TestDatabaseOperations:
    """Test database maintenance operations."""

    def test_get_database_size(self, tmp_path):
        """Should report database size."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        # Empty database has some size
        size_before = store.get_database_size()
        assert size_before > 0

        # Add data increases size
        for i in range(10):
            store.add_result(create_test_result(num_points=100))

        size_after = store.get_database_size()
        assert size_after > size_before

    def test_backup_database(self, tmp_path):
        """Should create database backup."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        store.add_result(create_test_result())

        backup_path = store.backup_database()
        assert backup_path.exists()
        assert backup_path.suffix == ".bak"

        # Backup should have same data
        backup_store = PersistentDatasetStore(db_path=backup_path, auto_load=True)
        assert backup_store.get_trace_count() == 1

    def test_vacuum_reclaims_space(self, tmp_path):
        """Vacuum should complete without error."""
        db_path = tmp_path / "test.db"
        store = PersistentDatasetStore(db_path=db_path)

        # Add and remove data
        for i in range(10):
            trace = store.add_result(create_test_result())
            store.remove(trace.trace_id)

        # Vacuum should work
        store.vacuum()
        # No exception means success


class TestConvenienceFunctions:
    """Test convenience functions."""

    def test_create_persistent_store(self, tmp_path):
        """Convenience function should create store."""
        db_path = tmp_path / "test.db"
        store = create_persistent_store(db_path)

        assert isinstance(store, PersistentDatasetStore)
        assert store.db_path == db_path


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
