"""Open the installed Windows desktop or a complete build from this checkout."""

from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys


def _complete(folder: Path) -> bool:
    return (
        (folder / "HappyMeasure.exe").is_file()
        and (folder / "HappyMeasure.Engine.exe").is_file()
        and (folder / "_internal").is_dir()
    )


def _desktop() -> Path:
    local = Path(os.environ.get("LOCALAPPDATA", ""))
    if local.is_absolute():
        installed = local / "Programs" / "HappyMeasure"
        if installed.with_suffix(".installing").exists():
            raise OSError("Setup is in progress. Wait for setup to finish.")
        marker = installed / "installed.flag"
        if _complete(installed) and marker.is_file():
            with marker.open(encoding="utf-8", errors="replace") as stream:
                if stream.readline().rstrip("\r\n") == "HappyMeasure":
                    return installed
    # A pip install must never search the invoking directory or PATH for an executable.
    src = Path(__file__).resolve().parents[1]
    portable = src.parent / "dist" / "HappyMeasure"
    if src.name == "src" and (src.parent / "pyproject.toml").is_file() and _complete(portable):
        return portable
    raise FileNotFoundError(
        "Install HappyMeasure from GitHub Releases or build dist/HappyMeasure with "
        "tools/build/Build_Portable_Windows_App.ps1. For a portable copy, extract "
        "the full ZIP and start HappyMeasure.exe."
    )


def run() -> int:
    """Keep the Windows console entry points separate from the engine's stdio protocol."""
    if sys.platform != "win32":
        print(
            "HappyMeasure desktop requires Windows. Use python -m happymeasure.diagnostics "
            "to check the Python environment.",
            file=sys.stderr,
        )
        return 1
    try:
        folder = _desktop()
        subprocess.Popen([str(folder / "HappyMeasure.exe")], cwd=folder)
    except OSError as exc:
        print(f"Cannot open HappyMeasure. {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(run())
