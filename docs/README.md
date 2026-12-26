# HappyMeasure documentation

## Use the application

| Task | Guide |
| --- | --- |
| Install, extract or launch a local build | [Product overview](../README.md) |
| Install, upgrade or remove the Windows app | [Windows installer](WINDOWS_INSTALLER.md) |
| Set up, run and compare measurements | [React desktop, installed and portable](REACT_DESKTOP.md) |
| Find a COM port and check the adapter driver | [First serial connection](REACT_DESKTOP.md#first-serial-connection) |
| Compare forward and reverse I–V sweeps or inspect Time sampling | [Analysis → Sweep pairs or Time intervals](REACT_DESKTOP.md#analyze-recorded-traces) |
| Compare intervals across traces or measure photocurrent | [A/B statistics](INTERVAL_STATISTICS.md) |
| Resolve startup or saving problems | [Troubleshooting](TROUBLESHOOTING.md) and [error recovery](ERROR_RECOVERY.md) |
| Verify a meter with the device under test disconnected | [No-DUT guide](HARDWARE_DRY_RUN_GUIDE.md), [serial preflight](HARDWARE_PREFLIGHT.md) and [staged hardware validation](HARDWARE_VALIDATION_PROTOCOL.md) |
| Understand exported readings | [CSV and trace schema](TRACE_SCHEMA.md) |
| Bring in existing files | [Settings, presets and CSV migration](SETTINGS_COMPATIBILITY.md) |
| Check instrument communication | [Hardware diagnostics](REACT_DESKTOP.md#connection-and-tools) |

## Develop and test

- [Contributing](../CONTRIBUTING.md), [naming rules](NAMING.md) and [safety invariants](../AGENTS.md)
- [Architecture](ARCHITECTURE_CURRENT.md), [state machines](STATE_MACHINE.md) and [driver and sweep extensions](DRIVER_SWEEP_EXTENSION_GUIDE.md)
- [Desktop layout and tokens](../DESIGN.md), [interaction rules](UI_STYLE_GUIDE.md) and [manual checks](MANUAL_SMOKE_TESTS.md) with the [visual checklist](UI_VISUAL_CHECKLIST.md)
- [Test suite](../tests/README.md), [engine endurance](ENGINE_ENDURANCE.md) and [validation scope and limits](VALIDATION_STATUS.md)

## Build and release

- [Version policy](VERSIONING.md) and [release checklist](RELEASE_CHECKLIST.md)
- [Windows portable build](WINDOWS_PORTABLE_BUILD.md)
- [Signing and publishing an update](WINDOWS_INSTALLER.md#prepare-a-signed-update)
- [Update summary](RELEASE_NOTES_NEXT.md) and [release history](CHANGELOG.md)

The three reviewed React PNGs in the source `docs/screenshots/` illustrate the root README. The Windows build generates separate simulator captures and timing records at the same relative path inside the package. Review changes before replacing the README images.

The [project hub](https://xiaolong-6.github.io/HappyMeasure/) links to Map Reconstruction and IV Fitter. Each browser app owns its documentation and tests in its own repository.

Keep a single owner for each current procedure. Preserve release evidence separately. Exclude usernames, absolute local paths and physical instrument serial numbers. Simulator results never establish real-hardware compatibility.
