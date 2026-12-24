from pathlib import Path

from happymeasure.engine import storage
from keith_ivt.app_config import AppConfig, AppPaths, load_app_config, save_app_config
from keith_ivt.data.backup import default_backup_dir
from keith_ivt.diagnostics.report import collect_diagnostics, write_diagnostics_report


def test_diagnostics_follow_the_two_real_backup_roots_without_creating_them(tmp_path, monkeypatch):
    override = tmp_path / "desktop user"
    monkeypatch.setenv("HAPPYMEASURE_DATA_DIR", str(override))
    monkeypatch.setattr("serial.tools.list_ports.comports", lambda: [])
    paths = AppPaths.from_root(tmp_path)
    assert storage.backup_dir() == override / "backups"
    assert default_backup_dir(tmp_path) == paths.autosaves
    checks = collect_diagnostics(tmp_path)
    report = {check.name: check for check in checks}
    for key, path in (
        ("classic_backups", paths.autosaves),
        ("desktop_backups", storage.backup_dir()),
        ("settings", tmp_path / "config" / "settings.json"),
        ("presets", tmp_path / "config" / "presets.json"),
        ("logs", tmp_path / "logs"),
    ):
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
    (tmp_path / "backups").touch()
    (tmp_path / "config" / "presets.json").mkdir(parents=True)
    existing = tmp_path / "config" / ".write_test"
    existing.write_bytes(b"private")
    checks = {check.name: check for check in collect_diagnostics(tmp_path)}
    assert not checks["writable_classic_backups"].ok
    assert not checks["writable_presets"].ok
    assert checks["writable_settings"].ok
    assert existing.read_bytes() == b"private"


def test_legacy_config_api_remains_separate_from_live_settings(tmp_path: Path):
    paths = AppPaths.from_root(tmp_path)
    paths.ensure()
    file = save_app_config(AppConfig(), paths.settings / "HappyMeasure.config.json")
    assert load_app_config(file) == AppConfig()
    assert not (tmp_path / "config" / "settings.json").exists()
