import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Pager, pageSize } from "./AnalysisPager";
import {
  intervalCsv,
  matchInterval,
  referenceWindow,
  selectedInterval,
  timeLabels,
  timeRecord,
  type IntervalRow,
  type IntervalWindow,
} from "./intervalComparison";
import { hint, tip } from "./help/tip";
import { num, type Trace } from "./model";
import { valueText } from "./plotMath";
import { Seg } from "./Setup";
import type { Bench } from "./useBench";
import "./analysis.css";
import "./batchIntervals.css";

export function BatchIntervals({ b }: { b: Bench }) {
  const pins = b.batchPins;
  const records = useMemo(
    () =>
      b.runs.filter(
        (t) =>
          timeRecord(t) &&
          t.id !== b.incomplete?.id &&
          !t.recovering &&
          t.points.length,
      ),
    [b.runs, b.incomplete],
  );
  const ref = records.find((t) => t.id === pins?.id);
  const range = useMemo(
    () => (pins && ref ? referenceWindow(ref, pins) : undefined),
    [ref, pins],
  );
  const rows = useMemo(
    () => (ref ? [ref, ...records.filter((t) => t !== ref)] : []),
    [ref, records],
  );
  if (b.active || b.starting || !range)
    return (
      <p>
        Choose two readings on a completed Time trace with increasing
        timestamps.
      </p>
    );
  return <Report b={b} range={range} rows={rows} />;
}

