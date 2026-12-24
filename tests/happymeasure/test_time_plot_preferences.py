from keith_ivt.data.settings import AppSettings, sanitize_settings_dict


def test_time_plot_settings_have_safe_defaults_and_sanitize_legacy_values() -> None:
    defaults = AppSettings()
    sanitized = sanitize_settings_dict(
        {
            "time_plot_marker_mode": "not-a-mode",
            "time_plot_history_mode": "all",
            "time_plot_history_points": 0,
            "time_plot_refresh_ms": 333,
        }
    )

    assert defaults.time_plot_marker_mode == "Auto"
    assert defaults.time_plot_history_mode == "Last N points"
    assert defaults.time_plot_history_points == 5_000
    assert defaults.time_plot_refresh_ms == 250
    assert sanitized["time_plot_marker_mode"] == "Auto"
    assert sanitized["time_plot_history_mode"] == "Last N points"
    assert sanitized["time_plot_history_points"] == 1
    assert sanitized["time_plot_refresh_ms"] == 250
