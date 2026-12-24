# HappyMeasure Windows Portable Build

This branch builds the [React desktop](REACT_DESKTOP.md) with a Tauri 2 shell and a separate PyInstaller **onedir** measurement engine. The classic Tk application remains available as a separate build.

The portable deliverable is `HappyMeasure-<version>-windows-portable.zip`. After the audit, CI also builds a [per-user installer](WINDOWS_INSTALLER.md) from the same directory. Publishing an update remains a separate release decision.

The former desktop Map Reconstruction portable application was retired from this repository. Browser Map Reconstruction is maintained separately in `Xiaolong-6/HM-Map-Reconstruction`.

## Standard build

For the React desktop, install Node.js 22.13 or newer, stable Rust with the MSVC toolchain, Visual Studio C++ Build Tools, the Windows SDK and a supported Python. The target PC needs the Microsoft Edge WebView2 Runtime. It needs no system Python, Rust or Node installation. Build from the repository root.

```powershell
.\tools\build\Build_Portable_Windows_App.ps1
```

The PowerShell build installs dependencies, type-checks and bundles the UI, runs simulator tests in Playwright Chromium, compiles Rust and freezes the Python sidecar. The committed npm and Cargo locks are required. Update the desktop version in both manifests and both lock files whenever the Python development identity changes. The ZIP records both locks in `docs/dependencies/` and simulator evidence in `docs/screenshots/`. Before archiving it runs `HappyMeasure.exe --engine-self-test` to check child launch, a UTF-8 handshake, simulator model discovery and clean shutdown. It then launches `HappyMeasure.exe --ui-self-test` with a 150-second timeout. The native WebView imports a million synthetic rows, checks every point and saves through the normal native CSV path. The probe also exercises a live simulator, the second window and recovery after a failed backup. The build records the import timing in `docs/screenshots/native-scale.json` and runs a short [endurance CLI](ENGINE_ENDURANCE.md) replay. No probe opens a serial connection. Exit code zero indicates success.

Classic source installations offer the release page for manual upgrades. In-place updates require the running packaged HappyMeasure executable and its runtime folder. The updater refuses a repository root and restricts replacement and rollback to known program entries from the incoming package. Keep personal files outside the packaged runtime directory.

For the classic Tk package, use `.\tools\build\Build_Portable_Windows_App.ps1 -Classic` or `tools\build\Build_Portable_Windows_App.bat`. Both variants write the same output paths. Copy any ZIP you want to keep elsewhere before switching.

### Desktop icon

The header and browser preview use `desktop/src/happymeasure.svg`. After changing it, run `node icons.mjs --write` from `desktop` with the project dependencies and Playwright Chromium installed. Commit the regenerated ICO and PNG in `src/keith_ivt/assets`. The largest frame comes first for window icon readers. The classic Tk window uses that same frame as a PNG.

Run `node icons.mjs` to compare each stored size with the SVG. The Windows build also checks that the main and engine executables contain all 12 PNG frames before archiving.

The standard launcher uses a supported Windows Python in this order:

```text
Python 3.12
Python 3.11
Python 3.13
```

