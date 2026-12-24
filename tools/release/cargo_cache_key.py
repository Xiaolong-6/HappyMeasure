"""Cache Windows dependencies across application-only beta increments."""

import hashlib
import json
import subprocess
import tomllib
from pathlib import Path


def dependency_key(directory: Path, compiler: str) -> str:
    manifest = tomllib.loads((directory / "Cargo.toml").read_text(encoding="utf-8"))
    lock = tomllib.loads((directory / "Cargo.lock").read_text(encoding="utf-8"))
    # Keep every dependency version, feature and profile in the key. Only
    # the local application is removed before the cache is saved.
    name = manifest["package"]["name"]
    del manifest["package"]["version"]
    for package in lock["package"]:
        if package["name"] == name and "source" not in package:
            del package["version"]
    encoded = json.dumps([compiler, manifest, lock], sort_keys=True).encode()
    return hashlib.sha256(encoded).hexdigest()


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    print(
        dependency_key(
            root / "desktop/src-tauri", subprocess.check_output(["rustc", "-vV"], text=True)
        )
    )
