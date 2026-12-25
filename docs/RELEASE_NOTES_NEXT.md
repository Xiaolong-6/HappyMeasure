# HappyMeasure 1.2b39 · development

Compare forward and reverse sweeps, export pairs and exclude pause intervals from timing statistics. Review the verified instrument and fixed-range limits before Start. Serial profiles add 2400-LV and 2425 with model-specific DC checks. Physical validation is pending. Fast and Custom still require MODEL 2401 or the simulator.

## Review a measurement

- Open Analysis → Sweep pairs to compare measured values at matching source settings. The difference is reverse minus forward. Unmatched readings are never interpolated.
- In Analysis → Time intervals, check recorded pauses and the number of affected intervals separately. Excluding pause intervals changes the statistics only. Locate still leads to the original readings.
- Review the summary in About when a newer signed update is available. The release workflow checks for missing or stale summaries.

## Compatibility

Check the [model and ranges](HARDWARE_DRY_RUN_GUIDE.md) before applying settings from a different instrument. The 2430 profile requires DC mode. For recovery limits see [Error recovery](ERROR_RECOVERY.md). For simulator and physical checks see [Validation status](VALIDATION_STATUS.md).
