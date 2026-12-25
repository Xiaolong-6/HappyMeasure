# HappyMeasure 1.2b36 · development

## Measurement integrity

- Both meters distinguish the last valid reading from a live value during overflow. Interrupted Time files retain skip counts through the last valid batch.
- If the identified meter cannot confirm output off at connection or Start, review the warning and check the instrument before continuing.
- A delayed backup leaves the original readings available for a separate CSV save. A replacement engine invalidates previous trace handles.
- SMU import checks channels and row units together. Workspace comparisons keep their original sign. A/B statistics flag uncertain percentages and varying source voltage. Time analysis and cursor selection handle threshold equality, repeated timestamps and steep curves.

## Previous desktop additions

HappyMeasure can recover saved portions of interrupted Time runs and reopen experiment workspaces. Compare forward and reverse sweeps, measure dark and light current, inspect sampling gaps and export batch statistics. Press Ctrl+K to find a tool. New SMU file imports are for offline analysis only.

## Analyze measured data

- Use A/B on a Time record to inspect an inclusive interval. On current measurements, assign separate dark and light intervals to calculate photocurrent.
- In Linear, open Shared X to compare the two legs of a return sweep. Read the signed reverse minus forward difference at matching source values or copy a table of the matching samples.
- Open Analysis to review interval percentiles and locate unusually long gaps. A gap alone does not establish missing samples. Batch summary exports one row per selected trace or a full readings CSV.

## Save a workspace or import a table

- Restore → Workspace saves readings and plot choices in an .hmwork file. Preview before adding copies. Replacing the next program requires a separate choice. The instrument connection stays unchanged.
- Restore → Instrument CSV maps columns and units from an external SMU table. The new import labels do not enable additional hardware drivers.

## Recover interrupted Time measurements

- With automatic backup enabled, Time runs periodically save complete batches in the background. Monitor shows how many readings are on disk and how many are pending. A delayed or failed write produces a warning even in Focus.
- After unexpected termination, check output at the instrument. Choose **Review backups** or open **Restore** and search for **Interrupted**. Preview the saved portion and export it as CSV. Recovery keeps the original readings through the last valid batch and leaves the instrument alone.
- Pending readings can be lost. There may be no usable file if the first write failed. The normal final CSV format and the Stop behavior are unchanged.

## Desktop and updates

- Aligned the meter, editor, monitor and run controls. Both themes now share control sizes, spacing, focus outlines and dialog styles.
- **About** shows the running build, the last version returned by the update feed and the last check time. If a check fails, the previous version remains visible for reference. Retry or open GitHub Releases directly.

See [error recovery](ERROR_RECOVERY.md) for limitations and [validation status](VALIDATION_STATUS.md) for the separate software and instrument checks.
