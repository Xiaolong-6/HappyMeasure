import "./style.css";
import "./bench.css";
import "./checkpoint.css";
import { invoke } from "@tauri-apps/api/core";
import { Component, type ReactNode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AlertCircle, X } from "lucide-react";
import { detached, DetachedPanel, usePanel, openPanel } from "./panel";
import { saveCsv } from "./bridge";
import { EmergencyRecovery } from "./EmergencyRecovery";
import { fixture, inspectImport } from "./packageProbe";
import { Dialogs } from "./Dialogs";
import { TooltipLayer } from "./help/TooltipLayer";
import { tip } from "./help/tip";
import { headerHelp } from "./help/actions";
import { Header, Meter } from "./Header";
import { Footer } from "./RunBar";
import { SetupSlot } from "./Monitor";
import { useBench } from "./useBench";
import { Workspace } from "./Workspace";
import { guardDocument } from "./reloadGuard";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";

function App() {
  const b = useBench();
  const checkpoint = b.active && b.current?.checkpoint;
  usePanel(b);
  const ready = useRef(false);
  const importStart = useRef(0);
  const [probe, stage] = useState<
    "idle" | "importing" | "checking" | "armed" | "running" | "saving" | "done"
  >("idle");
  useEffect(() => {
    if (
      !b.packageTest ||
      ready.current ||
      !b.device?.debug ||
      b.busy ||
      !b.preview?.total
    )
      return;
    const frame = requestAnimationFrame(() => {
      const plot =
        document.querySelector<HTMLCanvasElement>(".plotArea canvas");
      if (plot && plot.clientWidth > 0 && plot.clientHeight > 0) {
        ready.current = true;
        const file = fixture();
        importStart.current = performance.now();
        stage("importing");
        void b.ingest("import", { file });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [b.busy, b.device, b.preview, b.packageTest]);
  // The native package smoke test is simulator-only. The main view must
  // drain the stopped trace and display Recovery before it can retry.
  useEffect(() => {
    if (probe === "importing" && !b.busy && b.current?.loadedFrom === "CSV") {
      stage("checking");
      const loaded = b.current;
      void inspectImport(loaded, importStart.current)
        .then(async () => {
          await b.remove(loaded.id);
          b.patch({
            debug: true,
            sweep_kind: "TIME",
            continuous_time: true,
            constant_value: 0,
          });
          stage("armed");
        })
        .catch(b.error);
    } else if (
      probe === "armed" &&
      b.preview &&
      b.device?.debug &&
      b.config.debug &&
      b.config.continuous_time
    ) {
      stage("running");
      void b.start();
    } else if (probe === "running" && b.active) {
      stage("saving");
      void openPanel().catch(b.error);
    } else if (
      probe === "saving" &&
      !b.active &&
      !b.device &&
      b.modal === "Recovery" &&
      !b.busy &&
      b.current?.state === "stopped" &&
      b.current.points.length &&
      b.recovery.pending[0]?.runId === b.current.id
    ) {
      stage("done");
      void b.retryBackup(b.current.id);
    } else if (
      probe === "done" &&
      !b.busy &&
      !b.recovery.pending.length &&
      !b.current.backupError
    ) {
      stage("idle");
      void saveCsv("HappyMeasure-probe.csv", [b.current.id])
        .then((saved) => {
          if (!saved) throw Error("Native CSV probe was cancelled.");
          return invoke("probe_close");
        })
        .catch(b.error);
    }
  }, [
    probe,
    b.preview,
    b.active,
    b.device,
    b.current,
    b.modal,
    b.busy,
    b.recovery,
  ]);
  const [large, enlarge] = useState(false),
    [wide, expand] = useState(false);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        if (!e.repeat && !b.modal && !b.busy) b.open("Quick commands");
        return;
      }
      if (e.repeat) return;
      if (e.key === "Escape" && (b.active || b.starting) && !b.modal)
        void b.control("stop");
      if (e.key === "Escape" && !b.active && !b.starting && !b.modal)
        b.setProblem("");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [b.active, b.starting, b.modal, b.busy]);
  return (
    <div
      className={"app" + (b.settings.dark ? " dark" : "")}
      style={{
        fontFamily:
          JSON.stringify(b.settings.font) + ', "Segoe UI", sans-serif',
        fontSize: (13 * b.settings.scale) / 100 + "px",
      }}
    >
      {b.incomplete && !b.active && (
        <button className="rescue" disabled={b.busy} onClick={b.retrySync}>
          Trace {b.incomplete.no} incomplete · Retry stop and recover readings
        </button>
      )}
      {b.recovery.pending.length > 0 && (
        <button className="rescue" onClick={() => b.open("Recovery")}>
          <AlertCircle />
          {b.recovery.pending.every((item) => item.writing)
            ? "Measurement ended · Backup in progress"
            : "Unsaved measurements"}
          <u>Review</u>
        </button>
      )}
      {b.newInterruption &&
        !b.active &&
        !b.starting &&
        !b.outputFault &&
        !b.incomplete &&
        !b.recovery.pending.length && (
          <div className="interruptionNotice" role="status">
            <AlertCircle aria-hidden />
            <span>
              Interrupted Time run found. Check output at the instrument.
            </span>
            <button disabled={b.busy} onClick={() => b.open("Restore")}>
              Review backups
            </button>
            <button
              aria-label="Dismiss recovery notice"
              onClick={b.dismissInterruption}
            >
              <X />
            </button>
          </div>
        )}
      {checkpoint && (checkpoint.error || checkpoint.lagging) && (
        <div className="interruptionNotice writeWarning" role="alert">
          <AlertCircle aria-hidden />
          {checkpoint.error
            ? "Time backup interrupted. Keep the app open and export after stopping."
            : "Time backup delayed. Recent readings are still in memory."}
        </div>
      )}
      {b.reading.note && (
        <div className="interruptionNotice writeWarning readingNote">
          <AlertCircle aria-hidden />
          {b.reading.note}
        </div>
      )}
      <Header b={b} />
      <Meter b={b} enlarge={large} toggle={() => enlarge(!large)} />
      <main data-plot-focus={b.plotFocus}>
        {b.setup && (
          <SetupSlot b={b} wide={wide} toggle={() => expand(!wide)} />
        )}
        <Workspace b={b} />
      </main>
      <Footer b={b} />
      {(b.problem || b.notice) &&
        !b.modal &&
        !b.outputFault &&
        !b.incomplete && (
          <div
            role={b.problem ? "alert" : "status"}
            className={"toast " + (b.problem ? "warning" : "")}
          >
            {b.problem && <AlertCircle />}
            {b.problem || b.notice}
            {b.problem && (
              <button
                aria-label="Dismiss"
                {...tip(headerHelp.dismiss)}
                onClick={() => b.setProblem("")}
              >
                <X />
              </button>
            )}
          </div>
        )}
      <Dialogs b={b} />
    </div>
  );
}
// Keep the session alive after a rendering error. Remounting the bench can
// orphan an active run or hide unsaved data, so only reset display preferences.
class DisplayBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false, reset: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section
        role="alert"
        style={{ padding: 32, maxHeight: "100vh", overflow: "auto" }}
      >
        <h2>HappyMeasure could not display this window.</h2>
        {detached ? (
          <p>Use the main window to stop. Verify output at the instrument.</p>
        ) : (
          <EmergencyRecovery />
        )}
        <button
          onClick={() => {
            try {
              localStorage.removeItem("hm:prefs");
              this.setState({ reset: true });
            } catch {
              window.alert("Could not reset display preferences.");
            }
          }}
          disabled={this.state.reset}
        >
          {this.state.reset
            ? "Preferences cleared for next launch"
            : "Reset display preferences"}
        </button>
      </section>
    );
  }
}
guardDocument();
createRoot(document.getElementById("root")!).render(
  <DisplayBoundary>
    {detached ? <DetachedPanel /> : <App />}
    <TooltipLayer />
  </DisplayBoundary>,
);
