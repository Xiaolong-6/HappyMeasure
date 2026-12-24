from __future__ import annotations

from keith_ivt.data.exporters import result_metadata
from keith_ivt.models import SweepConfig, SweepKind, SweepMode, SweepPoint, SweepResult


def _result(name="Device_A", operator="XL", y_scale=1.0):
    cfg = SweepConfig(
        mode=SweepMode.VOLTAGE_SOURCE,
        start=0.0,
        stop=0.2,
        step=0.1,
        compliance=0.01,
        nplc=1.0,
        device_name=name,
        operator=operator,
        sweep_kind=SweepKind.STEP,
    )
    points = [
        SweepPoint(0.0, 0.0),
        SweepPoint(0.1, 1e-5 * y_scale),
        SweepPoint(0.2, 2e-5 * y_scale),
    ]
    return SweepResult(cfg, points)


def test_metadata_fingerprint_distinguishes_same_name_different_data() -> None:
    first = result_metadata(_result(y_scale=1.0))
    second = result_metadata(_result(y_scale=2.0))

    assert first["device_name"] == second["device_name"]
    assert first["operator"] == "XL"
    assert first["data_fingerprint"] != second["data_fingerprint"]
    assert first["trace_uid"] != second["trace_uid"]
