from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from keith_ivt.services.update_check import parse_version


def test_beta_version_compares_ahead_of_old_alpha_release() -> None:
    assert parse_version("1.0b1") > parse_version("v0.7a1")


def test_engine_reports_local_ahead_without_offering_install(monkeypatch) -> None:
    from happymeasure.engine import tools

    def ahead(*_):
        return {"status": "ahead", "message": "Local version is newer."}

    monkeypatch.setattr(tools, "check_github_release", ahead)
    assert tools.updates() == ahead()
