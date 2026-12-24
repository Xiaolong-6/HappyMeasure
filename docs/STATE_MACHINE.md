# State Machine Contract

## React desktop session

The Python session owns the connection and active run. React keeps the selected record, the pending draft and the active run ID separate. Only the active ID receives control commands, including requests relayed from the separate front panel. Reading a saved record cannot establish a connection or change the output indicator.

First launch opens **Instrument setup** with no active target. A remembered simulator can start a simulated session. A saved serial profile prefills setup unless the operator opted into automatic verification. In that case only the saved port and baud rate are eligible, and the engine must match the saved identity. Both serial paths require a supported instrument and a fresh output-off response. Failure returns to setup without an active target or simulator fallback. Explicit **Disconnect** disables automatic verification.

Verification never authorizes output. Each physical **Start** requires the same target as the verified session, a successful plan, explicit **Review output** confirmation and a valid acquisition profile for that target. The engine rejects a configuration that would leave output enabled after acquisition. After a physical run error, the operator must check output and reconnect before starting another physical run.

Before a physical Start, the engine re-reads identity, model capabilities and output status on the open handle. A mismatch drops the handle before any configuration command. Deleting the latest trace releases its sample buffer while retaining any requirement to reconnect after an error.

React clears the output indication before sending Start. It allocates a unique launch ID and keeps Stop available pending acknowledgement. An uncertain Start uses `abort_start` with that ID. A cancellation received first prevents a delayed Start. A cancellation received later stops just the matching worker and returns its run ID for recovery. The session retains only IDs for this purpose. The UI never retries Start automatically.

Worker state, storage status and shutdown review are independent. A stopped trace can still need a save. Export status changes only after a successful write. While a shutdown alert is pending, the idle footer leads to **Review shutdown**. A recorded manual check leaves reconnection and Start as separate actions.

| Worker state | Meaning and transition |
| --- | --- |
| `running` | Includes reset, configuration and the first setpoint before output enable. A pause request sets `pausePending` until the worker reaches a safe boundary. |
| `paused` | The worker acknowledged the request. Before enable, it waits with output off. During acquisition, it holds the current source. Resume clears the request and returns to `running`. |
| `stopping` | Stop cancels a pending pause. The worker also uses this state while finalizing metadata and attempting backup. A repeated Stop is harmless. |
| `completed` | The worker finished without a stop request or measurement error. Check warnings for skipped readings. |
| `stopped` | The operator or shutdown requested Stop before finalization. There can be zero readings. |
| `error` | Acquisition, heartbeat or cleanup failed. An error takes precedence over a simultaneous Stop. |

Output and run state are independent. The worker checks Stop and pending Pause after setting the initial source, before committing to enable. Stop remains available while a pause awaits acknowledgement. A serial transaction already in progress may complete. Finite acquisition may finish before a pause is acknowledged. Once terminal metadata is fixed, a late Stop during the recovery write cannot change the outcome.

The renderer keeps the draft locked while draining the last poll slices. A terminal reply can contain fewer points than its final count. Transport failure makes displayed output unknown. An operator Stop immediately suspends polling until a Stop acknowledgement arrives. A dropped Stop is retried up to three total attempts. Three consecutive poll errors or one 2.2-second poll timeout trigger automatic Stop recovery. The separate panel checks the age of the last accepted poll even while the main window continues broadcasting. The client resumes offset polls only after Stop is acknowledged and drains all pages through the final count. Three further consecutive faults leave an explicit incomplete display. Manual retry reissues Stop for that same ID and continues at the last accepted offset. Reconnection and removal of that trace remain blocked while incomplete. An errored serial run is disconnected on the terminal poll. Failure to verify output during disconnect enters Recovery. An imported record with no known outcome has state `unknown`, which is outside the live worker state machine.

The main window retains the launch token outside its render tree until the terminal result is accounted for. If the workbench unmounts, it stops normal polling and cancels that launch by token. The fallback can check terminal status only after cancellation is acknowledged. A failed acknowledgement leaves ordinary heartbeats disabled. The independent panel keeps the previous readings labeled as historical while a new launch is pending.

For the transport see [React desktop](REACT_DESKTOP.md). For shutdown and backup failures see [Error recovery](ERROR_RECOVERY.md).

## Classic desktop

HappyMeasure uses `AppState` as the authoritative run/connection state model. Controllers dispatch `AppAction` values; UI labels render from state and worker threads report back through queue/callback boundaries instead of mutating Tk widgets directly.

## Run states

```text
IDLE
PREPARING
SWEEPING
PAUSED
STOPPING
STOPPED
COMPLETED
ERROR
ABORTED
```

`SWEEPING` is the canonical active-measurement state. `RunState.RUNNING` remains only as a deprecated compatibility alias with the same enum value; legacy text `running` is normalized to `SWEEPING`.

Ready-to-start states are `IDLE`, `STOPPED`, `COMPLETED`, and `ABORTED`, provided the connection is `CONNECTED` or `SIMULATED` and no stop request is pending.

Typical run transitions:

```text
IDLE -> PREPARING -> SWEEPING -> COMPLETED
IDLE -> PREPARING -> SWEEPING -> PAUSED -> SWEEPING
SWEEPING/PAUSED -> STOPPING -> STOPPED
PAUSED -> COMPLETED (worker already finished)
SWEEPING/PAUSED/STOPPING -> ERROR
SWEEPING/PAUSED/STOPPING/PREPARING -> ABORTED
ERROR -> IDLE
STOPPED/COMPLETED/ABORTED -> next PREPARING/allowed ready transition
```

Pause requests leave the source setting in place. If the worker finishes a finite sweep before Tk processes the pending completion message, that message ends the paused run directly. No resume command or additional sample is needed. A pending Stop still ends in STOPPED after successful cleanup.

Stop/pause request flags are transient operator state. Completion/stop/abort/force-idle paths clear them so a later run does not inherit stale control state.

## Connection states

```text
DISCONNECTED
SIMULATED
CONNECTING
CONNECTED
ERROR
```

Typical connection transitions:

```text
DISCONNECTED -> CONNECTING -> CONNECTED
DISCONNECTED -> CONNECTING -> SIMULATED
CONNECTING/CONNECTED/SIMULATED -> ERROR
CONNECTED/SIMULATED/ERROR -> DISCONNECTED
```

Successful connected/simulated states own the detected device identity/model. Disconnection clears active device identity; connection errors retain a readable connection error for the UI.

## State discipline

- `AppState.dispatch(...)` is the normal transition gate.
- `can_start_sweep()`, `can_pause_sweep()`, `can_resume_sweep()`, and `can_stop_sweep()` define operator-action eligibility.
- Worker paths must not infer state by status-label text.
- `_run_state` / `_connected`-style compatibility accessors may remain in older UI mixins, but new logic must use the authoritative state/actions rather than adding another parallel state source.
- Error handling must preserve the distinction between `STOPPED`, `COMPLETED`, `ABORTED`, and `ERROR`.

State-graph behavior is covered by tests; this document should describe the accepted contract, not a migration roadmap.
