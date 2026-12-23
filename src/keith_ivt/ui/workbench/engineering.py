"""Lossless SI input for voltage, current and time. No instrument or Tk dependencies."""

from __future__ import annotations

from decimal import Decimal
import math
import re

# Prefixes are case sensitive. Both Unicode micro characters and ASCII u are common
# in laboratory notes, instrument software and text pasted from spreadsheets.
_PREFIXES = {
    "q": -30,
    "r": -27,
    "y": -24,
    "z": -21,
    "a": -18,
    "f": -15,
    "p": -12,
    "n": -9,
    "u": -6,
    "μ": -6,
    "µ": -6,
    "m": -3,
    "c": -2,
    "d": -1,
    "": 0,
    "da": 1,
    "h": 2,
    "k": 3,
    "M": 6,
    "G": 9,
    "T": 12,
    "P": 15,
    "E": 18,
    "Z": 21,
    "Y": 24,
    "R": 27,
    "Q": 30,
}
_ENGINEERING = {power: prefix for prefix, power in _PREFIXES.items() if power % 3 == 0}
_QUANTITY = re.compile(
    r"(?P<number>[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))"
    r"(?:[eE](?P<exponent>[+-]?[0-9]{1,6}))?"
    r"\s*(?P<suffix>[a-zA-Zµμ]*)"
)


def parse_quantity(text: str, unit: str) -> float:
    """Parse a base-unit number or an explicitly dimensioned SI quantity."""
    if unit not in {"A", "V", "s", ""}:
        raise ValueError(f"Unknown unit {unit!r}")
    match = _QUANTITY.fullmatch(text.strip().replace("−", "-"))
    if not match:
        raise ValueError(
            f"Enter a finite decimal value in {unit}." if unit else "Enter a finite number."
        )
    suffix = match["suffix"]
    exponent = int(match["exponent"] or "0")
    if suffix:
        if not unit:
            raise ValueError("This field expects a number without units.")
        if not suffix.endswith(unit) or suffix[:-1] not in _PREFIXES:
            raise ValueError(f"Expected {unit} or a prefixed unit such as m{unit}.")
        exponent += _PREFIXES[suffix[:-1]]
    # Scale the decimal exponent before converting to float. This avoids
    # double rounding, especially at sweep boundaries, and intermediate overflow.
    mantissa = match["number"]
    value = float(f"{mantissa}e{exponent}")
    if not math.isfinite(value) or (value == 0 and any(c in "123456789" for c in mantissa)):
        raise ValueError("Value outside the finite numeric range.")
    return value


def format_quantity(value: float, unit: str) -> str:
    """Use engineering prefixes without quantizing a value that may be edited again."""
    if not math.isfinite(value):
        raise ValueError("Expected a finite value.")
    number = Decimal(str(value))
    exponent = (number.adjusted() // 3) * 3 if value and unit else 0
    if exponent not in _ENGINEERING or (not unit and abs(number.adjusted()) > 12):
        return f"{value} {unit}".strip()
    scaled = format(number.scaleb(-exponent), "f")
    if "." in scaled:
        scaled = scaled.rstrip("0").rstrip(".")
    return f"{scaled} {_ENGINEERING[exponent]}{unit}".strip()
