# Release Checklist — HappyMeasure

Use this checklist from a clean release candidate after feature freeze. Select the public release identity explicitly before the final screenshot/package pass; do not infer it from an arbitrary development build number.

## 1. Identity and tree hygiene

Before tagging:

```powershell
git status --short
git log --oneline -8
```

Confirm:

- `src/keith_ivt/version.py` and `pyproject.toml` agree with the desktop npm and Cargo manifests and both lock files under the [version policy](VERSIONING.md);
- if `tools/release/RELEASE_FREEZE_MARKER` exists, the Python runtime and package match its exact value;
- while a freeze marker exists, screenshot/documentation/packaging/release-only commits preserve that frozen identity instead of incrementing the beta serial;
- no generated/runtime folders, local helper scripts, logs, hardware-smoke artifacts, `build/` or `dist/` are committed;
- no workstation-specific absolute home paths, usernames or physical instrument serial numbers are present in tracked text;
- `docs/RELEASE_NOTES_NEXT.md` describes the selected release scope accurately.

## 2. Automated source validation

Install developer dependencies:

```powershell
python -m pip install -e ".[dev]"
```

Run:

```powershell
python tools\release\check_version_sequence.py --base HEAD^ --head HEAD
python -m compileall -q tools\release
python -m black --check src tests tools\release
python -m ruff check src tests tools\release
python -m mypy src/keith_ivt src/happymeasure
python tests\run_full_validation.py
```

The local Python runner combines both domains with core coverage in one pass. Use `--separate-domains` to investigate order dependence. For the selected commit check the [CI matrix](VALIDATION_STATUS.md#automated-gates), including 95% core coverage and both 90% desktop thresholds, the React unit and simulator tests and the Rust build.

## 3. Desktop simulator/UX and screenshots

Check the simulator results for launch and Stop, stable record-label edits, Time history, interrupted polling, migration, trace export and recovery.

Review the `visual-review` artifact in both themes. Browser tests simulate the Device Manager and driver links. Check these actions separately in the Windows build using [First serial connection](REACT_DESKTOP.md#first-serial-connection).

Run the [manual desktop checks](MANUAL_SMOKE_TESTS.md) for the editions being shipped. Use **Actions → Refresh release screenshots** on the candidate. It stages React simulator captures in `desktop/test-results/readme/` and uploads them for review. Compare them with the packaged UI. Update stale source images under `docs/screenshots/` only after review, then verify the exact final commit again.

- `happymeasure-hardware.png`
- `happymeasure-sweep-result.png`
- `happymeasure-front-panel-popup.png`

Screenshots document appearance only. Do not include usernames, private paths, physical serial numbers or unrelated desktop content in captures.

## 4. Hardware evidence

Review [historical evidence](VALIDATION_STATUS.md). Changes to serial I/O, source-output safety, acquisition sequencing or cleanup require the relevant [hardware validation](HARDWARE_VALIDATION_PROTOCOL.md) before release. Current serial changes still need fresh no-DUT checks. Documentation or package-only changes do not by themselves require another bench session.

The historical MODEL 2401 session did not test a passive load, quantitative accuracy or arbitrary DUTs.

## 5. Windows portable package CI

For an installed desktop update, also follow the [update signing checklist](WINDOWS_INSTALLER.md#prepare-a-signed-update). Verify the installer, its version-bound signature, the update feed and the existing installed version's trust key together. Test the upgrade from the previous release in a disposable Windows profile. A green build by itself does not publish an update.

The `Windows portable package smoke (Python 3.12)` job runs on pushes to `main` and `test/windows/**` after the source, shell, workflow, acquisition and visual gates pass. Signing requires a green **main push** for the exact release commit. The job:

1. assembles the application from the same run’s tested shell, simulator evidence and freshly frozen engine;
2. audits package structure, forbidden local/runtime content and private identifiers;
3. smoke-launches the frozen executable without relying on the source entry point;
4. tests the installer and verifies the disposable signature with the compiled Rust suite; and
5. uploads the versioned ZIP, setup executable and `release-artifacts.json` with sizes and SHA-256 for both files. Use this same main push for manual signing.

To reproduce the portable build and audit locally, use the commands below. The [installer and update checks](WINDOWS_INSTALLER.md) run separately.

```powershell
.\tools\build\Build_Portable_Windows_App.ps1
python tools\release\audit_portable_artifacts.py --dist dist --manifest dist\release-artifacts.json
```

Never publish an older locally cached ZIP when a newer commit has been selected. Use artifacts built from the exact final commit.

## 6. Release publication

After release approval and validation of the exact selected commit, use the [publication workflow](WINDOWS_INSTALLER.md#publish-an-approved-update) for installed updates. It creates the tag and publishes the verified assets. Keep runtime, package, artifact and tag identity consistent. Never reuse an already published version for different source and never replace an existing release asset with a different binary while pretending it is the same build.

If a release freeze is active, keep the marker until publication and post-download verification are complete.

## 7. Post-release

- download each uploaded artifact to a fresh folder and verify filename, byte size, SHA-256 and version identity;
- test update detection from the previous public release;
- verify offline update-check failure is non-blocking;
- keep final release evidence in the GitHub Release/changelog, not a workstation-specific path in source documentation;
- confirm the publication log reports `HM_PUBLIC_UPDATE_OK` before any requested cleanup of the previous release. Publication leaves earlier releases and tags in place.
- If a freeze was active, remove its marker and resume normal numbered beta development in a dedicated transition commit. Use `[release-version]` for that one transition when the frozen public identity is not a numbered beta serial.
