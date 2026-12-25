# Hardware validation protocol — HappyMeasure

This document defines staged real-hardware validation. Simulator, mock serial, CI and coverage success do **not** prove physical hardware safety or analog accuracy.

## Safety rules

1. Set and independently verify compliance before enabling output.
2. Confirm the actual instrument model/firmware and its limits.
3. Confirm front/rear terminal selection and 2-wire/4-wire sense wiring.
4. Start from no-DUT communication before passive loads or devices.
5. If behavior is unexpected, use the instrument front panel to force output off.
6. After completion/Stop/Abort/error/disconnect/close, verify output is off whenever that path is part of the bench test.

## Level 0A — Built-in Hardware Diagnostics

In the Windows app, disconnect the active session and open **Instrument setup** from the header. Select the intended serial port and baud rate. Run **Hardware diagnostics** only after the no-DUT check. **Save summary** exports version, recognized model, local time, baud and check statuses. Review the detailed local result for warnings and manual checks. This summary covers Level 0A only.

The diagnostic is intentionally narrow. It verifies communication/identity and output-off state behind an explicit no-DUT gate. It must not reset/configure the SMU, issue `READ?`, set a source value, start a measurement or enable source output.

## Level 0B — Repository preflight and no-DUT smoke

With analog terminals disconnected, run explicit serial preflight using the actual operator-selected COM and baud. See [Hardware preflight](HARDWARE_PREFLIGHT.md).

For the React startup check, keep the DUT disconnected and verify output off at the meter. Confirm that **Detect COM** only lists ports. Verify the selected instrument, then test an opted-in restart on the same connection. Check the model, port, terminals and sensing. Output must remain off and no run may start. Check that **Disconnect** disables automatic verification. Use a fake serial target to test changed identities, missing ports and unexpected output states.

The no-DUT smoke runner **can enable output**. Keep the leads disconnected. It exercises communication, 0 V measurement/timing, pause/resume, Stop/restart and cleanup. Release mode on MODEL 2401 additionally exercises the validated Standard/Fast paths.

Example:

```powershell
.\.venv\Scripts\python.exe tools\hardware\keithley2400_smoke.py --port COM3 --baud 57600 --terminal rear --release
```

Change all bench-specific values to the actual instrument configuration. The release block requires a MODEL 2401. The runner binds subsequent opens to the initial identification reply and requires OFF confirmation on each reopen and after each run. A mismatch or uncertain output aborts the remaining cases. Stop and check the front panel before reconnecting. The optional resistor test asks for separate confirmation and does not belong to a no-DUT acceptance record.

Record each standard-series model separately. For the zero-volt Standard fixed check, use the model's lowest nominal current range and a 1 µA programmed limit. Standard Auto retains the 100 µA limit. The 2401-only Fast fixed check uses 100 µA for both range and limit. Record the actual settings with each case. The separate passive-load comparison remains restricted to 2401 and requires its own setup and confirmation.

For model qualification, check the exact identity, both source directions, fixed and automatic ranges, protection readback and output cleanup on the intended firmware. For 2430 confirm the DC shape readback before enable and after a pre-enable pause. Use a simulated peer to reject unknown identities, unsupported DC combinations, invalid live range requests, a changed Lock readback and a non-DC shape. Do not exercise out-of-range commands on physical hardware.

Keep the raw `summary.json`, IDN and trace files private. For a release record, match the version and commit in the report to the build, check that Standard and both Fast cases passed, review every warning and independently record OFF at the meter. Include pause/resume, Stop/restart and desktop reconnect results. Record a skipped or interrupted case as pending. Do not copy the IDN or a local path into a public report.

Do not commit the physical serial number or local result-folder paths.

For the updated serial driver, record the configured response terminator, the accepted protection readback in both source directions, and the zero-error reply format. Check that setup errors prevent enable. Use injected faults for truncated or delayed replies and failed off writes. Verify on the instrument that shutdown precedes display or filter restoration. Recheck the UI after closing and reopening a connection with an unresolved alert. Do not attach a device to perform a communication fault test.

