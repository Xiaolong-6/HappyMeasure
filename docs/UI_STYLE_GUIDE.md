# HappyMeasure desktop design

Each edition should make three things obvious. Which instrument is connected? Which result is displayed? What will Start execute?

## Shared principles

- Keep connection and output status tied to the active instrument, even when viewing a historical trace. Label the simulator clearly. A wiring diagram describes the selected configuration and cannot verify leads.
- Keep the measured value, source, sign, units and provenance legible in both themes. Distinguish a source setting from readback and a configured range from live telemetry. Keep the last reading visible while paused. A configured compliance limit alone cannot establish that the instrument tripped.
- Separate the next draft from the selected trace. A source preview shows programmed setpoints in acquisition order. Use elapsed time for a hold and sample index for sweeps. Count the return leg and show the turning point once. Never predict a DUT response from the draft.
- Connect every numeric field to a quantity and unit. Keep compliance visible. Disable dependent controls clearly and preserve focus and text when layouts change. Use text as well as color for state.
- Give the plot the remaining workspace. A trace's visibility, selection and export scope are separate choices. Keep the full acquired count available during zoom and windowing. Display reduction must leave saved data intact.
- Keep Stop reachable outside the scroll area. Let trailing commands move into More only when they no longer fit. Keep dialog and log content accessible by keyboard and scrolling.

## React installed and portable

Use Plot, Setup, Presets, Restore, Log, Settings and About in workflow order. Keep **Open in separate window** beside Enlarge. Place terminal and sensing controls in Instrument setup and Comment below Device. Keep the program comparison beside the recorded result when there is room. At narrow widths preserve selection when switching surfaces. See the [React guide](REACT_DESKTOP.md) for current controls and hint behavior.

## Classic Tk

Use the shared palette and named ttk styles, a dark instrument display and a separate action bar. Preserve the Setup draft and focus through Expand, Dock and Hide. Discard rolls back the edit visit. A confirmed trace deletion is independent. Show changed fields under Key changes, the active program during acquisition and the draft under Next run when idle.

Keep Fit, Save plot and Options next to the views. The plot context menu owns limits, units, markers and refresh cadence. Columns affects only the trace table. Plot exports omit transient hover labels.

See [runtime boundaries](ARCHITECTURE_CURRENT.md) for ownership and [manual smoke tests](MANUAL_SMOKE_TESTS.md#layout-and-keyboard) for visual and interaction checks.
