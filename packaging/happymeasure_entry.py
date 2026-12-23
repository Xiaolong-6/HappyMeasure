"""PyInstaller entry point for the HappyMeasure desktop app.

This file is intentionally tiny: keeping the executable entry point separate
from package internals makes PyInstaller builds more predictable and avoids
running package-level code during analysis.
"""

from multiprocessing import freeze_support

if __name__ == "__main__":
    freeze_support()
    from happymeasure.__main__ import run

    run()
