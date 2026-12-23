# State Machine Contract

The React preview uses an independent session. Connect identifies the destination. Start validates an immutable snapshot. The acquisition states are running, paused and stopping. Completed, stopped and error are terminal. React keeps editing locked until it has drained the terminal count. A transport fault invalidates the displayed output status. A failed physical run requires a fresh connection. See [React desktop](REACT_DESKTOP.md) for the ownership boundary. The remainder describes the classic shell.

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
