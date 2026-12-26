from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from keith_ivt.drivers.base import SUPPORTED_2400_MODELS

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_release_checklist_has_current_release_gates() -> None:
    text = _read(DOCS / "RELEASE_CHECKLIST.md")
    for heading in (
        "## 1. Identity and tree hygiene",
        "## 2. Automated source validation",
        "## 3. Desktop simulator/UX and screenshots",
        "## 4. Hardware evidence",
        "## 5. Windows portable package CI",
        "## 6. Release publication",
        "## 7. Post-release",
    ):
        assert heading in text
    assert "check_version_sequence.py" in text
    assert "audit_portable_artifacts.py" in text
    assert "release-artifacts.json" in text


def test_docs_index_lists_current_owner_documents() -> None:
    text = _read(DOCS / "README.md")
    required_docs = [
        "ARCHITECTURE_CURRENT.md",
        "STATE_MACHINE.md",
        "ERROR_RECOVERY.md",
        "TROUBLESHOOTING.md",
        "TRACE_SCHEMA.md",
        "SETTINGS_COMPATIBILITY.md",
        "HARDWARE_VALIDATION_PROTOCOL.md",
        "RELEASE_CHECKLIST.md",
        "VALIDATION_STATUS.md",
        "VERSIONING.md",
        "RELEASE_NOTES_NEXT.md",
    ]
    for doc_name in required_docs:
        assert doc_name in text
        assert (DOCS / doc_name).exists(), f"docs index references missing file: {doc_name}"

    for guide in DOCS.glob("*.md"):
        if guide.name != "README.md":
            assert f"]({guide.name})" in text, f"docs index omits {guide.name}"


def test_local_documentation_links_and_heading_targets() -> None:
    pages = [*ROOT.glob("*.md"), *DOCS.glob("*.md"), ROOT / "tests" / "README.md"]
    for page in pages:
        for target in re.findall(r"\]\(([^)]+)\)", _read(page)):
            link = urlsplit(target)
            if link.scheme or link.netloc:
                continue
            path = page.parent / unquote(link.path) if link.path else page
            assert path.exists(), f"{page.name} links to missing {target}"
            if link.fragment and path.suffix == ".md":
                headings = re.findall(r"^#{1,6} +(.+)$", _read(path), re.MULTILINE)
                anchors = {re.sub(r"[^\w -]", "", h.lower()).replace(" ", "-") for h in headings}
                assert unquote(link.fragment) in anchors, f"{page.name} links to missing {target}"


def test_obsolete_diaries_migrations_and_versioned_release_notes_are_removed() -> None:
    for doc_name in (
        "AGENT_HANDOFF.md",
        "TESTED_CURRENT.md",
        "MIGRATION_PLAN.md",
        "HARDWARE_DRIVER_MIGRATION.md",
        "SETTINGS_MIGRATION.md",
        "RESTART_MECHANISM.md",
        "DOCS_AUDIT.md",
        "RELEASE_NOTES_v0.7a1.md",
        "RELEASE_NOTES_v1.0b1.md",
        "RELEASE_NOTES_v1.1b1.md",
        "RELEASE_NOTES_v1.1b3.md",
        "RELEASE_NOTES_v1.1b4.md",
        "RELEASE_NOTES_v1.1b5.md",
        "RELEASE_NOTES_v1.1b6.md",
    ):
        assert not (DOCS / doc_name).exists(), doc_name


def test_current_docs_avoid_hardcoded_internal_build_identity() -> None:
    for doc_name in (
        "README.md",
        "ARCHITECTURE_CURRENT.md",
        "SETTINGS_COMPATIBILITY.md",
        "HARDWARE_VALIDATION_PROTOCOL.md",
        "RELEASE_CHECKLIST.md",
        "VALIDATION_STATUS.md",
    ):
        text = _read(DOCS / doc_name) if doc_name != "README.md" else _read(ROOT / "README.md")
        assert "current source candidate: **`1.1b" not in text.lower()


def test_hardware_preflight_docs_match_com_only_gui_detection() -> None:
    text = _read(DOCS / "HARDWARE_PREFLIGHT.md")
    assert "Detect COM" in text
    assert "send **no SCPI command**" in text
    assert "never scans alternate baud rates" in text
    assert ":OUTP?" in text
    assert "does not source voltage/current" in text


def test_versioning_policy_covers_development_increments_and_release_freeze() -> None:
    text = _read(DOCS / "VERSIONING.md")
    assert "Every normal development commit increments" in text
    assert "beta serial by exactly one" in text
    assert "release freeze" in text.lower()
    assert "1.2b" in text


def test_stop_safety_copy_is_cooperative_not_emergency() -> None:
    desktop = ROOT / "desktop" / "src"
    paths = (
        DOCS / "HARDWARE_DRY_RUN_GUIDE.md",
        DOCS / "REACT_DESKTOP.md",
        ROOT / "packaging" / "README_FIRST_PORTABLE.txt",
        desktop / "RunBar.tsx",
        desktop / "panel.tsx",
        desktop / "help" / "actions.ts",
        desktop / "EmergencyRecovery.tsx",
    )
    for path in paths:
        assert not re.search(r"\bemergency\s+stop\b", _read(path), re.IGNORECASE), path
    assert "cooperative" in _read(DOCS / "HARDWARE_DRY_RUN_GUIDE.md").lower()


def test_operator_docs_describe_continuous_acquisition_and_migration() -> None:
    desktop = _read(DOCS / "REACT_DESKTOP.md")
    migration = _read(DOCS / "SETTINGS_COMPATIBILITY.md")
    assert "Run until stopped" in desktop
    assert "SETTINGS_COMPATIBILITY.md" in desktop
    assert "Import classic settings or presets" in migration
    assert "config/settings.json" in migration
    assert "config/presets.json" in migration
    assert "Import CSV" in migration
    assert "archive/classic-1.2b28" in migration


def test_published_instructions_avoid_retired_launchers() -> None:
    pages = [ROOT / "README.md", ROOT / "tests" / "README.md", *DOCS.glob("*.md")]
    for page in pages:
        if page.name == "CHANGELOG.md":
            continue
        text = _read(page)
        for obsolete in (
            "Build_Portable_Windows_App_Python314",
            "Build_Portable_Windows_App.ps1 -Classic",
            "run_ui_user_flow.py",
            "capture_release_screenshots.py",
            "HAPPYMEASURE_RUN_TK_SMOKE",
        ):
            assert obsolete not in text, page


def test_settings_doc_covers_new_persistent_preferences() -> None:
    text = _read(DOCS / "SETTINGS_COMPATIBILITY.md")
    assert "auto_save_backup" in text
    assert "record_log" in text
    assert "Last N points" in text
    assert "while a measurement is running" in text


def test_readme_references_all_release_screenshots() -> None:
    readme = _read(ROOT / "README.md")
    screenshot_dir = DOCS / "screenshots"
    names = (
        "happymeasure-hardware.png",
        "happymeasure-sweep-result.png",
        "happymeasure-front-panel-popup.png",
    )
    assert "## Screenshots" in readme
    for name in names:
        assert f"docs/screenshots/{name}" in readme
        assert (screenshot_dir / name).is_file(), name
    assert not list(screenshot_dir.glob("map-reconstruction-*.png"))


def test_first_connection_guide_matches_recognized_models() -> None:
    guide = _read(DOCS / "HARDWARE_DRY_RUN_GUIDE.md")
    assert set(re.findall(r"\b24\d{2}(?:-LV)?\b", guide)) == SUPPORTED_2400_MODELS
