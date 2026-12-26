"""Single command consumer and a single, independently timed meter owner."""

from __future__ import annotations

from dataclasses import asdict
from hashlib import sha256
import io
from pathlib import Path
import re
from typing import Any
from uuid import uuid4

from keith_ivt.data.dataset_store import DatasetStore
from keith_ivt.drivers.base import is_keithley_vendor
from keith_ivt.drivers.series2400 import PROFILES
from keith_ivt.data.exporters import write_csv_stream
from keith_ivt.instrument.base import SourceMeter
from keith_ivt.instrument.serial_2400 import Keithley2400Serial
from keith_ivt.instrument.simulator import SimulatedKeithley, debug_model_names
from keith_ivt.models import SweepConfig, SweepKind, SweepResult
from keith_ivt.services.serial_discovery import (
    APP_SUPPORTED_BAUD_RATES,
    available_serial_ports,
    supported_2400_identity,
)
from keith_ivt.version import VERSION

from . import backup_history, checkpoint, experiment, instrument_csv, storage
from .transfer import CsvFrames, Upload, sample_page
from .tools import diagnostic, migrate, updates
from .config import MANUAL_OUTPUT_ISSUE, decode_config, preview
from .run import ACTIVE, Run, verify_off


def _target(config: SweepConfig) -> tuple[str, ...]:
    if config.debug:
        return ("sim", config.debug_model)
    return ("serial", config.port, str(config.baud_rate))


def _port_choices() -> dict[str, Any]:
    descriptions: dict[str, str] = {}
    ports = available_serial_ports(descriptions=descriptions)
    return {"ports": ports, **({"portDescriptions": descriptions} if descriptions else {})}


def _identify_serial(serial: Keithley2400Serial) -> tuple[str, str]:
    # Keep these hints scoped to opening and identification. An output check
    # failure must always reach the operator through the separate safety path.
    try:
        serial.connect()
    except OSError as exc:
        raise RuntimeError(
            f"Could not open {serial.port}. Close other apps using this port, "
            "check the adapter and try Detect COM again."
        ) from exc
    try:
        idn = serial.identify()
    except OSError as exc:
        raise RuntimeError(
            f"No valid instrument reply on {serial.port}. Check the cable, RS-232 mode, "
            "baud rate and LF or CR+LF terminator."
        ) from exc
    supported, model = supported_2400_identity(idn)
    if not supported:
        # Never echo an arbitrary IDN field, serial number or firmware to the log.
        detected = "Unrecognized instrument."
        if is_keithley_vendor(idn) and re.fullmatch(r"[0-9]{4}(?:[A-Z]|-[A-Z]{1,3})?", model):
            detected = f"Detected Keithley {model}."
        raise ValueError(f"{detected} Select a supported Keithley model ({', '.join(PROFILES)}).")
    return idn, model


def _session_fingerprint(idn: str) -> bytes:
    # Even manually accepted short identities must remain consistent on the
    # same open handle. Never persist these or grant them startup permission.
    normalized = ",".join(" ".join(field.upper().split()) for field in idn.split(","))
    return sha256(normalized.encode()).digest()


def _identity_key(idn: str, model: str) -> str | None:
    """Keep the serial out of UI responses. Firmware changes do not replace a meter."""
    # A short reply can put firmware in the serial field. Keep ambiguous
    # identities available for manual verification only.
    fields = idn.split(",")
    if len(fields) != 4:
        return None
    vendor = " ".join(fields[0].upper().split())
    unit = fields[2].strip().upper()
    if (
        not vendor.startswith("KEITHLEY")
        or not re.fullmatch(r"[A-Z0-9][A-Z0-9._-]{0,63}", unit)
        or not re.search(r"[1-9]", unit)
    ):
        return None
    return sha256(f"{vendor},{model},{unit}".encode()).hexdigest()


def _expected_identity(msg: dict[str, Any], config: SweepConfig) -> str | None:
    # Never silently downgrade a malformed saved-device request to manual
    # verification. These fields are command metadata, not sweep settings.
    keys = {"autoVerify", "expectedIdentity"}
    if keys.isdisjoint(msg) and keys.isdisjoint(msg["config"]):
        return None
    expected = msg.get("expectedIdentity")
    if (
        config.debug
        or not keys.isdisjoint(msg["config"])
        or msg.get("autoVerify") is not True
        or not isinstance(expected, str)
        or not re.fullmatch(r"[0-9a-f]{64}", expected)
    ):
        raise ValueError("Invalid automatic verification request. Verify the instrument manually.")
    return expected


