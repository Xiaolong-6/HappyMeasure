"""Compatibility entry for standalone preflight builds. The desktop runs a separate engine."""

from happymeasure.hardware_preflight import main


if __name__ == "__main__":
    main()
