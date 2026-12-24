# HappyMeasure 1.2b30

Classic imports now list valid programs separately from skipped entries and show why each entry was skipped. Large Adaptive tables load without copying redundant Logic text. The desktop engine rejects legacy manual output requests. Archived readings remain available for review and export.

## Measurement and recovery

- Preview and Start accept Step, Time and Adaptive measurements. Legacy pulse confirmations cannot authorize output. **Time → Run until stopped** retains its normal measurement, Stop and shutdown checks.
- Review planned points and the active Adaptive expression before adding presets. A preset can be named `default_mode`. Import leaves the original files and connected instrument unchanged. See [settings migration](SETTINGS_COMPATIBILITY.md).
- The optional Python SQLite store now commits writes before changing its in-memory traces. Failed edits can be retried. The desktop CSV format is unchanged.

See [validation status](VALIDATION_STATUS.md) for the software checks and the remaining physical instrument checks.
