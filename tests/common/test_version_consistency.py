from __future__ import annotations

import json
import re
import tomllib
from pathlib import Path

from keith_ivt import version

ROOT = Path(__file__).resolve().parents[2]
FREEZE_MARKER = ROOT / "tools" / "release" / "RELEASE_FREEZE_MARKER"


def test_runtime_version_is_pep440_beta_and_matches_pyproject() -> None:
    data = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    assert data["project"]["version"] == version.VERSION

    if FREEZE_MARKER.exists():
        frozen = FREEZE_MARKER.read_text(encoding="utf-8").strip()
        assert frozen == version.VERSION
        assert re.fullmatch(r"\d+\.\d+b(?:\d+)?", version.VERSION)
    else:
        assert re.fullmatch(r"\d+\.\d+b\d+", version.VERSION)


def test_validation_script_reads_runtime_version_not_stale_literal() -> None:
    text = (ROOT / "tests" / "run_full_validation.py").read_text(encoding="utf-8")
    assert "version.VERSION" in text


def test_docs_describe_development_and_release_freeze_policy() -> None:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    versioning = (ROOT / "docs" / "VERSIONING.md").read_text(encoding="utf-8")
    assert "current development identity" in readme.lower()
    assert "Every normal development commit increments" in versioning
    assert "release freeze" in versioning.lower()
    assert "human release owner" in versioning.lower()

    naming = (ROOT / "CONTRIBUTING.md").read_text(encoding="utf-8")
    redirect = (ROOT / "docs" / "NAMING.md").read_text(encoding="utf-8")
    assert "../CONTRIBUTING.md#naming-and-compatibility" in redirect
    assert "Public Python package/CLI namespace: `happymeasure`" in naming
    assert "Legacy implementation namespace: `keith_ivt`" in naming
    assert version.PACKAGE_NAME == "happymeasure"
    assert version.LEGACY_PACKAGE_NAME == "keith_ivt"


def test_desktop_manifest_and_lock_versions_match_runtime() -> None:
    desktop = ROOT / "desktop"
    rust = desktop / "src-tauri"
    package = json.loads((desktop / "package.json").read_text(encoding="utf-8"))
    npm_lock = json.loads((desktop / "package-lock.json").read_text(encoding="utf-8"))
    manifest = tomllib.loads((rust / "Cargo.toml").read_text(encoding="utf-8"))["package"]
    cargo_lock = tomllib.loads((rust / "Cargo.lock").read_text(encoding="utf-8"))
    [app] = [item for item in cargo_lock["package"] if item["name"] == manifest["name"]]
    assert manifest["name"] == package["name"] == "happymeasure-desktop"
    assert package["version"] == npm_lock["version"] == npm_lock["packages"][""]["version"]
    assert package["version"] == manifest["version"] == app["version"]
    numbered = re.fullmatch(r"(\d+\.\d+)b(\d+)", version.VERSION)
    if numbered:
        assert package["version"] == f"{numbered[1]}.0-beta.{numbered[2]}"
