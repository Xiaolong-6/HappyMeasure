# HappyMeasure 1.2b40 · development

Compare the same elapsed interval across Time traces and export the original sample ranges and statistics. The desktop also improves compact controls, contextual help and the distinction between an expected stop and a fault. This development build includes sweep comparisons and the additional serial profiles from 1.2b39. Physical validation is pending.

## Review a measurement

- On a Time trace, place A and B, then choose **Stats → Compare traces**. In the compact layout the button reads **Compare**. Review the rows and choose **Interval CSV**.

- Open Analysis → Sweep pairs to compare measured values at matching source settings. The difference is reverse minus forward. Unmatched readings are never interpolated.
- In Analysis → Time intervals, check recorded pauses and the number of affected intervals separately. Excluding pause intervals changes the statistics only. Locate still leads to the original readings.
- Review the summary in About when a newer signed update is available. The release workflow checks for missing or stale summaries.

## Compatibility

Check the [model and ranges](HARDWARE_DRY_RUN_GUIDE.md) before applying settings from a different instrument. The 2430 profile requires DC mode. For recovery limits see [Error recovery](ERROR_RECOVERY.md). For simulator and physical checks see [Validation status](VALIDATION_STATUS.md).
