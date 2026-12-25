"""HappyMeasure desktop sidecar. Stdout carries only UTF-8 NDJSON replies."""

from __future__ import annotations

import json
import sys
from typing import BinaryIO

from .session import Session
from .transfer import CsvFrames


def serve(session: Session, source: BinaryIO, sink: BinaryIO) -> None:
    try:
        for line in source:
            request_id = None
            closing = False
            try:
                request = json.loads(line.decode("utf-8"))
                if not isinstance(request, dict):
                    raise ValueError("Expected a request object.")
                request_id = request.get("id")
                if request.get("op") == "export_stream":
                    if not isinstance(request_id, str):
                        raise ValueError("Missing stream request ID.")
                    data = session.dispatch(request, frames=CsvFrames(sink, request_id))
                else:
                    data = session.dispatch(request)
                # A rejected close leaves the pipe and in-memory traces available.
                closing = request.get("op") == "shutdown"
                response = json.dumps({"id": request_id, "ok": True, "data": data}, allow_nan=False)
            except Exception as exc:
                response = json.dumps(
                    {
                        "id": request_id,
                        "ok": False,
                        "error": str(exc),
                        **({"outputAlert": session.output_alert} if session.output_alert else {}),
                    }
                )
            sink.write(response.encode("utf-8") + b"\n")
            sink.flush()
            if closing:
                break
    finally:
        try:
            session.shutdown()
        finally:
            for run in session.runs.values():
                run.wait_for_unattended_save()


def main() -> int:
    if sys.argv[1:2] == ["--endurance"]:
        from .endurance import main as endurance_main

        endurance_main(sys.argv[2:])
        return 0
    serve(Session(), sys.stdin.buffer, sys.stdout.buffer)
    return 0
