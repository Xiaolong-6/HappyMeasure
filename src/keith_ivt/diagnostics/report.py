from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import importlib.util
import os
import platform
import sys
from tempfile import TemporaryFile
from datetime import datetime

from keith_ivt.paths import AppPaths, desktop_backup_dir
from keith_ivt.data.presets import PRESETS_PATH
from keith_ivt.data.settings import DEFAULT_SETTINGS_PATH
from keith_ivt.version import APP_NAME, LEGACY_PACKAGE_NAME, PACKAGE_NAME, VERSION


@dataclass(frozen=True)
class Check:
    name: str
    ok: bool
    detail: str

    def line(self) -> str:
        return f"{'PASS' if self.ok else 'WARN'} {self.name}: {self.detail}"


def _module_available(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _writable(label: str, folder: Path, target: Path | None = None) -> Check:
    """Probe the closest existing parent without creating user folders or replacing files."""
    name = f"writable_{label}"
    detail = str(target or folder)
    try:
        if target is not None and target.exists():
            if not target.is_file() or not os.access(target, os.W_OK):
                return Check(name, False, f"{detail} is not a writable file")
        parent = folder
        while not parent.exists() and parent.parent != parent:
            parent = parent.parent
        with TemporaryFile(dir=parent) as probe:
            probe.write(b"ok")
            probe.flush()
        if parent != folder:
            detail += f" (missing, tested parent {parent})"
        return Check(name, True, detail)
    except OSError as exc:
        return Check(name, False, f"{detail}: {exc}")


def collect_diagnostics(root: str | os.PathLike[str] | None = None) -> list[Check]:
    paths = AppPaths.from_root(root)
    checks: list[Check] = [
        Check("app", True, f"{APP_NAME} {VERSION}"),
        Check("python", sys.version_info >= (3, 11), sys.version.replace("\n", " ")),
        Check("platform", True, platform.platform()),
        Check("working_directory", paths.root.exists(), str(paths.root)),
        Check(
            "public_package",
            (paths.root / "src" / PACKAGE_NAME).exists(),
            str(paths.root / "src" / PACKAGE_NAME),
        ),
        Check(
            "legacy_package",
            (paths.root / "src" / LEGACY_PACKAGE_NAME).exists(),
            str(paths.root / "src" / LEGACY_PACKAGE_NAME),
        ),
        Check(
            "pyproject",
            (paths.root / "pyproject.toml").exists(),
            str(paths.root / "pyproject.toml"),
        ),
        Check("matplotlib", _module_available("matplotlib"), "required for plotting"),
        Check("serial", _module_available("serial"), "pyserial; required for real hardware"),
        Check("tkinter", _module_available("tkinter"), "required for UI"),
    ]
    for name, folder in (
        ("logs", paths.logs),
        ("classic_backups", paths.autosaves),
        ("desktop_backups", desktop_backup_dir()),
    ):
        checks.append(_writable(name, folder))
    for label, relative in (("settings", DEFAULT_SETTINGS_PATH), ("presets", PRESETS_PATH)):
        target = paths.root / relative
        checks.append(_writable(label, target.parent, target))
    try:
        import serial.tools.list_ports

        ports = [port.device for port in serial.tools.list_ports.comports()]
        checks.append(
            Check("serial_ports", True, ", ".join(ports) if ports else "no ports detected")
        )
    except Exception as exc:
        checks.append(Check("serial_ports", False, str(exc)))
    return checks


def write_diagnostics_report(
    root: str | os.PathLike[str] | None = None,
    path: str | os.PathLike[str] | None = None,
    *,
    checks: list[Check] | None = None,
) -> Path:
    paths = AppPaths.from_root(root)
    out = Path(path) if path is not None else paths.logs / "diagnostics_report.txt"
    out.parent.mkdir(parents=True, exist_ok=True)
    checks = collect_diagnostics(paths.root) if checks is None else checks
    lines = [
        "HappyMeasure diagnostics report",
        f"created_at: {datetime.now().isoformat(timespec='seconds')}",
        "",
        *[check.line() for check in checks],
        "",
        "Overall: "
        + (
            "PASS"
            if all(c.ok for c in checks if c.name not in {"serial", "serial_ports"})
            else "WARN"
        ),
    ]
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out
