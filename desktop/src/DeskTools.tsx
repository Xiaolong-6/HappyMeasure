import { useState } from "react";
import { call } from "./bridge";
import { Check, Field, currentProgram } from "./Setup";
import {
  defaults,
  fmt,
  load,
  measure,
  save,
  span,
  titleFor,
  wire,
  type Config,
  type Prefs,
} from "./model";
import type { Bench } from "./useBench";
type Props = { b: Bench };
type Preset = { name: string; config: Config };
type Migration = { presets: Preset[]; prefs: Partial<Prefs> };

export function Classic({ b }: Props) {
  const [candidate, review] = useState<Migration>();
  const [applyPrefs, setPrefs] = useState(false);
  async function read(file: File) {
    review(undefined);
    setPrefs(false);
    await b.guard(async () => {
      const data = await call<Migration>("migrate", {
        json: await file.text(),
      });
      review(data);
    });
  }
  function apply(data: Migration) {
    const previous = load<Preset[]>("presets", []);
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
    if (!save("presets", [...items, ...previous])) return;
    if (applyPrefs) b.setSettings((p) => ({ ...p, ...data.prefs }));
    b.open("Presets");
    b.say("Added " + items.length + " preset(s)");
  }
  return (
    <>
      <b>Import classic settings or presets</b>
      <p>
        Review the JSON file first. Your instrument and current setup stay
        unchanged. Existing presets keep their names.
      </p>
      <input
        type="file"
        accept=".json"
        aria-label="Classic JSON"
        disabled={b.busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f);
          e.target.value = "";
        }}
      />
      {candidate && (
        <>
          {candidate.presets.map(({ name, config: c }) => (
            <div key={name}>
              <b>{name}</b>
              <p>
                {titleFor(c)} · {span(c)} · Limit{" "}
                {fmt(c.compliance, measure(c))} · {wire(c)}
              </p>
            </div>
          ))}
          {!!Object.keys(candidate.prefs).length && (
            <>
              <Check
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
            disabled={b.busy}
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
        <Field label="Interface font">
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
        <Field label="Text size">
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
        label="Open separate front panel on Start"
        on={p.openPanel}
        set={(openPanel) => patch({ openPanel })}
      />
      <button className="outline" onClick={() => b.open("Classic import")}>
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
      <summary>Hardware diagnostics</summary>
      {b.device ? (
        <p>
          Disconnect the current session first, then reopen Hardware and select
          the serial port.
        </p>
      ) : (
        <>
          <p>
            Checks the selected instrument, requests output OFF and tests the
            beeper. Disconnect the DUT first.
          </p>
          <Check label="DUT disconnected" on={confirmed} set={confirm} />
          <button
            className="outline"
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
export function Updates({ b }: Props) {
  const [message, set] = useState("");
  return (
    <>
      <button
        className="outline"
        disabled={b.busy || !!b.active}
        onClick={() =>
          b.guard(async () => {
            set("Checking GitHub Releases…");
            try {
              set((await call<{ message: string }>("updates")).message);
            } catch (e) {
              set("");
              throw e;
            }
          })
        }
      >
        Check for updates
      </button>
      {message && <p>{message}</p>}
    </>
  );
}
export function Recovery({ b }: Props) {
  const r = b.recovery;
  const [checked, confirm] = useState(false);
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
            onClick={b.acknowledgeOff}
          >
            Record manual check
          </button>
        </>
      )}
      {r.pending.length > 0 && (
        <p>
          Backup failed. These readings are still in memory. Choose a writable
          folder or retry the backup before closing.
        </p>
      )}
      {r.pending.map((item) => {
        const t = b.runs.find((trace) => trace.id === item.runId);
        return (
          <div key={item.runId}>
            <b>{t ? "Trace " + t.no + " · " + t.name : item.name}</b>
            <p className="warning">{item.error}</p>
            <div className="row">
              <button
                className="outline"
                disabled={b.busy || !!b.active}
                onClick={() => b.retryBackup(item.runId)}
              >
                Retry backup
              </button>
              <button
                className="primary"
                disabled={b.busy || !!b.active || !t}
                onClick={() => t && b.csv([t])}
              >
                Save CSV as…
              </button>
            </div>
          </div>
        );
      })}
      {!r.outputAlert && !r.pending.length && (
        <b>No pending checks or unsaved backups.</b>
      )}
      <button className="outline" onClick={() => b.open("")}>
        Done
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
