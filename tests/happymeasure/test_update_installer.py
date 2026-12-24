from __future__ import annotations

import sys
from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from keith_ivt.services.update_installer import (
    PRESERVED_NAMES,
    build_powershell_updater_script,
    write_powershell_updater_script,
)

ASSET_URL = "https://github.com/Xiaolong-6/HappyMeasure/releases/download/v1.1b3/HappyMeasure.zip"
SHA256 = "a" * 64


def test_updater_script_preserves_user_data_and_downloads_asset(tmp_path: Path) -> None:
    script = build_powershell_updater_script(
        asset_url=ASSET_URL,
        target_dir=tmp_path,
        latest_version="v1.1b1",
        expected_sha256=SHA256,
    )
    assert "Invoke-WebRequest" in script
    assert "Expand-Archive" in script
    assert "Get-FileHash" in script
    assert "HappyMeasure.exe" in script
    for name in PRESERVED_NAMES:
        assert f"'{name}'" in script
    assert "$ProgramNames -contains $_.Name" in script
    assert script.count("$ReplaceNames -notcontains $_.Name") == 2  # backup and rollback
    assert "$Incoming | ForEach-Object" in script
    assert "Move-Item" in script
    assert "Copy-Item" in script
    assert "Start-Process" in script


def test_write_updater_script_creates_external_script(tmp_path: Path) -> None:
    plan = write_powershell_updater_script(
        asset_url=ASSET_URL,
        target_dir=tmp_path,
        latest_version="v1.1b1",
        expected_sha256=SHA256,
    )
    assert plan.script_path.exists()
    assert plan.target_dir == tmp_path.resolve()
    content = plan.script_path.read_text(encoding="utf-8")
    assert ASSET_URL in content
    assert str(tmp_path.resolve()) in content


def test_portable_upgrade_and_rollback_preserve_unmanaged_files(tmp_path: Path):
    """Use only a synthetic ZIP, a temporary install and a stub launcher."""
    import hashlib
    import shutil
    import subprocess
    import zipfile
    import pytest

    shell = shutil.which("pwsh")
    if not shell:
        pytest.skip("PowerShell Core is needed to exercise the generated updater")
    archive = tmp_path / "fixture.zip"
    with zipfile.ZipFile(archive, "w") as data:
        for name in ["HappyMeasure.exe", "_internal/runtime.txt", "notes.txt", "config/input.txt"]:
            data.writestr("HappyMeasure/" + name, "new")
    for fail in (True, False):
        target = tmp_path / ("rollback" if fail else "success")
        (target / "_internal").mkdir(parents=True)
        (target / "config").mkdir()
        for name in ["HappyMeasure.exe", "_internal/runtime.txt", "notes.txt", "config/input.txt"]:
            (target / name).write_text("old", encoding="utf-8")
        script = build_powershell_updater_script(
            asset_url=ASSET_URL,
            target_dir=target,
            latest_version="next",
            expected_sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
        )
        if fail:
            script = script.replace(
                "    $NewExe = Join-Path", '    throw "test rollback"\n    $NewExe = Join-Path', 1
            )
        preamble = """
$env:TEMP = $PSScriptRoot
function Invoke-WebRequest {
    param($Uri, $OutFile, [switch]$UseBasicParsing)
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "fixture.zip") -Destination $OutFile
}
function Start-Process { param($FilePath, $WorkingDirectory) Write-Output "mock restart" }
function Start-Sleep { param($Seconds) }
"""
        path = tmp_path / "fixture.ps1"
        path.write_text(preamble + script, encoding="utf-8-sig")
        proc = subprocess.run(
            [shell, "-NoProfile", "-NonInteractive", "-File", str(path)],
            cwd=tmp_path,
            capture_output=True,
            timeout=60,
        )
        if fail:
            assert proc.returncode != 0 and b"test rollback" in proc.stderr, proc.stderr
        else:
            assert proc.returncode == 0 and b"mock restart" in proc.stdout, proc.stderr
        for name in ["HappyMeasure.exe", "_internal/runtime.txt"]:
            assert (target / name).read_text() == ("old" if fail else "new")
        for name in ["notes.txt", "config/input.txt"]:
            assert (target / name).read_text() == "old"
