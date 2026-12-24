# HappyMeasure 1.2b29

Device and Comment edits now keep the measurement preview steady. The Windows desktop uses React and Tauri with the existing Python engine. Old settings, presets and CSV backups can still be imported.

## Desktop

- Windows now uses one React interface with the existing Tauri host and Python measurement engine. The [last Classic source](https://github.com/Xiaolong-6/HappyMeasure/tree/archive/classic-1.2b28) remains archived. Existing launch commands open the installed desktop or a complete local build.
- Typing a Device name or Comment and using **+1** keep the validated preview visible. Start captures the latest labels. Measurement settings and wiring still trigger validation.
- Numeric fields accept a wider range of SI prefixes and the Unicode minus sign in copied values. Wrong units and non-finite quantities are rejected.
- **Time → Run until stopped** continues to support a constant source with acquisition. There is no independent manual output switch.

## Data and installation

- Use [settings migration](SETTINGS_COMPATIBILITY.md) for old JSON settings, presets and CSV backups. Import leaves the original files unchanged. Previous JSON templates are no longer bundled.
- The package includes offline recovery instructions and corrected hardware guidance. Preflight verifies identity before sending OFF to a recognized target.
- Historical SQLite archives can be inspected read-only. Missing outcomes and settings remain unknown. New database rows preserve interrupted runs and event history. The normal CSV workflow is unchanged.
- Windows CI runs independent checks in parallel. Signing reuses the tested installer and verifies the exact commit and package hashes. Publishing an update still requires separate approval.

The desktop and serial paths still need a no-DUT check on the intended instrument. See [validation limits](VALIDATION_STATUS.md) before deployment.
