"""Single command consumer and a single, independently timed meter owner."""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path
from typing import Any

from keith_ivt.data.dataset_store import DatasetStore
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

from . import storage
from .config import decode_config, preview
from .run import ACTIVE, Run, verify_off


def _target(config: SweepConfig) -> tuple[str, ...]:
    if config.debug:
        return ("sim", config.debug_model)
    return ("serial", config.port, str(config.baud_rate))


class Session:
    def __init__(self, folder: Path | None = None):
        self.folder = folder or storage.backup_dir()
        self.meter: SourceMeter | None = None
        self.target: tuple[str, ...] = ()
        self.fast = False
        self.runs: dict[str, Run] = {}
        self.latest: Run | None = None
        self.store = DatasetStore()

    def _disconnect(self) -> None:
        meter, self.meter = self.meter, None
        self.target = ()
        self.fast = False
        if meter is not None:
            try:
                meter.output_off()
                verify_off(meter)
            finally:
                meter.close()

    def shutdown(self) -> None:
        run = self.latest
        if run and run.worker:
            run.request("stop", {})
            run.worker.join()
        self._disconnect()

    def _connect(self, config: SweepConfig) -> dict[str, Any]:
        self._disconnect()
        if config.debug:
            if config.debug_model not in debug_model_names():
                raise ValueError("Unknown simulator model.")
            sim = SimulatedKeithley(model_name=config.debug_model)
            sim.connect()
            self.meter = sim
            label = config.debug_model
            self.fast = True
        else:
            valid_baud = config.baud_rate in APP_SUPPORTED_BAUD_RATES
            if not valid_baud or config.port not in available_serial_ports():
                raise ValueError("Choose an available port and supported baud rate.")
            serial = Keithley2400Serial(config.port, config.baud_rate)
            try:
                serial.connect()
                supported, model = supported_2400_identity(serial.identify())
                if not supported:
                    raise ValueError("Expected a supported Keithley 2400-series instrument.")
                verify_off(serial)
                self.fast = model == "2401"
                label = f"Keithley {model} · {config.port}"
                self.meter = serial
            except Exception:
                serial.close()
                raise
        self.target = _target(config)
        self.latest = None
        return {"label": label, "debug": config.debug, "fast": self.fast}

    def _start(self, config: SweepConfig, msg: dict[str, Any]) -> dict[str, Any]:
        if not self.meter or self.target != _target(config):
            raise ValueError("Connect the selected meter before starting.")
        if not config.debug:
            if msg.get("confirmHardware") is not True:
                raise ValueError("Review and confirm the physical measurement.")
            if self.latest and self.latest.state == "error":
                raise ValueError("Verify physical output OFF and reconnect after an error.")
        if config.sweep_kind is SweepKind.MANUAL_OUTPUT:
            if msg.get("token") != "ENABLE OUTPUT" or msg.get("confirmManual") is not True:
                raise ValueError("Manual output requires the interlock and pulse confirmation.")
        if (config.fast_acquisition or config.custom_acquisition) and not self.fast:
            raise ValueError("Fast and Custom require a validated MODEL 2401 or simulator.")
        total = preview(config)["total"]
        trace = self.store.add_result(SweepResult(config, []))
        run = Run(trace, total)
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
            run = Run(self.store.add_result(result), len(result.points))
            self.runs[run.id] = run
            runs.append({"runId": run.id, "config": asdict(result.config), "count": run.total})
        return {"runs": runs}

    def dispatch(self, msg: dict[str, Any]) -> dict[str, Any]:
        op = msg["op"]
        if op == "shutdown":
            self.shutdown()
            return {}
        if op == "poll":
            return self._find(msg["runId"]).poll(msg.get("offset", 0))
        if op in ("pause", "resume", "stop", "range"):
            self._find(msg["runId"]).request(op, msg)
            return {}
        if self.latest and self.latest.state in ACTIVE:
            raise ValueError("Stop the active run before this operation.")
        if op == "hello":
            ports = available_serial_ports()
            return {"version": VERSION, "models": debug_model_names(), "ports": ports}
        if op == "ports":
            return {"ports": available_serial_ports()}
        if op == "connect":
            return self._connect(decode_config(msg["config"], connection_only=True))
        if op == "disconnect":
            self._disconnect()
            return {}
        if op == "preview":
            return preview(decode_config(msg["config"]))
        if op == "start":
            return self._start(decode_config(msg["config"]), msg)
        if op == "export":
            ids = msg["runIds"]
            if not isinstance(ids, list):
                raise ValueError("Select traces to export.")
            return {"csv": storage.export_csv([self._find(i).result for i in ids])}
        if op == "backup":
            result = self._find(msg["runId"]).result
            if not result.points:
                raise ValueError("No points available to back up.")
            storage.backup(result, self.folder)
            return {}
        if op == "backups":
            return {"names": storage.list_backups(self.folder)}
        if op == "restore":
            return self._register(storage.restore(self.folder, msg["name"]))
        if op == "import":
            return self._register(storage.import_csv(msg["csv"]))
        if op == "remove":
            run = self._find(msg["runId"])
            self.store.remove(int(run.id))
            del self.runs[run.id]
            return {}
        raise ValueError("Unknown engine command.")
