from __future__ import annotations

import pytest

import keith_ivt.services.power_guard as power_guard
from keith_ivt.services.power_guard import (
    ES_CONTINUOUS,
    ES_SYSTEM_REQUIRED,
    prevent_system_sleep,
)


def test_power_guard_acquires_system_required_and_releases() -> None:
    calls: list[int] = []
    logs: list[str] = []

    def setter(flags: int) -> int:
        calls.append(flags)
        return 1

    with prevent_system_sleep(
        logs.append,
        platform="win32",
        set_thread_execution_state=setter,
    ) as guard:
        assert guard.active is True

    assert calls == [ES_CONTINUOUS | ES_SYSTEM_REQUIRED, ES_CONTINUOUS]
    assert logs == [
        "System sleep prevention enabled for active measurement.",
        "System sleep prevention released.",
    ]


def test_power_guard_releases_on_exception() -> None:
    calls: list[int] = []

    def setter(flags: int) -> int:
        calls.append(flags)
        return 1

    with pytest.raises(RuntimeError, match="measurement failed"):
        with prevent_system_sleep(platform="win32", set_thread_execution_state=setter):
            raise RuntimeError("measurement failed")

    assert calls[-1] == ES_CONTINUOUS


def test_power_guard_api_failure_is_degraded_and_body_runs() -> None:
    calls: list[int] = []
    logs: list[str] = []

    def setter(flags: int) -> int:
        calls.append(flags)
        return 0 if len(calls) == 1 else 1

    body_ran = False
    with prevent_system_sleep(
        logs.append,
        platform="win32",
        set_thread_execution_state=setter,
    ):
        body_ran = True

    assert body_ran is True
    assert calls == [ES_CONTINUOUS | ES_SYSTEM_REQUIRED, ES_CONTINUOUS]
    assert any("measurement continues" in message for message in logs)


def test_power_guard_is_noop_on_unsupported_platform() -> None:
    calls: list[int] = []
    logs: list[str] = []

    with prevent_system_sleep(
        logs.append,
        platform="linux",
        set_thread_execution_state=lambda flags: calls.append(flags) or 1,
    ) as guard:
        assert guard.active is False

    assert calls == []
    assert logs == ["System sleep prevention unavailable on this platform; measurement continues."]


def test_power_guard_logging_failure_is_ignored() -> None:
    def setter(_flags: int) -> int:
        return 1

    def broken_logger(_message: str) -> None:
        raise RuntimeError("logger unavailable")

    with prevent_system_sleep(
        broken_logger,
        platform="win32",
        set_thread_execution_state=setter,
    ):
        pass


def test_power_guard_release_failure_is_ignored() -> None:
    calls: list[int] = []

    def setter(flags: int) -> int:
        calls.append(flags)
        return 1 if len(calls) == 1 else 0

    logs: list[str] = []
    with prevent_system_sleep(
        logs.append,
        platform="win32",
        set_thread_execution_state=setter,
    ):
        pass

    assert any("release failed" in message for message in logs)


def test_power_guard_release_exception_is_ignored() -> None:
    calls: list[int] = []

    def setter(flags: int) -> int:
        calls.append(flags)
        if len(calls) > 1:
            raise OSError("release unavailable")
        return 1

    logs: list[str] = []
    with prevent_system_sleep(
        logs.append,
        platform="win32",
        set_thread_execution_state=setter,
    ):
        pass

    assert any("release failed" in message for message in logs)


def test_power_guard_resolves_injected_ctypes_style_windows_api(monkeypatch) -> None:
    calls: list[int] = []

    class _Setter:
        def __call__(self, flags: int) -> int:
            calls.append(flags)
            return 1

    class _Kernel32:
        SetThreadExecutionState = _Setter()

    class _Windll:
        kernel32 = _Kernel32()

    # Non-Windows test hosts have no ctypes.windll to replace.
    monkeypatch.setattr(power_guard.ctypes, "windll", _Windll(), raising=False)
    with power_guard.prevent_system_sleep(platform="win32"):
        pass

    assert calls == [ES_CONTINUOUS | ES_SYSTEM_REQUIRED, ES_CONTINUOUS]