function Report({
  b,
  range,
  rows,
}: {
  b: Bench;
  range: IntervalWindow;
  rows: Trace[];
}) {
  const [page, setOffset] = useState(0);
  const offset = page < rows.length ? page : 0;
  const [tab, setTab] = useState("Signal");
  const [saved, save] = useState("");
  const [choices, setChoices] = useState<Map<string, string>>();
  const [report, setReport] = useState<{
    rows: Trace[];
    results?: IntervalRow[];
    error?: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function compute() {
      const results: IntervalRow[] = [];
      for (const row of rows) {
        if (results.length && results.length % 8 === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        results.push(await matchInterval(row, range, signal));
      }
      if (signal.aborted) return;
      setReport({ rows, results });
    }
    void compute().catch(() => {
      if (!signal.aborted)
        setReport({ rows, error: "Unable to compare the original samples." });
    });
    return () => controller.abort();
  }, [rows, range]);
  if (report?.rows === rows && report.error)
    return (
      <div className="warning" role="alert">
        {report.error}
      </div>
    );
  if (report?.rows !== rows || !report.results)
    return <p role="status">Reading original samples…</p>;
  const results = report.results;
  const chosen = results.filter((r) => selectedInterval(r, choices));
  const selected = new Set(chosen.map((r) => r.t.id));
  const unit = range.ref.mode === "VOLT" ? "A" : "V";
  const timing = tab === "Timing";
  const headers = timing
    ? ["First", "Last", "Duration", "Mean rate", "Drift"]
    : ["Mean", "Std. dev.", "Peak to peak", "Minimum", "Maximum"];
  const display = (n: number | null, u: string) =>
    n === null ? "—" : valueText(n, u, 5);
  const bounds = timeLabels(range.start, range.end).join(" – ");
  const update = (ids: Set<string>) => {
    save("");
    setChoices(
      new Map(
        results.filter((r) => ids.has(r.t.id)).map((r) => [r.t.id, r.note]),
      ),
    );
  };
  const download = () =>
    b.guard(async () => {
      save("");
      if (
        await b.download(
          "HappyMeasure-intervals.csv",
          intervalCsv(range, chosen),
        )
      )
        save(
          "Saved " +
            num(chosen.length) +
            (chosen.length === 1 ? " interval" : " intervals"),
        );
    });
  return (
    <>
      <div className="deskRow intervalMode">
        <div>
          <strong>
            Trace #{range.ref.no} · {bounds}
          </strong>
          <div className="deskNote">
            {unit === "A" ? "Measured current" : "Measured voltage"} · Elapsed
            time from each run
          </div>
        </div>
        <Seg labels={["Signal", "Timing"]} value={tab} set={setTab} />
      </div>
      <div className="deskRow">
        <div className="deskTools analysisChooser">
          <strong aria-live="polite">
            {num(chosen.length)} of {num(rows.length)} selected
          </strong>
          <button
            className="outline"
            onClick={() =>
              update(
                new Set(
                  results.filter((r) => r.stats && !r.note).map((r) => r.t.id),
                ),
              )
            }
            {...tip(
              hint(
                "Full windows",
                "Select all matching traces without review flags, including hidden ones.",
              ),
            )}
          >
            Full windows
          </button>
          <button className="outline" onClick={() => update(new Set())}>
            None
          </button>
        </div>
        <Pager count={rows.length} offset={offset} set={setOffset} />
      </div>
      <div className="scrollTable">
        <table
          className="analysisTable intervalTable"
          aria-label="Batch interval statistics"
        >
          <thead>
            <tr>
              <th>Time trace</th>
              <th>Samples</th>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results
              .slice(offset, offset + pageSize)
              .map(({ t, stats: s, note }) => {
                const name = t.name || t.config.device_name;
                const source = unit === "A" ? "V" : "A";
                const values =
                  s &&
                  (timing
                    ? [
                        ...timeLabels(
                          t.points.elapsed[s.first],
                          t.points.elapsed[s.last],
                        ),
                        display(s.duration, "s"),
                        display(s.rate, "Sa/s"),
                        display(s.drift, unit + "/s"),
                      ]
                    : [s.mean, s.sigma, s.span, s.min, s.max].map((n) =>
                        display(n, unit),
                      ));
                return (
                  <tr key={t.id}>
                    <td>
                      <label
                        className="check"
                        {...tip(
                          hint(
                            "Trace " + t.no,
                            name,
                            [t.error, t.warning, t.backupError]
                              .filter(Boolean)
                              .join(" · ") || undefined,
                          ),
                        )}
                      >
                        <input
                          aria-label={"Include trace " + t.no}
                          type="checkbox"
                          disabled={!s}
                          checked={selected.has(t.id)}
                          onChange={(event) => {
                            const next = new Set(selected);
                            if (event.target.checked) next.add(t.id);
                            else next.delete(t.id);
                            update(next);
                          }}
                        />
                        <b>#{t.no}</b>
                        <span>{name}</span>
                      </label>
                      {s && (
                        <div className="deskNote">
                          {t.visible ? "" : "Hidden · "}
                          {display(s.sourceMin, source)}
                          {s.sourceMin !== s.sourceMax
                            ? " – " + display(s.sourceMax, source)
                            : ""}
                        </div>
                      )}
                      {s && note && (
                        <div
                          className="intervalReview"
                          data-fault={
                            !!(t.error || t.state === "error" || t.backupError)
                          }
                        >
                          {note}
                        </div>
                      )}
                    </td>
                    {s && values ? (
                      <>
                        <td>{num(s.count)}</td>
                        {values.map((v, i) => (
                          <td key={headers[i]}>{v}</td>
                        ))}
                      </>
                    ) : (
                      <td colSpan={6}>{note}</td>
                    )}
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      <p>
        Timing shows the first and last readings inside the window. Hidden and
        flagged traces start unchecked.
      </p>
      <div className="deskRow">
        <span className="deskNote" role="status">
          {saved || "CSV includes signal and timing statistics in SI units."}
        </span>
        <button
          className="primary"
          disabled={!chosen.length || b.busy}
          onClick={() => void download()}
          {...tip(
            hint(
              "Interval CSV",
              "Save checked intervals across all pages. This does not save raw readings or clear backup warnings.",
            ),
          )}
        >
          <Download />
          Interval CSV…
        </button>
      </div>
    </>
  );
}
