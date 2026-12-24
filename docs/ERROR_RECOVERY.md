# Error Recovery Contract

## React desktop

The measurement process owns the full trace until it is removed or the process exits. An acquisition failure preserves accepted readings and the original error. The worker retries output-off cleanup on an exception. A failed cleanup is reported alongside the measurement error. **Check the physical instrument immediately if the link fails or output is uncertain.** A software Stop waits for the current transaction to return.

If shutdown is unconfirmed after a disconnect, choose **Review shutdown** in the footer. The warning remains available while reviewing the trace. A late serial reply cannot resolve an out-of-sequence shutdown check. Record a manual check only after confirming the state on the instrument.

### Interrupted CSV operations

The desktop loads each input as a group. If a data page fails validation, the client discards the new group and requests removal of the new engine copies. Reopen the original file if needed. The engine cleans up a staged upload on abort or session shutdown. Check free space in the temporary folder if staging fails. A failed native export leaves the original destination intact. Retry in a writable location after resolving the error.

### When closing is blocked

Closing the main window asks the engine to stop and join the worker, disconnect and check for unresolved problems. A negative acknowledgement leaves the engine pipe open. The main window returns to recovery review. Closing the separate front panel has no effect on acquisition.

| Condition | Recovery action |
| --- | --- |
| Output off could not be confirmed during disconnect | Verify physical output off at the instrument before acknowledging the alert. Connect, Start, diagnostics and normal close remain blocked until acknowledgement. |
| Automatic backup was off and a completed run has unsaved readings | Choose **Back up now** or **Save CSV as…**. To close without saving that trace, choose **Discard…** and confirm. Cancel keeps the warning. |
| A recovery write failed | Retry backup or export the affected traces to a writable folder. A cancelled save or failed write leaves the warning pending. |
| Both conditions apply | Resolve both. A physical output check cannot acknowledge a file save. |
| The engine or its pipe was lost | Check the instrument directly and inspect existing recovery files. The process may no longer be able to answer requests or save its remaining data. |

A failed backup is distinct from a failed measurement. The engine records the terminal outcome before writing the recovery copy. Nonempty stopped and failed traces attempt recovery even if automatic backup is off. The affected trace cannot be removed while its write is pending. A successful retry clears the pending write. For a manual export, the desktop acknowledges the same trace IDs only after native Save As succeeds. A successful save does not rewrite recorded warnings or convert a partial run into a completed run.

Automatic backup stages and syncs a file in the backup directory. For Save As, the native window chooses a destination before asking the engine for CSV text. The engine sends CSV text in frames. Rust checks the byte offsets, writes and syncs a temporary file beside the selected destination, then atomically replaces it. Allow disk space on the destination volume and memory for the resident readings. The separate full-text export API still constructs the entire CSV in memory. Restore lists finished CSV files. It creates new records and preserves the current setup. Use the duplicate review if the same data are already open. For storage paths and the command protocol see [React desktop](REACT_DESKTOP.md).

On end-of-input the engine requests Stop and joins the worker. A missing heartbeat independently raises a run error at a cooperative check. A blocked serial transaction can delay either path. Abrupt process termination and power loss can prevent any write. These paths cannot offer interactive recovery after the UI has gone.

## Shared serial rules

A single deadline covers the entire serial reply, including a continuous stream without a terminator. The driver caps frames at 4096 bytes and checks cancellation between reads in slices of up to 50 ms. This bounds the read loop only. OS scheduling, writes, driver latency and physical shutdown can add delay.

The serial driver requires a complete LF or CRLF response and exactly the requested number of numeric measurement fields. A timed-out query, framing failure, unexpected buffered data or malformed measurement invalidates the connection. The driver allows only output-off writes until the port is reopened. It never retries an uncertain query. A delayed zero reading cannot confirm output status. The only accepted off-state replies are `0`, `+0`, `OFF` and `FALSE`.

After the initial setpoint, the serial driver queries the applicable current or voltage protection limit and the instrument error queue. The limit must match within a relative tolerance of 5 × 10⁻⁷ and the queue response must report zero and no error. This check is required for the single output enable, including a manual pulse. After a pre-enable pause, the worker verifies the instrument identity, output status, source function, terminal selection, sense wiring, source level, protection and error status again before enabling. An idle disconnect also checks identity before sending OFF. If a replacement is detected, check both devices directly and reconnect. Emergency shutdown of potentially active output takes priority over an idle identity check. Step setpoint changes check instrument error status before recording another point. Fixed-source Fast retains one read query per sample. Explicit current-range changes separately check the error queue, automatic or fixed mode, any requested fixed value and the protection limit. A rejected or mismatched change ends acquisition before the next reading. An interrupted change is marked unconfirmed in the warnings. Only confirmed changes enter the serial range history. Fast and Custom restore filter, autozero and display settings only after an affirmative off-state check. A failed OFF write returns directly to the outer cleanup path.

