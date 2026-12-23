import { useEffect, useRef, useState } from "react";
import { append, call, saveFile, type Chunk, type Imported } from "./bridge";
import {
  defaults,
  load,
  normalize,
  num,
  palette,
  prefs,
  save,
  statusLabel,
  titleFor,
  type Config,
  type Connection,
  type DeviceInfo,
  type Plan,
  type Trace,
} from "./model";
import type { PlotView } from "./TracePlot";

export function useBench() {
  const [info, infoSet] = useState<DeviceInfo>({
    models: [],
    ports: [],
    version: "",
  });
  const [device, setDevice] = useState<Connection>();
  const [draft, setDraft] = useState<Config>(defaults);
  const [baseline, setBaseline] = useState<Config>(defaults);
  const [plan, setPlan] = useState<{ forDraft: Config; result: Plan }>();
  const preview = plan?.forDraft === draft ? plan.result : undefined;
  const [invalid, setInvalid] = useState("");
  const [settings, setSettings] = useState(() => ({
    ...prefs,
    ...load("prefs", prefs),
  }));
  const [runs, setRuns] = useState<Trace[]>([]);
  const [selected, select] = useState("");
  const [active, setActive] = useState("");
  const [busy, setBusy] = useState(true);
  const [output, setOutput] = useState<boolean | null>(null);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [log, setLog] = useState<string[]>(() => load("log", []));
  const [views, setViews] = useState<PlotView[]>(["Linear"]);
  const [plot, setPlot] = useState(true);
  const [setup, setSetup] = useState(true);
  const [modal, open] = useState("");
  const [fit, fitSet] = useState(0);
  const autoId = useRef(0),
    locked = useRef(false),
    refresh = useRef(settings.refresh);
  const current = runs.find((r) => r.id === (active || selected)) ?? runs[0];
  const config = normalize(draft);
  const patch = (u: Partial<Config>) => setDraft((c) => ({ ...c, ...u }));
  const record = (s: string) =>
    setLog((l) =>
      [new Date().toLocaleTimeString("en-GB") + "   " + s, ...l].slice(0, 200),
    );
  const error = (e: unknown) => {
    const s = e instanceof Error ? e.message : String(e);
    setProblem(s);
    record(s);
  };
  const say = (s: string) => {
    record(s);
    setNotice(s);
  };
  const change = (id: string, u: Partial<Trace>) =>
    setRuns((list) => list.map((r) => (r.id === id ? { ...r, ...u } : r)));
  const guard = async (f: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setProblem("");
    try {
      await f();
    } catch (e) {
      error(e);
    } finally {
      setBusy(false);
      locked.current = false;
    }
  };
  useEffect(() => {
    // Failed preference writes must not interrupt polling or disable Stop.
    const warn = () =>
      setProblem(
        "Local preferences could not be saved. This window will keep working in memory.",
      );
    window.addEventListener("hm-storage-failed", warn, { once: true });
    return () => window.removeEventListener("hm-storage-failed", warn);
  }, []);
  useEffect(() => {
    refresh.current = settings.refresh;
    save("prefs", settings);
  }, [settings]);
  useEffect(() => {
    save("log", settings.record ? log : []);
  }, [log, settings.record]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(id);
  }, [notice]);
  const connect = (cfg: Config) =>
    guard(async () => {
      if (active) return;
      if (device) {
        setDevice(undefined);
        setOutput(null);
        await call("disconnect");
      }
      const conn = await call<Connection>("connect", {
        config: normalize(cfg),
      });
      setDraft(cfg);
      setBaseline(cfg);
      setDevice(conn);
      setOutput(false);
      open("");
      record("Connected · " + conn.label);
    });
  const disconnect = () =>
    guard(async () => {
      if (active) return;
      setDevice(undefined);
      setOutput(null);
      await call("disconnect");
      open("");
      record("Disconnected");
    });
  useEffect(() => {
    call<DeviceInfo>("hello")
      .then((d) => {
        infoSet(d);
        return connect(defaults);
      })
      .catch((e) => {
        setBusy(false);
        error(e);
      });
  }, []);
  useEffect(() => {
    let alive = true;
    setPlan(undefined);
    setInvalid("");
    if (active || !info.version) return;
    if (
      Object.values(config).some(
        (v) => typeof v === "number" && !Number.isFinite(v),
      )
    ) {
      setInvalid("Check highlighted values and units.");
      return;
    }
    const id = setTimeout(
      () =>
        call<Plan>("preview", { config })
          .then((result) => {
            if (alive) setPlan({ forDraft: draft, result });
          })
          .catch((e) => {
            if (alive) setInvalid(e.message || String(e));
          }),
      130,
    );
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [draft, info, active]);

  function trace(id: string, c: Config, total: number | null): Trace {
    const idx = autoId.current++;
    return {
      id,
      no: String(idx + 1).padStart(2, "0"),
      name: c.device_name,
      mode: c.mode,
      color: palette[idx % palette.length],
      visible: true,
      config: c,
      total,
      points: [],
      state: "running",
    };
  }
  async function follow(run: Trace) {
    const runId = run.id;
    let faults = 0;
    while (true) {
      try {
        const b = await call<Chunk>("poll", {
          runId,
          offset: run.points.length,
        });
        append(run.points, runId, b);
        faults = 0;
        const more = run.points.length < b.count;
        const final = !["running", "paused", "stopping"].includes(b.state);
        const state = final && more ? "stopping" : b.state;
        setOutput(b.output ?? null);
        change(runId, {
          state,
          points: run.points,
          total: b.total,
          warning: b.warning,
          range: b.range,
        });
        if (final && !more) {
          setActive("");
          record(
            run.name +
              " · " +
              statusLabel[state] +
              " · " +
              num(b.count) +
              " points",
          );
          if (b.error || state === "error")
            error(b.error || "Run failed. Check output at the instrument.");
          else if (b.warning) {
            if (
              state === "stopped" &&
              b.warning === "Acquisition stopped before completion."
            )
              say("Stopped · partial trace saved");
            else error(b.warning);
          }
          return;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, more ? 0 : refresh.current),
        );
      } catch (e) {
        setOutput(null);
        faults++;
        if (faults === 1)
          error(
            "Measurement link interrupted. Check physical output. " + String(e),
          );
        if (faults >= 3) {
          try {
            await call("stop", { runId });
          } catch {
            /* The engine watchdog also stops on UI loss. */
          }
          change(runId, { state: "error" });
          setActive("");
          setDevice(undefined);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }
  const start = (confirmHardware = false) =>
    guard(async () => {
      if (active || !device || !preview || invalid) return;
      if (!device.debug && !confirmHardware) {
        open("Review output");
        return;
      }
      const { runId, total } = await call<{
        runId: string;
        total: number | null;
      }>("start", { config, confirmHardware, autoBackup: settings.autoBackup });
      const run = trace(runId, config, total);
      open("");
      setActive(runId);
      setBaseline(draft);
      setOutput(null);
      select(runId);
      setRuns((old) => [
        run,
        ...old.map((t) =>
          t.mode !== run.mode ||
          (t.config.sweep_kind === "TIME") !== (config.sweep_kind === "TIME")
            ? { ...t, visible: false }
            : t,
        ),
      ]);
      setPlot(true);
      if (config.sweep_kind === "TIME") setViews(["Time"]);
      else if (views.length === 1 && views[0] === "Time") setViews(["Linear"]);
      fitSet((f) => f + 1);
      record("Started · " + titleFor(config) + " · " + config.device_name);
      void follow(run);
    });
  const control = async (op: string, args: Record<string, unknown> = {}) => {
    if (!active) return;
    try {
      await call(op, { runId: active, ...args });
      record("Requested " + op);
    } catch (e) {
      error(e);
    }
  };
  const ingest = (op: "import" | "restore", args: Record<string, string>) =>
    guard(async () => {
      if (active) return;
      const { runs: list } = await call<Imported>(op, args);
      const received: Trace[] = [];
      for (const item of list) {
        const t = trace(
          item.runId,
          { ...defaults, ...item.config },
          item.count,
        );
        while (t.points.length < item.count) {
          const b = await call<Chunk>("poll", {
            runId: t.id,
            offset: t.points.length,
          });
          if (b.count !== item.count)
            throw Error("Imported trace length changed.");
          append(t.points, t.id, b);
        }
        t.state = "completed";
        received.unshift(t);
      }
      if (!received.length) throw Error("No traces found.");
      setRuns((old) => [...received, ...old]);
      select(received[0].id);
      setPlot(true);
      setViews([received[0].config.sweep_kind === "TIME" ? "Time" : "Linear"]);
      open("");
      fitSet((f) => f + 1);
      say("Loaded " + received.length + " trace(s)");
    });
  const remove = (runId: string) =>
    guard(async () => {
      if (active) return;
      await call("remove", { runId });
      setRuns((old) => old.filter((r) => r.id !== runId));
      open("");
    });
  async function download(name: string, data: string | Blob) {
    try {
      if (await saveFile(name, data)) say("Saved " + name);
    } catch (e) {
      error(e);
    }
  }
  async function csv(items: Trace[]) {
    try {
      const result = await call<{ csv: string }>("export", {
        runIds: items.map((r) => r.id),
      });
      await download(
        "HappyMeasure-" + (items.length > 1 ? "traces" : items[0].no) + ".csv",
        result.csv,
      );
    } catch (e) {
      error(e);
    }
  }
  return {
    info,
    infoSet,
    device,
    draft,
    config,
    baseline,
    patch,
    preview,
    invalid,
    settings,
    setSettings,
    runs,
    select,
    active,
    current,
    busy,
    output,
    problem,
    setProblem,
    notice,
    log,
    setLog,
    views,
    setViews,
    plot,
    setPlot,
    setup,
    setSetup,
    modal,
    open,
    fit,
    fitSet,
    error,
    say,
    change,
    connect,
    disconnect,
    start,
    control,
    ingest,
    remove,
    download,
    csv,
  };
}
export type Bench = ReturnType<typeof useBench>;
