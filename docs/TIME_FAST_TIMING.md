# TIME Fast timing and cloud handoff

## Goal and current limit

Keep the live Time plot enabled while acquiring complete, accurately timestamped readings. The operator wants acquisition in its own process. **That isolation remains open.** Use simulation for cloud work. The instrument has been disconnected.

This branch starts from `b8d3ce7`. In 1.2b4, `ui/live_plot_canvas.py` moves Matplotlib rasterization into a spawned process and coalesces pending redraws. Tk still prepares display data, updates readouts and presents pixels. The acquisition thread in `ui/sweep_controller.py` still shares the Tk interpreter and its GIL. In the 90 s bench run, 17 of 18 intervals over 25 ms overlapped both plot preparation and readout updates. This is a timing correlation. Gaps alone do not establish that CSV rows were deleted.

## Reproduce without a serial port

Use Python 3.12 with Tk. From the repository root in an activated virtual environment, install the project and run the diagnostic.

```sh
python -m pip install -e ".[dev]"
python tools/diagnostics/compare_time_fast.py --seconds 10
```

On Linux without a display, provide Tk, Xvfb and xauth using the environment's package manager. Run the same command under a virtual display.

```sh
xvfb-run -a -s "-screen 0 1920x1080x24" python tools/diagnostics/compare_time_fast.py --seconds 10
```

The script pins the meter factory to `SimulatedKeithley`, invokes the actual Tk Start button, counts live canvas presentations and checks the single-trace CSV against every result point at the exporter's precision. It writes one CSV per case and `summary.csv` under the ignored `hardware_smoke_results/sim-time-*/` directory. Run `--case plot --seconds 90` and `--case hidden --seconds 90` for longer comparisons. Check that the run crossed 5,000 points. Keep the plot at Last N points 5,000, Auto markers and 250 ms refresh for comparisons.

For manual work, select Debug and the **TIME Fast timing (simulated serial)** model before connecting. Select TIME and Fast. The model splits a read into an integration delay plus repeated short waits for a simulated ASCII reply. The nominal response time is about 8 ms at 0.1 NPLC. Timer resolution and load affect it. This exercises scheduler contention and CSV handling. Physical serial framing, firmware behavior, autorange transitions and measurement accuracy require separate evidence.

## Reference observations

One Windows Python 3.12 simulation, 10 seconds per case. The legacy case disables the background preview on the current code. Both hidden cases repeat the same no-plot control in fresh processes.

| Case | CSV rows | Live frames | Median ms | P99 ms | Max ms | Over 50 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| legacy-plot | 635 | 32 | 9.752 | 69.325 | 100.337 | 32 |
| legacy-hidden | 1,115 | 0 | 8.604 | 10.834 | 17.592 | 0 |
| plot | 1,113 | 27 | 8.564 | 12.308 | 26.021 | 0 |
| hidden | 1,120 | 0 | 8.607 | 9.649 | 16.069 | 0 |

Compare distributions on the same host. These observations are not timing thresholds. See [validation status](VALIDATION_STATUS.md#time-fast-preview-bench-scope) for the separate hardware measurements.

## Next implementation and checks

1. Give a dedicated acquisition process sole ownership of the open meter, clock, range actions and full result. Pass the validated immutable configuration and detected capabilities. Route simulated TIME Fast through the same path. Preserve the `MeasurementService.run_source_meter` and `SweepRunner` safety logic. Keep a reproducible legacy case in the diagnostic when changing the controller.
2. Keep preview delivery bounded and independent of measurement progress. A blocked or slow UI must not delay the next read. Allow stale display frames to be skipped. Preserve every scientific point, the original elapsed times, overflow warnings and partial recovery. Test queue saturation by deliberately stalling the UI. Never interpolate timestamps to hide a stall.
3. Preserve Pause, Resume, Stop, live range control and safe close. Handle Stop during startup, while paused and during I/O. On loss of the parent or an IPC failure, the meter owner must attempt output-off cleanup. Avoid terminating an active measurement process. Exercise child failure, recovery, immediate restart, worker cleanup and Windows frozen startup.
4. Repeat the plotted and hidden cases, check CSV row counts, finite values, increasing times, tail intervals, visible updates and control latency. Run the source gate from [validation status](VALIDATION_STATUS.md). Keep a real-instrument check separate until an operator explicitly reconnects hardware and confirms the setup.
