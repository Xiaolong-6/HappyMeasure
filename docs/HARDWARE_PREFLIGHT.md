# Hardware Preflight

HappyMeasure includes a minimal serial preflight for Keithley 2400-family instruments.

## Purpose

The CLI checks identity before sending an output command. For a recognized target it sends OFF and requires the meter to confirm OFF. A failed check gives no assurance about the actual output state.

## GUI Detect COM behavior

In React **Instrument setup** and classic **Hardware**, **Detect COM** is deliberately passive. The classic action follows these steps.

1. enumerate COM ports reported by Windows/pyserial;
2. update the COM choices;
3. if only one port is present, select it;
4. send **no SCPI command**;
5. do **not** guess or scan baud rates.

The operator selects the instrument baud rate. React uses **Verify & continue** and Classic uses **Connect** to identify the selected target.

This design avoids repeatedly sending malformed serial data at guessed baud rates, which can make a Keithley report communication/parser errors such as `-101 Invalid character`.

## CLI automatic COM discovery

The command-line preflight may discover which detected COM port hosts a supported Keithley, but it uses **one operator-selected baud only**. It never scans alternate baud rates.

```text
1. Enumerate detected COM ports
2. At the selected --baud, send one short *IDN? probe per candidate port
3. Accept only a supported Keithley 2400-family identity
4. Never retry using a different baud
```

Wrong baud/framing can still produce an instrument communication error, so explicit COM + baud is preferred when those settings are already known.

## Preflight sequence

After the port is selected/discovered:

```text
1. Open serial port
2. Query *IDN? using this open handle
3. Check manufacturer and supported model, and match the discovery reply if using --auto
4. On identification failure or mismatch, close immediately without sending OFF
5. On success, send :OUTP OFF and require :OUTP? to report OFF
6. Repeat :OUTP OFF in cleanup only for the recognized target
7. Close port
```

The preflight does not source voltage/current, issue `READ?`, run a sweep, or reset/configure the SMU.

## Commands

Explicit known settings are the clearest form:

```powershell
.\.venv\Scripts\python.exe -m happymeasure.hardware_preflight COM3 --baud 57600
```

Automatic COM discovery at one selected baud:

```powershell
.\.venv\Scripts\python.exe -m happymeasure.hardware_preflight --auto --baud 57600
```

Omitting the port also selects automatic COM discovery at the supplied/default baud.

Legacy compatibility namespace remains available:

```powershell
.\.venv\Scripts\python.exe -m keith_ivt.hardware_preflight COM3 --baud 57600
```

## Expected pass

A pass requires both a supported identity and verified output-off state, for example:

```text
Opening serial port COM3 at 57600 baud
*IDN? -> KEITHLEY INSTRUMENTS INC.,MODEL 2401,...
Output OFF verified by :OUTP? -> 0
PASS hardware preflight
Output OFF confirmed: True
```

Do not store the physical instrument serial number in repository documentation or tests.

## Failure behavior

A failure is not evidence that output is physically off. Use the instrument front-panel OUTPUT control to verify a safe state before changing wiring or touching a DUT.

If communication fails, verify the Windows COM port and the instrument's own RS-232 settings (baud, data bits/parity and terminator as applicable) rather than repeatedly probing alternate baud rates.
