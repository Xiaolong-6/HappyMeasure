"""Offline-only SMU column selection, validation and portable round trips."""

from __future__ import annotations

import base64

import pytest

from happymeasure.engine import Session, instrument_csv, storage


def _send(session, op, **args):
    return session.dispatch({"op": op, **args})


def _upload(session, raw, **args):
    token = _send(session, "import_begin", size=len(raw))["token"]
    _send(session, "import_block", token=token, offset=0, data=base64.b64encode(raw).decode())
    return _send(session, "import_finish", token=token, **args)


def _mapping(names, **kwargs):
    mapping = {
        "header": names,
        "line": 1,
        "family": "Other SMU",
        "mode": "VOLT",
        "time": False,
        "V": {"index": 0, "unit": "V"},
        "A": {"index": 1, "unit": "A"},
    }
    return {**mapping, **kwargs}


def test_reading_buffer_import_cannot_operate_meter_and_preserves_partial_metadata(tmp_path):
    s = Session(tmp_path)
    _send(s, "connect", config={"debug": True})
    meter, target = s.meter, s.target
    events = list(meter.events)
    # Quoted name, nonnumeric status and arbitrary preamble are not exported.
    text = (
        '\ufeffLab test\r\n"Label, ID",Reading,Unit,Relative Time,Source Value,Source Unit,Status\r\n'
        "Sample,-2.5e+0,uA,25,100,mV,OK\r\nSample,3.75,µA,50,100,mV,OK\r\n"
    )
    sample = _send(s, "instrument_columns", prefix=text, line=2)
    assert sample["header"][0] == "Label, ID"
    assert sample["first"][1] == "-2.5e+0"
    assert sample["columns"][4]["quantity"] == "source"
    assert sample["columns"][1]["quantity"] == "reading"
    options = _mapping(
        sample["header"],
        line=2,
        family="Keithley 2450",
        device="Sensor σ",
        time=True,
        V={"index": 4, "unit": "mV"},
        A={"index": 1, "unit": "µA"},
        s={"index": 3, "unit": "ms"},
    )
    (item,) = _upload(s, text.encode(), mapping=options, review=True)["runs"]
    assert item["state"] == "unknown" and item["config"]["record_only"]
    assert item["elapsedBasis"] == "unknown" and item["config"]["sweep_kind"] == "TIME"
    assert item["count"] == 2 and item["total"] is None
    assert item["config"]["device_name"] == "Sensor σ"
    assert "Keithley 2450" in item["config"]["operator"]
    assert "constant_value" not in item["knownSettings"]
    with pytest.raises(ValueError, match="Unverified"):
        _send(s, "start", config=item["config"])
    assert s.meter is meter and s.target == target and meter.events == events
    assert not s.latest and not s._pending_export and not s._upload
    rid = item["runId"]
    original = s.runs[rid].result
    assert original.points[0].measured_value == pytest.approx(-2.5e-6)
    assert original.points[1].source_value == 0.1
    assert original.points[1].elapsed_s == 0.05
    # CSV and workspace restore retain the record-only status and SI columns.
    (copy,) = storage.import_csv(storage.export_csv([original]))
    assert storage.trace_identity(copy) == storage.trace_identity(original)
    layout = {"traces": [{"count": 2}]}
    saved = _send(s, "export", runIds=[rid], workspace=layout)["workspace"]
    (added,) = _upload(s, saved.encode(), workspace=layout)["runs"]
    restored = s.runs[added["runId"]].result
    assert original.points[:] == restored.points[:]
    assert restored.known_settings == original.known_settings
    assert restored.config_issue == original.config_issue
    assert (
        added["config"]["record_only"] and added["config"]["operator"] == item["config"]["operator"]
    )
    assert _upload(s, text.encode(), mapping=options, review=True)["duplicates"] == 1
    assert not _send(s, "resolve_import", action="skip")["runs"]
    assert s.meter is meter and not s.latest and meter.events == events
    s.shutdown()


