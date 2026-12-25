import { useEffect, useRef, useState } from "react";
import { call, saveCsv, type Chunk } from "./bridge";
import { bounded, delay, launchGuard } from "./control";
import type { Recovery } from "./model";

// No dependence on the failed bench, chart, trace store or preferences.
// Only the main WebView can control the engine. A panel failure stays local.
export function EmergencyRecovery() {
  const [report, setReport] = useState<Recovery>();
  const [status, setStatus] = useState("Requesting Stop…");
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const lock = useRef(false);

  async function review(action?: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      if (action) await action();
      const launch = await launchGuard.stop();
      if (launch) {
        // Only query after the matching Stop was acknowledged. A failed
        // acknowledgement must allow the engine heartbeat to expire.
        for (let attempt = 0; ; attempt++) {
          const batch = await bounded(
            call<Chunk>("poll", { runId: launch.runId, offset: 0 }),
            2200,
          );
          if (batch.runId !== launch.runId) throw Error("Unexpected run ID.");
          if (["completed", "error", "stopped"].includes(batch.state)) {
            setStatus(
              "Measurement ended · " +
                batch.count +
                " readings. " +
                (batch.output === false && batch.outputVerified
                  ? "Output OFF verified."
                  : "Check output at the instrument.") +
                (batch.error ? " " + batch.error : ""),
            );
            break;
          }
          if (attempt >= 20) throw Error("Still stopping. Retry the check.");
          await delay(250);
        }
      } else
        setStatus("No outstanding launch. Verify output at the instrument.");
      setReport(await bounded(call<Recovery>("recovery_state"), 2500));
    } catch (reason) {
      setStatus(
        "Recovery incomplete. Check physical output now. " + String(reason),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    const refresh = () => void review();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.repeat) refresh();
    };
    refresh();
    window.addEventListener("hm-close-blocked", refresh);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hm-close-blocked", refresh);
      window.removeEventListener("keydown", key);
    };
  }, []);

  return (
    <div>
      <p>
        Verify output at the instrument. Use its controls for immediate shutoff.
      </p>
      <p role="status">{status}</p>
      <button className="danger" disabled={busy} onClick={() => void review()}>
        Stop and check recovery
      </button>
      {report?.outputAlert && (
        <div>
          <p>{report.outputAlert}</p>
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            I checked the instrument and confirmed output is OFF
          </label>
          <button
            disabled={busy || !checked}
            onClick={() =>
              void review(() =>
                call("verified_by_operator", { confirmed: true }),
              )
            }
          >
            Record manual check
          </button>
        </div>
      )}
      {report?.pending.map(({ runId, name, error, writing }) => (
        <section key={runId}>
          <p>
            Unsaved trace · {name} {writing ? "Backup in progress" : error}
          </p>
          <button
            disabled={busy || writing}
            onClick={() => void review(() => call("backup", { runId }))}
          >
            Retry backup
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void review(async () => {
                const runIds = [runId];
                if (
                  await saveCsv(
                    "HappyMeasure-recovery-" + runId + ".csv",
                    runIds,
                  )
                )
                  await call("export_saved", { runIds });
              })
            }
          >
            Save CSV as…
          </button>
        </section>
      ))}
      <p>
        After checking output and saving your readings, use the window close
        button.
      </p>
    </div>
  );
}
