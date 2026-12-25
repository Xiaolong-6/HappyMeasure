import { useEffect, useState } from "react";
import { ArrowLeftRight, Copy, Download } from "lucide-react";
import { hint, tip } from "./help/tip";
import { Pager, pageSize } from "./AnalysisPager";
import { measure, num, source, statusLabel, type Trace } from "./model";
import { valueText } from "./plotMath";
import { pairRow, pairSweeps, pairText, type SweepPairs } from "./sweepPairs";
import type { Bench } from "./useBench";

export function SweepTable({ b, t }: { b: Bench; t: Trace }) {
  const [result, setResult] = useState<SweepPairs | string>();
  const [offset, setOffset] = useState(0);
  const [message, show] = useState("");
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    pairSweeps(t, signal).then(
      (pairs) => {
        if (!signal.aborted) setResult(pairs);
      },
      (err) => {
        if (!signal.aborted)
          setResult(err.message || "Unable to compare this trace.");
      },
    );
    return () => request.abort();
  }, [t]);
  if (!result)
    return (
      <div className="deskEmpty" role="status">
        Matching recorded sources…
      </div>
    );
  if (typeof result === "string")
    return (
      <div className="deskEmpty">
        <ArrowLeftRight />
        <strong>No sweep comparison</strong>
        {result}
      </div>
    );

  const pairs = result;
  const count = pairs.cycle.length;
  const unit = measure(t.config),
    xUnit = source(t.config);
  const display = (v?: number) =>
    v === undefined ? "—" : valueText(v, unit, 8);
  const rows = Array.from(
    { length: Math.min(pageSize, count - offset) },
    (_, i) => pairRow(t, pairs, offset + i),
  );
  const output = (csv: boolean) =>
    b.guard(async () => {
      show("");
      let text;
      try {
        text = pairText(t, pairs, csv ? "," : "\t");
      } catch (e) {
        show(e instanceof Error ? e.message : "Could not prepare sweep table.");
        return;
      }
      if (csv) {
        if (await b.download("HappyMeasure-sweep-" + t.no + ".csv", text))
          show("Sweep table saved");
      } else {
        try {
          await navigator.clipboard.writeText(text);
          show("All rows copied");
        } catch {
          show("Clipboard unavailable. Save the table as CSV.");
        }
      }
    }, "Files");
  return (
    <>
      <div className="deskRow">
        <strong>
          {num(pairs.paired)} matched · {num(count - pairs.paired)} unmatched ·{" "}
          {statusLabel[t.state]}
        </strong>
        <Pager count={count} offset={offset} set={setOffset} />
      </div>
      <div className="scrollTable">
        <table
          className="analysisTable pairTable"
          aria-label="Forward and reverse sweep readings"
        >
          <thead>
            <tr>
              <th>Cycle</th>
              <th
                {...tip(
                  hint(
                    "Original sample numbers",
                    "Forward and reverse positions in acquisition order.",
                  ),
                )}
              >
                # Fwd / Rev
              </th>
              <th>{xUnit === "V" ? "Voltage" : "Current"}</th>
              <th>Forward</th>
              <th>Reverse</th>
              <th>{unit === "A" ? "ΔI" : "ΔV"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ cycle, f, r, a, b, x, delta }, i) => (
              <tr key={offset + i}>
                <td>{num(cycle)}</td>
                <td>
                  {f || "—"} / {r || "—"}
                </td>
                <td
                  {...tip(
                    hint(
                      "Recorded source",
                      "Forward · " + (a ? a[0] + " " + xUnit : "No sample"),
                      "Reverse · " + (b ? b[0] + " " + xUnit : "No sample"),
                    ),
                  )}
                >
                  {valueText(x, xUnit, 8)}
                </td>
                <td>{display(a?.[1])}</td>
                <td>{display(b?.[1])}</td>
                <td>
                  {a && b && delta === undefined
                    ? "Out of range"
                    : display(delta)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Δ = Reverse − Forward at matching recorded sources. Each turning sample
        belongs to the leg that reached it. A dash means no matching reading.
      </p>
      {(t.warning || t.error) && (
        <div className="warning">
          {[t.warning, t.error].filter(Boolean).join(" · ")}
        </div>
      )}
      <div className="deskRow">
        <span className="deskNote" role="status">
          {message}
        </span>
        <div className="deskActions">
          <button
            className="outline"
            disabled={b.busy}
            onClick={() => void output(false)}
            {...tip(
              hint(
                "Copy all rows",
                "Copy every page as tab-separated SI values with original sample numbers.",
              ),
            )}
          >
            <Copy /> Copy all
          </button>
          <button
            className="primary"
            disabled={b.busy}
            onClick={() => void output(true)}
            {...tip(
              hint(
                "Sweep CSV",
                "Save the whole comparison in SI units. Use Readings CSV to save the original measurements.",
              ),
            )}
          >
            <Download /> Sweep CSV…
          </button>
        </div>
      </div>
    </>
  );
}