def test_keysight_one_channel_curr_source_does_not_merge_other_channels(tmp_path):
    data = "Point,Voltage(1),Voltage(2),Current(1),Current(2)\n1,0,500,0,-0.5\n2,0,750,0,0.25\n"
    preview = instrument_csv.preview(data, 1)
    assert [c["channel"] for c in preview["columns"]] == ["", "1", "2", "1", "2"]
    options = _mapping(
        preview["header"],
        mode="CURR",
        family="Keysight B2900A",
        V={"index": 2, "unit": "mV"},
        A={"index": 4, "unit": "µA"},
    )
    s = Session(tmp_path)
    (item,) = _upload(s, data.encode(), mapping=options)["runs"]
    trace = s.runs[item["runId"]].result
    assert list(trace.points.rows()) == [(-5e-7, 0.5, 0.0), (2.5e-7, 0.75, 0.0)]
    assert "sweep_kind" not in trace.known_settings
    assert not s.meter and not s.latest
    options["A"]["index"] = 3
    with pytest.raises(ValueError, match="same SMU channel"):
        _upload(s, data.encode(), mapping=options)
    assert not s._upload and len(s.runs) == 1


@pytest.mark.parametrize(
    "labels",
    [
        "Voltage(1) [V],Current(2) [mA],Time(2) [s]",
        "Voltage (1)_V,Current(1)(mA),Time (2) s",
        "Voltage [V](2),Current [mA](1),Time [s](1)",
    ],
)
def test_units_do_not_hide_mismatched_channels(tmp_path, labels):
    s = Session(tmp_path)
    text = labels + "\n0.1,2,1\n0.2,3,2\n"
    preview = _send(s, "instrument_columns", prefix=text, line=1)
    assert [c["unit"] for c in preview["columns"]] == ["V", "mA", "s"]
    assert {c["channel"] for c in preview["columns"]} == {"1", "2"}
    mapping = _mapping(preview["header"], A={"index": 1, "unit": "mA"}, s={"index": 2, "unit": "s"})
    with pytest.raises(ValueError, match="same SMU channel"):
        _upload(s, text.encode(), mapping=mapping, review=True)
    assert not s.runs and not s._upload and not s._pending_import


@pytest.mark.parametrize(
    ("header", "units", "changed", "mode", "col"),
    [
        ("Voltage [V],Current,Reading Unit", "mA", "µA", "VOLT", 2),
        ("Voltage [V],Current [mA],Unit", "mA", "µA", "VOLT", 2),
        ("Voltage,Current,Current_Units", "mA", "A", "CURR", 2),
        ("Voltage,Current,Source Unit", "V", "mV", "VOLT", 1),
        ("Voltage,Current,ReadingUnit", "V", "mV", "CURR", 1),
        ("X,Y,Reading Units", "mA", "", "VOLT", 2),
    ],
)
def test_validate_row_units_by_selected_role_and_quantity(
    tmp_path, header, units, changed, mode, col
):
    s = Session(tmp_path)
    text = f"{header}\n0,1,{units}\n1,2,{changed}\n"
    mapping = _mapping(header.split(","), mode=mode, A={"index": 1, "unit": "mA"})
    with pytest.raises(ValueError, match=f"CSV row 3: inconsistent units for column {col}"):
        _upload(s, text.encode(), mapping=mapping, review=True)
    assert not s.runs and not s._upload and not s._pending_import


def test_channel_units_and_micro_aliases_are_compatible(tmp_path):
    s = Session(tmp_path)
    header = "Voltage(2) [mV],Current(2) [uA],Time(2) [ms],Reading Unit(1),Reading Unit(2)"
    text = f"{header}\n100,2,1,mA,μA\n200,3,2,A,µA\n"
    mapping = _mapping(
        header.split(","),
        V={"index": 0, "unit": "mV"},
        A={"index": 1, "unit": "µA"},
        s={"index": 2, "unit": "ms"},
    )
    (item,) = _upload(s, text.encode(), mapping=mapping)["runs"]
    assert list(s.runs[item["runId"]].result.points.rows()) == [
        (0.1, 2e-6, 0.001),
        (0.2, 3e-6, 0.002),
    ]
    with pytest.raises(ValueError, match="inconsistent units"):
        _upload(s, text.replace("A,µA", "A,mA").encode(), mapping=mapping)
    assert len(s.runs) == 1


def test_source_and_readings_preserve_row_order_and_omit_optional_time(tmp_path):
    text = "sourcevalues,readings [nA],timestamps,Unit\n.1,2.0,12,nA\n.5,1.0,12,nA\n.1,0,12,nA\n"
    table = instrument_csv.preview(text, 1)
    assert [c["quantity"] for c in table["columns"]] == ["source", "reading", "s", ""]
    assert table["columns"][1]["unit"] == "nA"
    path = tmp_path / "source.csv"
    path.write_text(text, encoding="utf-8")
    result = instrument_csv.read(
        path, _mapping(table["header"], family="Keithley 2600B", A={"index": 1, "unit": "nA"})
    )
    assert list(result.points.rows()) == [(0.1, 2e-9, 0), (0.5, 1e-9, 0), (0.1, 0, 0)]
    assert path.read_text() == text


