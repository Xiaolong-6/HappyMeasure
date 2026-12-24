"""Both Windows build entry points use the same React/Tauri build."""

from pathlib import Path
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[2]
BUILD_DIR = ROOT / "tools" / "build"
BAT = BUILD_DIR / "Build_Portable_Windows_App.bat"
PS1 = BAT.with_suffix(".ps1")


def test_builders_use_one_python_selection_and_one_package_manifest():
    batch = BAT.read_text(encoding="utf-8")
    script = PS1.read_text(encoding="utf-8")
    assert batch.count('"%~dp0Build_Portable_Windows_App.ps1"') == 1
    assert "pyinstaller" not in batch.lower()
    assert script.count("function Pick-Python") == 1
    assert '@("3.12", "3.11", "3.13")' in script
    assert "[string[]]$Args" not in script
    assert "[string[]]$CommandArgs" in script
    assert "[string[]]$InvocationArgs" in script
    assert "RELEASE REMINDER" in script and "sha256: digest" in script
    assert "pydantic pytest pytest-cov" not in script
    assert "assemble_portable.py" in script
    assert "build-windows.ps1" in script
    assert "-Classic" not in batch and "$Classic" not in script
    assert not list(BUILD_DIR.glob("Build_Portable_Windows_App_Python314.*"))


@pytest.mark.skipif(sys.platform != "win32", reason="cmd.exe and Windows PowerShell")
@pytest.mark.parametrize("exit_code", [0, 7])
def test_double_click_delegates_in_a_path_with_spaces_and_preserves_exit(tmp_path, exit_code):
    folder = tmp_path / "build scripts!"
    folder.mkdir()
    launch = folder / BAT.name
    launch.write_bytes(BAT.read_bytes())
    # Exercise the actual wrapper without starting a second desktop build.
    (folder / PS1.name).write_text(
        f"Write-Output 'desktop build selected'\nexit {exit_code}\n", encoding="ascii"
    )
    result = subprocess.run(
        ["cmd.exe", "/d", "/c", "call", str(launch)],
        input=b"\r\n",
        cwd=tmp_path,
        capture_output=True,
        timeout=30,
    )
    assert b"desktop build selected" in result.stdout, result.stderr
    assert result.returncode == exit_code