The [Series 2400 manual](https://download.tek.com/manual/2400S-900-01_K-Sep2011_User.pdf) describes the FORMat markers. The driver keeps overflow (9.9 × 10³⁷) separate from an invalid field (9.91 × 10³⁷). Neither is stored as a measurement.

The serial driver checks for cancellation between acquisition transactions and during retry waits. It sends output enable and each `:READ?` once because a timeout can leave the result ambiguous. An incomplete write fails. Cancellation never suppresses output-off cleanup. The React session also checks `:OUTP?` on physical connection, run cleanup and disconnect. A positive off-state response applies only to the instant checked.

## Classic desktop

Each recovery copy uses a unique name and a temporary file before publication. Failed writes and unsaved traces remain pending until an explicit save or successful retry. With automatic backup off, completed, stopped and failed measurements with readings all require a save. If stopping and closing would leave pending readings, the window stays open. Use Save CSV or close again and choose Retry.

### Core rules

- Measurement errors must never bypass output-off cleanup.
- A recoverable sweep error must leave the desktop UI reusable after cleanup instead of requiring an application restart.
- Worker exceptions are reported back to the UI thread; worker code must not mutate Tk widgets directly.
- Recovery must not fabricate measurement values or silently mark an incomplete/aborted sweep as normally completed.
- If output-off cannot be confirmed in software, the operator must verify the physical instrument state before reconnecting a DUT.

### Serial and shutdown protection

The real Keithley serial driver treats `output_off()` as a safety-critical command: a failed write propagates as an error instead of being reported as success.

`SerialRetryPolicy` remains available for selected idempotent serial operations. `OutputOffGuard` is a secondary best-effort cleanup helper used where masking the original exception would be worse; it is **not** a substitute for verified hardware state.

The repository hardware preflight is stronger than a best-effort cleanup path: it sends `OUTPUT OFF`, queries `:OUTP?`, and requires the instrument to report an off state before returning a pass.

Hardware Diagnostics is similarly narrow: it is for communication/output-off verification and does not enable source output or run a measurement.

### STOP and application close

The desktop STOP control is cooperative. It sets the stop request and the runner exits at the next safe software point, then performs output-off cleanup. A serial transaction already in progress cannot be interrupted by that button.

If immediate physical output-off is required, use the instrument front-panel control.

Closing the main window during an active run does not immediately destroy the UI. HappyMeasure requests Stop and waits for the measurement/cleanup path to finish. If that path reports an error, the application remains open so the operator can verify physical `OUTPUT OFF` before closing.

### Partial-data rescue

If a measurement fails after one or more points have already been acquired, HappyMeasure attempts to preserve those points as an explicitly partial `SweepResult`, register a partial trace, and write an automatic backup. The partial result carries a warning identifying the measurement error and is not treated as a normally completed run.

A failure to register or back up the partial dataset is logged separately and must not hide the original measurement/cleanup error.

### UI recovery states

Normal completion, STOP and Abort/Error are distinct outcomes. After cleanup, the application must permit another run from the documented ready states without stale stop/pause flags.

See `STATE_MACHINE.md` for run/connection state semantics and `HARDWARE_VALIDATION_PROTOCOL.md` for the release hardware gate.

## Operator recovery after a real-hardware error

1. Confirm the instrument output is physically OFF.
2. Preserve any partial-data backup and diagnostic report. Use **Log → Save log** in the React desktop. For the classic desktop also preserve `logs/error.log` and `logs/console_last_run.log` when available.
3. Disconnect the DUT if the fault could involve compliance, wiring, range, or communication state.
4. Run the output-off hardware preflight again.
5. Reproduce first with the simulator or a safe dummy load and conservative compliance.
6. Return to a real DUT only after the failure mode is understood and the output-off path has been rechecked.

## Known boundary

HappyMeasure does not claim a firmware-specific recovery matrix for every Keithley model/firmware combination. Automated tests verify software contracts; staged real-hardware checks remain required for release claims.
