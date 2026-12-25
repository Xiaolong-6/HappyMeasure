# HappyMeasure 1.2b38 · development

Compare forward and reverse readings across a sweep and export the paired values as CSV. Time diagnostics count recorded pauses separately and let you exclude pause intervals from timing statistics. This build also improves compact layouts and checks release summaries before signing.

## Review a measurement

- Open Analysis → Sweep pairs to compare measured values at matching source settings. The difference is reverse minus forward. Unmatched readings are never interpolated.
- In Analysis → Time intervals, check recorded pauses and the number of affected intervals separately. Excluding pause intervals changes the statistics only. Locate still leads to the original readings.
- Review the summary in About when a newer signed update is available. The release workflow checks for missing or stale summaries.

## Compatibility

This build keeps the existing measurement engine and instrument restrictions. For recovery limits see [Error recovery](ERROR_RECOVERY.md). For simulator and physical checks see [Validation status](VALIDATION_STATUS.md).
