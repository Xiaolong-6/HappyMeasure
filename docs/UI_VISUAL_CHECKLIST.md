# UI Visual Smoke Checklist

Run this manually on Windows before handing the release candidate to another user. This checklist is visual/responsive only; functional smoke belongs in `MANUAL_SMOKE_TESTS.md`.

1. Launch `Run_HappyMeasure.bat`; confirm the top connection bar, central workspace and bottom controls render without overlap.
2. On a wide display verify all eight right-side commands appear with no More button. Shrink to 760 × 500. Check that More includes only missing destinations. Open it, then widen the window. Each command must remain accessible exactly once. Escape and an outside click must dismiss the menu. Check that both units and STOP stay visible with More open.
3. Test a short/low-height window and common Windows scaling. Settings/Sweep content must remain reachable by scrolling.
4. Enable developer tools, run UI Diagnostics, return to Settings, and confirm both UI/Hardware Diagnostics actions remain reachable.
5. Change UI scale through representative small/default/large values and confirm labels, entries, buttons and scrollbars do not overlap.
6. In Time choose Custom and open its tab. Boolean controls must be visually paired with their own labels; dependent controls such as Filter count must not look active when disabled.
7. Resize the plot area narrowly; view/global controls should wrap or remain reachable rather than disappear offscreen.
8. Run a long simulator Time trace. The live line should update smoothly without obvious full-canvas flashing or rapidly jumping axes/ticks.
9. With Time `Last N`, confirm the live plot shows the rolling window; after completion confirm the stored trace can display the full run and Auto markers do not create a dense marker cloud.
10. Right-click a Time plot and confirm Time display settings are in the plot context, not the Columns menu.
11. Check that Columns affects only the trace table. Select Linear and Log together and verify readable axes and matching cursor positions at a common sample.
12. Open `Log`; controls remain at the top and log text fills the available panel with its own scrollbar.
13. Open the HappyMeasure Pages hub at desktop and mobile widths; the primary actions remain visible, cards do not overflow, and both browser analysis links are clear.
14. At 1360 × 820, verify that Setup and the selected trace share the screen. Edit step and compliance and compare the two columns under Key changes. Expand, Dock, Hide setup and resize to 760 × 500. Check the draft, axes and STOP location.
15. Check the Time history input in Dark mode and verify that the range readout distinguishes unmonitored, configured and recorded values. Open Details and check the settings identify the displayed result.

For automated gates, follow `RELEASE_CHECKLIST.md`; do not treat this visual checklist as a substitute for CI or hardware validation.
