HappyMeasure on Windows
=======================

Extract the entire portable ZIP before starting HappyMeasure.exe. Keep the
_internal directory and the other files together. If Windows warns about
the file, verify its origin before opening it.

Windows desktop
---------------
Keep HappyMeasure.Engine.exe next to HappyMeasure.exe. The app starts the
engine for you. This edition requires the Microsoft Edge WebView2 Runtime.
Choose Use simulator in Instrument setup. See REACT_DESKTOP.md for the
measurement controls and ERROR_RECOVERY.md for blocked shutdown or saving.
Run-8h-Simulator.cmd runs an optional simulator-only endurance check.
See ENGINE_ENDURANCE.md. Portable updates require a manual download.
For signed in-app upgrades use the per-user installer in WINDOWS_INSTALLER.md.

First serial connection
-----------------------
Open Instrument setup > Serial instrument > First-time setup. Find your COM
number in Windows Device Manager. If a USB-to-RS-232 adapter is missing,
check its driver. The guide links to the chip manufacturers. This serial
connection does not require NI-VISA or a separate Keithley driver.
See First serial connection in REACT_DESKTOP.md and the example in
docs/screenshots/First-connection.png.

Earlier data
------------
For old JSON files, choose Settings > Import and then
Import classic settings or presets.
Open older backups with Import CSV. Keep the originals in a separate folder.
See SETTINGS_COMPATIBILITY.md for the supported fields and storage locations.

Before real hardware
--------------------
1. Exercise Start, Pause, Resume, Stop and restart with the simulator.
   Export and reimport a short trace. Review the log and sample count.
2. Follow HARDWARE_DRY_RUN_GUIDE.md. Verify output OFF on the instrument
   and keep the DUT and analog leads disconnected for the initial checks.
3. Match the COM port, baud, terminals and sense wiring to the instrument.
   Detect COM only lists ports. Verify identity and OFF before any run.
   Stop on a failed check. Do not rely on a software indication of safety.
4. Follow HARDWARE_VALIDATION_PROTOCOL.md for no-DUT release checks and a
   known passive load before a real device. Choose conservative limits for
   the actual load. A simulator pass gives no physical hardware evidence.

Pause may hold bias. Stop requests output off but can be delayed by I/O.
For immediate physical shutdown use the instrument's OUTPUT control.
Verify OFF at the meter after completion, Stop, errors, disconnect and close.
