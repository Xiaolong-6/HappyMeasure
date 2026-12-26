# HappyMeasure 1.2b41

Open First-time setup in Instrument setup to find the Windows COM port, check the USB adapter driver and match the Keithley serial settings. Port names now include Windows descriptions when available. Connection errors explain what to check next. The guide opens Device Manager and manufacturer pages on request. HappyMeasure never installs drivers or probes meters during port detection. Updated guides cover I–V sweep comparison, data recovery and Windows updates.

## Connect a serial instrument

- See the [first connection guide](REACT_DESKTOP.md#first-serial-connection) for cable, adapter and serial settings. Installed and portable copies use the same serial engine.
- Check the [model and ranges](HARDWARE_DRY_RUN_GUIDE.md) and verify output off before connecting. Physical qualification remains pending. See [validation status](VALIDATION_STATUS.md).

## Find a tool or recover data

- Open [Analysis → Sweep pairs](REACT_DESKTOP.md#analyze-recorded-traces) to compare forward and reverse readings and export the results.
- After an interruption, confirm output is off at the meter before following the [recovery guide](ERROR_RECOVERY.md). Restoring data does not resume a measurement.
