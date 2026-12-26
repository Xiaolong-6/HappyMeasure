# First connection with no DUT

Use this check before the first sourced run. The serial software recognizes Keithley models **2400, 2400-LV, 2401, 2410, 2420, 2425, 2430 and 2440**. Recognition alone gives no evidence that a specific model, firmware or measurement mode has passed a bench test.

## Match the verified meter

The engine uses the manufacturer and complete model field of the identification reply. Check the displayed model against the actual instrument. Stop if they differ. Unlisted suffixes and graphical-series instruments have no fallback profile. Selecting a port or importing a file cannot authorize hardware.

These are nominal DC ranges used by the software. The scales cannot be combined freely. Check the verified model, both ranges and compliance together. A fixed measurement range can lower the effective limit.

| Model | Voltage ranges (V) | Current ranges (A) |
| --- | --- | --- |
| 2400 | 0.2, 2, 20, 200 | 1 µA, 10 µA, 100 µA, 1 mA, 10 mA, 100 mA, 1 A |
| 2400-LV, 2401 | 0.2, 2, 20 | 1 µA, 10 µA, 100 µA, 1 mA, 10 mA, 100 mA, 1 A |
| 2410 | 0.2, 2, 20, 1000 | 1 µA, 10 µA, 100 µA, 1 mA, 20 mA, 100 mA, 1 A |
| 2420 | 0.2, 2, 20, 60 | 10 µA, 100 µA, 1 mA, 10 mA, 100 mA, 1 A, 3 A |
| 2425, 2430 DC | 0.2, 2, 20, 100 | 10 µA, 100 µA, 1 mA, 10 mA, 100 mA, 1 A, 3 A |
| 2440 | 0.2, 2, 10, 40 | 10 µA, 100 µA, 1 mA, 10 mA, 100 mA, 1 A, 5 A |

All listed models offer Standard Time. For physical meters, Fast and Custom Time require MODEL 2401. The simulator also offers these profiles. The 2430 must report DC before enable. Pulse operation is unsupported.

Use the [Series 2400 manual, tables 3-1 and 3-2](https://download.tek.com/manual/2400S-900-01_K-Sep2011_User.pdf#page=60), [section 6](https://download.tek.com/manual/2400S-900-01_K-Sep2011_User.pdf#page=110) and [section 18-62](https://download.tek.com/manual/2400S-900-01_K-Sep2011_User.pdf#page=367). The software checks the DC setpoints, source range and programmed protection together. Duty cycle, sink operation, temperature, external energy, fixture ratings and interlocks need independent review. An accepted preview cannot establish safe operating conditions.

## Prepare the bench

1. Start in the simulator. Check Start, Pause, Resume, Stop, restart and CSV export. For release work, pass the source and desktop gates first.
2. Verify **OUTPUT OFF** at the instrument. Leave the DUT and all analog leads disconnected. Confirm the intended terminals and sense setting.
3. Use the [first serial connection guide](REACT_DESKTOP.md#first-serial-connection) to identify the COM port in Windows and read the baud and framing settings on the actual instrument. **Detect COM** lists ports only. Do not guess settings or use a sweep to test a connection.

## Check communication without sourcing

Choose the path for the edition in use. Keep the analog leads disconnected and check physical output after each step.

| Edition | Connection check |
| --- | --- |
| React installed or portable | In **Instrument setup**, select the serial port, baud, terminals and sensing. Choose **Verify & continue**. The meter must already report OFF. Check the identified model and port. Reopen Instrument setup and disconnect. |
| Source checkout | Close other serial sessions and follow [Hardware preflight](HARDWARE_PREFLIGHT.md) with the actual COM and baud. The CLI checks identity before sending OFF to a recognized target and querying output. |

For a separate **Hardware diagnostics** check, disconnect the active session first. Follow [Level 0A](HARDWARE_VALIDATION_PROTOCOL.md) for the operator checks. The diagnostics and CLI preflight do not start a measurement. The later no-DUT **0 V smoke run can enable output**.

**Stop on any failed or uncertain check.** Verify physical output at the meter before touching wiring or reconnecting. An identity failure can leave the port closed without an OFF command. A timeout or failed OFF command leaves the output state uncertain.

## Before connecting a device

Follow the [staged hardware protocol](HARDWARE_VALIDATION_PROTOCOL.md) to record the no-DUT checks and test a known passive load before using a DUT. Match the actual terminals and two- or four-wire fixture. Choose conservative limits for that load. For voltage sourcing, check the expected current from the resistance against the selected compliance before Start. Review the intended program and output state again at the meter.

Pause may leave the source active. **Stop is cooperative** and a pending serial transaction can delay cleanup. For an immediate physical shutdown, use the instrument's OUTPUT control. Verify OFF at the instrument after completion, Stop, error, disconnect and close. Record failures and keep hardware identifiers private.
