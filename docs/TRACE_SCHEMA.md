# HappyMeasure trace and CSV schema

The shared Python exporter and importer own the `HappyMeasure CSV v2` contract. Each `SweepResult` contains the acquisition configuration, accepted readings in acquisition order, warnings and any recorded outcome and events. Display names, selection and plot projections are separate UI state.

## File layout

Use UTF-8 and standard CSV quoting. A single export declares `# schema,single-v2` and stores a JSON object in `# metadata`. A combined export declares `# schema,combined-v2`, a `# format`, `# trace_count` and one JSON `# device_metadata` object per one-based trace index. A readable summary table precedes the data section. The JSON objects retain details absent from the summary.

| Layout | Data after `# section,data` |
| --- | --- |
| Single | `Elapsed_s`, then the source and measured columns from `SweepConfig.csv_headers`. Voltage source uses `Voltage_V,Current_A`. Current source reverses them. |
| `wide-v2` | Used only when all traces have identical source mode, ordered source values and elapsed times. Each row has a shared elapsed time and source followed by one measured value per trace. |
| `long-v2` | Used when those axes differ. Rows have `trace_index,device_name,operator,mode,sweep_type,point_index,elapsed_s,source_value,measured_value`. Point indices start at one within each trace. |

Sample columns use seconds, volts and amperes. Elapsed time is written with up to 17 significant digits and electrical quantities with up to 12. A measurement-only read uses the commanded source setting alongside the measured response. For paired reads the driver returns the instrument's source and measurement fields. STEP `start` and `stop` describe the requested bounds. Inspect the recorded source column for the points actually reached.

