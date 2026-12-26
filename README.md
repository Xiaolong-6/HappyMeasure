# HappyMeasure

HappyMeasure is a Windows desktop application for I–V sweeps and time measurements. Plan a Step, Adaptive or Time run, check the program against a recorded trace and export the full readings to CSV.

## Choose a Windows edition

[Download the latest Windows release](https://github.com/Xiaolong-6/HappyMeasure/releases/latest). Both editions include the Python engine and pySerial. They require the Microsoft Edge WebView2 Runtime.

| Edition | Start | Updates |
| --- | --- | --- |
| [Installer](docs/WINDOWS_INSTALLER.md) | Run `HappyMeasure-<version>-windows-x64-setup.exe` and open **HappyMeasure** from the Start menu. | Choose **About → Check for updates** to review and install a signed upgrade. |
| Portable | Extract `HappyMeasure-<version>-windows-portable.zip` in full. Keep `HappyMeasure.Engine.exe` and `_internal` beside `HappyMeasure.exe`. Launch `HappyMeasure.exe`. | Download a new ZIP and extract it into a fresh folder. |

## Try a measurement

1. In **Instrument setup**, choose **Use simulator**. Set up a Step sweep. For continuous acquisition choose **Time → Run until stopped**. Review the preview and limits before Start.
2. Select a result to inspect it. Use **Open in separate window** beside Enlarge for a second display. Save the trace as CSV.
3. With automatic backup enabled, **Time** saves batches as it runs. After an interruption check output at the instrument, then open **Restore** and search for **Interrupted**.
4. If a backup fails, choose **Recovery** and retry or save elsewhere. See the [desktop guide](docs/REACT_DESKTOP.md) and [error recovery](docs/ERROR_RECOVERY.md).

## Find an analysis tool

Press **Ctrl+K** to find a command. For [trace analysis](docs/REACT_DESKTOP.md#analyze-recorded-traces), finish the run or import recorded data first.

| Task | Where to go |
| --- | --- |
| Compare forward and reverse I–V sweeps | **Analysis → Sweep pairs**. Select a trace with a reversal, then choose **Sweep CSV** to export paired and unmatched readings. |
| Check sampling gaps and locate the original readings | **Analysis → Time intervals**. A long interval alone does not establish data loss. |
| Compare dark and light current | [**A/B cursors → Stats**](docs/INTERVAL_STATISTICS.md) on a Time trace. Use **Compare traces** for the same elapsed window across runs. |
| Export readings from several runs | **Analysis → Batch summary → Readings CSV** |
| Save or reopen an experiment | [**Restore → Workspace**](docs/REACT_DESKTOP.md#keep-and-recover-data) |

## Connect an instrument

HappyMeasure recognizes eight [standard-series serial identities](docs/HARDWARE_DRY_RUN_GUIDE.md), including 2400-LV and 2425. Only MODEL 2401 and the simulator offer Fast and Custom. Each physical profile needs a separate bench check.

**Connecting for the first time?** In **Instrument setup → Serial instrument**, open **[First-time setup](docs/REACT_DESKTOP.md#first-serial-connection)**. The Windows app uses a COM port directly. A USB-to-RS-232 adapter needs a working Windows driver, which Windows may already have installed. This serial connection requires neither NI-VISA nor a separate Keithley driver.

**Before using hardware**, follow the [no-DUT guide](docs/HARDWARE_DRY_RUN_GUIDE.md). Choose the actual port, baud, terminals and sensing, then **Verify & continue**. Every physical run requires a separate output review. Pause can hold bias. Stop requests shutdown and may wait for instrument I/O. Verify output at the meter.

The historical **v1.2b** MODEL 2401 check covered no-DUT communication, control and cleanup only. The current desktop and serial changes require fresh physical checks. See [validation status](docs/VALIDATION_STATUS.md) and the [hardware protocol](docs/HARDWARE_VALIDATION_PROTOCOL.md).

## Screenshots

These views use React in Chromium with the simulator. Windows fonts and scaling may differ.

![Instrument setup with front terminals and four-wire sensing](docs/screenshots/happymeasure-hardware.png)

![Two simulated Step sweeps with a linked sample cursor](docs/screenshots/happymeasure-sweep-result.png)

![Separate meter during simulated Time acquisition](docs/screenshots/happymeasure-front-panel-popup.png)

## Moving from the old desktop

The Windows app now has a single React interface. The Python engine still owns acquisition, CSV and recovery. Use the [migration guide](docs/SETTINGS_COMPATIBILITY.md) to review old settings and presets or bring in saved CSV files. The app leaves the original files unchanged. The last Classic source is preserved at [archive/classic-1.2b28](https://github.com/Xiaolong-6/HappyMeasure/tree/archive/classic-1.2b28).

## Launchers and development

From the repository root on Windows, use `Run_HappyMeasure.bat` or `.\Run_HappyMeasure.ps1`. The installed Python package also provides `python -m happymeasure` and the compatibility alias `python -m keith_ivt`. These launchers open the installed desktop first, then look for a complete local build under `dist\HappyMeasure`. If neither is available they explain how to install or build it. They never download an application.

To build the Windows portable edition from the repository root, install the [Windows build prerequisites](docs/WINDOWS_PORTABLE_BUILD.md) and run PowerShell.

```powershell
.\tools\build\Build_Portable_Windows_App.ps1
```

The equivalent `tools\build\Build_Portable_Windows_App.bat` calls the same script. To test that exact build, open `dist\HappyMeasure\HappyMeasure.exe` directly.

The [current development identity](src/keith_ivt/version.py) can be ahead of the published build. A push to main creates review artifacts. Publication is separate. See [versioning](docs/VERSIONING.md), [release history](docs/CHANGELOG.md) and the [update summary](docs/RELEASE_NOTES_NEXT.md).

```powershell
python -m pip install -e ".[dev]"
python tests\run_full_validation.py
python tools\web\check_static_site.py
```

The Python checks cover source behavior. Follow the [test guide](tests/README.md) for desktop and native Windows checks and the [release checklist](docs/RELEASE_CHECKLIST.md) for packaging and publication.

## Documentation and analysis tools

The [documentation index](docs/README.md) includes the [CSV schema](docs/TRACE_SCHEMA.md) and troubleshooting. The [project hub](https://xiaolong-6.github.io/HappyMeasure/) links to [Map Reconstruction](https://xiaolong-6.github.io/HM-Map-Reconstruction/) and [IV Fitter](https://xiaolong-6.github.io/HM-IV-Fitter/). These browser tools are maintained separately. Export a CSV to use them.

## Attribution

HappyMeasure is inspired by the MIT-licensed MATLAB project [Keith-IVt](https://github.com/Xiaolong-6/Keith-IVt). See [NOTICE](NOTICE.md).
