# Desktop visual checks

Read the [desktop design](../DESIGN.md) and [interaction rules](UI_STYLE_GUIDE.md). Run the workflow, acquisition and visual passes from [desktop validation](REACT_DESKTOP.md#test-and-reproduce). Keep generated images in the test artifact.

## Review by operator task

Apply the accessibility, performance, theme and responsive layout checks from the [Impeccable audit approach](https://github.com/pbakaus/impeccable). Use the actual simulator captures and rerun the failing interaction after a correction. The checks below run in the HappyMeasure harness. They require no design plugin at runtime.

| Priority | What to examine | Evidence |
| --- | --- | --- |
| P0 | A dialog, hint or long label obstructs Stop, output review or the operator's recovery choice | Check button centers and keyboard behavior during launch, measurement, pause, scrolling, recovery and update review. |
| P1 | Readings, units, warning text, A/B endpoints or export scope can be misread | Compare the table with the raw fixture. Inspect signed values, full rows, focus, selected traces and pause flags at compact and wide sizes. |
| P2 | Contrast, overflow or inconsistent spacing impairs use | Check the light and dark screenshots, long labels, muted text, disabled controls and the compact editor. Review the shared token contrast tests. |
| P3 | Repeated dimensions drift from the scale or an explanation is stale | Use the shared tokens, update help and repeat the specific workflow. |

At 800 × 600, expand **First-time setup** by keyboard under **Serial instrument**. Check the entire guide fits between the fixed title and actions, including driver links. Check that switching to **Simulator** hides the guide. The browser fixture simulates native calls and blocked launches. Check **Open Device Manager** and the vendor links separately on Windows using the [first connection guide](REACT_DESKTOP.md#first-serial-connection).

Check the header and More, all setup modes, monitor and plot controls, the trace list and dialogs, presets, import and restore, workspace, analysis and comparison, log, settings, About, keyboard commands and connection fixtures. Inspect the separate meter in the acquisition and workflow evidence. Keep high-frequency data updates independent of hover state. Compare engine, renderer and CSV counts under a renderer stall.

## Reading the evidence

- `npm run visual` writes `visual-matrix.json` and PNGs for light and dark themes. Widths are 800, 1024, 1280, 1366, 1536 and 1920 CSS pixels. More appears only at widths that need it. Update fixture versions and serial responses are synthetic.
- `visual-audit.json` records help anchors per state. A placement probe measures the rendered text, checks screen bounds and keeps the run controls clear. Covered and offscreen anchors are reported separately. Inspect any case with no safe placement. Probe counts are repeated observations across sizes and themes.
- `tooltip-cases.mjs` enumerates shared definitions and representative inputs to dynamic factories. The workflow renders these variants in both themes and tests the center and corners at two viewport sizes. Real pointer, focus, Escape and disabled-control checks are separate. Arbitrary user text and every possible fault message cannot be exhaustively enumerated.
- `desktop-colors.test.mjs` checks named text and surface pairs. Review actual disabled controls, focus styling and overlays in the screenshots as well.
- Use [native Windows layout and keyboard checks](MANUAL_SMOKE_TESTS.md#layout-and-keyboard) for actual display scaling and native dialogs. Simulated pixel density applies only to Chromium rendering.

## Tooltip positioning decision

Keep one shared tooltip layer. Place a hint in its owning popover or dialog and prefer the side of the editor. Reserve the actual run-control rectangle even when a hint is inside a different layer. Dismiss on scroll outside the tooltip. Observe only the active anchor and tip.

The [Floating UI positioning API](https://floating-ui.com/docs/computePosition) is a viable option for future anchored menus. In an isolated Chromium comparison with 45 synthetic layouts, the standard bottom placement with offset, flip and shift overlapped the protected controls in six cases. Reserving 66 px along the full lower edge cleared all 45, as did the current rectangle-aware rule. The experiment used 800 × 600, 1366 × 768 and 1920 × 1080, five anchors and three tip heights. A full-width reservation is too conservative beside the controls and does not describe the Stop row inside a dialog. Keep the existing behavior and avoid adding a runtime dependency. Reassess for nested floating menus or scroll-following anchors that would benefit from [automatic updates](https://floating-ui.com/docs/autoUpdate).
