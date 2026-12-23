import { useEffect, useRef, useState } from "react";
import {
  append,
  call,
  saveFile,
  saveCsv,
  type Chunk,
  type Imported,
} from "./bridge";
import {
  connectionFields,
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
  type Recovery,
} from "./model";
import type { PlotView } from "./TracePlot";

type AdaptiveEditor = { textMode: boolean; segments: string };

export function useBench() {
  const [info, infoSet] = useState<DeviceInfo>({
    models: [],
    ports: [],
    version: "",
  });
  const [device, setDevice] = useState<Connection>();
  const programs = useRef<Partial<Record<Config["mode"], Partial<Config>>>>({});
  // Logic uses an empty segment string on the wire. Retain the inactive
  // table and the editor choice even when Setup unmounts or the units change.
  const [editors, setEditors] = useState<
    Partial<Record<Config["mode"], AdaptiveEditor>>
  >({});
  const [draft, setDraft] = useState<Config>(defaults);
  const rememberAdaptive = (editor: AdaptiveEditor) =>
    setEditors((old) => ({ ...old, [draft.mode]: editor }));
  const [origin, setOrigin] = useState<string>();
  const [baselineOrigin, setBaselineOrigin] = useState<string>();
  const [referenceId, setReference] = useState("");
  const inputSource = useRef<Trace["loadedFrom"]>("CSV");
  function replaceDraft(next: Config, from?: string) {
    setOrigin(next === baseline ? baselineOrigin : from);
    programs.current = {};
    setEditors({});
    setDraft(next);
  }
  const [loading, setLoading] = useState("");
  const [duplicates, setDuplicates] = useState(0);
  const [verified, setVerified] = useState(false);
  const [recovery, setRecovery] = useState<Recovery>({
    pending: [],
    outputAlert: "",
  });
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
  const [incomplete, setIncomplete] = useState<Trace>();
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
  const reference = runs.find((r) => r.id === referenceId);
  const outputFault = !!recovery.outputAlert;
  const config = normalize(draft);
  function reuse(t: Trace) {
    if (busy || active || outputFault || t.configIssue || t.recovering) return;
    replaceDraft({ ...t.config, ...connectionFields(draft) }, "Trace " + t.no);
    setSetup(true);
    open("");
  }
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
  async function reviewRecovery(show = false) {
    const report = await call<Recovery>("recovery_state");
    setRecovery(report);
    if (show && (report.outputAlert || report.pending.length)) open("Recovery");
    return report;
  }
  useEffect(() => {
    function blocked() {
      setDevice(undefined);
      setOutput(null);
      setVerified(false);
      void reviewRecovery(true).catch(error);
    }
    window.addEventListener("hm-close-blocked", blocked);
    return () => window.removeEventListener("hm-close-blocked", blocked);
  }, []);
  const guard = async (f: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setProblem("");
    try {
      await f();
    } catch (e) {
      error(e);
      if (String(e).includes("Output OFF unconfirmed"))
        void reviewRecovery(true).catch(error);
    } finally {
      setBusy(false);
      setLoading("");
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
      if (outputFault) {
        open("Recovery");
        return;
      }
      if (incomplete)
        throw Error("Recover the interrupted trace before reconnecting.");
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
      setBaselineOrigin(origin);
      setDevice(conn);
      setOutput(false);
      setVerified(!conn.debug);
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
      device &&
      !device.fast &&
      !device.debug &&
      (config.custom_acquisition || config.fast_acquisition)
    ) {
      setInvalid("Choose Standard for the connected meter.");
      return;
    }
    const invalidKey = Object.entries(config).find(
      ([, v]) => typeof v === "number" && !Number.isFinite(v),
    )?.[0];
    if (invalidKey) {
      const fieldNames: Record<string, string> = {
        constant_value: "Bias",
        delay_s: "Delay",
        interval_s: "Interval",
        duration_s: "Duration",
        range_settle_delay_ms: "Settle (ms)",
        discard_after_range_change: "Discard (points)",
      };
      setInvalid(
        "Check " +
          (fieldNames[invalidKey] ?? invalidKey.replaceAll("_", " ")) +
          " and its unit.",
      );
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
  }, [draft, info, active, device]);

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
  async function follow(run: Trace, retry = false) {
    const runId = run.id;
    let faults = 0,
      recovering = retry,
      stopConfirmed = false;
    while (true) {
      try {
        if (recovering && !stopConfirmed) {
          // A lost stop reply is safe to retry. Do not refresh the worker
          // heartbeat by polling until the engine accepts this stop.
          await call("stop", { runId });
          stopConfirmed = true;
        }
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
        setVerified(!!b.outputVerified);
        change(runId, {
          state,
          points: run.points,
          total: b.total,
          warning: b.warning,
          range: b.range,
          pausePending: b.pausePending,
          activeElapsedS: b.activeElapsedS,
          error: b.error,
          backupError: b.backupError,
          backedUp: b.backupSaved,
          recovering: recovering && !(final && !more),
          ...(final
            ? {
                started: b.started,
                rangeEvents: b.rangeEvents,
                pauseEvents: b.pauseEvents,
                elapsedBasis: "wall_clock",
              }
            : {}),
        });
        if (final && !more) {
          // The terminal count is authoritative, even after a broken link.
          // Disconnect a failed physical run and latch any unresolved OFF
          // check in the same Recovery flow used when closing the window.
          if (!run.config.debug && (state === "error" || recovering)) {
            setDevice(undefined);
            try {
              await call("disconnect");
            } catch (reason) {
              error(reason);
              await reviewRecovery().catch(error);
            }
          }
          setIncomplete(undefined);
          setActive("");
          if (recovering) {
            say("Recovered trace " + run.no + " · " + num(b.count) + " points");
            if (run.config.debug) setProblem("");
          }
          record(
            run.name +
              " · " +
              statusLabel[state] +
              " · " +
              num(b.count) +
              " points",
          );
          if (b.backupError) void reviewRecovery(true).catch(error);
          if (b.error || state === "error") {
            if (!run.config.debug && b.output !== false) {
              record(b.error || "Measurement failed");
              setProblem(
                "Check output at the instrument before reconnecting. See Log for details.",
              );
            } else
              error(b.error || "Run failed. Check output at the instrument.");
          } else if (state === "stopped" && !b.count)
            say("Stopped · no readings to save");
          else if (
            state === "stopped" &&
            b.backupSaved &&
            b.warning === "Acquisition stopped before completion."
          )
            say("Stopped · partial trace saved");
          else if (b.warning) error(b.warning);
          return;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, more ? 0 : refresh.current),
        );
      } catch (e) {
        setOutput(null);
        setVerified(false);
        faults++;
        if (faults === 1)
          error(
            "Measurement link interrupted. Check physical output. " + String(e),
          );
        if (!recovering && faults >= 3) {
          recovering = true;
          faults = 0;
          setDevice(undefined);
          change(runId, { state: "stopping" });
          continue;
        }
        if (recovering && faults >= 3) {
          const message =
            "Incomplete display. Check output and retry trace recovery.";
          change(runId, { state: "error", error: message, recovering: true });
          setIncomplete(run);
          setActive("");
          error(message);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }
  const retrySync = () =>
    guard(async () => {
      if (!incomplete || active) return;
      select(incomplete.id);
      setActive(incomplete.id);
      change(incomplete.id, { state: "stopping" });
      await follow(incomplete, true);
    });
  const start = (confirmHardware = false) =>
    guard(async () => {
      if (active || !device || !preview || invalid || incomplete) return;
      if (outputFault) {
        open("Recovery");
        return;
      }
      if (!device.debug && !confirmHardware) {
        open("Review output");
        return;
      }
      const { runId, total } = await call<{
        runId: string;
        total: number | null;
      }>("start", { config, confirmHardware, autoBackup: settings.autoBackup });
      const run = trace(runId, config, total);
      run.plan = preview;
      run.origin = origin;
      setBaselineOrigin("Trace " + run.no);
      setOrigin("Trace " + run.no);
      setVerified(false);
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
  const ingest = (
    op: "import" | "restore" | "resolve_import",
    args: Record<string, string>,
  ) =>
    guard(async () => {
      if (active) return;
      if (op !== "resolve_import")
        inputSource.current = op === "restore" ? "Backup" : "CSV";
      setLoading("Checking CSV…");
      const { runs: list, duplicates } = await call<Imported>(op, {
        ...args,
        review: true,
      });
      if (duplicates) {
        setDuplicates(duplicates);
        open("Import review");
        return;
      }
      if (op === "resolve_import" && !list.length) {
        open("");
        if (args.action === "skip") say("Skipped duplicate traces");
        return;
      }
      const received: Trace[] = [];
      const totalRows = list.reduce((n, x) => n + x.count, 0);
      let loaded = 0,
        shown = -1;
      for (const item of list) {
        const t = trace(
          item.runId,
          { ...defaults, ...item.config },
          item.total,
        );
        while (t.points.length < item.count) {
          const b = await call<Chunk>("poll", {
            runId: t.id,
            offset: t.points.length,
          });
          if (b.count !== item.count)
            throw Error("Imported trace length changed.");
          append(t.points, t.id, b);
          loaded += b.points.length;
          // Changing the label on every 2,048-point slice can cost more
          // time than decoding the slice on a densely populated workspace.
          const step = Math.floor((loaded * 50) / totalRows);
          if (step !== shown && totalRows > 8192) {
            shown = step;
            setLoading(
              "Loading " + num(loaded) + " / " + num(totalRows) + " points",
            );
          }
        }
        t.state = item.state || "unknown";
        t.loadedFrom = inputSource.current;
        t.knownSettings = item.knownSettings;
        t.configIssue = item.configIssue;
        t.warning = item.warning;
        t.error = item.error;
        t.name = item.name;
        t.started = item.started;
        t.rangeEvents = item.rangeEvents;
        t.pauseEvents = item.pauseEvents;
        t.elapsedBasis = item.elapsedBasis;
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
      if (runId === incomplete?.id)
        throw Error("Retry trace recovery before removing this record.");
      await call("remove", { runId });
      await reviewRecovery();
      if (referenceId === runId) setReference("");
      setRuns((old) => old.filter((r) => r.id !== runId));
      open("");
    });
  async function download(name: string, data: string | Blob) {
    try {
      if (await saveFile(name, data)) {
        say("Saved " + name);
        return true;
      }
    } catch (e) {
      error(e);
    }
  }
  const csv = (items: Trace[]) =>
    guard(async () => {
      if (active || !items.length) return;
      if (items.some((t) => t.recovering))
        throw Error("Recover the interrupted trace before exporting it.");
      const runIds = items.map((t) => t.id);
      const name =
        "HappyMeasure-" + (items.length > 1 ? "traces" : items[0].no) + ".csv";
      if (await saveCsv(name, runIds)) {
        say("Saved " + name);
        setRuns((list) =>
          list.map((t) =>
            runIds.includes(t.id) ? { ...t, exported: true } : t,
          ),
        );
        if (
          items.some(
            (t) =>
              t.backupError || recovery.pending.some((r) => r.runId === t.id),
          )
        ) {
          await call("export_saved", { runIds });
          items.forEach((t) => change(t.id, { backupError: "" }));
          await reviewRecovery();
        }
      }
    });
  const retryBackup = (runId: string) =>
    guard(async () => {
      await call("backup", { runId });
      change(runId, { backupError: "", backedUp: true });
      await reviewRecovery();
      say("Recovery copy saved");
    });
  const acknowledgeOff = () =>
    guard(async () => {
      await call("verified_by_operator", { confirmed: true });
      record("Operator recorded output OFF at instrument");
      setProblem("");
      await reviewRecovery();
    });
  return {
    programs,
    loading,
    origin,
    reference,
    setReference,
    reuse,
    outputFault,
    incomplete,
    retrySync,
    adaptiveEditor: editors[draft.mode],
    rememberAdaptive,
    replaceDraft,
    duplicates,
    verified,
    recovery,
    retryBackup,
    acknowledgeOff,
    guard,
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
    output: recovery.outputAlert || !device ? null : output,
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
