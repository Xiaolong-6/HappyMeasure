# HappyMeasure 1.2b26

Windows CI runs independent checks in parallel and reuses the tested installer for signing. The desktop interface and measurement engine are unchanged from 1.2b25.

## Changes in 1.2b25

The Windows app blocks accidental reloads in both windows. Open the separate meter beside Enlarge and adjust the current range directly under the live reading. About now links to the project repository, IV Fitter and Map Reconstruction. Set wiring once in Instrument setup. Loading presets and reusing traces keep that wiring. Device and Comment now have separate rows, with older Operator values preserved.

This development build is intended for evaluation. The new desktop and serial changes still require a physical no-DUT check on the intended instrument. The following notes include changes since the older public 1.2b build.

## Acquisition and recovery

- Kept Stop available during Start, bounded missing control replies and added recovery of readings after interrupted commands. The separate panel ages live readings by their last successful update.
- Bounded serial frames, rechecked identity before physical runs and verified protection after pre-enable pauses. A rejected Step setpoint leaves an error and the recorded prefix.
- Corrected scheduled Time endpoint counts, including 840 seconds at 35 ms. The plan shows the last scheduled reading.
- Protected unsaved traces on close, made classic recovery copies unique and preserved signed zeros and unknown historical settings in CSV round trips.
- Rejected ambiguous classic presets and nonnumeric Logic inputs. Validated display preferences on startup and aligned timing details with recorded settings.

## Desktop measurement workspace

- Added the [per-user Windows installer](WINDOWS_INSTALLER.md) and a single GitHub Releases update feed. Automatic checks run while idle and can be disabled. Installation requires user confirmation, a trusted version-bound signature, a clean session and successful engine shutdown.

- Added [contextual hints](REACT_DESKTOP.md#read-a-control-hint) on hover and keyboard focus for setup, commands, plot and trace tools, and the separate panel. Hints explain current NPLC, compliance units and unavailable actions. Escape retains its existing Stop behavior.
- Added a full-width instrument display with an Enlarge action and compact Step and Time previews. Long device names retain their distinguishing suffixes.
- Placed workspace commands on the right in workflow order. More holds only the commands that do not fit. Hardware and output state remain on the left.
- Refined form controls, trace actions, chart selection and comparison labels in both themes.

- Edit the next run alongside the selected trace on wider screens. Compare changed device and program fields, expand setup or collapse the trace list.
- Enter SI quantities, edit Adaptive segments as a table or text, and preview the programmed source. Large finite estimates prompt before allocation. CSV and preset quantities still use base units.
- Bounded the endpoint tolerance for tiny steps to avoid extra setpoints in Step and Adaptive programs. An increment that cannot advance the source value now fails validation.
- Fixed preset loading after Fast so stale delay and Custom settings cannot override the loaded program. Invalid units stay visible and block Start.
- Added direct Fit and Save plot actions, acquisition progress and explicit range provenance. See [validation status](VALIDATION_STATUS.md) for the scope of testing.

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
