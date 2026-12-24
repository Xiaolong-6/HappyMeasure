# Settings and data migration

The installed and portable Windows apps use the same React interface. The WebView stores preferences, presets and recent log entries separately from measurement files. The app does not search for or rewrite old configuration files at startup.

## Bring in an earlier workspace

Keep the original folder and work from copies. Store the copies outside the application and build directories. Check output at the meter and finish any active work before switching programs.

| Earlier file | What to do |
| --- | --- |
| `config/settings.json` | Select **Settings → Import classic settings or presets…** and choose the JSON file. The default program appears as **Classic defaults**. |
| `config/presets.json` | Use the same command for the named programs. Review the mode, limits, ranges, acquisition profile, timing and sequence before adding them. |
| Saved CSV or a recovery file in `backups/auto/` | Use **Import CSV**. Check point count, units, recorded outcome and any warnings. Choose how to handle duplicates. **Restore** lists files in the current backup directory. |
| Historical SQLite database | Use the source API `PersistentDatasetStore.read_archive(path)` for read-only inspection. The desktop import dialog accepts CSV. Missing historical metadata remains unknown. |

**Add to presets** saves the reviewed programs. Existing names stay in place and new collisions receive a numeric suffix. If validation fails, inspect the reported field in a copy of the original. Do not guess missing measurement settings. An old Operator label is shown as Comment.

Importing leaves the current draft and connection unchanged. When you load a saved program, the terminals and sensing from **Instrument setup** still apply. Verify the wiring and program before starting. Try migrated settings with the simulator first.

## Optional preferences

When importing a settings file, check **Also apply classic preferences** only after reviewing the values. A presets-only file brings in programs without applying application preferences.

| Previous keys | Current effect |
| --- | --- |
| `auto_save_backup`, `record_log` | Automatic backup and log recording |
| `ui_theme`, `ui_font_family`, `ui_font_size` | Theme, font and display scale, constrained to the supported range |
| `time_plot_refresh_ms`, `time_plot_marker_mode` | Time display refresh and marker visibility |
| `time_plot_history_mode`, `time_plot_history_points` | All data or Last N points. Changing this while a measurement is running affects display only. |
| `show_front_panel_on_start` | Open the separate meter when starting a run |

The old `cache_enabled` and `cache_interval_points` keys do not schedule saves. A serial connection, automatic verification and permission to apply output cannot be imported. The **Time → Run until stopped** option runs a continuous measurement with the usual output checks. There is no separate manual output mode.

## Recovery

The default Windows backup folder is `%LOCALAPPDATA%\HappyMeasure\backups`. With `HAPPYMEASURE_DATA_DIR` set, the engine uses its `backups` subfolder. Store important CSV exports separately. A stopped or failed trace with readings attempts recovery even if normal autosave is disabled. See [error recovery](ERROR_RECOVERY.md) for missing data, interrupted saves and closing with unsaved traces.

The retired interface is preserved in [archive/classic-1.2b28](https://github.com/Xiaolong-6/HappyMeasure/tree/archive/classic-1.2b28). The current package ships without the old JSON templates. A new installation does not require the archive.
