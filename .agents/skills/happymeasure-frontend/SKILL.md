---
name: happymeasure-frontend
description: Use when creating, modifying or reviewing HappyMeasure desktop React screens, styles, charts, controls, dialogs or keyboard behavior. Includes simulator screenshots and visual regression checks.
---

# Review a HappyMeasure desktop change

1. Read the repository's AGENTS.md, DESIGN.md and docs/UI_STYLE_GUIDE.md. Identify the owning screen, its states and the relevant measurement invariants. Read docs/STATE_MACHINE.md for run controls.
2. Check desktop/src/tokens.css, shared components and existing workflows before adding a primitive. Keep all instrument I/O out of display code. Do not introduce a second theme, font pack or icon system.
3. Use a developer Python environment with requirements-engine.txt installed. From desktop, run `npm ci` if dependencies are missing, then `npx --no-install playwright-core install --only-shell chromium` unless CHROMIUM_PATH already points to a compatible binary. Set PYTHON to the interpreter when necessary.
4. Run `npm run build` and `npm run visual`. The latter uses a private simulator directory, interrupts a test engine and renders an actual restore, measurement and menu pages. Review the current run's PNGs in desktop/test-results/visual. Never use an operator's measurement, settings or device. Add a focused workflow for any affected state missing from the matrix.
5. Inspect alignment, clipping, units, contrast, keyboard focus, disabled controls and empty or error states in both themes. Compare small and large views. Check that long labels can be inspected, hidden commands move to More, and Stop, live values and output status stay usable. Run `npm test` for the integrated workflows. See docs/MANUAL_SMOKE_TESTS.md for native checks and the separate panel.
6. Fix visible defects and rerun affected checks. Report sizes, states, remaining limitations and test outcomes. Chromium device scale factors do not certify Windows scaling. Do not claim hardware, installer or overnight validation from these screenshots. Keep generated screenshots out of source control unless explicitly updating reviewed guide images.
