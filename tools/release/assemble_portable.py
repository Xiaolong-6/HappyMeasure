"""Stage the same operator files and check offline links for every Windows builder."""

from __future__ import annotations

import argparse
import re
import shutil
import tomllib
import zipfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
HARDWARE = ("HARDWARE_DRY_RUN_GUIDE", "HARDWARE_PREFLIGHT", "HARDWARE_VALIDATION_PROTOCOL")
DESKTOP = (
    "REACT_DESKTOP",
    "ERROR_RECOVERY",
    "ENGINE_ENDURANCE",
    "WINDOWS_INSTALLER",
    "WINDOWS_PORTABLE_BUILD",
    "RELEASE_CHECKLIST",
    "VALIDATION_STATUS",
    "VERSIONING",
    "MANUAL_SMOKE_TESTS",
)


def verify_links(pages: dict[str, str]) -> None:
    """All bundled Markdown guides live side by side in the application folder."""
    for name, text in pages.items():
        for target in re.findall(r"\]\(([^)]+)\)", text):
            link = urlsplit(target)
            if link.scheme or not link.path:
                continue
            path = unquote(link.path).removeprefix("./")
            if path not in pages:
                raise ValueError(f"{name} has a missing offline link to {target}")


def assemble(root: Path, folder: Path, *, classic: bool) -> Path:
    if not (folder / "HappyMeasure.exe").is_file():
        raise FileNotFoundError("Missing HappyMeasure.exe")
    if not classic and not (folder / "HappyMeasure.Engine.exe").is_file():
        raise FileNotFoundError("Missing HappyMeasure.Engine.exe")

    docs = HARDWARE if classic else HARDWARE + DESKTOP
    for guide in docs:
        shutil.copyfile(root / "docs" / f"{guide}.md", folder / f"{guide}.md")
    if not classic:
        shutil.copy(root / "packaging" / "Run-8h-Simulator.cmd", folder)
    shutil.copyfile(root / "packaging" / "README_FIRST_PORTABLE.txt", folder / "README_FIRST.txt")
    for directory in ("config", "examples", "logs"):
        (folder / directory).mkdir(exist_ok=True)
    for template in ("settings.json", "presets.json"):
        shutil.copy(root / "config" / template, folder / "config")
    for example in (root / "examples").glob("*.py"):
        shutil.copy(example, folder / "examples")

    with (root / "pyproject.toml").open("rb") as stream:
        version = tomllib.load(stream)["project"]["version"]
    archive = folder.parent / f"HappyMeasure-{version}-windows-portable.zip"
    pending = archive.with_suffix(".tmp")
    try:
        with zipfile.ZipFile(pending, "w", zipfile.ZIP_DEFLATED) as out:
            for file in sorted(folder.rglob("*")):
                out.write(file, file.relative_to(folder.parent))
        with zipfile.ZipFile(pending) as built:
            verify_links(
                {
                    f"{name}.md": built.read(f"HappyMeasure/{name}.md").decode("utf-8")
                    for name in docs
                }
            )
        pending.replace(archive)
    finally:
        pending.unlink(missing_ok=True)
    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--classic", action="store_true")
    args = parser.parse_args()
    print(assemble(ROOT, ROOT / "dist" / "HappyMeasure", classic=args.classic))
