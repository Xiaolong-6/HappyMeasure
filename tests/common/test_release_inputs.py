"""Cross-check editable templates and actual portable archives, including Classic."""

from __future__ import annotations

import json
import runpy
import tomllib
import zipfile
from dataclasses import asdict
from pathlib import Path

import pytest

from keith_ivt.data.settings import AppSettings

ROOT = Path(__file__).resolve().parents[2]
ASSEMBLY = runpy.run_path(str(ROOT / "tools/release/assemble_portable.py"))


def test_settings_template_matches_every_runtime_default():
    template = json.loads((ROOT / "config/settings.json").read_text(encoding="utf-8"))
    assert template == asdict(AppSettings())


def test_engine_requirements_match_the_runtime_dependency():
    manifest = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    runtime = manifest["project"]["dependencies"]
    engine = (ROOT / "requirements-engine.txt").read_text(encoding="utf-8").splitlines()
    assert engine and engine == [spec for spec in runtime if spec.startswith("pyserial==")]


def test_dev_requirements_match_the_installable_extra():
    manifest = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    requirements = (ROOT / "requirements-dev.txt").read_text(encoding="utf-8").splitlines()
    assert sorted(requirements) == sorted(manifest["project"]["optional-dependencies"]["dev"])


@pytest.mark.parametrize("classic", [True, False])
def test_staged_zip_has_offline_guides_for_its_edition(tmp_path, classic):
    app = tmp_path / "build with spaces" / "HappyMeasure"
    app.mkdir(parents=True)
    (app / "HappyMeasure.exe").touch()
    if not classic:
        (app / "HappyMeasure.Engine.exe").touch()
    archive = ASSEMBLY["assemble"](ROOT, app, classic=classic)
    with zipfile.ZipFile(archive) as built:
        names = set(built.namelist())
        assert {
            "HappyMeasure/HARDWARE_PREFLIGHT.md",
            "HappyMeasure/HARDWARE_DRY_RUN_GUIDE.md",
            "HappyMeasure/HARDWARE_VALIDATION_PROTOCOL.md",
            "HappyMeasure/README_FIRST.txt",
            "HappyMeasure/examples/simple_cli_sweep.py",
            "HappyMeasure/config/settings.json",
            "HappyMeasure/config/presets.json",
        } <= names
        for file in ("ERROR_RECOVERY.md", "Run-8h-Simulator.cmd", "REACT_DESKTOP.md"):
            assert (f"HappyMeasure/{file}" in names) == (not classic)
        assert not any("__pycache__" in name for name in names)


def test_missing_offline_dependency_is_a_packaging_error():
    check = ASSEMBLY["verify_links"]
    check({"A.md": "[instructions](A.md#setup) and [site](https://example.org)"})
    with pytest.raises(ValueError, match="ERROR_RECOVERY.md"):
        check({"A.md": "[recover](ERROR_RECOVERY.md#saving)"})
