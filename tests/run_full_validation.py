from __future__ import annotations

import argparse
import compileall
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"

sys.path.insert(0, str(SRC))
from keith_ivt import version  # noqa: E402


def run(cmd: list[str]) -> None:
    print("$", " ".join(cmd))
    completed = subprocess.run(cmd, cwd=ROOT)
    if completed.returncode != 0:
        raise SystemExit(completed.returncode)


def main() -> None:
    parser = argparse.ArgumentParser(description="Compile and validate the Python source suites.")
    parser.add_argument(
        "--separate-domains",
        action="store_true",
        help="Also test each domain in a fresh process before the combined coverage gate.",
    )
    args = parser.parse_args()
    print(f"Full validation for HappyMeasure {version.VERSION} ({version.RELEASE_STAGE})")
    ok = compileall.compile_dir(str(SRC), quiet=1)
    ok = compileall.compile_dir(str(ROOT / "tests"), quiet=1) and ok
    if not ok:
        raise SystemExit("compileall failed")
    print("PASS compileall src tests")

    domains = ("tests/common", "tests/happymeasure")
    if args.separate_domains:
        for path in domains:
            run([sys.executable, "-m", "pytest", path, "-q"])

    run(
        [
            sys.executable,
            "-m",
            "pytest",
            *domains,
            "--cov=keith_ivt",
            "--cov-report=term",
            "-q",
        ]
    )
    print("PASS core domain tests and core coverage gate")


if __name__ == "__main__":
    main()
