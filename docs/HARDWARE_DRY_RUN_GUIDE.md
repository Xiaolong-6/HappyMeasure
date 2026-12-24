# First connection with no DUT

Use this check before the first sourced run. The serial software recognizes Keithley models **2400, 2401, 2410, 2420, 2430 and 2440**. Recognition alone gives no evidence that a specific model, firmware or measurement mode has passed a bench test.

## Prepare the bench

1. Start in the simulator. Check Start, Pause, Resume, Stop, restart and CSV export. For release work, pass the source and desktop gates first.
2. Verify **OUTPUT OFF** at the instrument. Leave the DUT and all analog leads disconnected. Confirm the intended terminals and sense setting.
3. Identify the COM port in Windows and read the baud and framing settings on the actual instrument. **Detect COM** lists ports only. Do not guess settings or use a sweep to test a connection.

## Check communication without sourcing

Choose the path for the edition in use. Keep the analog leads disconnected and check physical output after each step.

| Edition | Connection check |
| --- | --- |
| React installed or portable | In **Instrument setup**, select the serial port, baud, terminals and sensing. Choose **Verify & continue**. Check the identified model and port. Reopen Instrument setup and disconnect. |
| Classic Tk | In **Hardware**, turn off **Use debug simulator**, select the port and baud and choose **Connect**. Confirm the model, then disconnect. |
| Source checkout | Close other serial sessions and follow [Hardware preflight](HARDWARE_PREFLIGHT.md) with the actual COM and baud. The CLI checks identity before sending OFF to a recognized target and querying output. |

For a separate **Hardware diagnostics** check, disconnect the active session first. Follow [Level 0A](HARDWARE_VALIDATION_PROTOCOL.md) for the controls in each edition. The diagnostics and CLI preflight do not start a measurement. The later no-DUT **0 V smoke run can enable output**.

**Stop on any failed or uncertain check.** Verify physical output at the meter before touching wiring or reconnecting. An identity failure can leave the port closed without an OFF command. A timeout or failed OFF command leaves the output state uncertain.

## Before connecting a device

Follow the [staged hardware protocol](HARDWARE_VALIDATION_PROTOCOL.md) to record the no-DUT checks and test a known passive load before using a DUT. Match the actual terminals and two- or four-wire fixture. Choose conservative limits for that load. For voltage sourcing, check the expected current from the resistance against the selected compliance before Start. Review the intended program and output state again at the meter.

Pause may leave the source active. **Stop is cooperative** and a pending serial transaction can delay cleanup. For an immediate physical shutdown, use the instrument's OUTPUT control. Verify OFF at the instrument after completion, Stop, error, disconnect and close. Record failures and keep hardware identifiers private.
