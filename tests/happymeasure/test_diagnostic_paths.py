from pathlib import Path

from happymeasure.engine import storage
from keith_ivt.app_config import AppConfig, AppPaths, load_app_config, save_app_config
from keith_ivt.data.backup import default_backup_dir
from keith_ivt.diagnostics.report import collect_diagnostics, write_diagnostics_report


def test_diagnostics_check_desktop_data_and_logs_without_creating_them(tmp_path, monkeypatch):
    override = tmp_path / "desktop user"
    monkeypatch.setenv("HAPPYMEASURE_DATA_DIR", str(override))
    monkeypatch.setattr("serial.tools.list_ports.comports", lambda: [])
    paths = AppPaths.from_root(tmp_path)
    assert storage.backup_dir() == override / "backups"
    assert default_backup_dir(tmp_path) == paths.autosaves
    checks = collect_diagnostics(tmp_path)
    report = {check.name: check for check in checks}
    assert report["desktop_engine"].ok
    assert not {
        "tkinter",
        "matplotlib",
        "writable_classic_backups",
        "writable_settings",
        "writable_presets",
    }.intersection(report)
    for key, path in (("desktop_backups", storage.backup_dir()), ("logs", tmp_path / "logs")):
        check = report[f"writable_{key}"]
        assert check.ok and str(path) in check.detail
    assert not list(tmp_path.iterdir())
    output = write_diagnostics_report(tmp_path, checks=checks)
    assert output.is_file()
    assert list(tmp_path.iterdir()) == [paths.logs]
    assert list(paths.logs.iterdir()) == [output]


def test_real_path_obstructions_are_reported_and_probe_preserves_existing_files(
    tmp_path, monkeypatch
):
    monkeypatch.delenv("HAPPYMEASURE_DATA_DIR", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setattr("serial.tools.list_ports.comports", lambda: [])
    assert storage.backup_dir() == tmp_path / "HappyMeasure" / "backups"
    (tmp_path / "HappyMeasure").mkdir()
    storage.backup_dir().touch()
    existing = tmp_path / "logs" / ".write_test"
    existing.parent.mkdir()
    existing.write_bytes(b"private")
    checks = {check.name: check for check in collect_diagnostics(tmp_path)}
    assert not checks["writable_desktop_backups"].ok
    assert checks["writable_logs"].ok
    assert existing.read_bytes() == b"private"


def test_legacy_config_api_remains_separate_from_live_settings(tmp_path: Path):
    paths = AppPaths.from_root(tmp_path)
    paths.ensure()
    file = save_app_config(AppConfig(), paths.settings / "HappyMeasure.config.json")
    assert load_app_config(file) == AppConfig()
    assert not (tmp_path / "config" / "settings.json").exists()
