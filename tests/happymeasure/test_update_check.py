from __future__ import annotations

import json
import sys
from pathlib import Path
from urllib import error

import pytest

SRC = Path(__file__).resolve().parents[2] / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from keith_ivt.services import update_check
from keith_ivt.services.update_check import (
    check_github_release,
    is_newer_version,
    parse_version,
    select_portable_zip_asset,
)


class DummyResponse:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return json.dumps(self.payload).encode("utf-8")


def install_urlopen(monkeypatch, payload):
    def fake_urlopen(_req, timeout):
        assert timeout == 3.0
        return DummyResponse(payload)

    monkeypatch.setattr(update_check.request, "urlopen", fake_urlopen)


def test_version_comparator_supports_expected_formats() -> None:
    assert parse_version("0.7.0")
    assert parse_version("v0.7.0-alpha.1")
    assert parse_version("0.7.0-beta.1")
    assert parse_version("0.7.0-rc.1")
    assert parse_version("0.7a1")
    assert is_newer_version("v0.7.0-alpha.2", "0.7a1")


def test_prerelease_ordering_alpha_beta_rc_stable() -> None:
    ordered = [
        "0.7.0-alpha.1",
        "0.7.0-beta.1",
        "0.7.0-rc.1",
        "0.7.0",
    ]
    assert sorted(ordered, key=parse_version) == ordered
    assert is_newer_version("0.7.0", "0.7.0-rc.1")
    assert is_newer_version("0.8.0-alpha.1", "0.7.0")


def test_remote_newer_release(monkeypatch) -> None:
    install_urlopen(
        monkeypatch,
        [
            {
                "draft": False,
                "prerelease": True,
                "tag_name": "v0.7.0-alpha.2",
                "html_url": (
                    "https://github.com/Xiaolong-6/HappyMeasure/releases/tag/v0.7.0-alpha.2"
                ),
                "assets": [
                    {"name": "Source code (zip)", "browser_download_url": "source"},
                    {
                        "name": "HappyMeasure-v0.7.0-alpha.2-windows-portable.zip",
                        "browser_download_url": "portable",
                        "digest": "sha256:" + "a" * 64,
                    },
                ],
            }
        ],
    )

    result = check_github_release("Xiaolong-6", "HappyMeasure", "0.7a1")

    assert result["status"] == "newer"
    assert result["latest_version"] == "v0.7.0-alpha.2"
    assert (
        result["message"] == "New version available: v0.7.0-alpha.2. Ready to download and install."
    )
    assert result["release_url"].endswith("/v0.7.0-alpha.2")
    assert result["asset_download_url"] == "portable"
    assert result["asset_sha256"] == "a" * 64


def test_remote_current_release(monkeypatch) -> None:
    install_urlopen(
        monkeypatch,
        [
            {
                "draft": False,
                "prerelease": False,
                "tag_name": "v0.7.0",
                "html_url": "https://github.com/Xiaolong-6/HappyMeasure/releases/tag/v0.7.0",
            }
        ],
    )

    result = check_github_release("Xiaolong-6", "HappyMeasure", "0.7.0")

    assert result["status"] == "current"
    assert result["latest_version"] == "v0.7.0"
    assert result["release_url"].endswith("/v0.7.0")


def test_include_prerelease_false_skips_prereleases(monkeypatch) -> None:
    install_urlopen(
        monkeypatch,
        [
            {
                "draft": False,
                "prerelease": True,
                "tag_name": "v0.8.0-alpha.1",
                "html_url": "alpha",
            },
            {"draft": False, "prerelease": False, "tag_name": "v0.7.0", "html_url": "stable"},
        ],
    )

    result = check_github_release(
        "Xiaolong-6",
        "HappyMeasure",
        "0.7.0",
        include_prerelease=False,
    )

    assert result["status"] == "current"
    assert result["release_url"] == "stable"


def test_offline_return(monkeypatch) -> None:
    def fake_urlopen(_req, timeout):
        raise error.URLError("offline")

    monkeypatch.setattr(update_check.request, "urlopen", fake_urlopen)

    result = check_github_release("Xiaolong-6", "HappyMeasure", "0.7a1")

    assert result["status"] == "offline"
    assert result["message"] == "Update check unavailable: offline."


def test_error_return_for_bad_payload(monkeypatch) -> None:
    install_urlopen(monkeypatch, {"message": "rate limited"})

    result = check_github_release("Xiaolong-6", "HappyMeasure", "0.7a1")

    assert result["status"] == "error"
    assert "Update check unavailable" in result["message"]


def test_invalid_version_rejected() -> None:
    with pytest.raises(ValueError):
        parse_version("latest")


def test_ui_update_cache_expires_once_and_coalesces_repeated_checks(monkeypatch) -> None:
    from unittest.mock import Mock

    from keith_ivt.ui import update_controller
    from keith_ivt.ui.simple_app import SimpleKeithIVtApp

    app = SimpleKeithIVtApp.__new__(SimpleKeithIVtApp)
    app._set_update_check_message = Mock()
    worker = Mock()
    monkeypatch.setattr(update_controller.threading, "Thread", worker)
    clock = Mock(return_value=100)
    monkeypatch.setattr(update_controller.time, "monotonic", clock)
    app._handle_update_check_result({"status": "current", "latest_version": "fixture"})
    app._set_update_check_message.reset_mock()
    clock.return_value += 30 * 60 - 1
    app._check_for_updates()
    app._set_update_check_message.assert_called_once_with("You are up to date (fixture).")
    worker.assert_not_called()
    clock.return_value += 1
    app._check_for_updates()
    app._check_for_updates()
    worker.return_value.start.assert_called_once()
    assert app._update_check_in_progress
    app._handle_update_check_result({"status": "offline"})
    assert not app._update_check_in_progress


def test_select_portable_zip_asset_ignores_source_archives() -> None:
    name, url = select_portable_zip_asset(
        {
            "assets": [
                "invalid asset entry",
                {"name": "Source code (zip)", "browser_download_url": "bad"},
                {
                    "name": "HappyMeasure-v1.1b1-windows-portable.zip",
                    "browser_download_url": "good",
                },
            ]
        }
    )
    assert name == "HappyMeasure-v1.1b1-windows-portable.zip"
    assert url == "good"


def test_release_without_digest_is_manual_only(monkeypatch) -> None:
    install_urlopen(
        monkeypatch,
        [
            {
                "draft": False,
                "prerelease": False,
                "tag_name": "v1.2.0",
                "html_url": "https://github.com/Xiaolong-6/HappyMeasure/releases/tag/v1.2.0",
                "assets": [
                    {
                        "name": "HappyMeasure-v1.2.0-windows-portable.zip",
                        "browser_download_url": (
                            "https://github.com/Xiaolong-6/HappyMeasure/releases/download/"
                            "v1.2.0/HappyMeasure-v1.2.0-windows-portable.zip"
                        ),
                    }
                ],
            }
        ],
    )

    result = check_github_release("Xiaolong-6", "HappyMeasure", "1.1b3")

    assert result["status"] == "newer"
    assert result["asset_sha256"] is None
    assert "download manually" in str(result["message"])
