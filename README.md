# HappyMeasure

HappyMeasure is a Windows measurement application for general I–V and time workflows. This branch builds a new TypeScript / React / Tauri desktop with a Python measurement engine. The classic Tk application remains available from source and via the classic build switch.

The [Windows installer and update guide](docs/WINDOWS_INSTALLER.md) covers installation, signed updates and portable builds. A push to main creates review artifacts only. The first update-enabled installation needs a release build with the trusted public key embedded.

Read the [desktop design and usage guide](docs/REACT_DESKTOP.md) for the application boundary, compatibility limits, simulator checks and screenshots. This branch is a hardware-unqualified preview. For a second display use **Front panel**. If a backup fails, choose **Recovery** to retry or save a CSV elsewhere. See the [recovery guide](docs/ERROR_RECOVERY.md) for output checks and interrupted traces.

The public product/package names are **HappyMeasure** / `happymeasure`. The historical `keith_ivt` namespace remains supported as the internal/compatibility namespace.

The current development identity is **1.2b24**. Public prerelease **v1.2b** remains immutable. See `docs/VERSIONING.md`.

On first launch the React desktop opens **Instrument setup**. Choose **Use simulator** to explore the preview. For a serial instrument, confirm the port, baud rate, terminals and sensing, then choose **Verify & continue**. Verification checks identity and output state without enabling output. [Startup verification](docs/REACT_DESKTOP.md#start-on-windows) is optional for recognized devices. Every physical run still requires a separate output review.

## Web project hub

The static HappyMeasure project hub is published through GitHub Pages:

- **Project hub:** https://xiaolong-6.github.io/HappyMeasure/
- **Map Reconstruction Web:** https://xiaolong-6.github.io/HM-Map-Reconstruction/
- **IV Fitter Web:** https://xiaolong-6.github.io/HM-IV-Fitter/

The browser analysis applications are independently developed and deployed in their own repositories. The former desktop Map Reconstruction application is no longer part of the HappyMeasure source tree or Windows package.

## Start the classic application from source

From the repository root on Windows:

```text
Run_HappyMeasure.bat
```

or:

```powershell
.\Run_HappyMeasure.ps1
python -m happymeasure
```

Legacy `python -m keith_ivt` remains available for compatibility.

## Classic workbench features

- **Hardware** stays on the left with connection and output status. The right side shows **Plot**, **Setup**, **Presets**, **Front panel**, **Restore**, **Log**, **Settings** and **About** in order. **More** appears only for commands that do not fit. Widen the window to bring them back.
- **Enlarge** increases the source and measurement digits in place. **Reduce** restores the standard display. Step and Time now start with a compact **Preview**. Adaptive opens with the full waveform.

- Connect in **Hardware** and choose **Set up run**. Keep the editor beside the last result, expand it for longer sequences, or hide it for a wider plot. On compact windows the editor uses the full width.
- **Key changes** compares common settings against the selected trace. The bottom **Next run** strip identifies what Start will execute. Selecting a trace leaves the draft alone. **Discard** restores the fields from when setup opened.
- Enter base-unit numbers or explicit quantities such as `1 mA`, `-200 mV`, `25 uA` and `50 ms`. Adaptive accepts editable segment rows and the existing base-unit text format.
- **Start** focuses the live plot. **View setup** shows locked parameters during acquisition. Pause holds the source setting. STOP requests output off. The output indication describes command status. Verify physical output on the instrument.
- After acquisition, compare monotonic sweeps in Linear and Log at matching sampled source values. **Details** shows the recorded configuration. Use **Fit**, **Save plot** or **Options** above the graph and collapse **Traces** to enlarge the canvas.
- A lightweight static project hub links the HappyMeasure desktop releases to the independently deployed Map Reconstruction and IV Fitter browser applications.
- Long-running Time plots support live display-only switching between **All data** and **Last N points** while a measurement is running; authoritative acquired/exported data remain complete.
- Constant-Time acquisition supports Standard/Fast/Custom profiles while preserving output-off safety and deterministic next-run configuration.
- Settings includes persistent automatic-backup and log-recording preferences, both defaulting to enabled.
- Developer-only UI and hardware diagnostics are grouped under **Show developer tools**; hardware diagnostics remain no-DUT/output-off-only.
- Serial **Detect COM** only enumerates Windows COM ports. It does not guess baud rates or send SCPI; the operator selects baud before Connect.
- The main-branch release gate builds, audits and smoke-launches the HappyMeasure Windows portable ZIP, records its SHA-256 value, and uploads the exact audited candidate as a CI artifact.

See `docs/RELEASE_NOTES_NEXT.md` for the next release draft and `docs/CHANGELOG.md` for published release history.

## Validation

Core validation:

```powershell
python -m pip install -e ".[dev]"
python -m pytest -q tests/common tests/happymeasure
```

Static project hub:

```powershell
python tools\web\check_static_site.py
```

Complete local source validation:

```powershell
python tests\run_full_validation.py
```

Before using real hardware, read `docs/HARDWARE_VALIDATION_PROTOCOL.md`. Hardware preflight and Hardware Diagnostics must not source voltage/current or run a measurement.

## Hardware evidence scope

The published v1.2b baseline passed a real Keithley MODEL 2401 no-DUT communication/control smoke including output-off verification, Standard/Fast acquisition, pause/resume, Stop/restart and SCPI-order checks. That evidence remains applicable while later changes do not alter the hardware I/O or safety boundary. It does **not** claim quantitative analog accuracy, passive-load validation, arbitrary DUT validation, or validation of every 2400-family model.

## Screenshots

The portable build includes full-size PNGs under `docs/screenshots` and the accompanying TIME Fast results. These [React desktop](docs/REACT_DESKTOP.md) examples are from the Windows simulator job on [the WebView startup validation commit](https://github.com/Xiaolong-6/HappyMeasure/commit/5cb2e9111dd99bbbf38d5b658eb7115afd709de6).

[![Step comparison](docs/screenshots/react-compare.jpg)](docs/screenshots/react-compare.jpg)

[Live Time Fast](docs/screenshots/react-time-fast.jpg) · [Adaptive segments](docs/screenshots/react-adaptive.jpg) · [Compact More menu](docs/screenshots/react-more.jpg)

### Classic workbench

These images show the development build running with the built-in simulator on a Linux Tk desktop. Windows fonts and scaling may differ. Refresh these images from the final source candidate before publication. Hardware checks are tracked separately in [validation status](docs/VALIDATION_STATUS.md).

![HappyMeasure Hardware page](docs/screenshots/happymeasure-hardware.png)

![Two completed simulator sweeps with a linked sample cursor](docs/screenshots/happymeasure-sweep-result.png)

![HappyMeasure Keithley-style front-panel popup](docs/screenshots/happymeasure-front-panel-popup.png)

## Documentation

Start with `docs/README.md`. Important owner documents include:

- `docs/VALIDATION_STATUS.md`
- `docs/RELEASE_CHECKLIST.md`
- `docs/HARDWARE_VALIDATION_PROTOCOL.md`
- `docs/TRACE_SCHEMA.md`
- `docs/WINDOWS_PORTABLE_BUILD.md`
- `docs/VERSIONING.md`

## Windows portable build

After source validation passes:

```bat
tools\build\Build_Portable_Windows_App.bat
```

On `main`, CI builds the HappyMeasure Windows portable deliverable from the exact commit, audits package contents/privacy, smoke-launches the frozen executable, generates a SHA-256 manifest, and uploads the audited ZIP as a short-lived workflow artifact.

Do not publish `build/`, `dist/`, caches, logs, local helper scripts, hardware-smoke artifacts, or files containing workstation-specific absolute paths. Release artifacts are built from the final release commit.

## Attribution

HappyMeasure is inspired by the MIT-licensed MATLAB project [Keith-IVt](https://github.com/Xiaolong-6/Keith-IVt). See `NOTICE.md`.
