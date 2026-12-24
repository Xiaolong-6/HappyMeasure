import pytest

from keith_ivt.drivers.base import (
    instrument_model_from_idn,
    supports_fast_acquisition_for_idn,
)
from keith_ivt.services.serial_discovery import supported_2400_identity


def test_keithley_model_detection_uses_model_field_not_serial_number_substrings() -> None:
    collision = "KEITHLEY INSTRUMENTS INC.,MODEL 2400,2401234,B02"
    validated = "KEITHLEY INSTRUMENTS INC.,MODEL 2401,24001234,B02"

    assert instrument_model_from_idn(collision) == "2400"
    assert supports_fast_acquisition_for_idn(collision) is False
    assert supports_fast_acquisition_for_idn(validated) is True

    assert supported_2400_identity(collision) == (True, "2400")
    assert supported_2400_identity(validated) == (True, "2401")


@pytest.mark.parametrize("identity", ["KEITHLEY,MODEL 2450,TEST,1", "OTHER,MODEL 2401,TEST,1"])
def test_unsupported_identity_does_not_advertise_capabilities(identity) -> None:
    assert not supported_2400_identity(identity)[0]
    assert not supports_fast_acquisition_for_idn(identity)
