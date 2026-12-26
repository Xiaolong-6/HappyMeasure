# HappyMeasure desktop design

Each edition should make three things obvious. Which instrument is connected? Which result is displayed? What will Start execute?

## Shared principles

- Keep connection and output status tied to the active instrument, even when viewing a historical trace. Label the simulator clearly. A wiring diagram describes the selected configuration and cannot verify leads.
- Keep the measured value, source, sign, units and provenance legible in both themes. Distinguish a source setting from readback and a configured range from live telemetry. Keep the last reading visible while paused. A configured compliance limit alone cannot establish that the instrument tripped.
- Separate the next draft from the selected trace. A source preview shows programmed setpoints in acquisition order. Use elapsed time for a hold and sample index for sweeps. Count the return leg and show the turning point once. Never predict a DUT response from the draft.
- Connect every numeric field to a quantity and unit. Keep compliance visible. Disable dependent controls clearly and preserve focus and text when layouts change. Use text as well as color for state.
- Give the plot the remaining workspace. Label the draft **Next run**. Use one persistent count and mean rate during acquisition, at the top of Monitor or in the footer when Monitor is hidden. Allow explicit expansion of the record list. Keep per-view axis and comparison tools in the plot heading, clear of the curves. A trace's visibility, selection and export scope are separate choices. Keep the full acquired count available during zoom and windowing. Display reduction must leave saved data intact.
- Keep Stop reachable outside the scroll area. Let trailing commands move into More only when they no longer fit. Keep dialog and log content accessible by keyboard and scrolling.

## React installed and portable

Use Plot, Setup, Presets, Restore, Analysis, Log, Settings and About in workflow order. Keep **Open in separate window** beside Enlarge. Place terminal and sensing controls in Instrument setup and Comment below Device. Keep the program comparison beside the recorded result when there is room. At narrow widths preserve selection when switching surfaces. See the [React guide](REACT_DESKTOP.md) for current controls and hint behavior.

Keep view choices on the left of the plot toolbar and tools on the right. Adapt the controls to the width of the measured pane, including a split with Next program. Use a single expandable legend across views. Retain the numbered key when a narrow layout abbreviates names. Focus can reclaim panel space only while the meter, output status and run controls remain available.

Show **First-time setup** only for **Serial instrument**. Expanding it must leave the port and baud rate unchanged and must never open a port, external page or utility. Label the Windows port description separately from the verified instrument identity. Keep driver links and **Open Device Manager** explicit user actions.

Fit the Step inputs and both record fields into the available height at 800 × 600, including an open More row. Keep mode selection and draft comparison reachable when a longer form needs scrolling.

Treat Device, +1 and Comment as record edits. Keep the validated source preview and Start state stable for valid text changes. A change to a measurement parameter or wiring requires a new plan. Keep label validation visible without sending each keystroke to the measurement engine.

See [runtime boundaries](ARCHITECTURE_CURRENT.md) for ownership and [manual smoke tests](MANUAL_SMOKE_TESTS.md#layout-and-keyboard) for visual and interaction checks.

## Dialogs, menus and evidence

Use the shared dialog shell for trace tools, comparisons, file review, recovery and output review. Give each tool a Lucide icon in `desktop/src/menuPages.ts` and set `--sheet-width` for compact forms. Keep the title, close control and live Stop outside the scrolling content. Numeric data columns align to the right, with units in the heading. Keep long trace names readable even when the paging controls need a second line.

When **More** is open, arrows move between available commands and Home or End jumps to an edge. Escape returns focus to **More**. Closing a dialog opened from this row should put focus back on **More** even though the row has closed.

Run `npm run visual` from `desktop` to capture both themes. The `test-results/visual/visual-matrix.json` manifest lists each screenshot, its CSS viewport and its emulated Chromium device scale factor. Every named matrix state spans both themes and six sizes except **More**, which appears when commands no longer fit. The matrix includes secondary tools, hover help and live Stop during scrolling. Images with `Fixture` in the name use isolated transports for serial review, recovery, update and fault states. The [visual checklist](UI_VISUAL_CHECKLIST.md) distinguishes actual interactions from placement calculations. Inspect the screenshots for readability and follow the [manual checks](MANUAL_SMOKE_TESTS.md) for native scaling and the separate panel.
