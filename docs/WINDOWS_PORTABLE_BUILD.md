# HappyMeasure Windows Portable Build

The Windows package contains the [React desktop](REACT_DESKTOP.md) in a Tauri 2 shell and a separate Python measurement engine frozen with PyInstaller **onedir**.

The portable deliverable is `HappyMeasure-<version>-windows-portable.zip`. After the audit, CI also builds a [per-user installer](WINDOWS_INSTALLER.md) from the same directory. Publishing an update remains a separate release decision.

The former desktop Map Reconstruction portable application was retired from this repository. Browser Map Reconstruction is maintained separately in `Xiaolong-6/HM-Map-Reconstruction`.

## Standard build

For the React desktop, install Node.js 22.13 or newer, stable Rust with the MSVC toolchain, Visual Studio C++ Build Tools, the Windows SDK and a supported Python. The target PC needs the Microsoft Edge WebView2 Runtime. It needs no system Python, Rust or Node installation. Build from the repository root.

```powershell
.\tools\build\Build_Portable_Windows_App.ps1
```

The PowerShell build installs dependencies, type-checks and bundles the UI, runs simulator tests in Playwright Chromium, compiles Rust and freezes the Python sidecar. The committed npm and Cargo locks are required. Update the desktop version in both manifests and both lock files whenever the Python development identity changes. The ZIP records both locks in `docs/dependencies/` and simulator evidence in `docs/screenshots/`. Before archiving it runs `HappyMeasure.exe --engine-self-test` to check child launch, a UTF-8 handshake, simulator model discovery and clean shutdown. It then launches `HappyMeasure.exe --ui-self-test` with a 150-second timeout. The native WebView imports a million synthetic rows, checks every point and saves through the normal native CSV path. It also writes a separate two-point experiment workspace through the native writer and reopens it through the engine. This checks Unicode, the checksum, measurement precision and read-only imported settings. The probe then exercises a live simulator, the second window and recovery after a failed backup. The build records the import timing in `docs/screenshots/native-scale.json` and runs a short [endurance CLI](ENGINE_ENDURANCE.md) replay. No probe opens a serial connection. Exit code zero indicates success.

The BAT launcher `tools\build\Build_Portable_Windows_App.bat` delegates to this PowerShell build. Before rebuilding, move previous deliverables and personal files out of `build/`, `dist/`, `packaging/build/` and `packaging/dist/`. The script cleans all four directories. Remove stale captures from `desktop/test-results/screenshots/` before a local run because the build packages screenshots and JSON evidence from this folder. Open `dist\HappyMeasure\HappyMeasure.exe` directly to test the local build even when a released version is installed.

### Python selection

The build reuses a supported `.venv-build` or searches for Python 3.12, 3.11 and 3.13 in that order. Python 3.14 remains in the source test matrix. The developer `.venv` stays separate. See [validation status](VALIDATION_STATUS.md) for the automated source gates.

### Desktop icon

The header and browser preview use `desktop/src/happymeasure.svg`. After changing it, run `node icons.mjs --write` from `desktop` with the project dependencies and Playwright Chromium installed. Commit the regenerated ICO and PNG in `src/keith_ivt/assets`. The largest frame comes first for window icon readers.

Run `node icons.mjs` to compare each stored size with the SVG. The Windows build also checks that the main and engine executables contain all 12 PNG frames before archiving.

## HappyMeasure deliverable

A successful build creates:

```text
dist\HappyMeasure\HappyMeasure.exe
dist\HappyMeasure\HappyMeasure.Engine.exe
dist\HappyMeasure\_internal\
dist\HappyMeasure-<version>-windows-portable.zip
```

