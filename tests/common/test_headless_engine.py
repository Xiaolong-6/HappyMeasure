"""The Windows child process must work with just Python and the serial driver."""

import ast
import json
import os
from pathlib import Path
import subprocess
import sys

import serial

ROOT = Path(__file__).resolve().parents[2]


def test_no_legacy_desktop_code_or_imports():
    assert not list((ROOT / "src/keith_ivt/ui").rglob("*.py"))
    for source in (ROOT / "src").rglob("*.py"):
        tree = ast.parse(source.read_bytes(), filename=str(source))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules = [name.name for name in node.names]
            elif isinstance(node, ast.ImportFrom):
                modules = [node.module or ""]
                modules += [f"{node.module}.{item.name}" for item in node.names]
            else:
                continue
            for module in modules:
                assert module.split(".")[0] not in {
                    "tkinter",
                    "_tkinter",
                    "matplotlib",
                    "PIL",
                }, source
                assert not module.startswith(("keith_ivt.ui", "happymeasure.ui")), source


def test_frozen_engine_entry_runs_isolated_with_gui_imports_blocked(tmp_path):
    code = """
import runpy, sys
class Headless:
    def find_spec(self, name, *args):
        if name.split('.')[0] in ('tkinter', '_tkinter', 'matplotlib', 'PIL', 'numpy') or name == 'keith_ivt.ui':
            raise SystemExit('Unexpected desktop dependency: ' + name)
sys.meta_path.insert(0, Headless())
sys.path[:0] = sys.argv[1:3]
entry = sys.argv[3]
sys.argv = [entry, '--endurance', 'replay', '2']
runpy.run_path(entry, run_name='__main__')
"""
    completed = subprocess.run(
        [
            sys.executable,
            "-I",
            "-S",
            "-X",
            "utf8",
            "-c",
            code,
            str(ROOT / "src"),
            str(Path(serial.__file__).resolve().parents[1]),
            str(ROOT / "packaging/engine_entry.py"),
        ],
        env={**os.environ, "HAPPYMEASURE_DATA_DIR": str(tmp_path)},
        cwd=tmp_path,
        capture_output=True,
        timeout=30,
    )
    assert completed.returncode == 0, completed.stderr
    assert json.loads(completed.stdout)["verified_rows"] == 240
