# State Machine Contract

## React desktop session

The Python session owns the connection and active run. React keeps the selected record, the pending draft and the active run ID separate. Only the active ID receives control commands, including requests relayed from the separate front panel. Reading a saved record cannot establish a connection or change the output indicator.

First launch opens **Instrument setup** with no active target. Selecting **Serial instrument**, opening **First-time setup** and using **Detect COM** leave the meter unverified. Only verification checks the meter identity and output state for a connection. A remembered simulator can start a simulated session. A saved serial profile prefills setup unless the operator opted into automatic verification. In that case only the saved port and baud rate are eligible, and the engine must match the saved identity. Both serial paths require a supported instrument and a fresh output-off response. Failure returns to setup without an active target or simulator fallback. Explicit **Disconnect** disables automatic verification.

Verification never authorizes output. A Time run with **Run until stopped** uses the same launch, control, recovery and shutdown states as other measurements. There is no independent manual output state. Each physical **Start** requires the same target as the verified session, a successful plan, explicit **Review output** confirmation and a valid acquisition profile for that target. The engine rejects a configuration that would leave output enabled after acquisition. After a physical run error, the operator must check output and reconnect before starting another physical run.

Before a physical Start, the engine re-reads identity, model capabilities and output status on the open handle. A mismatch drops the handle before any configuration command. If the identified meter does not confirm output off at connection or Start, the engine closes the handle without issuing output commands. It latches an output alert, returned as a separate field on command errors. Start, connection, diagnostics, update installation and normal close stay blocked until operator review. Deleting the latest trace releases its sample buffer while retaining any requirement to reconnect after an error.

React clears the output indication before sending Start. It allocates a unique launch ID and keeps Stop available pending acknowledgement. An uncertain Start uses `abort_start` with that ID. A cancellation received first prevents a delayed Start. A cancellation received later stops just the matching worker and returns its run ID for recovery. The session retains only IDs for this purpose. The UI never retries Start automatically.

Worker state, storage status and shutdown review are independent. A Time checkpoint does not complete the run or acknowledge the final save. A restored interrupted file enters history with an error outcome and no worker. A stopped trace can still need a save. Export status changes only after a successful write. While a shutdown alert is pending, the idle footer leads to **Review shutdown**. A recorded manual check leaves reconnection and Start as separate actions.

| Worker state | Meaning and transition |
| --- | --- |
| `running` | Includes reset, configuration and the first setpoint before output enable. A pause request sets `pausePending` until the worker reaches a safe boundary. |
| `paused` | The worker acknowledged the request. Before enable, it waits with output off. During acquisition, it holds the current source. Resume clears the request and returns to `running`. |
| `stopping` | Stop cancels a pending pause. The worker also uses this state while finalizing metadata and briefly waiting for the backup writer. A delayed file write can remain pending after the acquisition reports its terminal state. A repeated Stop is harmless. |
| `completed` | The worker finished without a stop request or measurement error. Check warnings for skipped readings. |
| `stopped` | The operator or shutdown requested Stop before finalization. There can be zero readings. |
| `error` | Acquisition, heartbeat or cleanup failed. An error takes precedence over a simultaneous Stop. |

Output and run state are independent. The worker checks Stop and pending Pause after setting the initial source, before committing to enable. Stop remains available while a pause awaits acknowledgement. A serial transaction already in progress may complete. Finite acquisition may finish before a pause is acknowledged. Once terminal metadata is fixed, a late Stop during the recovery write cannot change the outcome.

The renderer keeps the draft locked while draining the last poll slices. A terminal reply can contain fewer points than its final count. Transport failure makes displayed output unknown. An operator Stop immediately suspends polling until a Stop acknowledgement arrives. A dropped Stop is retried up to three total attempts. Three consecutive poll errors or one 2.2-second poll timeout trigger automatic Stop recovery. The separate panel checks the age of the last accepted poll even while the main window continues broadcasting. The client resumes offset polls only after Stop is acknowledged and drains all pages through the final count. Three further consecutive faults leave an explicit incomplete display. Manual retry reissues Stop for that same ID and continues at the last accepted offset. Reconnection and removal of that trace remain blocked while incomplete. An errored serial run is disconnected on the terminal poll. Failure to verify output during disconnect enters Recovery. An imported record with no known outcome has state `unknown`, which is outside the live worker state machine.

The main window retains the launch token outside its render tree until the terminal result is accounted for. If the workbench unmounts, it stops normal polling and cancels that launch by token. The fallback can check terminal status only after cancellation is acknowledged. A failed acknowledgement leaves ordinary heartbeats disabled. The independent panel keeps the previous readings labeled as historical while a new launch is pending.

For the transport see [React desktop](REACT_DESKTOP.md). For shutdown and backup failures see [Error recovery](ERROR_RECOVERY.md).
