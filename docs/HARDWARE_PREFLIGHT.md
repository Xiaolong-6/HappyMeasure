# Hardware preflight

Before opening a port, verify **OUTPUT OFF** at the instrument and disconnect all analog leads. Follow [First serial connection](REACT_DESKTOP.md#first-serial-connection) to identify the Windows COM port and match the actual instrument settings. Check the [supported models](HARDWARE_DRY_RUN_GUIDE.md). Close other applications using that port.

## GUI Detect COM behavior

In **Instrument setup**, **Detect COM** refreshes the list of Windows serial ports. It must send **no SCPI command**. Choose the correct port and baud rate, then select **Verify & continue**. On the new serial connection the desktop checks `*IDN?` and requires `:OUTP?` to report OFF. It never forces the newly selected meter off to pass verification.

## CLI preflight on a known port

The command-line preflight **sends OFF** after recognizing a supported instrument. Run it from a development installation at the repository root. Replace the example port and baud rate with the actual settings. The default CLI preflight baud rate is 9600.

```powershell
.\.venv\Scripts\python.exe -m happymeasure.hardware_preflight COM3 --baud 57600
```

The compatibility module `keith_ivt.hardware_preflight` accepts the same arguments.

## CLI automatic COM discovery

Omitting the port or adding `--auto` enables active discovery. The CLI sends a short `*IDN?` probe to candidate ports until it finds a supported instrument. It uses one selected baud and never scans alternate baud rates. Supplying a port **with** `--auto` only gives that port priority. Other devices may receive a probe and the first supported meter found may receive OFF. Use an explicit port **without** `--auto` to restrict the check to one device.

```powershell
.\.venv\Scripts\python.exe -m happymeasure.hardware_preflight --auto --baud 57600
```

## Preflight sequence

1. Open the selected port and query `*IDN?` on that handle. Check the manufacturer and complete model field. After discovery, also require the same identification reply on reopening.
2. On identification failure or mismatch, close without sending OFF.
3. For a recognized target, send `:OUTP OFF` and query `:OUTP?`. The accepted status replies are `0`, `+0`, `OFF` and `FALSE` after trimming and case normalization.
4. Attempt OFF again during cleanup for the recognized target, even on a failed status check. Close the port.

The preflight does not source voltage/current, issue `READ?`, run a sweep or reset the SMU.

## Expected pass

Check for exit code zero, `PASS hardware preflight` and `Output OFF confirmed: True`. Verify OFF independently at the meter. Keep the console output private because the identification reply can contain the instrument serial number. Continue with the [staged hardware protocol](HARDWARE_VALIDATION_PROTOCOL.md).

## Failure behavior

Treat output as uncertain. Use the instrument front panel to establish and verify a safe state before touching wiring or reconnecting. Check the Windows COM port, cable, baud, framing and terminator before retrying. Guessing baud rates can trigger parser errors such as `-101 Invalid character`.
