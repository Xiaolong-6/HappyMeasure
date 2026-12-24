"""Idle file transports must not alter live polling or silently truncate data."""

import base64
from dataclasses import replace
from io import BytesIO
import json
from struct import unpack

import pytest

from happymeasure.engine import Session, serve, tools
from happymeasure.engine.transfer import BLOCK_BYTES, PAGE_ROWS
from keith_ivt.diagnostics.hardware_self_test import (
    HardwareDiagnosticCheck,
    HardwareDiagnosticReport,
)


@pytest.fixture
def session(tmp_path):
    instance = Session(tmp_path)
    try:
        yield instance
    finally:
        instance.shutdown()


def send(session, op, **args):
    return session.dispatch({"op": op, **args})


def begin(session, data):
    return send(session, "import_begin", size=len(data))["token"]


def block(session, token, offset, raw):
    return send(
        session, "import_block", token=token, offset=offset, data=base64.b64encode(raw).decode()
    )["received"]


def test_packed_file_crosses_page_boundary_and_duplicate_review(session):
    raw = b"\xef\xbb\xbfElapsed_s,Voltage_V,Current_A\r\n" + b"0,0.1,-1.23e-9\r\n" * PAGE_ROWS
    raw += b"2.13,0.03,9.999999999999998e-6\r\n"
    for repeat in range(2):
        token = begin(session, raw)
        assert block(session, token, 0, raw[:1]) == 1
        assert block(session, token, 1, raw[1:]) == len(raw)
        result = send(session, "import_finish", token=token, review=True)
        if repeat:
            assert result == {"duplicates": 1, "runs": []}
            assert send(session, "resolve_import", action="skip") == {"runs": []}
            break
        uid = result["runs"][0]["runId"]
        first = send(session, "sample_page", runId=uid, offset=0)
        assert first["rows"] == PAGE_ROWS and first["count"] == PAGE_ROWS + 1
        assert first == send(session, "sample_page", runId=uid, offset=0)
        assert len(base64.b64decode(first["packed"])) == 24 * PAGE_ROWS
        second = send(session, "sample_page", runId=uid, offset=PAGE_ROWS)
        assert second["rows"] == 1
        assert unpack("<ddd", base64.b64decode(second["packed"])) == (
            0.03,
            9.999999999999998e-6,
            2.13,
        )
        for offset in (-1, 0.0, False, PAGE_ROWS + 1):
            with pytest.raises(ValueError, match="offset"):
                send(session, "sample_page", runId=uid, offset=offset)
        assert len(send(session, "poll", runId=uid)["points"]) == 2048
    assert len(session.runs) == 1


@pytest.mark.parametrize(
    "case", ["offset", "size", "base64", "partial", "oversize", "abort", "eof"]
)
def test_failed_staging_is_discarded(session, case):
    token = begin(session, b"ab")
    assert block(session, token, 0, b"a") == 1
    path = session._upload.path
    if case == "abort":
        send(session, "import_abort", token=token)
    elif case == "eof":
        serve(session, BytesIO(), BytesIO())
    else:
        with pytest.raises(ValueError):
            if case == "partial":
                send(session, "import_finish", token=token)
            elif case == "base64":
                send(session, "import_block", token=token, offset=1, data="%%%")
            elif case == "oversize":
                block(session, token, 1, bytes(BLOCK_BYTES + 1))
            else:
                block(session, token, 0 if case == "offset" else 1, b"ab")
    assert not path.parent.exists()
    assert not session.runs


def test_stale_token_cannot_mix_files(session):
    first = begin(session, b"abc")
    second = begin(session, b"xyz")
    with pytest.raises(ValueError, match="token"):
        block(session, first, 0, b"abc")
    assert block(session, second, 0, b"xyz") == 3
    with pytest.raises(ValueError):
        send(session, "import_finish", token=second)
    assert session._upload is None


def test_streamed_export_has_terminal_frame_and_preserves_unicode(session):
    data = "Elapsed_s,Current_A,Voltage_V\n" + "0.092,0.00002,-0.00004\n" * 14000
    uid = send(session, "import", csv=data)["runs"][0]["runId"]
    original = session.runs[uid].result
    session.runs[uid].result = replace(
        original, config=replace(original.config, device_name="Ω · µA")
    )
    expected = send(session, "export", runIds=[uid])["csv"]
    assert "Ω · µA" in expected
    queries = [
        {"id": "save", "op": "export_stream", "runIds": [uid]},
        {"id": "confirm", "op": "export_saved", "runIds": [uid]},
        {"id": "bad", "op": "export_stream", "runIds": ["0"]},
        {"id": "end", "op": "shutdown"},
    ]
    sink = BytesIO()
    serve(session, BytesIO(b"".join(json.dumps(q).encode() + b"\n" for q in queries)), sink)
    *frames, terminal, ack, bad, closed = map(json.loads, sink.getvalue().splitlines())
    assert len(frames) >= 2
    merged = bytearray()
    for part in frames:
        assert part["id"] == "save" and part["offset"] == len(merged)
        merged.extend(part["chunk"].encode())
    assert terminal == {"id": "save", "ok": True, "data": {"bytes": len(merged)}}
    # created_at records the current second and may tick between exports.
    for text in (expected, merged.decode()):
        assert "Ω · µA" in text
    assert merged.decode().splitlines()[3:] == expected.splitlines()[3:]
    assert ack["ok"] and not bad["ok"] and closed["ok"]


def test_diagnostic_summary_omits_raw_identity_and_error_detail(session, monkeypatch):
    report = HardwareDiagnosticReport(
        "2026-01-02T03:04:05",
        "COM4",
        9600,
        "KEITHLEY INSTRUMENTS INC.,MODEL 2401,PRIVATE,1.0",
        (HardwareDiagnosticCheck("Serial communication", "FAIL", "PRIVATE COM4"),),
    )
    monkeypatch.setattr(tools, "available_serial_ports", lambda: ["COM4"])
    monkeypatch.setattr(tools, "run_hardware_self_test", lambda *_: report)
    r = send(session, "diagnostic", noDut=True, port="COM4", baud=9600, includeSummary=True)
    summary = r["summary"]
    assert summary["model"] == "2401" and summary["status"] == "FAIL"
    assert not summary["measurement_performed"] and not summary["source_enabled_by_test"]
    assert "PRIVATE" in r["report"]
    assert "PRIVATE" not in json.dumps(summary) and "COM4" not in json.dumps(summary)