class Session:
    def __init__(self, folder: Path | None = None):
        self.folder = folder or storage.backup_dir()
        self._engine_id = uuid4().hex
        self.meter: SourceMeter | None = None
        self.target: tuple[str, ...] = ()
        self._fingerprint: bytes | None = None
        self.fast = False
        self._model = ""
        self.runs: dict[str, Run] = {}
        self.latest: Run | None = None
        self.store = DatasetStore()
        self.output_alert = ""
        # Tokens outlive deleted runs to fence delayed starts. Never retain their samples.
        self._launches: dict[str, str | None] = {}
        self._reconnect_required = False
        self._removed_output_verified = True
        self._resolved: set[str] = set()
        self._upload: Upload | None = None
        self._pending_import: list[SweepResult] = []
        self._batch_review = False
        self._pending_export: tuple[str, ...] = ()

    def _disconnect(self) -> None:
        meter, self.meter = self.meter, None
        self.target = ()
        self._fingerprint = None
        self.fast = False
        self._model = ""
        if meter is not None:
            try:
                # A serial adapter can remain open after a downstream swap.
                # An uncertain or failed shutdown must still attempt OFF first.
                idle = (
                    self.latest.output_verified
                    if self.latest is not None
                    else self._removed_output_verified
                )
                if isinstance(meter, Keithley2400Serial) and idle:
                    meter.verify_idle_target()
                meter.output_off()
                verify_off(meter)
            except Exception as exc:
                self.output_alert = (
                    str(exc)
                    if "Output OFF unconfirmed" in str(exc)
                    else f"Output OFF unconfirmed. Verify physical output. {exc}"
                )
                raise RuntimeError(self.output_alert) from exc
            finally:
                meter.close()

    def _discard_upload(self) -> None:
        old, self._upload = self._upload, None
        if old is not None:
            old.close()

    def shutdown(self) -> None:
        run = self.latest
        if run and run.worker:
            run.request("stop", {})
            run.worker.join()
        try:
            self._disconnect()
        finally:
            self._discard_upload()

    def _unwritten(self) -> list[dict[str, Any]]:
        return [
            item
            for run in self.runs.values()
            if (item := run.pending_save(run.id in self._resolved)) is not None
        ]

    def _require_idle_output(self, meter: SourceMeter) -> None:
        # The target has been identified. Never send OFF to establish a
        # connection or authorize Start. A failed query also needs review.
        try:
            verify_off(meter)
        except Exception as exc:
            self.output_alert = "Output OFF unconfirmed. Verify physical output at the instrument."
            raise RuntimeError(self.output_alert) from exc

    def _connect(self, config: SweepConfig, expected: str | None) -> dict[str, Any]:
        self._disconnect()
        identity = None
        if config.debug:
            if config.debug_model not in debug_model_names():
                raise ValueError("Unknown simulator model.")
            sim = SimulatedKeithley(model_name=config.debug_model)
            sim.connect()
            self.meter = sim
            label = config.debug_model
            self.fast = True
        else:
            if config.baud_rate not in APP_SUPPORTED_BAUD_RATES:
                raise ValueError("Choose a supported baud rate that matches the instrument.")
            if config.port not in available_serial_ports():
                raise ValueError(
                    "The selected port is unavailable. Reconnect the adapter and use Detect COM."
                )
            serial = Keithley2400Serial(config.port, config.baud_rate)
            try:
                idn, model = _identify_serial(serial)
                identity = _identity_key(idn, model)
                if expected is not None and identity != expected:
                    raise ValueError(
                        "Instrument identity does not match the saved device. "
                        "Check the port and verify manually."
                    )
                self._require_idle_output(serial)
                serial.context_idn = idn
                self._fingerprint = _session_fingerprint(idn)
                self.fast = model == "2401"
                self._model = model
                label = f"Keithley {model} · {config.port}"
                self.meter = serial
            except Exception:
                serial.close()
                raise
        self.target = _target(config)
        self.latest = None
        self._reconnect_required = False
        self._removed_output_verified = True
        reply: dict[str, Any] = {"label": label, "debug": config.debug, "fast": self.fast}
        if self._model:
            profile = PROFILES[self._model]
            reply.update(
                model=self._model,
                currentRangesA=list(profile.amps),
                voltageRangesV=list(profile.volts),
            )
        if identity:
            reply["identityKey"] = identity
        return reply

    def _verify_before_start(self, meter: SourceMeter) -> None:
        # A USB adapter can stay open while its downstream meter changes.
        # Check the live identity before any reset, configuration or OFF.
        try:
            idn = meter.identify()
            supported, model = supported_2400_identity(idn)
            if not supported or _session_fingerprint(idn) != self._fingerprint:
                raise ValueError("Instrument identity changed. Verify the selected instrument.")
            if model != self._model or (model == "2401") != self.fast:
                raise ValueError("Instrument capabilities changed. Verify the selected instrument.")
            self._require_idle_output(meter)
        except Exception as exc:
            # Never run the ordinary disconnect sequence on an unknown target.
            self.meter = None
            self.target = ()
            self._fingerprint = None
            self.fast = False
            self._model = ""
            try:
                meter.close()
            finally:
                raise RuntimeError(f"Instrument verification failed. {exc}") from exc

    def _preview(self, config: SweepConfig) -> dict[str, Any]:
        plan = preview(config)
        # Match the saved, verified connection only. A preview never does I/O.
        if self._model and self.target == _target(config):
            peak = (
                abs(config.constant_value)
                if config.sweep_kind is SweepKind.CONSTANT_TIME
                else max(abs(plan["min"]), abs(plan["max"]))
            )
            clamp = PROFILES[self._model].validate(self._model, config, peak)
            if clamp is not None:
                plan["rangeCompliance"] = clamp
        return plan

    def _start(self, config: SweepConfig, msg: dict[str, Any]) -> dict[str, Any]:
        if not self.meter or self.target != _target(config):
            raise ValueError("Connect the selected meter before starting.")
        if not config.debug:
            if msg.get("confirmHardware") is not True:
                raise ValueError("Review and confirm the physical measurement.")
            if self._reconnect_required or (self.latest and self.latest.state == "error"):
                raise ValueError("Verify physical output OFF and reconnect after an error.")
        if (config.fast_acquisition or config.custom_acquisition) and not self.fast:
            raise ValueError("Fast and Custom require a validated MODEL 2401 or simulator.")
        total = self._preview(config)["total"]
        if not config.debug:
            self._verify_before_start(self.meter)
        trace = self.store.add_result(SweepResult(config, storage.new_points()))
        run = Run(trace, total, engine_id=self._engine_id)
        run.auto_backup = msg.get("autoBackup") is not False
        try:
            run.start(self.meter, self.folder)
        except Exception:
            self.store.remove(trace.trace_id)
            raise
        self.latest = self.runs[run.id] = run
        return {"runId": run.id, "total": total}

    def _find(self, run_id: str) -> Run:
        if run_id not in self.runs:
            raise ValueError("Unknown run.")
        return self.runs[run_id]

    def _register(self, results: list[SweepResult]) -> dict[str, Any]:
        runs = []
        for result in results:
            trace = self.store.add_result(result)
            run = Run(trace, result.planned_total, engine_id=self._engine_id)
            self.runs[run.id] = run
            config = asdict(result.config)
            known = result.known_settings
            issue = result.config_issue
            if result.config.sweep_kind is SweepKind.MANUAL_OUTPUT:
                # Disable reuse in the desktop without changing the saved record.
                if known is None and not issue:
                    known = tuple(config)
                issue = f"{issue} {MANUAL_OUTPUT_ISSUE}".strip()
            if issue:
                config["record_only"] = True
            runs.append(
                {
                    "runId": run.id,
                    "name": trace.name,
                    "config": config,
                    "configIssue": issue,
                    **({"knownSettings": list(known)} if known is not None else {}),
                    "count": len(result.points),
                    "total": result.planned_total,
                    "state": run.state,
                    "warning": " ".join([*result.warnings, issue]).strip(),
                    "error": result.error,
                    "started": result.start_time,
                    "elapsedBasis": result.elapsed_basis,
                    "rangeEvents": result.range_events,
                    "pauseEvents": result.pause_events,
                }
            )
        return {"runs": runs}

    @staticmethod
    def _launch_id(msg: dict[str, Any]) -> str:
        token = msg.get("launchId")
        if not isinstance(token, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{16,64}", token):
            raise ValueError("Invalid launch ID.")
        return token

    def dispatch(self, msg: dict[str, Any], *, frames: CsvFrames | None = None) -> dict[str, Any]:
        op = msg["op"]
        if op == "shutdown":
            self.shutdown()
            if self.output_alert:
                raise RuntimeError(self.output_alert)
            pending = self._unwritten()
            if any(item.get("writing") for item in pending):
                raise RuntimeError("Backup in progress. Wait or save another copy before closing.")
            if any(item["error"] for item in pending):
                raise RuntimeError(
                    "Backup failed. Save the pending traces to another folder before closing."
                )
            if pending:
                raise RuntimeError(
                    "Unsaved measurements. Save or review each trace before closing."
                )
            return {}
        if op == "recovery_state":
            return {
                "pending": self._unwritten(),
                "outputAlert": self.output_alert,
                "engineId": self._engine_id,
            }
        if op == "verified_by_operator":
            if msg.get("confirmed") is not True:
                raise ValueError("Check output at the instrument first.")
            self.output_alert = ""
            return {}
        if self.output_alert and op in {"start", "connect", "diagnostic"}:
            raise RuntimeError(self.output_alert)
        if op == "abort_start":
            token = self._launch_id(msg)
            # Even an abort delivered before Start must prevent later execution.
            run_id = self._launches.setdefault(token, None)
            run = self.runs.get(run_id) if run_id is not None else None
            if run is None:
                return {"runId": None}
            run.request("stop", {})
            return {"runId": run.id, "total": run.total}
        if op == "poll":
            return self._find(msg["runId"]).poll(msg.get("offset", 0))
        if op in ("pause", "resume", "stop", "range"):
            self._find(msg["runId"]).request(op, msg)
            return {}
        if self.latest and self.latest.state in ACTIVE:
            raise ValueError("Stop the active run before this operation.")
        if op == "update_ready":
            # Never initiate shutdown to find out whether it was safe to
            # update. Shutdown would itself stop a live acquisition.
            if self.output_alert:
                raise RuntimeError(self.output_alert)
            if self._unwritten():
                raise RuntimeError("Save or review unsaved measurements before updating.")
            if self._upload is not None or self._pending_import:
                raise RuntimeError("Finish the pending import before updating.")
            return {}
        if op == "hello":
            latest = max(checkpoint.interrupted(self.folder), default="")
            return {
                "version": VERSION,
                "engineId": self._engine_id,
                "models": debug_model_names(),
                **_port_choices(),
                **({"interrupted": latest} if latest else {}),
            }
        if op == "ports":
            return _port_choices()
        if op == "migrate":
            return migrate(msg["json"], review=msg.get("review") is True)
        if op == "updates":
            return updates()
        if op == "diagnostic":
            if self.meter is not None:
                raise ValueError("Disconnect the current instrument before diagnostics.")
            return diagnostic(msg)
        if op == "connect":
            config = decode_config(msg["config"], connection_only=True)
            return self._connect(config, _expected_identity(msg, config))
        if op == "disconnect":
            self._disconnect()
            return {}
        if op == "preview":
            return self._preview(decode_config(msg["config"]))
        if op == "start":
            launch_token = self._launch_id(msg) if "launchId" in msg else None
            if launch_token is not None and launch_token in self._launches:
                raise ValueError("Start already handled or cancelled.")
            config = decode_config(msg["config"])
            if launch_token is not None:
                self._launches[launch_token] = None
            started = self._start(config, msg)
            if launch_token is not None:
                self._launches[launch_token] = started["runId"]
            return started
        if op == "sample_page":
            run = self._find(msg["runId"])
            if run.worker is not None:
                raise ValueError("Use polling for acquired data.")
            return sample_page(run.id, run.result, msg.get("offset", 0))
        if op in ("export", "export_stream"):
            self._pending_export = ()
            ids = msg.get("runIds")
            if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
                raise ValueError("Select traces to export.")
            if len(set(ids)) != len(ids):
                raise ValueError(
                    "Repeated trace in workspace."
                    if msg.get("workspace") is not None
                    else "Repeated trace in export."
                )
            results = [self._find(i).result for i in ids]
            if msg.get("workspace") is not None:
                if op == "export_stream":
                    if frames is None:
                        raise ValueError("Missing workspace stream.")
                    experiment.write(results, msg["workspace"], frames)
                    frames.flush()
                    return {"bytes": frames.sent}
                # Development browser adapter only. Native saves always stream.
                if sum(len(r.points) for r in results) > 100_000:
                    raise ValueError("Use the desktop for large workspace exports.")
                text_stream = io.StringIO(newline="")
                experiment.write(results, msg["workspace"], text_stream)
                return {"workspace": text_stream.getvalue()}
            if op == "export_stream":
                if frames is None:
                    raise ValueError("Missing native CSV stream.")
                write_csv_stream(results, frames)
                frames.flush()
                self._pending_export = tuple(ids)
                return {"bytes": frames.sent}
            text = storage.export_csv(results)
            self._pending_export = tuple(ids)
            return {"csv": text}
        if op == "backup":
            run = self._find(msg["runId"])
            if not run.result.points:
                raise ValueError("No points available to back up.")
            return {"saved": run.save_backup(self.folder)}
        if op == "export_saved":
            # The desktop acknowledges a successful atomic Save As. Resolve the
            # entire export before clearing any recovery notices.
            ids = msg.get("runIds")
            if (
                not self._pending_export
                or not isinstance(ids, list)
                or tuple(ids) != self._pending_export
            ):
                raise ValueError("Save confirmation does not match the latest export.")
            exported = [self._find(rid) for rid in ids]
            self._pending_export = ()
            for run in exported:
                run.acknowledge_export()
                self._resolved.add(run.id)
            return {}
        if op == "discard_unsaved":
            run = self._find(msg["runId"])
            if (
                msg.get("confirmed") is not True
                or run.backup_error
                or run.backup_pending
                or not any(item["runId"] == run.id for item in self._unwritten())
            ):
                raise ValueError("Confirm an unsaved trace without a backup failure.")
            self._resolved.add(run.id)
            return {}
        if op == "backups":
            return {"names": storage.list_backups(self.folder)}
        if op == "backup_summaries":
            return {"items": backup_history.summaries(self.folder, msg.get("names"))}
        if op == "backup_preview":
            return backup_history.preview(self.folder, msg["name"])
        if op == "instrument_columns":
            return instrument_csv.preview(msg["prefix"], msg["line"])
        if op == "import_begin":
            self._discard_upload()
            self._pending_import = []
            self._upload = Upload(msg["size"])
            return {"token": self._upload.token}
        if op in ("import_block", "import_abort", "import_finish"):
            upload = self._upload
            if upload is None or upload.token != msg.get("token"):
                raise ValueError("Unexpected upload token.")
            if op == "import_abort":
                self._discard_upload()
                return {}
            if op == "import_block":
                try:
                    return {"received": upload.append(msg["offset"], msg["data"])}
                except Exception:
                    self._discard_upload()
                    raise
            try:
                if "workspace" in msg:
                    results = experiment.read(upload.complete_path(), msg["workspace"])
                    return self._register(results)
                if "mapping" in msg:
                    results = [instrument_csv.read(upload.complete_path(), msg["mapping"])]
                else:
                    results = upload.finish()
            finally:
                self._discard_upload()
        if op in ("restore", "import", "import_finish"):
            self._pending_import = []
            batch = op == "restore" and "names" in msg
            if batch:
                results = storage.restore_many(self.folder, msg["names"])
            elif op == "restore":
                results = storage.restore(self.folder, msg["name"])
            elif op == "import":
                results = storage.import_csv(msg["csv"])
            if msg.get("review") is True and (self.runs or batch):
                matches = storage.duplicate_indices(
                    [r.result for r in self.runs.values()], results, within_batch=batch
                )
                if matches:
                    self._batch_review = batch
                    self._pending_import = results
                    return {"duplicates": len(matches), "runs": []}
            return self._register(results)
        if op == "resolve_import":
            incoming, self._pending_import = self._pending_import, []
            if not incoming or msg.get("action") == "cancel":
                return {"runs": []}
            if msg.get("action") == "skip":
                matches = storage.duplicate_indices(
                    [r.result for r in self.runs.values()],
                    incoming,
                    within_batch=self._batch_review,
                )
                incoming = [r for i, r in enumerate(incoming) if i not in matches]
            elif msg.get("action") != "keep":
                raise ValueError("Choose whether to import duplicates.")
            return self._register(incoming)
        if op == "remove":
            run = self._find(msg["runId"])
            if run.backup_error or (run.backup_pending and run.id not in self._resolved):
                raise ValueError("Retry backup or save the CSV before removing this trace.")
            self.store.remove(run.trace_id)
            del self.runs[run.id]
            self._resolved.discard(run.id)
            if self.latest is run:
                self._reconnect_required = not run.result.config.debug and run.state == "error"
                self._removed_output_verified = run.output_verified
                self.latest = None
            return {}
        raise ValueError("Unknown engine command.")
