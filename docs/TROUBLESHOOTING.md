# Troubleshooting

If a run freezes or communication fails, check physical output immediately. Use the instrument's OUTPUT control when necessary. Leave the wiring alone until output is confirmed off. See [error recovery](ERROR_RECOVERY.md) for Stop, incomplete traces and blocked shutdown.

## React installed or portable

| Symptom | Check |
| --- | --- |
| No window, or it disappears | Start the installed copy from the Start menu. For a portable copy, extract the full archive to a new folder. Run `HappyMeasure.exe` with `HappyMeasure.Engine.exe` and `_internal` beside it. Check the Microsoft Edge WebView2 Runtime and whether Windows blocked a file. Verify the source before opening it. |
| Browser tab opens during development | `npm run dev` serves the interface. Use the Windows desktop for the native engine, file dialogs and update checks. |
| No update or update failure | Check **About → Check for updates** when idle. Only an installed copy with a trusted key can install in-app. A push to main does not update the public feed. Follow [installer recovery](WINDOWS_INSTALLER.md) for locks, failed replacement and rollback. |
| Missing readings or an unsaved run | Check the active run and **Log**. Once stopped, use **Recovery** before restarting. Inspect **Restore** and `%LOCALAPPDATA%\HappyMeasure\backups` or the `backups` folder under `HAPPYMEASURE_DATA_DIR`. Save important traces to CSV. |

A display window such as **Last N** can hide earlier samples. Compare the full trace and exported rows. For timing, inspect successive `Elapsed_s` values. Fast has no fixed sample period. A long interval alone cannot establish missing data.

## Launchers and earlier files

The Windows scripts and Python launch commands check `%LOCALAPPDATA%\Programs\HappyMeasure` first. The installed app requires its installation marker. The fallback is the repository's `dist\HappyMeasure` directory. Both locations must contain `HappyMeasure.exe`, `HappyMeasure.Engine.exe` and `_internal`. If neither is complete, install a release or follow the [Windows build guide](WINDOWS_PORTABLE_BUILD.md). Installing only the Python package does not create a desktop build.

If you see an older version while testing source changes, open the newly built `dist\HappyMeasure\HappyMeasure.exe` directly. For a portable copy outside the checkout, launch the executable in its own folder.

To recover an earlier workspace, use [settings and data migration](SETTINGS_COMPATIBILITY.md). Keep your old folder until you have checked the imported presets, trace counts and saved CSV files.

## Hardware connection

Use the [first-connection guide](HARDWARE_DRY_RUN_GUIDE.md) and [serial preflight](HARDWARE_PREFLIGHT.md) with a known port and baud. Recheck the device, framing, terminal selection and sensing if verification fails. Follow the [hardware validation protocol](HARDWARE_VALIDATION_PROTOCOL.md) before sourcing.
