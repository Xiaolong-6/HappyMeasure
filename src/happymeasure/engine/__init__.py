"""HappyMeasure desktop sidecar. Stdout carries only UTF-8 NDJSON replies."""

from __future__ import annotations

import json
import sys
from typing import BinaryIO

from .session import Session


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
                data = session.dispatch(request)
                # A rejected close leaves the pipe and in-memory traces available.
                closing = request.get("op") == "shutdown"
                response = json.dumps({"id": request_id, "ok": True, "data": data}, allow_nan=False)
            except Exception as exc:
                response = json.dumps({"id": request_id, "ok": False, "error": str(exc)})
            sink.write(response.encode("utf-8") + b"\n")
            sink.flush()
            if closing:
                break
    finally:
        session.shutdown()


def main() -> int:
    serve(Session(), sys.stdin.buffer, sys.stdout.buffer)
    return 0
