# HappyMeasure desktop design

The operator should be able to answer three questions at a glance. Which instrument is connected? Which measurement am I looking at? What will Start execute?

## Three stable regions

- Keep the hardware button and current output command status on the left. Order commands on the right by common workflow. In React, Plot, Setup and Presets precede Restore and Log, then Settings and About. Keep the separate-window command beside Enlarge in the meter strip, including in compact layouts. Show More only when commands overflow and never repeat visible commands in it. Show Simulator explicitly when connected to the simulated instrument. A historical trace cannot change connection status. Keep terminal and sensing controls in Instrument setup. Keep Device above Comment in the editor. The selected wiring diagram illustrates the chosen terminal and sense settings. It cannot verify the physical leads.
- Give the plot the remaining width beside Setup. Expand uses the full width for editing. Dock restores the adjacent plot with the same fields and focus. When the window is too narrow, switch between the two surfaces. Start focuses the graph. Use the Traces chevron or drag the horizontal divider to reclaim plot area.
- Keep the bottom bar outside the scrolling region. Next run shows the draft device, source direction, sweep or hold, compliance and timing. During acquisition the bar shows the active program. Keep Edit setup, Start, Pause/Resume and STOP in a predictable order. Put controls on a second row before they run out of space.

## Readings and setup

- Title the plot with the active device or selected trace. Put the measured quantity beside its source, with units on both values. Identify recorded data, a paused hold and incomplete results in text. Keep a last reading visible while paused. Details describes the displayed result. Label the initial range of recorded data. Show live telemetry only if available and label the compliance setting without inferring a trip.
- Edit setup opens the draft. Hide setup keeps edits. Discard rolls back this visit to the editor. Switching source direction or sweep type can independently require a decision about existing traces. A confirmed deletion cannot be undone by Discard.
- Place Key changes below the source preview when selected trace and next program differ. Keep trace ID and next run in separate columns. The comparison covers common fields only.
- Pair every numeric input with a quantity and unit. Keep compliance visible across Step, Time and Adaptive. Group ranges and timing separately. In Time, expose Custom controls only where supported by the selected acquisition profile. Keep related checkboxes and labels together and visibly disable dependent fields.
- Draw the source program in acquisition order. Default to a compact preview for Step and Time and show the full waveform for Adaptive. Allow either presentation in every mode. Use point index for sweeps and elapsed time for a hold. Distinguish the forward count from the full round trip. Never draw a predicted DUT response in the editor.

## Plot and trace controls

- Linear, Log, V/I, dV/dI and Time select views. Keep Fit, Save plot and Options next to the views. Options and the plot context menu own limits, units, markers and refresh cadence. During Time acquisition expose All data and Last N points beside the plot. Always show the full acquired count.
- Use matching trace colors in the list and plots. Selection determines which recorded run is described. Visibility determines which lines are drawn. Inspect comparable monotonic sweeps at actual sampled source coordinates. Keep the signed difference on Linear.
- Keep CSV import/export and Columns with the trace list. Columns changes the table only. Exporting a plot image must omit the transient hover label and restore details suppressed for a short display.

## Layout and accessibility

Use the shared palette and named ttk styles in both themes. Use a dark instrument display and a separate action bar with a high-contrast Start control and a red active STOP. Keep the primary reading prominent in both themes. Enlarge must leave both signs and units visible beside the More menu. Indicate state with words as well as color. Use tabular readouts and keep axis labels readable before adding repeated legends.

Size groups by their measured text. At small widths move trailing shortcuts into More, reflow fields and stack the Adaptive preview. Preserve focus and text in partially edited fields during resize. Keep tool pages scrollable and Log independently scrollable. Verify 760 × 500 and a wide desktop, including large fonts, with the [visual checklist](UI_VISUAL_CHECKLIST.md).

See [runtime boundaries](ARCHITECTURE_CURRENT.md) for data ownership and [manual smoke tests](MANUAL_SMOKE_TESTS.md) for functional checks.
