import { useRef, useState } from "react";
import { ArrowLeft, FolderOpen, Save } from "lucide-react";
import { inspectExperiment, type Experiment } from "./experimentFile";
import { defaults, fmt, measure, num, span, titleFor } from "./model";
import { Check } from "./Setup";
import { hint, tip } from "./help/tip";
import type { Bench } from "./useBench";
import "./experimentWorkspace.css";

export function ExperimentWorkspace({ b }: { b: Bench }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, review] = useState<Experiment>();
  const [checking, setChecking] = useState(false);
  const [replaceDraft, replace] = useState(false);
  const [hideEarlier, hide] = useState(true);
  const layout = pending?.layout;
  const draft = layout?.draft ? { ...defaults, ...layout.draft } : null;
  const traces =
    layout?.traces ?? b.runs.map((r) => ({ count: r.points.length }));
  const total = traces.reduce((n, r) => n + r.count, 0);
  const busy =
    b.busy || checking || !!b.active || !!b.incomplete || b.outputFault;
  const tooLarge = traces.length > 128 || total > 5_000_000;
  async function inspect(file: File) {
    b.setProblem("");
    setChecking(true);
    try {
      review(await inspectExperiment(file));
      replace(false);
      hide(true);
    } catch (reason) {
      b.error(reason, "Files");
    } finally {
      setChecking(false);
    }
  }
  return (
    <>
      <div className="deskRow">
        <strong className="experimentFile">
          {pending ? pending.file.name : "Current session"}
        </strong>
        <span className="deskTag">.hmwork</span>
      </div>
      <div className="experimentSummary">
        <b>
          {num(traces.length)} {traces.length === 1 ? "trace" : "traces"} ·{" "}
          {num(total)} readings
        </b>
        <div className="deskNote">
          {(layout?.views ?? b.views).join(" · ")}
          {" · "}
          {(layout?.lastN ?? b.settings.lastN)
            ? "Last " + num(layout?.lastN ?? b.settings.lastN)
            : "All"}{" "}
          Time points
        </div>
        {layout && (
          <div className="deskNote">
            Selected · {layout.traces[layout.selected].name}
            {layout.reference >= 0 &&
              " · Reference · " + layout.traces[layout.reference].name}
          </div>
        )}
      </div>
      {pending && layout ? (
        <>
          <p>
            Add copies and restore the plot views, markers and Time window. Your
            existing traces and unsaved readings will stay in this session.
          </p>
          {b.runs.length > 0 && (
            <Check
              label="Hide earlier traces on the plot"
              on={hideEarlier}
              set={hide}
            />
          )}
          {draft ? (
            <div className="experimentDraft">
              <Check
                label="Replace the current draft with the saved program"
                on={replaceDraft}
                set={replace}
              />
              <div className="deskNote">
                {draft.device_name || "Device"} · {titleFor(draft)} ·{" "}
                {span(draft)} · Limit {fmt(draft.compliance, measure(draft))}
              </div>
              {replaceDraft && (
                <p className="warning">
                  This replaces unsaved setup edits. Check all limits before
                  starting a new run.
                </p>
              )}
            </div>
          ) : (
            <div className="deskNote">
              No draft in this file. Your setup will stay unchanged.
            </div>
          )}
          <div className="deskNote">
            Opening a workspace checks every trace first. It leaves the
            instrument and wiring unchanged and never starts a measurement.
          </div>
          <div className="deskRow">
            <button
              className="outline"
              disabled={busy}
              onClick={() => {
                review(undefined);
                b.setProblem("");
              }}
            >
              <ArrowLeft /> Back
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void b.openWorkspace(pending, { replaceDraft, hideEarlier })
              }
            >
              Add to session
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Save every reading, including hidden traces, with trace names,
            colors, visibility, selection, comparison reference and plot views.
          </p>
          <div className="deskNote">
            {b.workspaceDraft
              ? "Includes the next-run draft without connection preferences."
              : "No ready draft. Only traces and display settings will be saved."}{" "}
            Recorded traces include device names, comments and instrument
            settings.
          </div>
          {tooLarge ? (
            <div className="warning">
              A workspace holds up to 128 traces and 5,000,000 readings. Use CSV
              for larger sessions.
            </div>
          ) : (
            <div className="deskNote">
              The file limit is 512 MiB. Saving a workspace leaves any CSV or
              backup warnings in place.
            </div>
          )}
          <input
            ref={input}
            aria-label="Choose workspace file"
            type="file"
            hidden
            accept=".hmwork"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void inspect(file);
            }}
          />
          <div className="deskRow">
            <button
              className="outline"
              disabled={busy}
              onClick={() => input.current?.click()}
              {...tip(
                hint(
                  "Open workspace",
                  "Preview a local .hmwork file before adding its traces.",
                ),
              )}
            >
              <FolderOpen /> Open workspace…
            </button>
            <button
              className="primary"
              disabled={busy || !traces.length || tooLarge}
              onClick={() => void b.saveWorkspace()}
              {...tip(
                hint(
                  "Save workspace",
                  traces.length
                    ? "Choose where to save this session."
                    : "Measure or import a trace first.",
                ),
              )}
            >
              <Save /> Save workspace…
            </button>
          </div>
        </>
      )}
    </>
  );
}
