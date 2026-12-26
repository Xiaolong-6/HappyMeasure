# Contributing

HappyMeasure is hardware-facing software. A change is not complete until operator-facing documentation and the relevant validation gate have been considered.

## Documentation rule

Every change must either update the owner documentation or explicitly state why no documentation change is needed. Use `docs/README.md` to locate the owner.

Do not create date-by-date handoff/test diary documents. Remove superseded instructions after preserving still-current contracts in their owner document.

Browser Map Reconstruction and IV Fitter are maintained in separate repositories; HappyMeasure owns only the project-hub links to those tools.

## Naming and compatibility

Use **HappyMeasure** in product labels and documentation. Keep attribution to upstream projects in the appropriate credits. Do not revive SMU-IVCV Studio, Keith-IVt Python or Keith-IVt as product labels.

- Public Python package/CLI namespace: `happymeasure`
- Legacy implementation namespace: `keith_ivt`
- Console scripts include `HappyMeasure`, `happymeasure` and `happymeasure-preflight`.

The Windows launchers, `python -m happymeasure` and `python -m keith_ivt` open the installed desktop or a local build. They do not install dependencies or start another UI. Use [preflight](docs/HARDWARE_PREFLIGHT.md) for controlled no-DUT sessions. Keep measurement APIs and import compatibility separate from desktop launching. The retired UI remains in [the source archive](https://github.com/Xiaolong-6/HappyMeasure/tree/archive/classic-1.2b28).

## Application boundaries

React edits the draft and displays readings. Tauri owns native windows, file access and the child process. The Python engine validates programs, owns the session and retains complete readings. Keep [old settings and CSV import](docs/SETTINGS_COMPATIBILITY.md) independent of any previous UI. Keep instrument commands and safety cleanup in the shared backend. See [architecture](docs/ARCHITECTURE_CURRENT.md).

## Version rule

Increment the beta serial exactly once per normal commit, including docs and tests. Update the Python runtime and package, plus both desktop manifests and both lock files. Match the title and opening summary in `docs/RELEASE_NOTES_NEXT.md` to the [update notes format](docs/WINDOWS_INSTALLER.md#prepare-a-signed-update). Follow [versioning and release freezes](docs/VERSIONING.md) for the mapping and the human-approved release exception. The [release checklist](docs/RELEASE_CHECKLIST.md) covers local and CI checks.

## Privacy/repository hygiene

Do not commit:

- `C:\Users\<real-user>\...`, `/home/<real-user>/...`, `/Users/<real-user>/...` or equivalent workstation-specific paths;
- physical instrument serial numbers;
- personal local directory layouts, logs, caches or hardware-smoke result folders;
- generated `build/` / `dist/` content.

Use relative paths, environment variables and synthetic hardware identifiers in tests/examples.

## Commit hygiene

Before committing at minimum:

```powershell
git diff --cached --check
python -m compileall -q src tests tools\release
python -m black --check src tests tools\release
python -m ruff check src tests tools\release
python -m mypy src/keith_ivt src/happymeasure
```

Run focused regressions for changed behavior. Shared hardware, state, settings, packaging or release changes require the broader validation in `docs/RELEASE_CHECKLIST.md`.

After committing, verify the new commit before pushing. The version checker reads Git history, so running this command before committing would check the previous change.

```powershell
python tools\release\check_version_sequence.py --base HEAD^ --head HEAD
```

## Regression-test discipline

- Prefer behavioral contracts over implementation-string assertions.
- Preserve tests for output-off, recovery, settings/file compatibility and scientific-data integrity.
- Remove/consolidate obsolete tests only when stronger coverage remains and the rationale is clear.
- Never lower the coverage threshold to close a release.

## Hardware

Automated/simulator tests are not real-hardware certification. Existing release-line hardware evidence is recorded in `docs/VALIDATION_STATUS.md`; rerun physical tests only when the changed boundary invalidates that evidence or the release owner explicitly asks for deeper bench validation.
