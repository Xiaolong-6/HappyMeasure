# HappyMeasure

HappyMeasure is a Windows desktop application for I–V sweeps and time measurements. Plan a Step, Adaptive or Time run, check the program against a recorded trace and export the full readings to CSV.

## Choose a Windows edition

| Edition | Start | Updates |
| --- | --- | --- |
| [React installer](https://github.com/Xiaolong-6/HappyMeasure/releases/latest) | Run the x64 setup executable and open **HappyMeasure** from the Start menu. | The installed app can offer a signed upgrade when a trusted key is embedded. |
| React portable | Extract the whole ZIP and start `HappyMeasure.exe`. Keep `HappyMeasure.Engine.exe` and `_internal` alongside it. | Download and extract the next complete release. |

The React desktop uses Tauri, Microsoft Edge WebView2 and a separate Python measurement engine. The distributable includes its engine. A developer browser preview only shows the interface. See [installation and updates](docs/WINDOWS_INSTALLER.md).

To build the Windows portable edition from the repository root, install the [Windows build prerequisites](docs/WINDOWS_PORTABLE_BUILD.md) and run PowerShell.

```powershell
.\tools\build\Build_Portable_Windows_App.ps1
```

The equivalent `tools\build\Build_Portable_Windows_App.bat` calls the same script. To test that exact build, open `dist\HappyMeasure\HappyMeasure.exe` directly.

## Try a measurement

1. In **Instrument setup**, choose **Use simulator**. Set up a Step sweep. For continuous acquisition choose **Time → Run until stopped**. Review the preview and limits before Start.
2. Select a result to inspect it. Use **Open in separate window** beside Enlarge for a second display. Save the trace as CSV.
3. With automatic backup enabled, **Time** saves batches as it runs. After an interruption check output at the instrument, then open **Restore** and search for **Interrupted**.
4. If a backup fails, choose **Recovery** and retry or save elsewhere. See the [desktop guide](docs/REACT_DESKTOP.md) and [error recovery](docs/ERROR_RECOVERY.md).

Press **Ctrl+K** to find a tool. Open **Analysis** to inspect timing gaps with or without recorded pauses, export a table of forward and reverse sweep pairs, or compare batches. Use [A/B interval statistics](docs/INTERVAL_STATISTICS.md) to measure photocurrent or compare the same elapsed window across Time traces. Open **Restore → Workspace** to save readings and reopen a session. **Restore → Instrument CSV** imports mapped SMU columns for offline analysis.

The development build recognizes eight [standard-series serial identities](docs/HARDWARE_DRY_RUN_GUIDE.md), including 2400-LV and 2425. Only MODEL 2401 and the simulator offer Fast and Custom. Each physical profile needs a separate bench check.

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

The [published 1.2b37 build](https://github.com/Xiaolong-6/HappyMeasure/releases/tag/v1.2b37) includes measurement and recovery fixes. The current development identity is **1.2b40**. A push to main creates review artifacts. Publication is separate. See [versioning](docs/VERSIONING.md), [release history](docs/CHANGELOG.md) and the [next release draft](docs/RELEASE_NOTES_NEXT.md).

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
