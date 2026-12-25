# HappyMeasure 1.2b34

## Recover interrupted Time measurements

- With automatic backup enabled, Time runs periodically save complete batches in the background. Monitor shows how many readings are on disk and how many are pending. A delayed or failed write produces a warning even in Focus.
- After unexpected termination, check output at the instrument. Choose **Review backups** or open **Restore** and search for **Interrupted**. Preview the saved portion and export it as CSV. Recovery keeps the original readings through the last valid batch and leaves the instrument alone.
- Pending readings can be lost. There may be no usable file if the first write failed. The normal final CSV format and the Stop behavior are unchanged.

## Desktop and updates

- Aligned the meter, editor, monitor and run controls. Both themes now share control sizes, spacing, focus outlines and dialog styles.
- **About** shows the running build, the last version returned by the update feed and the last check time. If a check fails, the previous version remains visible for reference. Retry or open GitHub Releases directly.

See [error recovery](ERROR_RECOVERY.md) for limitations and [validation status](VALIDATION_STATUS.md) for the separate software and instrument checks.
