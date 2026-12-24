from pathlib import Path

from tools.release.cargo_cache_key import dependency_key


def test_cargo_cache_tracks_dependencies_and_toolchain_but_not_app_version(tmp_path: Path):
    root = Path(__file__).resolve().parents[2] / "desktop" / "src-tauri"
    manifest, lock = tmp_path / "Cargo.toml", tmp_path / "Cargo.lock"
    for file in [manifest, lock]:
        file.write_bytes((root / file.name).read_bytes())
    original = dependency_key(tmp_path, "stable")
    assert original != dependency_key(tmp_path, "other compiler")

    for file, section in [(manifest, "[package]"), (lock, "[[package]]")]:
        text = file.read_text(encoding="utf-8")
        index = text.index('version = "', text.index(section + '\nname = "happymeasure-desktop"'))
        end = text.index("\n", index)
        file.write_text(text[:index] + 'version = "9.9.9"' + text[end:], encoding="utf-8")
    assert original == dependency_key(tmp_path, "stable")

    with manifest.open("a", encoding="utf-8") as handle:
        handle.write("\n[profile.dev]\ndebug = false\n")
    assert original != dependency_key(tmp_path, "stable")
    manifest.write_bytes((root / manifest.name).read_bytes())
    with lock.open("a", encoding="utf-8") as handle:
        handle.write('\n[[package]]\nname = "new-dependency"\nversion = "1.0.0"\n')
    assert original != dependency_key(tmp_path, "stable")
