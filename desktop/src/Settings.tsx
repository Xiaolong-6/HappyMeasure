import { useState } from "react";
import {
  ArrowRight,
  Check as Tick,
  ChartSpline,
  Database,
  Download,
  FileInput,
  Monitor,
  Moon,
  Palette,
  Sun,
} from "lucide-react";
import { tip } from "./help/tip";
import { settingsHelp } from "./help/actions";
import { TimeWindow } from "./PlotStatus";
import { Check, Field } from "./Setup";
import { eventLimit } from "./events";
import type { Prefs } from "./model";
import type { Bench } from "./useBench";
import "./settings.css";

type Props = { b: Bench };
const sections = [
  ["Appearance", Palette],
  ["General", Monitor],
  ["Plot", ChartSpline],
  ["Data & recovery", Database],
  ["Updates", Download],
  ["Import", FileInput],
] as const;
type Section = (typeof sections)[number][0];

function prefsFor(b: Bench) {
  return (delta: Partial<Prefs>) =>
    b.setSettings((old) => ({ ...old, ...delta }));
}

function Appearance({ b }: Props) {
  const p = b.settings,
    patch = prefsFor(b);
  return (
    <>
      <div className="themeChoices">
        {(["Light", "Dark"] as const).map((theme) => {
          const dark = theme === "Dark",
            selected = dark === p.dark;
          return (
            <button
              key={theme}
              aria-pressed={selected}
              {...tip(settingsHelp.theme[theme])}
              onClick={() => patch({ dark })}
            >
              <div
                className={"themeSample " + (dark ? "night" : "day")}
                aria-hidden
              >
                <div>
                  <i />
                  <i />
                </div>
                <svg viewBox="0 0 145 52" preserveAspectRatio="none">
                  <path
                    d="M0 39 H145 M0 22 H145 M32 0 V52 M76 0 V52 M120 0 V52"
                    stroke="currentColor"
                    opacity=".14"
                  />
                  <path
                    d="M0 39 H49 C80 39 100 38 114 28 S132 9 136 2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  />
                </svg>
              </div>
              <span>
                {dark ? <Moon /> : <Sun />}
                {theme}
                {selected && <Tick />}
              </span>
            </button>
          );
        })}
      </div>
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
      <p>
        Changes apply immediately. Meter readings keep their fixed-width
        numerals.
      </p>
    </>
  );
}

export function PlotOptions({ b }: Props) {
  const p = b.settings,
    patch = prefsFor(b);
  return (
    <>
      <Field label="Time view">
        <TimeWindow value={p.lastN} change={(lastN) => patch({ lastN })} />
      </Field>
      <Field help={settingsHelp.refresh} label="Display refresh">
        <select
          value={p.refresh}
          onChange={(e) => patch({ refresh: +e.target.value })}
        >
          {Array.from(new Set([100, 150, 250, 500, 1000, p.refresh]))
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {n} ms
              </option>
            ))}
        </select>
      </Field>
      <Check
        help={settingsHelp.markers}
        label="Show point markers"
        on={p.markers}
        set={(markers) => patch({ markers })}
      />
      <p>
        Display settings leave sampling and full-resolution CSV exports
        unchanged.
      </p>
    </>
  );
}

function Options({ b, section }: Props & { section: Section }) {
  const p = b.settings,
    patch = prefsFor(b);
  switch (section) {
    case "Appearance":
      return <Appearance b={b} />;
    case "Plot":
      return <PlotOptions b={b} />;
    case "General":
      return (
        <>
          <div className="settingBlock">
            <b>Instrument at startup</b>
            <p>
              {b.profile?.autoVerify
                ? "Verify the saved instrument automatically. A change of identity requires manual verification."
                : "Choose and verify an instrument at startup. Automatic verification is optional in Instrument setup."}
            </p>
            <button
              className="outline"
              disabled={b.busy || !!b.incomplete || b.outputFault}
              onClick={() => b.open("Hardware")}
            >
              Instrument setup <ArrowRight />
            </button>
          </div>
          <div className="settingBlock">
            <Check
              help={settingsHelp.openPanel}
              label="Open separate front panel on Start"
              on={p.openPanel}
              set={(openPanel) => patch({ openPanel })}
            />
            <p>
              Keep live readings on another display. Closing that window leaves
              acquisition running.
            </p>
          </div>
        </>
      );
    case "Data & recovery":
      return (
        <>
          <div className="settingBlock">
            <Check
              help={settingsHelp.backup}
              label="Back up completed measurements"
              on={p.autoBackup}
              set={(autoBackup) => patch({ autoBackup })}
            />
            <p>
              Also saves batches during Time measurements. After an
              interruption, check instrument output and open Restore to review
              saved readings. Even when off, Stop and handled errors still
              trigger a final backup if there are readings.
            </p>
            <p>
              Default Windows folder
              <br />
              <code>%LOCALAPPDATA%\HappyMeasure\backups</code>
            </p>
            <button className="outline" onClick={() => b.open("Restore")}>
              Browse backups <ArrowRight />
            </button>
          </div>
          <div className="settingBlock">
            <Check
              help={settingsHelp.record}
              label="Keep session log on this PC"
              on={p.record}
              set={(record) => patch({ record })}
            />
            <p>
              Retain the latest {eventLimit} events between launches. Turning
              this off clears the saved log. Events remain visible in this
              window.
            </p>
          </div>
        </>
      );
    case "Updates":
      return (
        <>
          <div className="settingBlock">
            <b>HappyMeasure {b.info.version}</b>
            <Check
              help={settingsHelp.autoUpdates}
              label="Check GitHub for updates daily when idle"
              on={p.autoUpdates}
              set={(autoUpdates) => patch({ autoUpdates })}
            />
            <p>
              Automatic checks run in the Windows desktop app. You choose when
              to install an update.
            </p>
            <button className="outline" onClick={() => b.open("About")}>
              Version and updates <ArrowRight />
            </button>
          </div>
        </>
      );
    case "Import":
      return (
        <>
          <div className="settingBlock">
            <b>Classic settings and presets</b>
            <p>
              Choose a Classic <code>settings.json</code> or{" "}
              <code>presets.json</code> file. Review valid programs, skipped
              entries and optional preferences before saving.
            </p>
            <button
              className="outline"
              {...tip(settingsHelp.classic)}
              onClick={() => b.open("Classic import")}
            >
              Import classic settings or presets… <ArrowRight />
            </button>
          </div>
          <p>
            To open measured data, use Import CSV in the trace list or Restore
            for a recovery copy.
          </p>
        </>
      );
  }
}

export function Settings({ b }: Props) {
  const [section, select] = useState<Section>("Appearance");
  return (
    <div className="preferences">
      <nav aria-label="Settings categories">
        {sections.map(([key, Icon]) => (
          <button
            key={key}
            aria-pressed={section === key}
            onClick={() => select(key)}
          >
            <Icon />
            {key}
          </button>
        ))}
      </nav>
      <section key={section} aria-label={section} className="settingGroup">
        <h3>{section}</h3>
        <Options section={section} b={b} />
      </section>
    </div>
  );
}
