# Desktop engine endurance checks

Each run uses isolated temporary storage and synthetic data. The live checks select the timing simulator internally. No COM port, device discovery or external instrument is involved. These checks cover the Python [desktop engine](REACT_DESKTOP.md). Check the WebView, USB connection and [physical instrument](HARDWARE_VALIDATION_PROTOCOL.md) separately.

## Run on a Windows machine

Extract the entire portable package. Double-click `Run-8h-Simulator.cmd` to run a wall-clock simulator check. The console displays the location of a new report directory under `%LOCALAPPDATA%\HappyMeasure\validation`. Check the final result and the last progress entry. An interrupted or empty report cannot establish a pass.

For shorter checks and custom durations, use the console directly. In PowerShell open the folder containing `HappyMeasure.Engine.exe`. The console program runs directly without a Python installation. For a first check, run the 60-second command. Run either of the longer commands separately. Keep the computer awake for the full wall-clock test and allow extra time for backup, recovery and verification.

```powershell
.\HappyMeasure.Engine.exe --endurance soak 60
.\HappyMeasure.Engine.exe --endurance replay 28800 --progress replay-8h.jsonl > replay-8h.json
.\HappyMeasure.Engine.exe --endurance soak 28800 --progress soak-8h.jsonl > soak-8h.json
```

Choose new report filenames for each run. Shell redirection can replace an existing report. The optional progress file is created exclusively. If the current folder is read-only, save both files under a writable folder instead. Use `86400` in place of `28800` for a 24-hour trial.

## Run from source

Use a development installation from the repository root. The CLI and the packaged executable share the same implementation.

```sh
python tools/validation/engine_endurance.py cycles 200
python tools/validation/engine_endurance.py scale 1000000
python tools/validation/engine_endurance.py replay 28800
python tools/validation/engine_endurance.py soak 300
```

| Scenario | Positive size | Verification |
| --- | --- | --- |
| `soak` | Active seconds | Run Time Fast at the simulator's actual pace. Pause once, check for a stable count after acknowledgement, resume and finish the active duration. Verify simulated output off, completed status and the automatic backup against every poll. Restore in a new session and check the recovered rows, pause metadata and CSV export. |
| `replay` | Equivalent seconds | Generate 120 numeric rows per second of simulated elapsed time. Append to desktop storage, write a backup, restore in a new session, read every page twice and check each sample against its expected value. Check the backup and exported CSV. |
| `cycles` | Run count | Alternate a completed three-point Step scan and a continuous Time Fast run stopped after readings arrive. Retain all traces. Check terminal state, simulated output off, automatic backup and CSV export for every run. |
| `scale` | Row count | Import a generated voltage-source CSV using the full-text API. Check every received sample against its original row, replay every page and compare the export with the full poll stream. |

**Only a completed `soak` measures wall-clock endurance.** An eight-hour `replay` covers 3,456,000 rows and a 24-hour replay covers 10,368,000 rows. This exercises the data volume without waiting for a sampling clock. Replay skips the live worker, serial timing and per-reading host timestamp strings. Peak memory and throughput can differ from a live acquisition. Both modes retain the full numeric trace, release it before recovery and stream CSV verification from disk. Allow space in the system temporary directory for the backup and a second CSV file. For a 24-hour test at roughly 120 readings per second, plan on at least 1 GiB of free temporary space and additional memory for the trace.

## Measure the cost of incremental saving

Run `python tools/validation/fast_backup.py --seconds 60 --pairs 4` from a development installation. This makes eight separate Time Fast runs in fresh simulator sessions. Each pair uses the same fixed range and active sampling time with automatic backup on and off. Order alternates between pairs. Only the simulator is allowed. Each enabled run must report at least one synced checkpoint during acquisition.

The JSON report lists the effective sampling rate from the first to last timestamp, median and nearest-rank P99 gap, worst gap, and milliseconds from Stop to observed simulated OFF and terminal completion. For each stopped run with readings, the benchmark requires a partial CSV backup even with periodic saving disabled. Every trial checks the end count and compares both the backup and exported CSV with the ordered poll digest. A failed trial stops the comparison. The median paired percentage uses `100 × (on / off − 1)` for each pair. A positive value means the enabled trial was faster. Scheduler variation can dominate small differences. Report the trial values and repeat under comparable load before attributing a change to saving. Polling latency contributes to the observed Stop times.

## Read the evidence

Check the process exit code and the final JSON report. Success requires exit code zero. Progress events go to standard error or to the optional JSONL file. The tool flushes each event. During acquisition, `soak` reports about once a minute. During generation, `replay` reports each simulated hour. The `cycles` and `scale` cases can be quiet between start and finish. A progress log that ends before `passed` is incomplete. Progress records do not contain recoverable measurement data. Temporary files are cleaned up on normal exit.

Read the fields for the selected scenario.

- For `soak` and `replay`, compare `verified_rows` with `recovered_rows` and check `backup_and_export_checked`. This verifies a completed CSV restore. Interrupted journal recovery requires a separate crash test.
- For `cycles`, the sum of `completed` and `stopped` must equal the requested run count. Both `backups_checked` and `exports_checked` must also equal that count.
- For `scale`, check `verified_rows` against the requested row count. The `pages_read_twice` field counts pages.

The ordered digest covers the CSV data rows at export precision with normalized line endings, 17 significant digits for elapsed time and 12 for source and measured values. Terminal status and pause metadata are checked separately. For `soak`, `active_s` excludes the pause. The maximum gap and threshold counts omit the interval spanning the pause. A long gap alone cannot establish dropped samples. The reported process peak includes the validation code and engine on supported platforms. The UI and other processes are outside that measurement.
