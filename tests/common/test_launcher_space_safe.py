"""Source launchers must never repair dependencies or start a measurement process."""

import os
from pathlib import Path
import shutil
import subprocess
from unittest.mock import Mock

import pytest

from happymeasure import __main__ as launcher
from keith_ivt import __main__ as legacy

ROOT = Path(__file__).resolve().parents[2]


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def _bundle(folder):
    (folder / "_internal").mkdir(parents=True)
    (folder / "HappyMeasure.exe").touch()
    (folder / "HappyMeasure.Engine.exe").touch()


@pytest.fixture
def desktop_paths(tmp_path, monkeypatch):
    root = tmp_path / "repo & [spaces]!"
    root.mkdir()
    (root / "pyproject.toml").touch()
    monkeypatch.setattr(launcher, "__file__", str(root / "src" / "happymeasure" / "__main__.py"))
    local = tmp_path / "local app [data]"
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    installed = local / "Programs" / "HappyMeasure"
    portable = root / "dist" / "HappyMeasure"
    _bundle(installed)
    (installed / "installed.flag").write_bytes(b"HappyMeasure\r\n1.2b1\r\n")
    _bundle(portable)
    return root, installed, portable


def test_python_entry_launches_one_complete_desktop(desktop_paths, monkeypatch, capsys):
    root, installed, portable = desktop_paths
    popen = Mock()
    monkeypatch.setattr(launcher.subprocess, "Popen", popen)
    monkeypatch.setattr(launcher.sys, "platform", "win32")
    assert legacy.run is launcher.run
    assert legacy.run() == 0
    popen.assert_called_once_with([str(installed / "HappyMeasure.exe")], cwd=installed)
    popen.reset_mock()
    (installed / "installed.flag").write_bytes(b"Other\nHappyMeasure")
    assert launcher.run() == 0
    popen.assert_called_once_with([str(portable / "HappyMeasure.exe")], cwd=portable)
    popen.reset_mock()
    (portable / "HappyMeasure.Engine.exe").unlink()
    _bundle(root / "untrusted" / "dist" / "HappyMeasure")
    monkeypatch.chdir(root / "untrusted")
    assert launcher.run() != 0
    assert "Install HappyMeasure" in capsys.readouterr().err
    popen.assert_not_called()


def test_setup_in_progress_blocks_launch_even_with_local_build(desktop_paths):
    _, installed, _ = desktop_paths
    installed.with_suffix(".installing").touch()
    with pytest.raises(OSError, match="Setup is in progress"):
        launcher._desktop()


def test_source_launchers_open_only_complete_bundles(desktop_paths, tmp_path):
    root, installed, portable = desktop_paths
    for script in ("Run_HappyMeasure.ps1", "Run_HappyMeasure.bat"):
        shutil.copyfile(ROOT / script, root / script)
    # Use a harmless system command as the stub GUI, never start a real engine.
    # On Windows this also exercises cmd.exe and Windows PowerShell end to end.
    if os.name == "nt":
        executable = Path(os.environ["SystemRoot"]) / "System32" / "where.exe"
        command = ["cmd.exe", "/d", "/c", "Run_HappyMeasure.bat"]
    else:
        shell = shutil.which("pwsh")
        if not shell:
            pytest.skip("PowerShell required for the Windows desktop launch check")
        executable = Path("/bin/pwd")
        command = [
            shell,
            "-NoProfile",
            "-NonInteractive",
            "-File",
            str(root / "Run_HappyMeasure.ps1"),
        ]
    for folder in (installed, portable):
        shutil.copy(executable, folder / "HappyMeasure.exe")

    def launch(expected):
        result = subprocess.run(
            command,
            cwd=root if os.name == "nt" else tmp_path,
            input=b"\r\n",
            capture_output=True,
            timeout=30,
        )
        opened = [
            Path(os.fsdecode(line.removeprefix(b"Opened HappyMeasure from ")))
            for line in result.stdout.splitlines()
            if line.startswith(b"Opened HappyMeasure from ")
        ]
        if expected is None:
            assert result.returncode != 0 and not opened
        else:
            assert result.returncode == 0, result.stderr
            assert opened == [expected]
            if os.name != "nt":
                assert os.fsencode(expected) in result.stdout.splitlines()

    launch(installed)
    (installed / "installed.flag").unlink()
    launch(portable)
    (portable / "_internal").rmdir()
    launch(None)


def test_tool_launchers_set_pythonpath_and_quote_paths():
    for rel in (
        "tools/hardware/Real_Hardware_Preflight.bat",
        "tools/validation/Run_Full_Validation.bat",
        "tools/validation/Run_Core_Validation.bat",
        "tools/diagnostics/Run_Diagnostics.bat",
    ):
        text = read(rel)
        assert 'set "PROJECT_DIR=' in text
        assert 'set "PYTHONPATH=%PROJECT_DIR%\\src;%PYTHONPATH%"' in text
        assert '"%PY%"' in text

    for rel in (
        "tools/validation/Run_Full_Validation.ps1",
        "tools/validation/Run_Core_Validation.ps1",
        "tools/diagnostics/Run_Diagnostics.ps1",
    ):
        text = read(rel)
        assert "Resolve-Path -LiteralPath" in text
        assert "Set-Location -LiteralPath $Root" in text
        assert "& $Py" in text
