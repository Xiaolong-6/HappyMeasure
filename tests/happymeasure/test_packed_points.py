"""Lossless desktop sample storage and streaming CSV regressions."""

from dataclasses import replace
from datetime import datetime
import io
import math
import struct

import pytest

from happymeasure.engine import storage
from keith_ivt.data import exporters
from keith_ivt.data.importers import load_csv
from keith_ivt.data.packed_points import PackedPoints
from keith_ivt.models import SweepConfig, SweepMode, SweepPoint, SweepResult


def test_packed_rows_preserve_full_precision_order_and_host_timestamps():
    stamps = [
        "2026-03-29T02:59:59.998",
        "2026-03-29T04:00:00.002",
        "2026-03-29T04:00:00.123456",
        "2026-10-25T02:00:00.000+01:00",
        "",
        "custom",
        "0001-01-01T00:00:00.000",
        "9999-12-31T23:59:59.999",
    ]
    ordinary = [
        SweepPoint(i * 1e-12, -0.0, math.nextafter(float(i), math.inf), s)
        for i, s in enumerate(stamps)
    ]
    packed = storage.new_points()
    for p in ordinary:
        packed.append(p)
    assert list(packed) == ordinary
    assert packed[::-2] == ordinary[::-2]
    assert packed[-1] == ordinary[-1]
    with pytest.raises(IndexError):
        _ = packed[-len(packed) - 1]
    expected = b"".join(
        struct.pack("<ddd", p.source_value, p.measured_value, p.elapsed_s) for p in ordinary[1:6]
    )
    for points in [ordinary, packed]:
        assert storage.point_bytes(points, 1, 6) == expected
        assert storage.point_bytes(points, 6, 6) == b""
        for start, stop in [(-1, 2), (3, 0), (0, len(points) + 1)]:
            with pytest.raises(ValueError):
                storage.point_bytes(points, start, stop)


def test_paged_iteration_cannot_pin_or_consume_the_live_buffer():
    points = PackedPoints()
    for i in range(4100):
        points.append_values(i, -i, float(i))
    prefix = points.page(4093, 4100)
    rows = points.rows()
    assert next(rows) == (0, 0, 0)
    points.append(SweepPoint(4100, -4100, 4100.0))
    assert list(rows) == [(i, -i, float(i)) for i in range(1, 4100)]
    assert points.page(4093, 4100) == prefix
    assert len(points) == 4101


def test_only_packed_numeric_prefix_is_cached():
    cfg = SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 1, 0.1, 0.01)
    points = PackedPoints()
    result = SweepResult(cfg, points)
    points.append_values(0.1, 1e-8, 1.0)
    old = exporters.point_fingerprint(result)
    assert points.cached_fingerprint() == old
    first = storage.trace_identity(result)
    assert storage.trace_identity(replace(result, state="error")) != first
    points.append_values(0.2, 1e-8, math.nextafter(1.0, math.inf))
    assert points.cached_fingerprint() is None
    ordinary = list(points)
    classic = replace(result, points=ordinary)
    assert exporters.point_fingerprint(result) == exporters.point_fingerprint(classic) != old
    assert storage.trace_identity(result) == storage.trace_identity(classic)
    ordinary[1] = replace(ordinary[1], measured_value=-2e-8)
    assert storage.trace_identity(result) != storage.trace_identity(classic)


@pytest.mark.parametrize("layout", ["single", "wide", "long"])
def test_streaming_and_classic_exports_are_byte_identical(layout, monkeypatch, tmp_path):
    class FixedClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 2, 1, 10, 0, tzinfo=tz)

    monkeypatch.setattr(exporters, "datetime", FixedClock)
    cfg = SweepConfig(SweepMode.CURRENT_SOURCE, 0.0, 1e-6, 5e-7, 1.0, device_name="R · 测试")
    points = [SweepPoint(5e-7 * k, 0.1 * k, 0.02 * k) for k in range(3)]
    result = SweepResult(cfg, points, state="completed", start_time="2026-02-01T10:00:00.123")
    classic = [result]
    if layout != "single":
        other = points.copy()
        if layout == "long":
            other[-1] = replace(other[-1], elapsed_s=math.nextafter(other[-1].elapsed_s, math.inf))
        classic.append(replace(result, points=other))
    original = exporters.csv_text(classic)
    assert layout + "-v2" in original
    path = tmp_path / "source.csv"
    path.write_bytes(original.encode("utf-8-sig"))
    assert all(type(r.points) is list for r in load_csv(path))
    compact = storage.read_csv(path)
    assert all(isinstance(r.points, PackedPoints) for r in compact)
    assert all(r.points[0].timestamp == result.start_time for r in compact)
    stream = io.StringIO(newline="")
    exporters.write_csv_stream(compact, stream)
    assert stream.getvalue() == original
    assert [storage.trace_identity(r) for r in compact] == [
        storage.trace_identity(r) for r in classic
    ]


def test_stream_failure_propagates_and_retry_keeps_every_sample():
    class Full:
        def write(self, text):
            if text.startswith("0,"):
                raise OSError("disk full")
            return len(text)

    results = storage.import_csv("V,A\n1,0.001\n2,0.002\n")
    with pytest.raises(OSError, match="disk full"):
        exporters.write_csv_stream(results, Full())
    again = storage.import_csv(storage.export_csv(results))
    assert list(again[0].points) == list(results[0].points)


def test_duplicate_review_skips_unrelated_lengths_but_still_checks_full_records(monkeypatch):
    cfg = SweepConfig(SweepMode.VOLTAGE_SOURCE, 0, 1, 0.1, 0.01)
    first = SweepResult(cfg, [SweepPoint(1, 2)])
    second = SweepResult(cfg, [SweepPoint(1, 2), SweepPoint(1, 3)])
    third = SweepResult(cfg, [SweepPoint(1, 2), SweepPoint(1, 3), SweepPoint(1, 4)])
    identity = storage.trace_identity
    lengths = []

    def observe(result):
        lengths.append(len(result.points))
        return identity(result)

    monkeypatch.setattr(storage, "trace_identity", observe)
    assert storage.duplicate_indices([third], [first, second]) == set()
    assert lengths == []
    incoming = [first, second, replace(second, state="error"), second]
    assert storage.duplicate_indices([second, third], incoming) == {1, 3}
    assert lengths == [2] * 4
