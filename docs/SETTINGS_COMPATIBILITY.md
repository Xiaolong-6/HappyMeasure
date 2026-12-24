# Desktop settings and migration

## React installed and portable

The WebView stores preferences, presets and the application log independently of classic JSON. Choose **Settings → Import classic settings or presets…**, review the validated programs and use **Add to presets**. **Also apply classic preferences** is optional. Importing leaves the active connection and draft unchanged. Check the original backup, timing, filter and display choices before reuse. See [connection and tools](REACT_DESKTOP.md#connection-and-tools).

Measurement backups live in `%LOCALAPPDATA%\HappyMeasure\backups` or `backups` under `HAPPYMEASURE_DATA_DIR`. The [recovery guide](ERROR_RECOVERY.md) describes retrying a failed write.

## Classic Tk

HappyMeasure persists desktop settings through the flat `keith_ivt.data.settings.AppSettings` dataclass in `config/settings.json`.

Missing or invalid values fall back locally. The loader normalizes known aliases and ignores unknown keys.

### Persisted application preferences

Application-level preferences include:

- `auto_save_backup` — automatically save completed/partial recovered measurements; default `true`;
- `record_log` — persist normal application event logging; default `true`;
- `log_max_bytes` — rotating event-log size limit;
- `cache_enabled` and `cache_interval_points` for old files only. They do not schedule periodic recovery writes.
- hardware connection defaults;
- Time-plot display preferences;
- UI appearance and startup behavior;
- update-check preference.

Classic automatic backups use `backups/auto/`. With automatic backup off, use CSV export to save the readings. The internal `backup_now()` helper can still write the last result independently.

### Time-plot settings

Time-plot history is display policy only:

- `time_plot_history_mode`: `All data` or `Last N points`;
- `time_plot_history_points`: positive integer;
- `time_plot_marker_mode`: `Auto`, `On`, `Off`;
- `time_plot_refresh_ms`: `100`, `250`, `500`, `1000`.

The live History control can be changed while a measurement is running. It must not truncate `_live_points`, completed `SweepResult.points`, CSV export or project data.

### Settings review dialog

`Review Default Settings...` must be able to open even when a setting has no dedicated live Tk variable. Application-only fields fall back to the current `AppSettings` value rather than assuming a widget/variable exists.

The review/save path must preserve all persisted fields, including values that differ from defaults.

### Compatibility rules

Adding a persisted field requires:

1. a default in `AppSettings`;
2. sanitizer/coercion support when needed;
3. Settings review round-trip support if user-editable;
4. a regression showing old JSON without the field still loads;
5. a round-trip regression when silent reset would be user-visible.

Do not reintroduce the removed experimental `settings_v2.py`/alternate persistence model unless it deliberately becomes the single runtime owner with an explicit migration/rollback design.

### Resetting settings

For troubleshooting, close Classic and rename `config/settings.json`. Missing values fall back to built-in defaults. Keep a copy when user-specific connection or plotting preferences matter.
