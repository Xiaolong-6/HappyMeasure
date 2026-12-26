# Driver and sweep extension guide

## Runtime path and extension APIs

The React desktop sends structured requests through Tauri to `Session.dispatch` in `src/happymeasure/engine/session.py`. The worker in `run.py` uses `keith_ivt.instrument.base.SourceMeter`, `MeasurementService.run_source_meter` and the shared `core/sweep_runner.py`. Keep SCPI, capability checks and measurement timing outside UI components.

The driver-neutral protocols in `src/keith_ivt/drivers/` and finite plans in `sweeps/` are extension interfaces. Adding an adapter or passing a plan test alone does not change the desktop's hardware recognition policy. See [runtime boundaries](ARCHITECTURE_CURRENT.md).

## Driver boundary

New generic SMU drivers should implement `keith_ivt.drivers.base.SMUDriver` and expose explicit capabilities.

The finite-plan service uses `MeasurementService.run_plan`. See `src/keith_ivt/drivers/base.py` for the method signatures. Implement the context manager methods `__enter__` and `__exit__` alongside these operations.

```python
connect(profile)
disconnect()
identify()
reset()
configure_source_measure(...)
set_source(source_mode, value)
read()
output_on()
output_off()
close()
```

Capabilities should describe what the device actually supports (source modes, terminals, 4-wire sense, fixed ranges and measurement families). UI availability must follow validated capabilities rather than model-name guesses.

Never put device-specific SCPI directly in a UI panel/controller. For Series 2400 devices, use the manufacturer and complete model field helpers in `drivers/base.py` and the DC profiles in `drivers/series2400.py`. Keep discovery, diagnostics and acquisition in agreement. Reject unknown suffixes and unsupported combinations before enabling output.

## Sweep boundary

Sweep generation should produce data/plans rather than manipulate widgets. `SweepConfig` remains the central HappyMeasure measurement configuration and can be converted to driver-neutral planning where supported.

```python
from keith_ivt.sweeps import plan_from_config

plan = plan_from_config(config)
```

Finite plans share the measurement runner's source sequence, including the return sweep. A fixed source or measurement range takes precedence on that axis. When autorange is enabled it applies only on axes with no fixed value. Drivers must reject unsupported combinations before output. Continuous, Fast and Custom Time require `run_source_meter`. Conversion to a finite plan rejects those policies before driver I/O.

`run_legacy_config` reports elapsed seconds from the first readback, using driver timestamps when present on the first reading and the host monotonic clock otherwise. Callbacks and saved points share that origin. Host local timestamps are recorded on receipt.

Use a finite, nonzero step. The core takes its absolute magnitude and derives direction from Start and Stop. Each non-comment line in the Adaptive editor defines one segment.

```text
start, stop, step
```

For Adaptive text, `adaptive_remove_duplicates` keeps the first occurrence of each distinct value across all segments when enabled. The separate `values_from_segment_rows` helper only drops repeated adjacent boundaries. Keep the two behaviors distinct.

## Constant-Time acquisition

The engine resolves acquisition policy independently of the UI layout. On physical meters, Fast and Custom Time require a verified MODEL 2401. Other recognized models use Standard. Simulator coverage provides no bench evidence.

Performance work must preserve:

- deterministic next-run configuration;
- full authoritative measurement data;
- output-off cleanup on success/stop/error/close;
- no extra per-sample serial telemetry unless explicitly enabled;
- acquisition timing independent of plot redraw cadence.

## Adding a driver

1. Implement the driver/protocol boundary and capability metadata.
2. Add fake/simulator transport tests before hardware access.
3. Add canonical identification/capability tests.
4. Exercise connection, configuration, read, stop/error, and `output_off()` cleanup.
5. Add real-hardware validation to `HARDWARE_VALIDATION_PROTOCOL.md` before claiming support.
6. Keep unsupported controls unavailable in the UI rather than allowing a late runtime failure.

## Adding a measurement family

1. Define configuration/data semantics independently of widgets.
2. Add generation/execution logic with headless tests.
3. Define import/export metadata before adding UI actions.
4. Add recovery/output safety tests for hardware-facing paths.
5. Add UI only after the underlying contract is stable.

For CV/IVCV, add explicit capability and configuration fields. Keep IV fields specific to IV.

## Compatibility

The public product/package is HappyMeasure / `happymeasure`. `keith_ivt` remains the internal/compatibility namespace. Do not remove compatibility imports without a deliberate versioned decision documented in the [contribution guide](../CONTRIBUTING.md#naming-and-compatibility) and release notes.
