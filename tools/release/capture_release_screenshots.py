"""Capture the classic Tk simulator for review in a separate output directory.

This script is release-documentation automation only. It uses HappyMeasure's
debug simulator and never opens real hardware. When a release freeze is active,
the marker must match the runtime identity before capture proceeds.
"""

from __future__ import annotations

import argparse
from contextlib import chdir
import sys
import tempfile
import time
from pathlib import Path
from tkinter import messagebox
from unittest.mock import patch

from PIL import Image, ImageGrab

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"
DEFAULT_OUTPUT = ROOT / "build" / "classic-screenshots"
FREEZE_MARKER = ROOT / "tools" / "release" / "RELEASE_FREEZE_MARKER"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from keith_ivt.data.settings import AppSettings  # noqa: E402
from keith_ivt.ui import backup_preference, simple_app  # noqa: E402
from keith_ivt.models import SweepKind  # noqa: E402
from keith_ivt.ui.simple_app import SimpleKeithIVtApp  # noqa: E402
from keith_ivt.version import __version__  # noqa: E402


def _expected_version() -> str:
    if not FREEZE_MARKER.exists():
        return __version__
    value = FREEZE_MARKER.read_text(encoding="utf-8").strip()
    if not value:
        raise RuntimeError("Release freeze marker is empty")
    return value


def _wait_until(app: SimpleKeithIVtApp, predicate, timeout_s: float = 12.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        app.root.update()
        if predicate():
            return
        time.sleep(0.02)
    raise RuntimeError(f"Timed out while waiting for UI state; run state={app._run_state!r}")


def _capture_tk(window, path: Path) -> None:  # type: ignore[no-untyped-def]
    window.update_idletasks()
    window.update()
    time.sleep(0.25)
    x = int(window.winfo_rootx())
    y = int(window.winfo_rooty())
    width = int(window.winfo_width())
    height = int(window.winfo_height())
    if width < 400 or height < 300:
        raise RuntimeError(f"Refusing suspicious Tk capture size {width}x{height} for {path.name}")
    image = ImageGrab.grab(bbox=(x, y, x + width, y + height), all_screens=True)
    image.save(path)


def _verify_png(path: Path, *, min_width: int = 800, min_height: int = 450) -> None:
    with Image.open(path) as image:
        width, height = image.size
        extrema = image.convert("L").getextrema()
    if width < min_width or height < min_height:
        raise RuntimeError(f"{path.name} is only {width}x{height}")
    if extrema is None or extrema[0] == extrema[1]:
        raise RuntimeError(f"{path.name} appears blank")


def _capture_happymeasure(output: Path) -> None:
    messagebox.showinfo = lambda *_args, **_kwargs: None
    messagebox.showwarning = lambda *_args, **_kwargs: None
    messagebox.showerror = lambda *_args, **_kwargs: None
    messagebox.askyesno = lambda *_args, **_kwargs: True
    messagebox.askyesnocancel = lambda *_args, **_kwargs: False
    app = SimpleKeithIVtApp()
    try:
        app.root.geometry("1000x650+10+10")
        app.root.update()
        app.show_front_panel_on_start.set(False)

        app.debug.set(False)
        app.port.set("COM3")
        app.baud_rate.set(57600)
        app._show_nav("Hardware")
        app.root.update()
        _capture_tk(app.root, output / "happymeasure-hardware.png")

        app.debug.set(True)
        app.debug_model.set("Linear resistor 10 kΩ")
        app._show_nav("Hardware")
        app.connect_or_check()
        if not app._connected:
            raise RuntimeError("Debug simulator failed to connect")

        app._show_nav("Sweep")
        app.sweep_kind.set(SweepKind.STEP.value)
        app.start.set(-0.5)
        app.stop.set(0.5)
        app.step.set(0.05)
        app.nplc.set(0.01)
        app.delay_s.set(0.0)
        app.root.update()
        app.start_sweep()
        _wait_until(app, lambda: app._run_state in {"completed", "stopped", "error"})
        if app._run_state != "completed" or app._last_result is None:
            raise RuntimeError(f"Simulator sweep did not complete: {app._run_state}")
        app.root.update()
        _capture_tk(app.root, output / "happymeasure-sweep-result.png")

        # Keep the actual last simulator sample consistent with the recorded trace.
        app._open_front_panel_popup(auto_open=False)
        popup = app._front_panel_window
        if popup is None:
            raise RuntimeError("Front-panel popup was not created")
        app.root.update_idletasks()
        root_x = app.root.winfo_rootx()
        root_y = app.root.winfo_rooty()
        popup.geometry(f"860x500+{root_x + 110}+{root_y + 60}")
        app.root.update()
        popup.lift()
        popup.update()
        _capture_tk(app.root, output / "happymeasure-front-panel-popup.png")
    finally:
        try:
            if getattr(app, "_connected", False):
                app.disconnect_hardware()
        finally:
            app.root.destroy()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    output = parser.parse_args().output_dir.resolve()
    if output == (ROOT / "docs" / "screenshots").resolve():
        parser.error("Choose a separate output directory for the classic screenshots.")
    expected_version = _expected_version()
    if __version__ != expected_version:
        raise RuntimeError(
            f"Screenshot capture expects {expected_version} from the active release identity, "
            f"source reports {__version__}."
        )
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="happymeasure-classic-") as tmp, chdir(tmp):
        scratch = Path.cwd()
        with (
            patch.object(
                simple_app,
                "load_settings",
                return_value=AppSettings(check_updates_on_startup=False),
            ),
            patch.object(
                backup_preference, "autosave_result", return_value=scratch / "mock.csv"
            ) as save,
        ):
            _capture_happymeasure(output)
        save.assert_called_once()
        files = {
            path.relative_to(scratch).as_posix() for path in scratch.rglob("*") if path.is_file()
        }
        if files != {"logs/log.txt"}:
            raise RuntimeError(f"Unexpected simulator files: {sorted(files)}")

    for filename in (
        "happymeasure-hardware.png",
        "happymeasure-sweep-result.png",
        "happymeasure-front-panel-popup.png",
    ):
        path = output / filename
        _verify_png(path)
        print(f"captured {path} ({path.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
