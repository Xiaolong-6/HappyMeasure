# HappyMeasure desktop design

Design for a researcher using a Windows PC beside an instrument. A quick glance should identify the connected target, output state, measured trace and next program. Preserve the separation between those four facts. Read the [control and interaction rules](docs/UI_STYLE_GUIDE.md) before changing any desktop surface.

## Workspace

Use one command bar, one instrument strip, a flexible chart with a docked editor or monitor, one trace list and a fixed action row. Keep the two columns aligned with `--panel` and `--bench-inset`. Give the chart the remaining width. Do not frame each measurement in its own card. Keep plot tools attached to their axes and reserve space for units. Align values by their baselines and right-align comparable numeric columns.

| Space available | Behavior |
| --- | --- |
| 800 × 600 minimum test case | Keep signed values, output and Stop on screen. Fit the Step fields, Device and Comment. Scroll longer forms inside their own pane. |
| Up to 980 CSS px wide | Use the compact 302 px dock and 12 px edge inset. Move trailing commands into More based on their measured width. |
| 981–1280 px | Use the fluid dock and 16 px inset. Show the ratio from 1200 px when the plot layout permits it. |
| Above 1280 px | Use a 20 px inset. Widen the dock on displays at least 1900 px across. Keep the chart flexible. |
| Short viewports | Compact vertical gaps before hiding controls. A menu dialog owns one scroll area and keeps its title and live Stop accessible. |

Use the **available pane width** for chart controls, including when a source preview is beside the chart. Compact mode is a desktop layout. Phone breakpoints belong to the separate web hub.

## Shared dimensions and color

[Tokens](desktop/src/tokens.css) own common dimensions, colors and both themes. [Base styles](desktop/src/style.css) apply them to shared controls. Use the existing semantic variable for every new control. Extend the scale deliberately if no available value works. Avoid ad hoc overrides for one page. Chart coordinates, responsive readout sizing, hairlines and intrinsic icon geometry have separate constraints.

| Role | Token choice |
| --- | --- |
| Spacing | Prefer 4 px steps. Use `--space-2` or `--space-6` for tight relationships, 8 for related fields, 12–16 between groups, 20–32 between regions. |
| Actions | `--control-default` (32) for standard buttons, `--control-large` (36) for run actions, `--control-compact` (28) for secondary commands, `--control-tight` (24) for dense tools. |
| Corners | `--radius-small`, `--radius-control`, `--radius-panel`, `--radius-dialog` (4, 6, 8, 12). Reserve shadows for floating content. |
| Text | Inter with tabular digits. Use caption (12), body (13), value (14), section (16) and title (18) roles. Reserve micro (11) for secondary labels. Keep the user's text scaling and JetBrains Mono for readings. |
| State | Use `--ink`, `--mid`, `--muted` on theme surfaces. Use `--teal` for emphasis, `--action` for Start, `--stop` for Stop and `--error` with a readable explanation for errors. Pair every state with text. |

Keep Lucide icons, visible focus rings and keyboard hints. Use the shared command registry, dialog shell, tooltip layer, form components and chart controllers first. Evaluate an established library before implementing a new general-purpose primitive. Check keyboard behavior, WebView2 compatibility, maintenance and bundle cost. Preserve native dialogs, measured-data semantics and run-specific controls.

## Measurement rules

- Never animate digits or reconstruct samples from display pixels. Keep signs, prefixes, readback provenance, limits and pause state legible. Retain the last value when paused.
- Keep **Stop** reachable during launch, acquisition, Focus and dialog use. A tooltip or toast cannot be the only indication of unknown output or a write failure.
- Keep recorded data, live status and editable drafts separate. Labels do not invalidate a valid plan. Preview and restore must never enable output.
- Show durable progress separately from the received sample count. A recovery batch is a partial copy. A complete CSV requires a successful final write.
- Follow the [visual review procedure](.agents/skills/happymeasure-frontend/SKILL.md) and review actual screenshots after every desktop UI change.

## Design references

The workspace applies [Fluent 2 layout](https://fluent2.microsoft.design/layout) for grouping and alignment and [Carbon spacing](https://carbondesignsystem.com/elements/spacing/overview/) and [tables](https://carbondesignsystem.com/components/data-table/usage/) for dense data. The local tokens settle differences between scales.
