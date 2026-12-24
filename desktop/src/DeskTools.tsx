import { tip } from "./help/tip";
import { settingsHelp, dataHelp } from "./help/actions";
import { useRef, useState } from "react";
import { call } from "./bridge";
import { Check, Field, currentProgram } from "./Setup";
import {
  defaults,
  fmt,
  readPresets,
  measure,
  normalizePreferences,
  timingRows,
  source,
  savePresets,
  span,
  titleFor,
  wire,
  type Config,
  type Prefs,
} from "./model";
import type { Bench } from "./useBench";
type Props = { b: Bench };
type Migration = {
  presets: { name: string; config: Config; total: number | null }[];
  skipped: { name: string; reason: string }[];
  prefs: Partial<Prefs>;
};

function ClassicProgram({
  name,
  config: c,
  total,
}: Migration["presets"][number]) {
  const adaptive = c.sweep_kind === "ADAPTIVE";
  const rows = timingRows(c);
  if (c.sweep_kind !== "TIME")
    rows.push(["Direction", c.hysteresis ? "Forward + reverse" : "Forward"]);
  if (adaptive)
    rows.push([
      "Remove duplicates",
      !c.adaptive_remove_duplicates
        ? "Off"
        : c.adaptive_segments
          ? "Across segments"
          : "Adjacent only",
    ]);
  rows.push(
    [
      "Source range",
      c.auto_source_range ? "Auto" : fmt(c.source_range, source(c)),
    ],
    [
      "Read range",
      c.auto_measure_range ? "Auto" : fmt(c.measure_range, measure(c)),
    ],
  );
  return (
    <section className="classicProgram">
      <div className="between">
        <b>{name}</b>
        {total != null && (
          <small>
            <span>{total.toLocaleString("en-US")}</span>{" "}
            {total === 1 ? "point" : "points"}
          </small>
        )}
      </div>
      <p>
        {titleFor(c)} · {span(c)} · Limit {fmt(c.compliance, measure(c))} ·{" "}
        {wire(c)}
      </p>
      <details>
        <summary>
          {adaptive
            ? (c.adaptive_segments ? "Segment table" : "Logic") +
              " · " +
              source(c)
            : "Program details"}
        </summary>
        {adaptive && (
          <>
            <pre>{c.adaptive_segments || c.adaptive_logic}</pre>
            {c.adaptive_segments && (
              <small className="muted">
                The table defines this sequence. Any separate Logic text stays
                in the original file.
              </small>
            )}
          </>
        )}
        <div className="detailList">
          {rows.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <b>{value}</b>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

export function Classic({ b }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [candidate, review] = useState<Migration & { fileName: string }>();
  const [applyPrefs, setPrefs] = useState(false);
  async function read(file: File) {
    review(undefined);
    setPrefs(false);
    await b.guard(async () => {
      const data = await call<Migration>("migrate", {
        json: await file.text(),
        review: true,
      });
      review({ ...data, fileName: file.name });
    });
  }
  function apply(data: Migration) {
    if (!data.presets.length) return;
    const previous = readPresets().items;
    const names = new Set(previous.map((p) => p.name));
    const items = data.presets.map(({ name, config }) => {
      const base = name;
      for (let i = 2; names.has(name); i++) name = base + " (" + i + ")";
      names.add(name);
      return {
        name,
        config: {
          ...defaults,
          ...(config.mode === "CURR" ? currentProgram : {}),
          ...config,
        },
      };
    });
    if (!savePresets([...items, ...previous])) return;
    if (applyPrefs)
      b.setSettings((p) => normalizePreferences({ ...p, ...data.prefs }));
    b.open("Presets");
    b.say("Added " + items.length + " preset(s)");
  }
  return (
    <>
      <p>
        Review settings or presets before adding them. Your instrument, current
        setup and original file stay unchanged.
      </p>
      <input
        type="file"
        accept=".json"
        hidden
        ref={fileInput}
        aria-label="Classic JSON"
        disabled={b.busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f);
          e.target.value = "";
        }}
      />
      <div className="row classicFile">
        <button
          className="outline"
          type="button"
          disabled={b.busy}
          {...tip(settingsHelp.classic)}
          onClick={() => fileInput.current?.click()}
        >
          Choose JSON…
        </button>
        <span className="muted">
          {candidate?.fileName ?? "Classic settings or presets"}
        </span>
      </div>
      {candidate && (
        <>
          {!!candidate.skipped.length && (
            <section className="warning classicIssues" role="status">
              <strong>
                {candidate.presets.length} ready to add ·{" "}
                {candidate.skipped.length} skipped
              </strong>
              {candidate.skipped.map(({ name, reason }) => (
                <p key={name}>
                  <b>{name.trim() || "Unnamed preset"}</b> — {reason}
                </p>
              ))}
            </section>
          )}
          {candidate.presets.map((entry) => (
            <ClassicProgram key={entry.name} {...entry} />
          ))}
          {!!Object.keys(candidate.prefs).length && (
            <>
              <Check
                help={settingsHelp.applyPrefs}
                label="Also apply classic preferences"
                on={applyPrefs}
                set={setPrefs}
              />
              <p>
                {candidate.prefs.dark ? "Dark" : "Light"} ·{" "}
                {candidate.prefs.font} · {candidate.prefs.scale}% · Backup{" "}
                {candidate.prefs.autoBackup ? "on" : "off"} · Log{" "}
                {candidate.prefs.record ? "on" : "off"} · Front panel{" "}
                {candidate.prefs.openPanel ? "auto" : "manual"} · Refresh{" "}
                {candidate.prefs.refresh} ms · {candidate.prefs.lastN || "All"}{" "}
                points · Markers {candidate.prefs.markers ? "on" : "off"}
              </p>
            </>
          )}
          <button
            className="primary"
            disabled={b.busy || !candidate.presets.length}
            {...tip(settingsHelp.add)}
            onClick={() => apply(candidate)}
          >
            Add to presets
          </button>
        </>
      )}
    </>
  );
}
export function Appearance({ b }: Props) {
  const p = b.settings,
    patch = (delta: Partial<Prefs>) =>
      b.setSettings((v) => ({ ...v, ...delta }));
  return (
    <>
      <div className="pair">
        <Field help={settingsHelp.font} label="Interface font">
          <select
            value={p.font}
            onChange={(e) => patch({ font: e.target.value })}
          >
            {Array.from(
              new Set([
                "Inter Variable",
                "Segoe UI",
                "Verdana",
                "Arial",
                p.font,
              ]),
            ).map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </Field>
        <Field help={settingsHelp.size} label="Text size">
          <select
            value={p.scale}
            onChange={(e) => patch({ scale: Number(e.target.value) })}
          >
            {Array.from(new Set([85, 90, 100, 110, 120, 125, p.scale]))
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n}%
                </option>
              ))}
          </select>
        </Field>
      </div>
      <Check
        help={settingsHelp.openPanel}
        label="Open separate front panel on Start"
        on={p.openPanel}
        set={(openPanel) => patch({ openPanel })}
      />
      <button
        className="outline"
        {...tip(settingsHelp.classic)}
        onClick={() => b.open("Classic import")}
      >
        Import classic settings or presets…
      </button>
    </>
  );
}
export function Diagnostic({ b, c }: Props & { c: Config }) {
  const [confirmed, confirm] = useState(false);
  type Result = { report: string; status: string; summary: object };
  const [result, set] = useState<Result>();
  return (
    <details>
      <summary {...tip(settingsHelp.diagnostics)}>Hardware diagnostics</summary>
      {b.device ? (
        <p>
          Disconnect the current session first, then select the serial port.
        </p>
      ) : (
        <>
          <p>
            Checks the selected instrument, requests output OFF and tests the
            beeper. Disconnect the DUT first.
          </p>
          <Check
            help={settingsHelp.diagnostics}
            label="DUT disconnected"
            on={confirmed}
            set={confirm}
          />
          <button
            className="outline"
            {...tip(settingsHelp.diagnostics)}
            disabled={!confirmed || !c.port || b.busy}
            onClick={() =>
              b.guard(async () => {
                set(undefined);
                confirm(false);
                const r = await call<Result>("diagnostic", {
                  port: c.port,
                  baud: c.baud_rate,
                  noDut: confirmed,
                  includeSummary: true,
                });
                set(r);
              })
            }
          >
            Run diagnostics
          </button>
          {result && (
            <>
              <div className="between">
                <strong>Communication · {result.status}</strong>
                <button
                  className="outline"
                  {...tip(settingsHelp.summary)}
                  disabled={b.busy}
                  onClick={() =>
                    b.guard(async () => {
                      await b.download(
                        "HappyMeasure-diagnostics.json",
                        JSON.stringify(result.summary, null, 2),
                      );
                    })
                  }
                >
                  Save summary
                </button>
              </div>
              <p className="muted">
                The summary omits the serial number, port and raw messages. No
                measurement or accuracy check was performed.
              </p>
              <pre>{result.report}</pre>
            </>
          )}
        </>
      )}
    </details>
  );
}
export function Recovery({ b }: Props) {
  const r = b.recovery;
  const [checked, confirm] = useState(false);
  const [discardId, askDiscard] = useState("");
  const locked = b.busy || !!b.active;
  return (
    <>
      {r.outputAlert && (
        <>
          <div className="warning">{r.outputAlert}</div>
          <Check
            label="I checked the instrument and confirmed output is OFF"
            on={checked}
            set={confirm}
          />
          <button
            className="outline"
            disabled={!checked || b.busy || !!b.active}
            {...tip(dataHelp.manual)}
            onClick={b.acknowledgeOff}
          >
            Record manual check
          </button>
        </>
      )}
      {r.pending.length > 0 && (
        <p>
          These readings are still in memory. Save a copy before closing, or
          cancel to keep working.
        </p>
      )}
      {r.pending.map((item) => {
        const t = b.runs.find((trace) => trace.id === item.runId);
        const name = t ? "Trace " + t.no + " · " + t.name : item.name;
        const confirming = !item.error && discardId === item.runId;
        return (
          <section className="stack pendingTrace" key={item.runId}>
            <b>{name}</b>
            <p className="warning">
              {item.error
                ? "Backup failed. " + item.error
                : "Automatic backup was off."}
            </p>
            {confirming ? (
              <>
                <p role="alert">
                  Allow closing without saving {name}? Closing will discard
                  these readings without another reminder.
                </p>
                <div className="row">
                  <button
                    className="outline"
                    {...tip(dataHelp.keep)}
                    onClick={() => askDiscard("")}
                  >
                    Keep readings
                  </button>
                  <button
                    className="danger"
                    disabled={locked || !!t?.recovering}
                    {...tip(dataHelp.confirm)}
                    onClick={() => {
                      askDiscard("");
                      void b.discardUnsaved(item.runId);
                    }}
                  >
                    Confirm discard
                  </button>
                </div>
              </>
            ) : (
              <div className="row">
                <button
                  className="primary"
                  disabled={locked || !t || !!t.recovering}
                  {...tip(dataHelp.saveAs)}
                  onClick={() => t && b.csv([t])}
                >
                  Save CSV as…
                </button>
                <button
                  className="outline"
                  disabled={locked}
                  {...tip(item.error ? dataHelp.retry : dataHelp.backup)}
                  onClick={() => b.retryBackup(item.runId)}
                >
                  {item.error ? "Retry backup" : "Back up now"}
                </button>
                {!item.error && (
                  <button
                    disabled={locked || !!t?.recovering}
                    {...tip(dataHelp.discard)}
                    onClick={() => askDiscard(item.runId)}
                  >
                    Discard…
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}
      {!r.outputAlert && !r.pending.length && (
        <b>No pending recovery checks.</b>
      )}
      <button className="outline" onClick={() => b.open("")}>
        {r.pending.length ? "Cancel" : "Done"}
      </button>
    </>
  );
}
export function Duplicates({ b }: Props) {
  return (
    <>
      <p>
        {b.duplicates} duplicate trace(s) found. Skip to load only new data, or
        keep separate copies.
      </p>
      <div className="row">
        {(["cancel", "skip", "keep"] as const).map((action, i) => (
          <button
            {...tip(
              action === "keep"
                ? dataHelp.copies
                : action === "skip"
                  ? dataHelp.skip
                  : undefined,
            )}
            key={action}
            disabled={b.busy}
            className={action === "skip" ? "primary" : "outline"}
            onClick={() => b.ingest("resolve_import", { action })}
          >
            {["Cancel", "Skip duplicates", "Keep copies"][i]}
          </button>
        ))}
      </div>
    </>
  );
}
