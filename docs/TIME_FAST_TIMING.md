# TIME Fast timing

The desktop runs TIME Fast acquisition in its own process. Live rendering uses a separate worker. The monitor can receive measurements while Tk is busy, and a blocked data sender does not hold up the runner. [Architecture](ARCHITECTURE_CURRENT.md) describes the process and data boundaries. [Error recovery](ERROR_RECOVERY.md) covers incomplete runs.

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

The script uses the actual Tk Start button with the timing simulator. It fixes the Time view at Last N points 5,000, Auto markers and 250 ms refresh. Each case starts in a fresh process. The output under `hardware_smoke_results/sim-time-*/` includes the trace CSVs and a timing summary. The diagnostic checks live frames, strictly increasing elapsed times, finite values and every exported row against the result at CSV precision.

| Case | Acquisition | Live drawing |
| --- | --- | --- |
| `legacy-plot` | Thread | Local |
| `legacy-hidden` | Thread | Hidden |
| `thread-plot` | Thread | Background rendering as in 1.2b4 |
| `plot` | Process | Background rendering |
| `hidden` | Process | Hidden |
| `stall` | Process | Background rendering with Tk blocked for two seconds |

The legacy cases switch paths on the same source revision. Compare distributions on the same host. A gap measures time between readings and cannot by itself establish CSV loss. Fast provides no fixed-interval guarantee.

For longer runs and a separate control check, run the following commands individually.

```sh
python tools/diagnostics/compare_time_fast.py --case plot --seconds 90
python tools/diagnostics/compare_time_fast.py --case hidden --seconds 90
python tools/diagnostics/compare_time_fast.py --case controls
```

Check that each long run crossed 5,000 points. Compare row counts, median, P99, maximum gap and counts above 25, 50 and 100 ms. For `stall`, `during_stall` counts readings received while Tk stopped servicing events. It may include points already in transit.

The controls case pauses a continuous measurement, resumes, stops, restarts immediately and requests a safe close. `control-latency.csv` reports milliseconds from Resume to new data in the parent and from Stop to the stopped UI state. These include polling and scheduling delays. They do not measure physical output-off latency.

For manual work, select Debug and the **TIME Fast timing (simulated serial)** model before connecting. Select TIME and Fast. The model splits a read into an integration delay plus repeated short waits for a simulated ASCII reply. The nominal response time is about 8 ms at 0.1 NPLC. Timer resolution and load affect it. This exercises scheduler contention and CSV handling. Physical serial framing, firmware behavior, autorange transitions and measurement accuracy require separate evidence.

Keep physical instrument checks separate. See [validation status](VALIDATION_STATUS.md#time-fast-preview-bench-scope) for the scope of the earlier MODEL 2401 measurements and the remaining bench gate.
