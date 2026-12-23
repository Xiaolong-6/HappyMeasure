# Next release — Draft

## Desktop measurement workspace

- Rebuilt the main window around the measurement plot. Review recorded traces while keeping the next program and its compliance visible. Open a full-width editor to change or discard draft settings.
- Preview Step, Time and Adaptive source programs. Check the selected terminal and sense wiring in Hardware. Inspect two monotonic sweeps at common measured source values in Linear and Log.
- Kept the measurement engine, driver protocol, saved data format and output cleanup paths unchanged. The desktop validation scope is described in [validation status](VALIDATION_STATUS.md).

## Live measurement display

- Fixed alternating blank and visible Time plots when Auto hides markers or Markers is Off.
- Refresh the readouts once per UI batch while retaining every sample. Pause failed live rendering until an explicit redraw so repeated errors do not keep clearing the plot.

## Web project hub and Map Reconstruction migration

- Added a lightweight static HappyMeasure project hub for GitHub Pages.
- Added direct launch links for the independently deployed Map Reconstruction and IV Fitter browser applications.
- Retired the legacy desktop Map Reconstruction application from the HappyMeasure repository, including its Qt source, tests, optional dependencies, launcher, packaging path, release screenshots and active owner documentation.
- Future Map Reconstruction development and deployment belongs to `Xiaolong-6/HM-Map-Reconstruction`.
- Simplified HappyMeasure CI/release packaging back to the desktop measurement application plus the static Pages hub.
- Added a Pages workflow that validates local links/assets on pull requests and deploys `web/` from `main`.

Add only changes intended for the next public release. Published 1.2b details belong in `CHANGELOG.md` and the immutable GitHub Release record.
