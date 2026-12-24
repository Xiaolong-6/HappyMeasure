from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

ROOT = Path(__file__).resolve().parents[2]
AUDIT_PATH = ROOT / "tools" / "release" / "audit_portable_artifacts.py"


def _load_audit_module() -> ModuleType:
    spec = importlib.util.spec_from_file_location("release_artifact_audit", AUDIT_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_name_audit_allows_empty_logs_directory_but_rejects_log_files() -> None:
    audit = _load_audit_module()
    assert audit._name_failures("logs", "portable", is_file=False) == []
    failures = audit._name_failures("logs/session.log", "portable", is_file=True)
    assert any("runtime log file" in failure for failure in failures)


def test_internal_dependency_text_keeps_exact_privacy_checks_without_generic_home_noise() -> None:
    audit = _load_audit_module()
    upstream_example = "See /" + "Users/" + "example/project for an upstream documentation example."
    assert audit._text_failures(upstream_example, "dependency", scan_generic_home=False) == []

    private_identifier = "instrument serial: " + "461" + "2952"
    failures = audit._text_failures(private_identifier, "dependency", scan_generic_home=False)
    assert any("private identifier" in failure for failure in failures)


def test_audit_targets_happymeasure_only() -> None:
    text = AUDIT_PATH.read_text(encoding="utf-8")
    assert 'app_name = "HappyMeasure"' in text
    assert "MapReconstruction" not in text


def test_react_folder_and_zip_both_reject_gui_runtime_files(tmp_path):
    import zipfile

    audit = _load_audit_module()
    root = tmp_path / "HappyMeasure"
    runtime = root / "_internal"
    runtime.mkdir(parents=True)
    for name in ("HappyMeasure.exe", "HappyMeasure.Engine.exe", "README_FIRST.txt"):
        (root / name).touch()
    (runtime / "base_library.zip").touch()
    assert not audit.audit_folder(root, "HappyMeasure")
    files = (
        "tk86t.dll",
        "tcl90.dll",
        "_tkinter.pyd",
        "_tk_data/tk.tcl",
        "PIL/Image.py",
        "matplotlib/pyplot.py",
    )
    for name in files:
        bad = runtime / name
        bad.parent.mkdir(parents=True, exist_ok=True)
        bad.touch()
    package = tmp_path / "app.zip"
    with zipfile.ZipFile(package, "w") as archive:
        for path in root.rglob("*"):
            archive.write(path, path.relative_to(tmp_path))
    for errors in (
        audit.audit_folder(root, "HappyMeasure"),
        audit.audit_zip(package, "HappyMeasure"),
    ):
        for name in files:
            assert any(name in failure for failure in errors), name