@pytest.mark.parametrize(
    ("prefix", "line"),
    [
        ("1,2", 0),
        ("1,2", 101),
        ("X\n1,2", 1),
        ("V,A\n1", 1),
        ("V,A\n1,2", True),
        ("X" * 65537, 1),
        ('V,A\n"missing', 1),
        ("V,A\n1,2", 3),
    ],
)
def test_bad_previews(prefix, line):
    with pytest.raises(ValueError):
        instrument_csv.preview(prefix, line)


@pytest.mark.parametrize(
    ("data", "options", "reason"),
    [
        ("1,2", None, "Missing SMU"),
        ("1,2", {"device": "Bad\x00name"}, "device name"),
        ("1,2", {"family": "unverified"}, "instrument label"),
        ("1,2", {"mode": "?"}, "instrument label"),
        ("1,2", {"time": 0}, "instrument label"),
        ("1,2", {"header": ["Other", "label"]}, "header changed"),
        ("1,2", {"A": {"index": True, "unit": "A"}}, "Choose a column"),
        ("1,2", {"time": True}, "Choose a column"),
        ("1,2", {"A": {"index": 1, "unit": "nV"}}, "Check the A unit"),
        ("1,2", {"V": {"index": 0, "unit": "mV"}}, "Check the V unit"),
        ("1,2,3", {}, "column count"),
        ("3,4\n1,", {}, "row 3"),
        ("1,nan", {}, "row 2"),
        ("1,9.91e37", {}, "numeric range"),
        ("1,-9.90e37", {}, "numeric range"),
        ("1,1e-900", {}, "numeric range"),
        ("1,+0e99\n2,∞", {}, "row 3"),
        ("1,1e309", {}, "numeric range"),
        ("1,=123", {}, "row 2"),
        ('1,"missing', {}, "Malformed"),
        ("", {}, "No measurements"),
    ],
)
def test_reject_atomic_bad_file_and_mapping(tmp_path, data, options, reason):
    s = Session(tmp_path)
    mapping = _mapping(["Voltage_V", "Current_A"], **options) if options is not None else None
    raw = ("Voltage_V,Current_A\n" + data).encode()
    with pytest.raises(ValueError, match=reason):
        _upload(s, raw, mapping=mapping)
    assert not s.runs and s._upload is None and not s._pending_import


@pytest.mark.parametrize(
    ("file", "options", "reason"),
    [
        ("Current,Voltage\n1,2", {}, "source direction"),
        ("1,2\n3,4", {}, "named measurement columns"),
        (",reading\n3,4", {}, "named measurement columns"),
        ("X,Y\n1,2", {"A": {"index": 0, "unit": "A"}}, "different column"),
        ("Source,Reading,Unit\n1,2,A\n3,4,mA", {}, "inconsistent units"),
        ("Source,Reading,Unit,Units\n1,2,A,A", {}, "Ambiguous"),
        ("Voltage(1) [V](2),Current\n1,2", {}, "Conflicting SMU channel"),
        ("Voltage(1),Current,Reading Unit(2)\n1,2,A", {}, "same SMU channel"),
        (
            "Voltage,Current,time,Time Unit\n1,2,1,s\n1,2,2,ms",
            {"s": {"index": 2, "unit": "s"}},
            "CSV row 3: inconsistent units for column 3",
        ),
        ("Voltage,Current,time\n1,2,-1", {"s": {"index": 2, "unit": "s"}}, "non-negative"),
        ("Voltage,Current,time\n1,2,1\n1,2,1", {"s": {"index": 2, "unit": "s"}}, "increasing"),
        ("Voltage,Current,time\n1,2,2\n1,2,1", {"s": {"index": 2, "unit": "s"}}, "increasing"),
    ],
)
def test_reject_ambiguous_quantities(tmp_path, file, options, reason):
    with pytest.raises(ValueError, match=reason):
        _upload(
            Session(tmp_path),
            file.encode(),
            mapping=_mapping(file.splitlines()[0].split(","), **options),
        )