CSV stores elapsed times and a trace start time when available. To preserve individual sample timestamps and full-precision electrical values, save an [experiment workspace](REACT_DESKTOP.md#experiment-workspaces) from the original session.

## Per-trace metadata

The Windows desktop displays the existing `operator` field as **Comment**. Old initials and new notes use the same CSV metadata, long-format column, backup and preset key. Older files may call this field Operator. The engine captures Device and Comment at Start, independently of the source preview.

| Group | Fields and meaning |
| --- | --- |
| Record | `schema`, `exported_at`, `start_time`, `device_name`, `operator`, and `trace_index` for combined files. The recorded start time takes precedence. If absent, the exporter uses the first reading’s timestamp when available. Export time is separate. |
| Outcome | `state`, `error`, `acquisition_warnings`, `point_count`, `planned_total`. Point count is the actual row count. The planned total can be null for Fast, continuous or legacy data. |
| Program | `mode`, `sweep_kind`, `start`, `stop`, `step`, `hysteresis`, `constant_value`, `duration_s`, `continuous_time`, `adaptive_logic`, `adaptive_segments`, `adaptive_remove_duplicates`. |
| Connection and wiring | `port`, `baud_rate`, `terminal`, `sense_mode`, `debug`, `debug_model`, `output_off_after_run`. Restoring a record never reconnects its target. |
| Limits and ranges | `compliance`, `autorange`, `auto_source_range`, `auto_measure_range`, `source_range`, `measure_range`, `range_settle_delay_ms`, `discard_after_range_change`, `range_events`. |
| Timing | `elapsed_basis`, `pause_events`, `interval_s`, `configured_interval_s`, `nplc`, `delay_s`, `acquisition_profile`, `fast_acquisition`, `custom_acquisition`, `sampling_policy`, `effective_interval_s`, `effective_nplc`, `effective_software_delay_s`. |
| Instrument policy | `zero_refresh_before_run`, `autozero_during_run`, `digital_filter`, `digital_filter_count`, `concurrent_measurement`, `display_during_run`, `measurement_only_read`, `range_telemetry`, `source_write_each_sample`, `trigger_delay_s`. |
| Identity | `config_fingerprint`, `data_fingerprint`, `trace_uid`. The identity combines normalized acquisition settings with the ordered readings at CSV precision. |

### Timing and provenance

The runner records monotonic elapsed time and local timestamp on host receipt of each reading, before querying the range or waiting for it to settle. Discarding an unstable reading discards its timestamps. Instrument integration time and host receipt time can differ. The `wall_clock` basis means elapsed samples retain time spent paused. `pause_events` are ordered, non-overlapping spans with `start_s` and `end_s` relative to the same origin. A pause before the acquisition clock starts produces no span. Finite Fast subtracts paused time from its duration budget. Sample timestamps keep their original values. Scheduled Time resumes without a catch-up burst. Use `sampling_policy` and the effective fields to interpret timing. Fast has no effective sampling interval.

The configured ranges describe startup. `range_events` record successfully applied actions and detected changes. `after_points` counts readings already stored when the event occurred. `requested_after_points` captures the earlier request position when available. `action` identifies `autorange`, `fixed_range`, `lock_current` or `range_detected`. The importer also recognizes the older names `auto`, `fixed` and `lock`. The event can also carry `value`, `autorange`, `range_A` and `provenance`. Provenance distinguishes `telemetry`, `configured`, `cached` and `unknown`. Automatic range changes can go unobserved when telemetry is disabled. A range event does not establish a compliance trip.

### Outcome and legacy records

The engine records `completed`, `stopped` or `error` before backup. An explicit error or recognized partial-error warning takes priority on import. The legacy stop warning also preserves a stopped outcome. Missing or unrecognized outcomes remain `unknown`. Never infer completion or the planned total from the number of rows. A completed Time run can carry separate warnings and counts for skipped overflow and invalid readings. Each consumes a scheduled slot. Step and Adaptive stop on such a reading. Missing elapsed basis also remains `unknown`.

## Export and import

- **Export selected** includes the selected trace even when hidden.
- **Export visible** includes traces with visibility enabled. It is independent of zoom, the Time window and the source mode currently drawn.
- **Export all** includes visible and hidden traces. An engine export needs at least one measured point across the selection. Mixed exports retain the metadata of zero-point records.
- Legend changes leave the recorded device name intact. Older files may already contain an edited trace name.

The reader accepts unambiguous two-column electrical data in source/read order, optionally preceded by `Elapsed_s`. Without elapsed time, the reader stores zero for each sample. The React Time view then uses point index for the comparison. For scaled units such as mA, use [Instrument CSV](#instrument-csv) to select the conversion explicitly. Unknown future metadata fields are ignored. Legacy boolean text such as `"False"` is parsed as a boolean.

The shared reader rejects non-finite readings, inconsistent row widths, conflicting source modes, invalid combined point order and mismatches with declared counts or a supplied data fingerprint. Pause spans must be finite and ordered. Range event counts cannot decrease or exceed the stored point count. A request cannot follow its recorded application.

A new `settings_fingerprint` covers the serialized settings, including inactive Adaptive drafts. The existing `config_fingerprint` covers execution settings for complete records. Older files may lack the additional check. The checks detect accidental inconsistencies and do not authenticate the file. An empty Logic field stays empty. Missing settings remain unknown and are written as null in JSON and blank in the summary table. A missing, incomplete or inconsistent setup can be inspected and exported. Its `config_issue` survives re-export. The desktop blocks setup reuse and the engine rejects the resulting `record_only` configuration.

The desktop recalculates identity from the parsed record. In addition to settings and samples it compares the recorded start time, outcome, error, warnings, planned count, elapsed basis and range and pause histories. Identical samples from different recorded experiments can therefore coexist. Import and Restore compare against existing session traces. Cancel discards the pending import, Skip duplicates keeps new records, and Keep copies registers all incoming records. A new import attempt replaces the pending review.

## Instrument CSV

Use **Restore → Instrument CSV** for a local SMU table. Use **Import CSV** for HappyMeasure exports so that their settings, outcome and event records stay intact.

1. Choose a comma-separated UTF-8 file. If it has a preamble, set **Header row** to the row containing the column names. The header must be among the first 100 CSV records. The header and first data row must fit in the 64 KiB preview.
2. Enter a device name if desired. The instrument label doubles as the default trace name. Select the actual source direction and choose **Time** for a time series or **I–V** for a sweep.
3. Check the first values against the instrument export. Choose a distinct column and file unit for each quantity. Check any status flags and compliance indicators in the original file. Only the mapped numeric columns are stored.
4. Choose **Add trace**. The engine converts readings to V, A and s in file order. Review duplicates if prompted. For another channel, reopen the file and select the other set of columns.

Channel and unit suffixes are checked independently. For example, `Voltage(1) [V]` cannot be paired with `Current(2) [mA]`. When unit columns such as `Reading Unit`, `Unit`, `Source Unit`, `Voltage Unit` or `Current Unit` are present, their values must agree with the corresponding mapping on every row. The source direction determines which measurement each generic unit describes. Split mixed-unit exports or convert them to a consistent unit before import.

| Example table | Mapping |
| --- | --- |
| Keithley 2450 or 2460 reading table | Pair `Source Value` with `Reading`. When present, `Source Unit` and `Unit` must match the selected units on every row. |
| [Keithley 2600B buffer](https://www.tek.com/en/keithley-source-measure-units/smu-2600b-series-sourcemeter-manual-8) saved as a table | Map `sourcevalues`, `readings` and optionally `timestamps` from the same buffer. Use relative numeric seconds for elapsed time. |
| [Keysight B2900A Quick IV](https://www.keysight.com/us/en/assets/9018-61213/quick-start-guides/9018-61213.pdf#page=20) | Select one channel, such as `Voltage(2)` with `Current(2)`. Numbered voltage, current and time columns must share the same channel. |
| Other SMU | Map named columns manually. Recognized SI suffixes such as `Voltage_mV` and `Current [µA]` fix the corresponding file unit. |

Use decimal points or scientific notation. Empty cells in selected columns, non-finite quantities, overflow markers with magnitude at least 9.9 × 10³⁷ and inconsistent row widths reject the entire trace. Time traces require non-negative, strictly increasing elapsed values. For I–V files without suitable timing, choose **Omit**. No absolute timestamps, event flags, source readback policy or run outcome are inferred.

The instrument label and column numbers in **Comment** describe the operator’s mapping. This is offline analysis only. The import leaves serial recognition and the next program unchanged. Traces can be analyzed, exported and reopened in a workspace. Incomplete settings block reuse for acquisition.

## Historical SQLite archives

`keith_ivt.data.persistent_store.PersistentDatasetStore` is a compatibility API. The desktop uses the trace registry and CSV for normal work. To inspect an existing database, call `PersistentDatasetStore.read_archive(path)`. It opens the archive read-only and returns `DeviceTrace` records in ascending time order without creating tables or migrating the file.

For writable archives, `PersistentDatasetStore` updates in-memory traces and the active session only after SQLite commits. If a write is rejected, the original trace objects and active session remain available for retry.

Older rows cannot establish completion, elapsed-time basis, planned count or event history. The reader reports `state` and `elapsed_basis` as `unknown`, `planned_total` as `None` and limits `known_settings` to fields actually recorded. Treat `config_issue` as a warning against reusing an incomplete program. An empty event list in a legacy record does not establish that no events occurred.

New rows keep the original SQL v1 configuration keys in `config_json` and add a `_result` member for the outcome, counts and events. This leaves the HappyMeasure CSV v2 format unchanged.
