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

## Classic Tk

Use `Run_HappyMeasure.bat` or `Run_HappyMeasure.ps1` from the repository root for source-path and import problems. The source runner `tools\diagnostics\Run_Diagnostics.bat` writes `logs/diagnostics_report.txt`. The diagnostics check classic `backups/auto`, `config/settings.json`, `config/presets.json`, `logs` and the React user backup directory. Review `logs/log.txt`, `logs/error.log` and `logs/console_last_run.log` where present. Remove private paths and serial numbers before sharing diagnostics.

If a rendering error pauses the Time plot, check run state separately. Change the Time history length and press Enter to retry. Check Auto and Off markers on a long trace. Export the readings before restarting.

Use **Settings → Restart UI** only while idle with all work saved. It starts a replacement process with current arguments, using the current interpreter for a source script or the packaged entry point otherwise. Unsaved edits are lost. If launch fails, read the error and restart manually once the session is safe.

## Building the intended edition

The default PowerShell launcher builds React. The BAT launchers and `-Classic` build Tk. If the shell blocks the default script, use an approved PowerShell environment. See the [Windows build guide](WINDOWS_PORTABLE_BUILD.md), including the [Classic Python 3.14 appendix](WINDOWS_PORTABLE_BUILD.md#classic-with-python-314).

## Hardware connection

Use the [first-connection guide](HARDWARE_DRY_RUN_GUIDE.md) and [serial preflight](HARDWARE_PREFLIGHT.md) with a known port and baud. Recheck the device, framing, terminal selection and sensing if verification fails. Follow the [hardware validation protocol](HARDWARE_VALIDATION_PROTOCOL.md) before sourcing.
