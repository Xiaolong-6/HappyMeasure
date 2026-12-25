import { tip } from "./help/tip";
import { rangeHelp, pauseHelp, stopHelp } from "./help/actions";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import type { Bench } from "./useBench";
import { canAdjustRange, rangeChoices, RangeControls } from "./CurrentRange";
import {
  measure,
  num,
  outputLabel,
  parts,
  sourceLabel,
  readLabel,
  atLimit,
  shownSettings,
  source,
  statusLabel,
} from "./model";

declare global {
  interface Window {
    __hmPanel?: string;
    __hmProbe?: boolean;
  }
}
export const detached = import.meta.env.DEV
  ? location.hash.startsWith("#panel-")
  : getCurrentWindow().label === "panel";
const topic = detached
  ? import.meta.env.DEV
    ? location.hash.slice(1)
    : window.__hmPanel
  : "panel-" + crypto.randomUUID();
const channel = topic ? new BroadcastChannel(topic) : null;
export async function openPanel() {
  if (import.meta.env.DEV) {
    const w = window.open("#" + topic, topic, "popup,width=640,height=434");
    if (!w) throw Error("Allow a separate front panel window.");
    w.focus();
    return;
  }
  await invoke("open_panel", { channel: topic });
}
function snapshot(b: Bench) {
  const t = b.current,
    c = t?.config ?? b.config,
    last = t?.points.at(-1);
  const { route, limit, range } = shownSettings(c, t);
  return {
    run: b.active || b.starting,
    historical: !b.active || t?.id !== b.active || b.reading.historical,
    readingNote: b.reading.note,
    updated: b.active ? b.updated : Date.now(),
    state: b.starting
      ? "Pending"
      : t?.pausePending
        ? "Pausing"
        : statusLabel[t?.state ?? "idle"],
    model: b.device?.label ?? "Disconnected",
    name: c.device_name,
    route,
    output: outputLabel(b.output, b.verified, !!b.device?.debug),
    on: b.output,
    sourceLabel: sourceLabel(c, t),
    readLabel: readLabel(c, t),
    atLimit: t && atLimit(t),
    noTrip: t && !t.configIssue && !c.debug,
    source: parts(last?.[0] ?? NaN, source(c), true),
    read: parts(last?.[1] ?? NaN, measure(c), true),
    limit,
    range,
    choices: rangeChoices(b),
    canRange: canAdjustRange(b),
    canPause: !!b.active && !t?.pausePending && t.state !== "stopping",
    paused: t?.state === "paused",
    time: (last?.[2] ?? 0).toFixed(2),
    n: num(t?.points.length ?? 0),
    no: t?.no,
    problem: b.recovery.outputAlert || b.problem || t?.range?.warning,
  };
}
type View = ReturnType<typeof snapshot>;
export function usePanel(b: Bench) {
  const current = useRef(b);
  current.current = b;
  useEffect(() => {
    if (!channel) return;
    const ch = channel;
    ch.onmessage = ({ data }) => {
      const b = current.current;
      if (data?.op === "ready") {
        ch.postMessage(snapshot(b));
        return;
      }
      if (b.starting && data?.run === b.starting && data.op === "stop") {
        void b.control("stop");
        return;
      }
      if (!b.active || data?.run !== b.active) return;
      if (data.op !== "stop" && Date.now() - b.updated > 3000) return;
      if (data.op === "stop" || data.op === "pause" || data.op === "resume")
        void b.control(data.op);
      if (data.op === "range" && canAdjustRange(b)) {
        const { options, lock } = rangeChoices(b);
        if (
          data.action === "auto" ||
          (data.action === "lock" && lock) ||
          (data.action === "fixed" && options.includes(data.value))
        )
          void b.control("range", { action: data.action, value: data.value });
      }
    };
    const id = setInterval(
      () => ch.postMessage(snapshot(current.current)),
      1000,
    );
    return () => {
      clearInterval(id);
      ch.onmessage = null;
    };
  }, []);
  useEffect(() => {
    channel?.postMessage(snapshot(b));
  }, [
    b.current,
    b.output,
    b.active,
    b.starting,
    b.updated,
    b.verified,
    b.device,
    b.problem,
    b.outputFault,
  ]);
  useEffect(() => {
    if (b.active && b.settings.openPanel) void openPanel().catch(b.error);
  }, [b.active]);
}
export function DetachedPanel() {
  const [v, set] = useState<View>();
  const live = useRef(false);
  useEffect(() => {
    if (window.__hmProbe && !live.current && v?.run && v.on && v.n !== "0") {
      live.current = true;
      void invoke("probe_close").catch(() => {});
    }
  }, [v]);
  const [stale, expired] = useState(true);
  useEffect(() => {
    if (!channel) return;
    const ch = channel;
    let last = 0;
    ch.onmessage = ({ data }) => {
      if (!data?.source) return;
      last = data.updated ?? 0;
      expired(Date.now() - last > 3000);
      set(data);
    };
    ch.postMessage({ op: "ready" });
    const timer = setInterval(() => {
      if (Date.now() - last > 3000) expired(true);
    }, 500);
    return () => {
      clearInterval(timer);
      ch.onmessage = null;
    };
  }, []);
  function request(op: string) {
    channel?.postMessage({ run: v?.run, op });
  }
  return (
    <div className="app dark remotePanel">
      <div className="between">
        <strong>HappyMeasure　/　Front panel</strong>
        <b className={v?.on === true ? "sourcing" : ""}>
          Output {stale ? "unknown" : v?.output}
        </b>
      </div>
      {!v ? (
        <p>Waiting for the main window…</p>
      ) : (
        <>
          <div className="between">
            <div>
              <b>
                {v.no ? "Trace " + v.no : "Next run"}　{v.name}
              </b>{" "}
              · {v.route}
            </div>
            <span>{v.model}</span>
          </div>
          <div className="remoteDigits">
            {[v.source, v.read].map(([value, u], i) => (
              <div key={i}>
                <label>
                  {v.no && (stale || v.historical) ? "Last " : ""}
                  {i ? v.readLabel : v.sourceLabel}
                </label>
                <div className="digits">
                  <span>{value}</span>
                  <small>{u}</small>
                </div>
                <p>
                  {i
                    ? (v.atLimit ? "Reading ≥ limit" : v.range.join(" · ")) +
                      (v.noTrip ? " · Trip unknown" : "")
                    : "Limit set · " + v.limit}
                </p>
              </div>
            ))}
          </div>
          <div className="between">
            <b>
              {stale
                ? "Link interrupted · check the instrument"
                : v.state + (v.paused && v.on ? " · bias held" : "")}
            </b>
            <span>
              {v.n} pts　{v.time} s
            </span>
          </div>
          {v.canRange && !stale && (
            <div className="row rangeRow">
              {v.choices.simulated && <span>Current range</span>}
              <RangeControls
                key={v.run}
                {...v.choices}
                request={(change) =>
                  channel?.postMessage({ run: v.run, op: "range", ...change })
                }
              />
            </div>
          )}
          {!stale && v.readingNote && (
            <div className="sourcing readingNote">{v.readingNote}</div>
          )}
          {v.problem && <div className="warning">{v.problem}</div>}
          <div className="between">
            <small>Verify output at the instrument.</small>
            <div className="row">
              <button
                className="outline"
                {...tip(
                  pauseHelp(
                    v.paused,
                    stale
                      ? rangeHelp.stale
                      : !v.canPause
                        ? "Pause is unavailable while idle or awaiting confirmation."
                        : undefined,
                  ),
                )}
                disabled={stale || !v.canPause}
                onClick={() => request(v.paused ? "resume" : "pause")}
              >
                {v.paused ? "Resume" : "Pause"}
              </button>
              <button
                className="danger"
                {...tip(
                  stopHelp({ active: !!v.run, pending: v.state === "Pending" }),
                )}
                disabled={!v.run}
                onClick={() => request("stop")}
              >
                Stop
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
