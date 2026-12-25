"""Check archived settings compatibility and the actual desktop package contents."""

from __future__ import annotations

import json
import runpy
import tomllib
import zipfile
from dataclasses import asdict
from pathlib import Path

import pytest

from happymeasure.engine.tools import migrate
from keith_ivt.data.settings import AppSettings

ROOT = Path(__file__).resolve().parents[2]
ASSEMBLY = runpy.run_path(str(ROOT / "tools/release/assemble_portable.py"))


def test_archived_settings_remain_importable():
    template = json.loads(
        (ROOT / "tests/fixtures/classic-settings.json").read_text(encoding="utf-8")
    )
    assert template.keys() <= asdict(AppSettings()).keys()
    imported = migrate(json.dumps(template))
    assert imported["prefs"]["autoBackup"] is template["auto_save_backup"]
    assert imported["presets"][0]["config"]["device_name"] == template["default_device_name"]


def test_engine_requirements_match_the_runtime_dependency():
    manifest = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    runtime = manifest["project"]["dependencies"]
    engine = (ROOT / "requirements-engine.txt").read_text(encoding="utf-8").splitlines()
    assert engine and engine == runtime


def test_dev_requirements_match_the_installable_extra():
    manifest = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    requirements = (ROOT / "requirements-dev.txt").read_text(encoding="utf-8").splitlines()
    assert sorted(requirements) == sorted(manifest["project"]["optional-dependencies"]["dev"])


def test_staged_zip_has_offline_guides_and_no_legacy_settings(tmp_path):
    app = tmp_path / "build with spaces" / "HappyMeasure"
    app.mkdir(parents=True)
    (app / "HappyMeasure.exe").touch()
    with pytest.raises(FileNotFoundError, match="HappyMeasure.Engine.exe"):
        ASSEMBLY["assemble"](ROOT, app)
    (app / "HappyMeasure.Engine.exe").touch()
    archive = ASSEMBLY["assemble"](ROOT, app)
    with zipfile.ZipFile(archive) as built:
        names = set(built.namelist())
        assert {
            "HappyMeasure/HARDWARE_PREFLIGHT.md",
            "HappyMeasure/HARDWARE_DRY_RUN_GUIDE.md",
            "HappyMeasure/HARDWARE_VALIDATION_PROTOCOL.md",
            "HappyMeasure/README_FIRST.txt",
            "HappyMeasure/examples/simple_cli_sweep.py",
            "HappyMeasure/SETTINGS_COMPATIBILITY.md",
            "HappyMeasure/ERROR_RECOVERY.md",
            "HappyMeasure/Run-8h-Simulator.cmd",
            "HappyMeasure/REACT_DESKTOP.md",
            "HappyMeasure/INTERVAL_STATISTICS.md",
        } <= names
        assert not any(name.startswith("HappyMeasure/config/") for name in names)
        assert not any("__pycache__" in name for name in names)


def test_missing_offline_dependency_is_a_packaging_error():
    check = ASSEMBLY["verify_links"]
    check({"A.md": "[instructions](A.md#setup) and [site](https://example.org)"})
    with pytest.raises(ValueError, match="ERROR_RECOVERY.md"):
        check({"A.md": "[recover](ERROR_RECOVERY.md#saving)"})