For a [Classic Python 3.14 build](#classic-with-python-314), use the dedicated launcher.

Source release gates must already be green before packaging. Packaging is not a substitute for CI/source validation. Build scripts use dedicated `.venv-build*` environments and never touch the developer `.venv`.

## HappyMeasure deliverable

A successful build creates:

```text
dist\HappyMeasure\HappyMeasure.exe
dist\HappyMeasure\HappyMeasure.Engine.exe
dist\HappyMeasure\_internal\
dist\HappyMeasure-<version>-windows-portable.zip
```

Distribute the complete `dist\HappyMeasure\` folder or the versioned portable ZIP. The React desktop requires both executables and the `_internal` directory. Only launch `HappyMeasure.exe`. The classic package omits the separate engine executable.

The portable package includes maintained first-run/support files copied by the build scripts, including:

```text
README_FIRST.txt
config\
examples\
HARDWARE_VALIDATION_PROTOCOL.md
HARDWARE_DRY_RUN_GUIDE.md
HARDWARE_PREFLIGHT.md
```

`tools/release/assemble_portable.py` supplies the common file list and checks offline Markdown links. React also ships the desktop and recovery guides. The generated simulator evidence in the package is separate from the three manually reviewed README images in source.

`build\` is PyInstaller working state, not a deliverable. Local `.build-deps`, `.pip-cache`, `.tmp-build`, `build`, and `dist` are build/runtime artifacts and must not be committed.

## Why onedir

The portable folder avoids onefile extraction overhead, makes dependencies inspectable and keeps the shell and engine together. The React desktop excludes Tk, Matplotlib and Pillow from the Python sidecar.

## Automated package audit

After the portable build, run:

```powershell
python tools\release\audit_portable_artifacts.py --dist dist --manifest dist\release-artifacts.json
```

The audit checks:

- the versioned ZIP and onedir folder exist;
- required EXE, `_internal` and first-run files are present;
- generated logs, caches, tests, build directories and hardware-smoke artifacts are not packaged;
- packaged text contains no known private identifiers or workstation-specific home paths; and
- SHA-256, compressed size, extracted size and file count are written to `release-artifacts.json`.

## CI package gate

Pushes to `main` and `test/windows/**` run the version check, Python matrix, React/Tauri build and two simulator suites concurrently on separate Windows runners. The local build still performs all phases on one machine. Pull requests retain the source checks.

- The shell job rebuilds the UI, checks every desktop unit test, compiles the embedded application and prepares the Rust test executable. The cache key covers the toolchain, dependency versions and Cargo configuration. The application version alone does not invalidate the cache. Cargo removes the application and its tests from the build directory before the dependency cache is saved.
- The simulator and package jobs use the engine dependencies in `requirements-engine.txt` and import from `src/`. The source matrix keeps the full developer installation and verifies both requirements files against `pyproject.toml`. The two simulator runners use independent sessions. One exercises the workflows and the other runs the acquisition tests, including the complete visible, hidden and stalled timing windows. The packaging runner checks the merged screenshots and timing results against this version.
- Only after every required job succeeds does **Windows portable package smoke (Python 3.12)** consume this run’s shell and evidence. It freezes the engine, runs native recovery and data checks, audits the ZIP, exercises installation and verifies a disposable signature using the compiled Rust tests. Only the application and evidence enter the ZIP. CI records the installer name, size and SHA-256 in `release-artifacts.json` alongside the portable audit before uploading either candidate.

Intermediate artifacts expire after two days. The two candidate artifacts are retained for 14 days. Rerun all jobs if an intermediate artifact has expired. See [manual signing](WINDOWS_INSTALLER.md#prepare-a-signed-update) for reusing an approved build.

For release evidence, use the package job from the **exact final commit**. A green package job from an older commit does not validate a newer source tree.

## Package smoke boundary

The automated EXE smoke checks process survival on the Windows runner. The separate handshake checks the packaged engine. Inspect the rendered WebView and run the simulator acceptance checks in `REACT_DESKTOP.md` before release.

Before public release, visually inspect the final packaged UI once and refresh stale README screenshots. This visual/documentation check does not require another hardware bench session.

## Hardware evidence after packaging

A package rebuild does not invalidate already-recorded real-hardware evidence when the intervening source changes do not alter serial I/O, output safety, acquisition sequencing or hardware cleanup. See [validation status](VALIDATION_STATUS.md) for historical MODEL 2401 no-DUT evidence and outstanding checks.

If a later commit materially changes those hardware paths, rerun only the relevant staged hardware checks. Do not require a resistor/DUT session merely because the Windows artifact was rebuilt.

## Windows notes

If PowerShell execution policy blocks a `.ps1` launcher, use an approved PowerShell environment for the React build. The `.bat` launcher builds the classic UI.

## Classic with Python 3.14

For Classic only, use `tools\build\Build_Portable_Windows_App_Python314.bat` or `.\tools\build\Build_Portable_Windows_App_Python314.ps1`. The launcher requires 3.14. Check `py -3.14 --version` and `python --version` if detection fails. The script uses `.venv-build-314`, installs the project dependencies and runs its own import smoke test. Keep the Python 3.14 source tests and coverage gate in CI.

For a temporary-directory permission error during virtual environment setup or `ensurepip`, open a fresh PowerShell session in a writable checkout and retry with local temporary folders.

```powershell
$root = (Resolve-Path .).Path
$env:TEMP = Join-Path $root ".tmp-build"
$env:TMP = $env:TEMP
$env:PIP_CACHE_DIR = Join-Path $root ".pip-cache"
New-Item -ItemType Directory -Force $env:TEMP, $env:PIP_CACHE_DIR | Out-Null
.\tools\build\Build_Portable_Windows_App_Python314.ps1
```

If creating the virtual environment still fails but Python 3.14 and pip work, use a fresh checkout with empty build and output directories. Set the same local temporary folders and run each step only after the previous one succeeds.

```powershell
py -3.14 -m pip install --target .build-deps matplotlib Pillow pyserial pyinstaller
$env:PYTHONPATH = (Join-Path $root ".build-deps") + ";" + (Join-Path $root "src")
py -3.14 -m PyInstaller --noconfirm --clean --distpath dist --workpath build packaging\HappyMeasure.spec
py -3.14 tools\release\assemble_portable.py --classic
```

Use the same audit and [Classic smoke checks](MANUAL_SMOKE_TESTS.md#classic-tk) after either path. Confirm launch, clean close, simulated acquisition, Stop, CSV export and logging before any hardware preflight. Keep the local dependency and temporary directories out of version control.