Distribute the complete `dist\HappyMeasure\` folder or the versioned portable ZIP. The React desktop requires both executables and the `_internal` directory. Only launch `HappyMeasure.exe`.

Read `README_FIRST.txt` before launching. The package includes examples, simulator evidence and offline [operation](REACT_DESKTOP.md), [recovery](ERROR_RECOVERY.md), [migration](SETTINGS_COMPATIBILITY.md) and [hardware](HARDWARE_DRY_RUN_GUIDE.md) instructions. The file list and offline Markdown checks live in `tools/release/assemble_portable.py`. The app imports historical JSON on request. No previous settings or preset templates ship in the ZIP.

`build\` is PyInstaller working state, not a deliverable. Local `.build-deps`, `.pip-cache`, `.tmp-build`, `build`, and `dist` are build/runtime artifacts and must not be committed.

## Why onedir

The portable folder avoids onefile extraction overhead, makes dependencies inspectable and keeps the shell and engine together. The engine runs separately from the native host and has no GUI dependency.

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

Pushes to `main` and `test/windows/**` run the version check, Python matrix, React/Tauri build and three simulator suites on Windows. Pull requests retain the source checks. The local portable build runs the workflow and acquisition passes. Run `npm run visual` separately from `desktop/` for the visual pass and follow the [installer checks](WINDOWS_INSTALLER.md#build-and-verification) for the Rust tests.

- The shell job rebuilds the UI, checks every desktop unit test, compiles the embedded application and prepares the Rust test executable. The cache key covers the toolchain, dependency versions and Cargo configuration. The application version alone does not invalidate the cache. Cargo removes the application and its tests from the build directory before the dependency cache is saved.
- The simulator and package jobs use the engine dependencies in `requirements-engine.txt` and import from `src/`. The source matrix keeps the full developer installation and verifies both requirements files against `pyproject.toml`. The workflow and acquisition runners use independent sessions. Acquisition covers visible, hidden and stalled timing windows. The packaging runner checks their combined screenshots and timing results against this version.
- The visual runner captures the light and dark layout matrix and help placement audit in `visual-review`. This job gates packaging. Its review images stay separate from the ZIP.
- Only after every required job succeeds does **Windows portable package smoke (Python 3.12)** consume this run’s shell and evidence. It freezes the engine, runs native recovery and data checks, audits the ZIP, exercises installation and verifies a disposable signature using the compiled Rust tests. Only the application and evidence enter the ZIP. CI records the installer name, size and SHA-256 in `release-artifacts.json` alongside the portable audit before uploading either candidate.

The shell and simulator evidence artifacts expire after two days. The separate `visual-review` artifact expires after three days. The two candidate artifacts are retained for 14 days. Rerun all jobs if an intermediate artifact has expired. See [manual signing](WINDOWS_INSTALLER.md#prepare-a-signed-update) for reusing an approved build.

For release evidence, use the package job from the **exact final commit**. A green package job from an older commit does not validate a newer source tree.

## Package smoke boundary

The automated EXE smoke checks process survival on the Windows runner. The separate handshake checks the packaged engine. Inspect the rendered WebView and run the simulator acceptance checks in `REACT_DESKTOP.md` before release.

Before public release, visually inspect the final packaged UI once and refresh stale README screenshots. This visual/documentation check does not require another hardware bench session.

## Hardware evidence after packaging

A package rebuild does not invalidate already-recorded real-hardware evidence when the intervening source changes do not alter serial I/O, output safety, acquisition sequencing or hardware cleanup. See [validation status](VALIDATION_STATUS.md) for historical MODEL 2401 no-DUT evidence and outstanding checks.

If a later commit materially changes those hardware paths, rerun only the relevant staged hardware checks. Do not require a resistor/DUT session merely because the Windows artifact was rebuilt.

## Windows notes

Use an approved PowerShell environment for both launcher forms. For permission errors in temporary folders, retry from a writable checkout in a fresh PowerShell session after checking that no build process holds the old files. Use local temporary folders even for virtual environment creation if necessary.

```powershell
$root = (Resolve-Path .).Path
$env:TEMP = Join-Path $root ".tmp-build"
$env:TMP = $env:TEMP
$env:PIP_CACHE_DIR = Join-Path $root ".pip-cache"
New-Item -ItemType Directory -Force $env:TEMP, $env:PIP_CACHE_DIR | Out-Null
.\tools\build\Build_Portable_Windows_App.ps1
```

Check `logs/build_portable_windows_app.log` and the console for the failed step. Do not copy old binaries into a failed build.
