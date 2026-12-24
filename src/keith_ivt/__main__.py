"""Compatibility entry for the HappyMeasure desktop launcher."""

from happymeasure.__main__ import run

if __name__ == "__main__":
    raise SystemExit(run())
