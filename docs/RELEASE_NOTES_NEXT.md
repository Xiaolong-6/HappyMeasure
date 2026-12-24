# HappyMeasure 1.2b33

## Desktop workspace

- Compare measured points across curves with **Shared X**, set axis limits in display or SI units, and save PNG, SVG or PDF charts.
- Locate the longest sample interval from Monitor or Details. Inspect the adjacent A/B readings and see confirmed pauses as breaks in Time plots.
- Keep live totals in Monitor or the footer when Monitor is hidden. During acquisition, Traces starts collapsed and restores its previous layout on completion.

- Choose **Focus** to enlarge the graphs while keeping the meter and run controls visible. Return with the same zoom, A/B readings and draft.
- Expand the legend to check full trace names and sample counts. Shared curve segments can show alternating colors. Axis labels adapt to small signals and narrow views. PNG captions wrap.
- Keep Device and Comment visible together on compact Step layouts. Find, compare and export traces from the reorganized record bar.
- Review the selected trace above the plot and check the next run below it. Dense Time plots show measured extrema while preserving original cursor indices and CSV rows.
- Search, duplicate, rename and compare presets before loading. Preview backups, filter by device and date and restore up to 24 files together with duplicate review.
- Search events by severity, category and trace. Copy individual details or save the complete retained log. Earlier plain-text entries remain readable.
- Find appearance, startup, plot, backup, update and migration controls under Settings. About brings together version, updates, the user guide, GitHub and the two web tools.

## Classic compatibility

Classic imports now list valid programs separately from skipped entries and show why each entry was skipped. Large Adaptive tables load without copying redundant Logic text. The desktop engine rejects legacy manual output requests. Archived readings remain available for review and export.

## Measurement and recovery

- Preview and Start accept Step, Time and Adaptive measurements. Legacy pulse confirmations cannot authorize output. **Time → Run until stopped** retains its normal measurement, Stop and shutdown checks.
- Review planned points and the active Adaptive expression before adding presets. A preset can be named `default_mode`. Import leaves the original files and connected instrument unchanged. See [settings migration](SETTINGS_COMPATIBILITY.md).
- The optional Python SQLite store now commits writes before changing its in-memory traces. Failed edits can be retried. The desktop CSV format is unchanged.

See [validation status](VALIDATION_STATUS.md) for the software checks and the remaining physical instrument checks.
