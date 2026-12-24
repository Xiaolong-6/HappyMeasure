"""Audit the freshly built HappyMeasure Windows portable artifact before release."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import tomllib
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

MIB = 1024 * 1024

_TEXT_SUFFIXES = {
    ".cfg",
    ".csv",
    ".ini",
    ".json",
    ".log",
    ".md",
    ".py",
    ".txt",
    ".yaml",
    ".yml",
}
_FORBIDDEN_PARTS = {
    ".git",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    ".venv",
    ".venv-build",
    "__pycache__",
    "build",
    "hardware_smoke_results",
    "tests",
    "tkinter",
    "_tk_data",
    "_tcl_data",
    "matplotlib",
    "pil",
}
_GUI_RUNTIME = re.compile(
    r"(?:_tkinter(?:\.[^.]+)*\.pyd|(?:tk|tcl)\d+[\d.]*t?(?:\.dll)?|"
    r"(?:matplotlib|pillow)-[^/]+\.dist-info)"
)
_FORBIDDEN_TOKENS = (
    "liux" + "16",
    "461" + "2952",
)
_HOME_PATH_PATTERNS = (
    re.compile(r"(?i)C:\\Users\\(?!%|<|\{)[A-Za-z0-9._-]+\\"),
    re.compile(r"(?i)C:/Users/(?!%|<|\{)[A-Za-z0-9._-]+/"),
    re.compile(r"(?i)/home/(?!<|\{)[A-Za-z0-9._-]+/"),
    re.compile(r"(?i)/Users/(?!<|\{)[A-Za-z0-9._-]+/"),
)


def project_version(root: Path) -> str:
    with (root / "pyproject.toml").open("rb") as handle:
        return str(tomllib.load(handle)["project"]["version"])


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def directory_stats(path: Path) -> tuple[int, int]:
    files = [item for item in path.rglob("*") if item.is_file()]
    return sum(item.stat().st_size for item in files), len(files)


def _name_failures(name: str, label: str, *, is_file: bool = True) -> list[str]:
    normalized = name.replace("\\", "/")
    parts = [part.lower() for part in PurePosixPath(normalized).parts]
    failures = [
        f"{label}: forbidden path component {part!r} in {name!r}"
        for part in parts
        if part in _FORBIDDEN_PARTS
    ]
    if any(_GUI_RUNTIME.fullmatch(part) for part in parts):
        failures.append(f"{label}: legacy GUI runtime in {name!r}")
    if is_file and "/logs/" in f"/{normalized.lower().strip('/')}/":
        failures.append(f"{label}: packaged runtime log file {name!r}")
    return failures


def _text_failures(text: str, label: str, *, scan_generic_home: bool = True) -> list[str]:
    failures: list[str] = []
    lowered = text.lower()
    for token in _FORBIDDEN_TOKENS:
        if token.lower() in lowered:
            failures.append(f"{label}: contains forbidden private identifier")
    if scan_generic_home:
        for pattern in _HOME_PATH_PATTERNS:
            match = pattern.search(text)
            if match:
                failures.append(f"{label}: contains private home path {match.group(0)!r}")
    return failures


def audit_zip(path: Path, app_name: str) -> list[str]:
    failures: list[str] = []
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        for name in names:
            info = archive.getinfo(name)
            failures.extend(_name_failures(name, path.name, is_file=not info.is_dir()))
            suffix = Path(name).suffix.lower()
            if suffix in _TEXT_SUFFIXES and not info.is_dir() and info.file_size <= 2 * MIB:
                text = archive.read(name).decode("utf-8", errors="replace")
                normalized = name.replace("\\", "/").lower()
                is_internal = "/_internal/" in f"/{normalized.strip('/')}/"
                failures.extend(
                    _text_failures(
                        text,
                        f"{path.name}:{name}",
                        scan_generic_home=not is_internal,
                    )
                )

        entries = {name.replace("\\", "/").lower() for name in names}
        for exe in (f"{app_name}.exe", f"{app_name}.Engine.exe"):
            if f"{app_name}/{exe}".lower() not in entries:
                failures.append(f"{path.name}: missing {exe}")
        if not any("/_internal/" in f"/{name.replace(chr(92), '/').lower()}" for name in names):
            failures.append(f"{path.name}: missing _internal runtime directory")
        if not any(name.lower().endswith("/readme_first.txt") for name in names):
            failures.append(f"{path.name}: missing README_FIRST.txt")
    return failures


def audit_folder(path: Path, app_name: str) -> list[str]:
    failures: list[str] = []
    for exe in (f"{app_name}.exe", f"{app_name}.Engine.exe"):
        if not (path / exe).is_file():
            failures.append(f"{path}: missing {exe}")
    if not (path / "_internal").is_dir():
        failures.append(f"{path}: missing _internal directory")
    if not (path / "README_FIRST.txt").is_file():
        failures.append(f"{path}: missing README_FIRST.txt")

    for item in path.rglob("*"):
        rel = item.relative_to(path).as_posix()
        is_file = item.is_file()
        failures.extend(_name_failures(rel, str(path), is_file=is_file))
        if is_file and item.suffix.lower() in _TEXT_SUFFIXES and item.stat().st_size <= 2 * MIB:
            text = item.read_text(encoding="utf-8", errors="replace")
            is_internal = rel.lower().startswith("_internal/")
            failures.extend(
                _text_failures(
                    text,
                    f"{path}:{rel}",
                    scan_generic_home=not is_internal,
                )
            )
    return failures


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=Path("dist"))
    parser.add_argument("--manifest", type=Path, default=Path("dist/release-artifacts.json"))
    args = parser.parse_args(argv)

    root = Path(__file__).resolve().parents[2]
    dist = (root / args.dist).resolve() if not args.dist.is_absolute() else args.dist
    manifest_path = (
        (root / args.manifest).resolve() if not args.manifest.is_absolute() else args.manifest
    )
    version = project_version(root)
    failures: list[str] = []
    artifacts: list[dict[str, object]] = []

    app_name = "HappyMeasure"
    folder = dist / app_name
    archive = dist / f"{app_name}-{version}-windows-portable.zip"

    if not folder.is_dir():
        failures.append(f"missing portable folder: {folder}")
    elif not archive.is_file():
        failures.append(f"missing portable ZIP: {archive}")
    else:
        failures.extend(audit_folder(folder, app_name))
        failures.extend(audit_zip(archive, app_name))
        extracted_size, file_count = directory_stats(folder)
        zip_size = archive.stat().st_size
        artifacts.append(
            {
                "name": archive.name,
                "sha256": sha256_file(archive),
                "zip_bytes": zip_size,
                "zip_mib": round(zip_size / MIB, 2),
                "extracted_bytes": extracted_size,
                "extracted_mib": round(extracted_size / MIB, 2),
                "file_count": file_count,
            }
        )

    manifest = {
        "version": version,
        "commit": os.environ.get("GITHUB_SHA", ""),
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "artifacts": artifacts,
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(json.dumps(manifest, indent=2))
    if failures:
        print("PORTABLE ARTIFACT AUDIT FAIL")
        for failure in failures:
            print(f"- {failure}")
        return 1
    print("PORTABLE ARTIFACT AUDIT PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
