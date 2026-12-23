# Next release — Draft

## Live measurement display

- TIME Fast now runs acquisition and live rendering in separate processes. The live display can skip delayed updates while saved traces retain all acquired readings and their original times.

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