### Serial regressions

Use a simulated serial peer for these fault injections. Save a time-stamped command log with synthetic identifiers only.

1. Change the reported serial number or model after desktop verification, keeping the port open. Start must query `*IDN?` again and close the changed target without any configuration or cleanup writes. Repeat between CLI discovery and preflight. Put "KEITHLEY" in another vendor's firmware field and verify that discovery rejects it.
2. Pause after initial setup, before enable. On resume verify the original identity, source function, terminals and remote sense setting as well as `:OUTP?`, the source level (`:SOUR:VOLT:LEV?` or `:SOUR:CURR:LEV?`), compliance and the error queue. Change one value at a time and verify that no ON command is issued. Confirm the valid reply precision and formats separately on the intended model before deployment.
3. Reject the second Step or Adaptive source setting and queue an instrument error. Expect an error identifying the failed setpoint and only the verified prefix in the recovery file. Verify that Fast still uses a single `:READ?` per acquired point. A pending error at the end of a normally completed sweep must be checked after OFF before reporting success.
4. Send bytes continuously without LF. Verify both Stop and timeout with a separate run for each. The driver uses at most 50 ms per read, a single reply deadline (normally 5 s) and a 4096-byte frame limit. After abandoning a reply, expect an OFF attempt and an unconfirmed status until reconnect. A delayed zero must never count as confirmation. Measure actual shutdown separately since scheduling, writes and transport failures can extend it.

5. With a simulated serial peer only, change identity during a pre-enable pause and before an idle disconnect. The replacement must receive no output commands. Test an unconfirmed active shutdown separately and verify that OFF is attempted immediately.
6. Reject a live fixed range, return an inconsistent mode or change the protection limit. Expect an error, a trusted prefix only and no applied event for that request. Stop during the range transaction must still prioritize OFF. On a real instrument without a DUT, check successful readback formats before qualifying the new queries.

## Level 1 — Known passive load

Optional deeper quantitative validation uses a known resistor with conservative source/compliance settings and compares `I ≈ V/R`. This level validates analog source/readback behavior more directly than no-DUT smoke.

Do not claim Level 1 evidence unless the physical load was actually connected and measured.

## Level 2 — Robust test device

Optional device-level validation may cover low-risk IV, current-source mode, compliance behavior, partial-data recovery/export and Standard/Fast comparison.

## Level 3 — Real DUT

Use only after the preceding safety/communication checks appropriate to the measurement risk. Start with conservative limits.

## Current release-line evidence

The published v1.2b baseline completed a real Keithley **MODEL 2401** no-DUT preflight and release-mode smoke. The retained evidence covers communication/control/timing/cleanup, including Standard, Fast fixed range, Fast Auto range, pause/resume, Stop/restart, SCPI ordering and output-off verification. That result applies to the historical baseline. The current serial changes and React startup verification path need a fresh no-DUT check on the intended instrument.

No passive-load quantitative test was performed in that session. Therefore the release claim must remain **2401 no-DUT communication/control verified**, not quantitative analog accuracy or arbitrary-DUT verified.

A new bench session is required before release only if subsequent source changes materially affect serial I/O, source-output safety, acquisition sequencing, compliance/range programming or cleanup behavior. Pure documentation/UI-display/package changes do not automatically invalidate the existing no-DUT evidence.

## Recording evidence

Release evidence should contain only what is needed to reproduce the test:

- date and git commit/build;
- instrument model/firmware family, without a physical serial number;
- selected COM/baud/terminal/wiring when relevant to the bench record;
- source/compliance/range/NPLC/profile;
- no-DUT/passive-load/test-device scope;
- output-off behavior and generated artifact names using relative/sanitized paths;
- warnings, overflow or throughput limitations.

Do not commit workstation usernames, absolute home-directory paths, or physical instrument serial numbers.
