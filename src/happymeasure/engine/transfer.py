"""Bounded transfers for idle CSV tasks. The live polling path stays independent."""

from __future__ import annotations

import base64
import binascii
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, BinaryIO
from uuid import uuid4

from keith_ivt.models import SweepResult

from . import storage

PAGE_ROWS = 32768
BLOCK_BYTES = 768 * 1024


def sample_page(run_id: str, result: SweepResult, offset: int) -> dict[str, Any]:
    count = len(result.points)
    if type(offset) is not int or not 0 <= offset < count:
        raise ValueError("Invalid sample page offset.")
    stop = min(count, offset + PAGE_ROWS)
    data = storage.point_bytes(result.points, offset, stop)
    return {
        "runId": run_id,
        "offset": offset,
        "count": count,
        "rows": stop - offset,
        "packed": base64.b64encode(data).decode("ascii"),
    }


class Upload:
    """One private staging file per session, identified by an opaque token."""

    def __init__(self, size: int):
        if type(size) is not int or size <= 0:
            raise ValueError("Invalid CSV size.")
        self.size = size
        self.token = uuid4().hex
        self.received = 0
        self.folder = TemporaryDirectory()
        self.path = Path(self.folder.name) / "Imported.csv"

    def close(self) -> None:
        self.folder.cleanup()

    def append(self, offset: int, data: str) -> int:
        if type(offset) is not int or offset != self.received:
            raise ValueError("Unexpected CSV block offset.")
        if not isinstance(data, str) or not data or len(data) > 4 * (BLOCK_BYTES // 3):
            raise ValueError("Invalid CSV block size.")
        try:
            raw = base64.b64decode(data, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValueError("Malformed CSV block.") from exc
        if not raw or len(raw) + offset > self.size:
            raise ValueError("Unexpected CSV block size.")
        with self.path.open("ab") as stream:
            if stream.write(raw) != len(raw):
                raise OSError("Incomplete CSV write.")
        self.received += len(raw)
        return self.received

    def complete_path(self) -> Path:
        if self.received != self.size or self.path.stat().st_size != self.size:
            raise ValueError("Incomplete CSV upload.")
        return self.path

    def finish(self) -> list[SweepResult]:
        return storage.read_csv(self.complete_path())


class CsvFrames:
    """Send CSV in order on the native pipe without creating a full CSV string."""

    def __init__(self, sink: BinaryIO, request_id: str):
        self._sink = sink
        self._id = request_id
        self._text = io.StringIO(newline="")
        self.sent = 0

    def write(self, text: str) -> int:
        # Keep individual JSON frames bounded even for long metadata fields.
        for start in range(0, len(text), 131072):
            self._text.write(text[start : start + 131072])
            if self._text.tell() >= 131072:
                self.flush()
        return len(text)

    def flush(self) -> None:
        chunk = self._text.getvalue()
        if not chunk:
            return
        frame = {"id": self._id, "offset": self.sent, "chunk": chunk}
        self._sink.write(json.dumps(frame, ensure_ascii=False).encode("utf-8") + b"\n")
        self.sent += len(chunk.encode("utf-8"))
        self._text.seek(0)
        self._text.truncate()
