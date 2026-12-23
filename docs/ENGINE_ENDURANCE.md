# Desktop engine endurance checks

Run these optional checks from the repository root with the project installed in editable mode. Each command creates an isolated in-process [desktop session](REACT_DESKTOP.md) and a temporary backup folder. The CLI accepts only a scenario and a positive integer. No physical instrument or serial port is needed.

```sh
python tools/validation/engine_endurance.py cycles 200
python tools/validation/engine_endurance.py scale 1000000
python tools/validation/engine_endurance.py soak 300
```

| Scenario | Size | What the check exercises |
| --- | --- | --- |
| `cycles` | Run count | Alternate a completed three-point Step scan and a continuous Time Fast run stopped after readings arrive. Keep every trace in the session. Check the terminal state, simulated output off, automatic backup and CSV export for every run. |
| `scale` | Row count | Import a generated voltage-source CSV. Check every received sample against its original row, replay every page and compare the export with the full poll stream. This exercises a large stored trace independently of acquisition speed. |
| `soak` | Active seconds | Use the Time Fast timing simulator. Pause once near the start, verify that the count stays fixed after acknowledgement, resume, finish the active duration and compare the backup and export with the acquired readings. |

A successful run prints one JSON object. A failed check exits with an error. For a longer trial, set the soak duration to 28800 for eight hours or 86400 for a day. Redirect standard output to a JSON file outside the repository. During acquisition, progress is written to standard error every minute. Allow additional time for backup, export and verification. The tool removes its temporary files.

The CSV check hashes the ordered data rows with normalized line endings after formatting elapsed times to 17 significant digits and source and measured values to 12. It checks row count and terminal state separately. The soak test also compares pause metadata. Gap statistics exclude the interval spanning the pause. A long interval alone cannot establish data loss. Stop timing includes polling and the backup attempt.

Memory use grows with trace length. Allow space for the full in-memory trace, the CSV text and temporary copies before starting a long run. The peak process memory reading includes the test harness and is reported in MiB where supported. Results cover the Python session and simulator only. Separate checks cover the pipe, graphical desktop, packaged executable and [physical hardware](HARDWARE_VALIDATION_PROTOCOL.md).
