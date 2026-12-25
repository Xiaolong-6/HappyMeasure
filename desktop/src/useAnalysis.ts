import { useEffect, useState } from "react";
import type { Trace } from "./model";
import type { Snapshot, Summary } from "./sampling";

type Report = {
  source: Trace[];
  done: number;
  results?: Map<string, Summary>;
  error?: string;
};

// Process one immutable trace at a time away from the rendering thread.
// Transfer fresh copies only. Never detach the bench's sample columns.
// Closing the dialog or switching target cancels even a long percentile sort.
export function useAnalysis(rows: Trace[], batch: boolean) {
  const [report, setReport] = useState<Report>();
  useEffect(() => {
    if (!rows.length) return;
    const results = new Map<string, Summary>();
    let worker: Worker;
    let live = true;
    function fail(reason: string) {
      if (!live) return;
      live = false;
      worker?.terminate();
      setReport({ source: rows, done: results.size, error: reason });
    }
    function next() {
      if (!live) return;
      if (rows.length === results.size) {
        setReport({ source: rows, done: results.size, results });
        worker.terminate();
        return;
      }
      const t = rows[results.size];
      setReport({ source: rows, done: results.size });
      try {
        const elapsed = t.points.elapsed.slice();
        const measured = batch ? t.points.measured.slice() : undefined;
        const payload: Snapshot = {
          elapsed,
          measured,
          pauses: t.pauseEnds ?? new Set(),
        };
        worker.postMessage(
          payload,
          measured ? [elapsed.buffer, measured.buffer] : [elapsed.buffer],
        );
      } catch {
        fail(
          "Could not copy readings for analysis. Close other workspaces and try again.",
        );
      }
    }
    try {
      worker = new Worker(new URL("./sampling.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({
        data,
      }: MessageEvent<Summary | { error: string }>) => {
        if (!live) return;
        const t = rows[results.size];
        if ("error" in data) return fail("Trace " + t.no + " · " + data.error);
        results.set(t.id, data);
        next();
      };
      worker.onerror = worker.onmessageerror = () =>
        fail("Could not process these readings. Reopen Analysis to retry.");
      next();
    } catch {
      fail("Could not start analysis. Reopen Analysis to retry.");
    }
    return () => {
      live = false;
      worker?.terminate();
    };
  }, [rows, batch]);
  return report?.source === rows ? report : undefined;
}
