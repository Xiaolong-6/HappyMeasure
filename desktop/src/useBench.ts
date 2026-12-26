import { invoke } from "@tauri-apps/api/core";
import { editDraft, labelError, splitDraft } from "./draft";
import { readingStatus } from "./readingStatus";
import { useDesktopUpdates } from "./useDesktopUpdates";
import {
  readProfile,
  routing,
  disarm,
  storeProfile,
  verifiedProfile,
  type InstrumentProfile,
} from "./instrumentProfile";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  append,
  EngineRejected,
  call,
  saveFile,
  saveCsv,
  saveExperiment,
  type Chunk,
  type Imported,
} from "./bridge";
import {
  defaults,
  load,
  loadPreferences,
  normalize,
  num,
  palette,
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
import {
  abortStart,
  launchGuard,
  bounded,
  delay,
  LinkTimeout,
  type Launch,
} from "./control";
import type { PlotView } from "./TracePlot";
import {
  readEvents,
  eventLimit,
  type Category,
  type Severity,
  type LogEvent,
} from "./events";
import { recordedPauseEnds } from "./intervals";
import { Samples } from "./samples";
import { loadTraces, upload } from "./transfers";
import {
  checkedLayout,
  experimentProgram,
  type Experiment,
  type Layout,
  type OpenOptions,
} from "./experimentFile";

type AdaptiveEditor = { textMode: boolean; segments: string };

export function useBench() {
  const [info, infoSet] = useState<DeviceInfo>({
    models: [],
    ports: [],
    version: "",
  });
  const engineId = useRef<string | undefined>(undefined);
  const [device, setDevice] = useState<Connection>();
  const programs = useRef<Partial<Record<Config["mode"], Partial<Config>>>>({});
  // Logic uses an empty segment string on the wire. Retain the inactive
  // table and the editor choice even when Setup unmounts or the units change.
  const [editors, setEditors] = useState<
    Partial<Record<Config["mode"], AdaptiveEditor>>
  >({});
  const [{ program, labels }, setDraft] = useState(() => splitDraft(defaults));
  const draft = { ...program, ...labels };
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
    // Loading a program, reusing a trace or discarding edits must never
    // change the terminals or sensing chosen in Instrument setup.
    setDraft((current) => splitDraft({ ...next, ...routing(current.program) }));
  }
  const [loading, setLoading] = useState("");
  const [duplicates, setDuplicates] = useState(0);
  const [verified, setVerified] = useState(false);
  const [recovery, setRecovery] = useState<Recovery>({
    pending: [],
    outputAlert: "",
  });
  const [baseline, setBaseline] = useState<Config>(defaults);
  const [plan, setPlan] = useState<{
    forProgram: typeof program;
    forDevice: typeof device;
    result: Plan;
  }>();
  const [programError, setProgramError] = useState("");
  const invalid = programError || labelError(labels);
  const preview =
    !invalid && plan?.forProgram === program && plan.forDevice === device
      ? plan.result
      : undefined;
  const [settings, setSettings] = useState(loadPreferences);
  const [runs, setRuns] = useState<Trace[]>([]);
  const [selected, select] = useState("");
  const [starting, setStarting] = useState("");
  const [updated, setUpdated] = useState(0);
  const pendingLaunch = useRef<(() => void) | null>(null);
  const stream = useRef<{ id: string; stop: AbortController } | null>(null);
  // An unmounted bench must never renew the heartbeat. The fallback can
  // retry Stop independently, even if a Start reply never arrived.
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stream.current?.stop.abort();
      pendingLaunch.current?.();
      void launchGuard.stop().catch(() => {});
    };
  }, []);
  const [active, setActive] = useState("");
  const [incomplete, setIncomplete] = useState<Trace>();
  const [busy, setBusy] = useState(true);
  const [output, setOutput] = useState<boolean | null>(null);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [sessionKey] = useState(() => Date.now().toString(36));
  const [log, setLog] = useState(() => readEvents(load<unknown>("log", [])));
  const [views, setViews] = useState<PlotView[]>(["Linear"]);
  const outputFault = !!recovery.outputAlert;
  const [plot, setPlot] = useState(true);
  const [setup, showSetup] = useState(true);
  const [plotFocus, setPlotFocus] = useState(false);
  // Focus is a transient layout, never a change to the editor or the run.
  // Restore access to records and recovery on any interruption.
  const canFocus = plot && runs.length > 0 && !outputFault && !incomplete;
  useLayoutEffect(() => {
    if (!canFocus) setPlotFocus(false);
  }, [canFocus]);
  function setSetup(show: boolean) {
    setPlotFocus(false);
    showSetup(show);
  }
  const [modal, open] = useState("");
  const [batchPins, setBatchPins] = useState<{
    id: string;
    a: number;
    b: number;
  }>();
  const [reviewed, setReviewed] = useState(() => load("interruptedSeen", ""));
  const newInterruption = !!info.interrupted && info.interrupted !== reviewed;
  function dismissInterruption() {
    if (!info.interrupted) return;
    save("interruptedSeen", info.interrupted);
    setReviewed(info.interrupted);
  }
  // Restore initializes the search before this effect acknowledges the notice.
  useEffect(() => {
    if (modal === "Restore" && newInterruption) dismissInterruption();
  }, [modal, newInterruption]);
  const [fit, fitSet] = useState(0);
  const [timeJump, jumpTo] = useState<{ id: string; a: number; b: number }>();
  const autoId = useRef(0),
    locked = useRef(false),
    refresh = useRef(settings.refresh);
  const current = runs.find((r) => r.id === (active || selected)) ?? runs[0];
  const reference = runs.find((r) => r.id === referenceId);
  const config = normalize(draft);
  function reuse(t: Trace) {
    if (busy || active || outputFault || t.configIssue || t.recovering) return;
    replaceDraft(t.config, "Trace " + t.no);
    setSetup(true);
    open("");
  }
  const patch = (u: Partial<Config>) => setDraft((c) => editDraft(c, u));
  function record(
    message: string,
    category: Category = "App",
    level: Severity = "Info",
    run?: Trace,
  ) {
    const entry: LogEvent = {
      at: new Date().toISOString(),
      level,
      category,
      message,
    };
    if (run)
      entry.trace = {
        key: sessionKey + "-" + run.no,
        no: run.no,
        name: run.config.device_name,
      };
    setLog((l) => [entry, ...l].slice(0, eventLimit));
  }
  const error = (e: unknown, category: Category = "App", run?: Trace) => {
    const s = e instanceof Error ? e.message : String(e);
    setProblem(s);
    record(s, category, "Error", run);
  };
  const say = (s: string, category: Category = "App", run?: Trace) => {
    record(s, category, "Info", run);
    setNotice(s);
  };
  const change = (id: string, u: Partial<Trace>) =>
    setRuns((list) => list.map((r) => (r.id === id ? { ...r, ...u } : r)));
  function locateInterval(right: number, trace = current) {
    if (!trace || right < 1 || right >= trace.points.length) return;
    if (!trace.visible) change(trace.id, { visible: true });
    if (!active) select(trace.id);
    open("");
    setPlot(true);
    setViews((v) => (v.includes("Time") ? v : [...v, "Time"]));
    jumpTo({ id: trace.id, a: right - 1, b: right });
  }
  async function reviewRecovery(show = false) {
    const report = await call<Recovery>("recovery_state");
    if (
      report.engineId &&
      engineId.current &&
      engineId.current !== report.engineId
    ) {
      // Only a successful engine shutdown may precede replacement. The
      // previous in-memory traces and instrument handle no longer exist.
      engineId.current = report.engineId;
      setDevice(undefined);
      setOutput(null);
      setVerified(false);
      setRuns([]);
      select("");
      setReference("");
      setDuplicates(0);
      jumpTo(undefined);
      setOrigin(undefined);
      setBaselineOrigin(undefined);
      setPlotFocus(false);
      error(
        "Measurement engine restarted. Reopen saved traces or restore backups and reconnect the instrument.",
        "Files",
      );
    }
    setRecovery(report);
    setRuns((list) => {
      let changed = false;
      const next = list.map((t) => {
        if (!t.backupPending) return t;
        const item = report.pending.find((p) => p.runId === t.id);
        if (item?.writing) return t;
        changed = true;
        return {
          ...t,
          backupPending: false,
          backedUp: !item && !t.exported,
          backupError: item?.error ?? "",
        };
      });
      return changed ? next : list;
    });
    if (show && (report.outputAlert || report.pending.length)) open("Recovery");
    return report;
  }
  useEffect(() => {
    if (busy || active || !recovery.pending.some((item) => item.writing))
      return;
    const timer = window.setTimeout(() => {
      if (!locked.current) void reviewRecovery().catch(error);
    }, 1000);
    return () => clearTimeout(timer);
  }, [busy, active, recovery]);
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
  const guard = async (
    f: () => Promise<void>,
    category: Category = "App",
    run?: Trace,
  ) => {
    if (locked.current || pendingLaunch.current) return;
    locked.current = true;
    setBusy(true);
    setProblem("");
    try {
      await f();
    } catch (e) {
      const alert = e instanceof EngineRejected && e.outputAlert;
      error(e, alert ? "Output" : category, run);
      if (alert) {
        setRecovery((old) => ({ ...old, outputAlert: alert }));
        setDevice(undefined);
        setOutput(null);
        setVerified(false);
        open("Recovery");
        await reviewRecovery(true).catch(error);
      }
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
    // A previous save notification must not cover the next plot inspection.
    // Errors and unresolved safety messages have their own dismissal rules.
    const dismiss = () => setNotice("");
    const id = setTimeout(dismiss, 3500);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", dismiss, true);
    return () => {
      clearTimeout(id);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", dismiss, true);
    };
  }, [notice]);
  const [profile, setProfile] = useState<InstrumentProfile>();
  const [connectionError, setConnectionError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [packageTest, setPackageTest] = useState(false);
  const updates = useDesktopUpdates(
    !!info.version && !packageTest,
    settings.autoUpdates,
    !busy && !modal && !active && !starting && !outputFault && !incomplete,
  );
  function remember(next: InstrumentProfile) {
    setProfile(next);
    if (!storeProfile(next)) {
      error(
        "Instrument preference could not be saved. Check the startup selection next time.",
      );
    }
  }
  async function releaseDevice() {
    setDevice(undefined);
    setOutput(null);
    setVerified(false);
    await call("disconnect");
  }
  // An explicit choice and an automatic check share the same engine gate.
  // Never authorize an automatic request on the basis of COM alone.
  async function verify(
    cfg: Config,
    consent: boolean,
    expectedIdentity?: string,
    probe = false,
  ) {
    setVerifying(true);
    setConnectionError("");
    try {
      if (device) await releaseDevice();
      const conn = await call<Connection>("connect", {
        config: normalize({ ...defaults, ...routing(cfg) }),
        ...(expectedIdentity ? { autoVerify: true, expectedIdentity } : {}),
      });
      if (
        conn.debug !== cfg.debug ||
        (expectedIdentity && conn.identityKey !== expectedIdentity)
      ) {
        await releaseDevice();
        throw Error(
          "The returned instrument does not match the saved target. Verify it manually.",
        );
      }
      const next = verifiedProfile(cfg, conn, consent);
      if (!probe) remember(next);
      patch(routing(cfg));
      setBaseline((old) => ({ ...old, ...routing(cfg) }));
      setDevice(conn);
      setOutput(false);
      setVerified(!conn.debug);
      open("");
      record("Connected · " + conn.label, "Connection");
      if (!cfg.debug && consent && !next.autoVerify) {
        say(
          "Verified for this session. No stable instrument ID was available for automatic verification.",
        );
      }
    } catch (e) {
      setDevice(undefined);
      setOutput(null);
      setVerified(false);
      setConnectionError(e instanceof Error ? e.message : String(e));
      open("Hardware");
      throw e;
    } finally {
      setVerifying(false);
    }
  }
  const connect = (cfg: Config, consent: boolean) =>
    guard(async () => {
      if (active) return;
      if (outputFault) {
        open("Recovery");
        return;
      }
      if (incomplete)
        throw Error("Recover the interrupted trace before reconnecting.");
      if (profile?.autoVerify) remember(disarm(profile));
      await verify(cfg, consent);
    }, "Connection");
  const disconnect = () =>
    guard(async () => {
      if (active) return;
      if (profile) remember(disarm(profile));
      setConnectionError("");
      await releaseDevice();
      record("Disconnected", "Connection");
    }, "Connection");
  useEffect(() => {
    void guard(async () => {
      const probe =
        !import.meta.env.DEV && (await invoke<boolean>("desktop_ready"));
      setPackageTest(probe);
      const data = await call<DeviceInfo>("hello");
      engineId.current = data.engineId;
      infoSet(data);
      if (probe) return verify(defaults, false, undefined, true);
      const saved = readProfile(load<unknown>("instrument", null));
      const choice = saved ? routing(saved) : { debug: false };
      const cfg = { ...defaults, ...choice };
      setDraft(splitDraft(cfg));
      setBaseline(cfg);
      setProfile(saved);
      if (!saved) return open("Hardware");
      if (
        cfg.debug
          ? !data.models.includes(cfg.debug_model)
          : !data.ports.includes(cfg.port)
      ) {
        const issue = cfg.debug
          ? "Saved simulator model is unavailable. Select another model."
          : cfg.port +
            " is unavailable. Check the cable and use Detect COM, or choose another port.";
        record(issue, "Connection", "Warning");
        setConnectionError(issue);
        open("Hardware");
        return;
      }
      if (!saved.autoVerify) return open("Hardware");
      try {
        await verify(cfg, true, saved.identityKey);
      } catch (e) {
        // Do not repeatedly query a device that failed identity or OFF checks.
        remember(disarm(saved));
        throw e;
      }
    }, "Connection");
  }, []);
  useEffect(() => {
    let alive = true;
    setPlan(undefined);
    setProgramError("");
    if (active || !info.version || verifying || updates.installing) return;
    // The preview has no trace identity. Never send keystrokes to the planner.
    const config = normalize({ ...program, device_name: "", operator: "" });
    if (
      device &&
      !device.fast &&
      !device.debug &&
      (config.custom_acquisition || config.fast_acquisition)
    ) {
      setProgramError("Choose Standard for the connected meter.");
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
      setProgramError(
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
            if (alive)
              setPlan({ forProgram: program, forDevice: device, result });
          })
          .catch((e) => {
            if (alive) setProgramError(e.message || String(e));
          }),
      130,
    );
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [program, info, active, device, verifying, updates.installing]);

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
      points: new Samples(),
      state: "running",
    };
  }
  async function follow(run: Trace, retry = false) {
    const runId = run.id;
    let pauseEnds = new Set(run.pauseEnds);
    const stop = new AbortController();
    stream.current = { id: runId, stop };
    let lastOutput: boolean | undefined;
    let writeError = "";
    let faults = 0,
      recovering = retry,
      stopConfirmed = false;
    while (mounted.current) {
      const stopping = recovering || stop.signal.aborted;
      try {
        if (stopping && !stopConfirmed) {
          // A lost stop reply is safe to retry. Do not refresh the worker
          // heartbeat by polling until the engine accepts this stop.
          await bounded(call("stop", { runId }), 2300);
          stopConfirmed = true;
          if (!mounted.current) return;
        }
        const b = await bounded(
          call<Chunk>("poll", {
            runId,
            offset: run.points.length,
          }),
          2200,
          stopConfirmed ? undefined : stop.signal,
        );
        if (!mounted.current) return;
        if (!stopConfirmed && stop.signal.aborted) continue;
        append(run.points, runId, b);
        if (b.pausedGaps?.length) {
          pauseEnds = new Set(pauseEnds);
          for (const index of b.pausedGaps) pauseEnds.add(index);
        }
        setUpdated(Date.now());
        faults = 0;
        const more = run.points.length < b.count;
        const final = !["running", "paused", "stopping"].includes(b.state);
        const state =
          (final && more) || (!final && stopConfirmed) ? "stopping" : b.state;
        // Only observed transitions are events. No per-sample logging or extra instrument queries.
        if (typeof b.output === "boolean" && b.output !== lastOutput) {
          lastOutput = b.output;
          const stateLabel = run.config.debug
            ? "Simulated output"
            : b.outputVerified
              ? "Verified output"
              : "Reported output";
          record(
            stateLabel + (b.output ? " on" : " off"),
            "Output",
            "Info",
            run,
          );
        }
        setOutput(b.output ?? null);
        setVerified(!!b.outputVerified);
        // The acquired count can lead the slice already drained into React.
        const cp = b.checkpoint;
        if (cp?.error && cp.error !== writeError) {
          writeError = cp.error;
          record(
            "Time recovery write failed. " + writeError,
            "Backup",
            "Warning",
            run,
          );
        }
        change(runId, {
          checkpoint:
            cp && !final
              ? { ...cp, pending: Math.max(0, b.count - cp.saved) }
              : undefined,
          state,
          points: run.points,
          total: b.total,
          warning: b.warning,
          range: b.range,
          pausePending: b.pausePending,
          pauseEnds:
            final && !more
              ? recordedPauseEnds(run.points, b.pauseEvents, "wall_clock")
              : pauseEnds,
          activeElapsedS: b.activeElapsedS,
          readings: b.readings,
          catchingUp: more,
          error: b.error,
          backupError: b.backupError,
          backupPending: b.backupPending,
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
              error(reason, "Connection", run);
              await reviewRecovery().catch(error);
            }
          }
          launchGuard.clear();
          stream.current = null;
          setIncomplete(undefined);
          setActive("");
          if (recovering) {
            say(
              "Recovered trace " + run.no + " · " + num(b.count) + " points",
              "Measurement",
              run,
            );
            if (run.config.debug) setProblem("");
          }
          record(
            run.name +
              " · " +
              statusLabel[state] +
              " · " +
              num(b.count) +
              " points",
            "Measurement",
            state === "error"
              ? "Error"
              : state === "stopped"
                ? "Warning"
                : "Info",
            run,
          );
          if (b.backupPending) {
            record(
              "Measurement ended. Backup still writing.",
              "Backup",
              "Warning",
              run,
            );
            void reviewRecovery().catch(error);
          } else if (b.backupError) {
            record(b.backupError, "Backup", "Error", run);
            void reviewRecovery(true).catch(error);
          } else if (b.backupSaved)
            record("Recovery copy saved", "Backup", "Info", run);
          if (b.error || state === "error") {
            if (!run.config.debug && b.output !== false) {
              record(b.error || "Measurement failed", "Output", "Error", run);
              setProblem(
                "Check output at the instrument before reconnecting. See Log for details.",
              );
            } else
              error(
                b.error || "Run failed. Check output at the instrument.",
                "Measurement",
                run,
              );
          } else if (
            state === "stopped" &&
            !b.count &&
            (!b.warning ||
              b.warning === "Acquisition stopped before completion.")
          )
            say("Stopped · no readings to save", "Measurement", run);
          else if (
            state === "stopped" &&
            b.backupSaved &&
            b.warning === "Acquisition stopped before completion."
          )
            say("Stopped · partial trace saved", "Backup", run);
          else if (b.warning) {
            setProblem(b.warning);
            record(b.warning, "Measurement", "Warning", run);
          }
          return;
        }
        await delay(
          more ? 0 : refresh.current,
          stopConfirmed ? undefined : stop.signal,
        );
      } catch (e) {
        if (!stopping && stop.signal.aborted) continue;
        setOutput(null);
        setVerified(false);
        faults++;
        if (faults === 1)
          error(
            "Measurement link interrupted. Check physical output. " + String(e),
            "Output",
            run,
          );
        if (
          !recovering &&
          (stopping || faults >= 3 || e instanceof LinkTimeout)
        ) {
          recovering = true;
          faults = stopping ? 1 : 0;
          setDevice(undefined);
          change(runId, { state: "stopping" });
          continue;
        }
        if (recovering && faults >= 3) {
          const message =
            "Incomplete display. Check output and retry trace recovery.";
          change(runId, { state: "error", error: message, recovering: true });
          stream.current = null;
          setIncomplete(run);
          setActive("");
          error(message, "Measurement", run);
          return;
        }
        await delay(250, stopping ? undefined : stop.signal);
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
      const launchId = crypto.randomUUID();
      setNotice("");
      launchGuard.begin(launchId);
      const cancel = new AbortController();
      pendingLaunch.current = () => cancel.abort();
      setStarting(launchId);
      setVerified(false);
      setOutput(null);
      setUpdated(0);
      open("");
      function clearLaunch() {
        pendingLaunch.current = null;
        setStarting("");
      }
      function attach({ runId, total }: Launch, recovering: boolean) {
        if (!mounted.current) return;
        clearLaunch();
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
        setPlotFocus(false);
        setPlot(true);
        if (config.sweep_kind === "TIME") setViews(["Time"]);
        else if (views.length === 1 && views[0] === "Time")
          setViews(["Linear"]);
        fitSet((f) => f + 1);
        record(
          "Started · " + titleFor(config) + " · " + config.device_name,
          "Measurement",
          "Info",
          run,
        );
        void follow(run, recovering);
      }
      async function reconcile() {
        pendingLaunch.current = () => {};
        try {
          const result = await abortStart(launchId);
          if (!mounted.current) return;
          if (result) attach(result, true);
          else {
            launchGuard.clear();
            clearLaunch();
            error(
              "Start cancelled. Verify output and reconnect before starting.",
              "Output",
            );
            await reviewRecovery(true).catch(error);
          }
        } catch {
          pendingLaunch.current = () => {
            void reconcile();
          };
          error(
            "Stop unconfirmed. Verify physical output now. Press Stop to retry.",
            "Output",
          );
        }
      }
      try {
        const result = await bounded(
          call<Launch>("start", {
            launchId,
            config,
            confirmHardware,
            autoBackup: settings.autoBackup,
          }),
          6500,
          cancel.signal,
        );
        if (!result?.runId || cancel.signal.aborted)
          throw Error("Start not confirmed.");
        attach(result, false);
      } catch (reason) {
        if (!mounted.current) return;
        if (reason instanceof EngineRejected) {
          launchGuard.clear();
          clearLaunch();
          if (reason.message.startsWith("Instrument verification failed.")) {
            setDevice(undefined);
            if (profile) remember(disarm(profile));
            setConnectionError(reason.message);
            open("Hardware");
          }
          throw reason;
        }
        setDevice(undefined);
        error(
          "Stopping unconfirmed start. Verify output at the instrument.",
          "Output",
        );
        await reconcile();
      }
    }, "Measurement");
  const control = async (op: string, args: Record<string, unknown> = {}) => {
    if (op === "stop" && pendingLaunch.current) {
      pendingLaunch.current();
      return;
    }
    const flow = stream.current;
    if (!active || flow?.id !== active || flow.stop.signal.aborted) return;
    if (op === "stop") {
      // Only the polling loop sends Stop: a dropped message cannot race a fresh heartbeat.
      flow.stop.abort();
      setOutput(null);
      setVerified(false);
      change(active, { state: "stopping", pausePending: false });
      record("Requested stop", "Measurement", "Info", current);
      return;
    }
    try {
      await bounded(call(op, { runId: active, ...args }), 2200);
      record("Requested " + op, "Measurement", "Info", current);
    } catch (e) {
      error(e, "Measurement", current);
    }
  };
  async function receiveTraces(
    list: Imported["runs"],
    source: Trace["loadedFrom"],
  ) {
    const received: Trace[] = [];
    await loadTraces(
      list,
      (item) => {
        const t = trace(
          item.runId,
          { ...defaults, ...item.config },
          item.total,
        );
        t.state = item.state || "unknown";
        t.loadedFrom = source;
        t.knownSettings = item.knownSettings;
        t.configIssue = item.configIssue;
        t.warning = item.warning;
        t.error = item.error;
        t.name = item.name;
        t.started = item.started;
        t.rangeEvents = item.rangeEvents;
        t.pauseEvents = item.pauseEvents;
        t.elapsedBasis = item.elapsedBasis;
        received.push(t);
        return t.points;
      },
      setLoading,
    );
    for (const t of received)
      t.pauseEnds = recordedPauseEnds(t.points, t.pauseEvents, t.elapsedBasis);
    return received;
  }
  const workspaceDraft =
    modal === "Experiment workspace" && preview && !invalid
      ? experimentProgram(draft)
      : null;
  const saveWorkspace = () =>
    guard(async () => {
      if (active || incomplete || outputFault || !runs.length) return;
      const layout: Layout = {
        traces: runs.map((t) => ({
          count: t.points.length,
          name: t.name,
          color: t.color,
          visible: t.visible,
        })),
        draft: workspaceDraft,
        selected: runs.indexOf(current),
        reference: reference ? runs.indexOf(reference) : -1,
        views,
        markers: settings.markers,
        lastN: settings.lastN,
        plot,
        setup,
      };
      const name =
        "HappyMeasure-" + new Date().toISOString().slice(0, 10) + ".hmwork";
      checkedLayout(layout);
      setLoading("Saving workspace…");
      if (
        await saveExperiment(
          name,
          runs.map((t) => t.id),
          layout,
        )
      ) {
        open("");
        say(
          "Workspace saved · " +
            runs.length +
            (runs.length === 1 ? " trace" : " traces"),
          "Files",
        );
      }
    }, "Files");
  const openWorkspace = ({ file, layout }: Experiment, options: OpenOptions) =>
    guard(async () => {
      if (active || incomplete || outputFault) return;
      checkedLayout(layout);
      const next =
        options.replaceDraft && layout.draft
          ? { ...defaults, ...layout.draft, ...routing(draft) }
          : null;
      if (next) {
        // A structurally valid saved draft can still fail planning on this
        // bench. Leave both the current draft and all records alone on failure.
        const config = normalize(next);
        try {
          if (
            device &&
            !device.fast &&
            !device.debug &&
            (config.custom_acquisition || config.fast_acquisition)
          )
            throw Error("The connected instrument requires Standard.");
          await call("preview", { config });
        } catch (reason) {
          throw Error(
            "Cannot replace the draft. Clear Replace to load only the traces. " +
              (reason instanceof Error ? reason.message : String(reason)),
          );
        }
      }
      const { runs: list } = await upload(file, setLoading, layout);
      // Keep every original and publish the new group only after every page
      // is checked. Assign fresh IDs without trusting file-supplied identifiers.
      // Workspaces store newest first, while trace numbers are allocated
      // oldest first. Keep display order, references and the Shared X sign.
      const received = (
        await receiveTraces([...list].reverse(), "Workspace")
      ).reverse();
      if (
        received.length !== layout.traces.length ||
        received.some((t, i) => t.points.length !== layout.traces[i].count)
      ) {
        for (const t of received)
          await call("remove", { runId: t.id }).catch(() => {});
        throw Error("Workspace transfer mismatch. No traces added.");
      }
      received.forEach((t, i) => {
        const { name, visible, color } = layout.traces[i];
        Object.assign(t, { name, visible, color });
      });
      setRuns((old) => [
        ...received,
        ...(options.hideEarlier
          ? old.map((t) => ({ ...t, visible: false }))
          : old),
      ]);
      select(received[layout.selected].id);
      setReference(received[layout.reference]?.id ?? "");
      setViews(layout.views);
      setSettings((old) => ({
        ...old,
        markers: layout.markers,
        lastN: layout.lastN,
      }));
      setPlotFocus(false);
      setPlot(layout.plot);
      setSetup(layout.setup || !!next);
      if (next) replaceDraft(next, "Workspace");
      jumpTo(undefined);
      fitSet((f) => f + 1);
      open("");
      say(
        "Workspace opened · " +
          received.length +
          (received.length === 1 ? " trace added" : " traces added"),
        "Files",
      );
    }, "Files");
  const ingest = (
    op: "import" | "restore" | "resolve_import",
    args: {
      file?: File;
      name?: string;
      names?: string[];
      action?: string;
      mapping?: object;
    },
  ) =>
    guard(async () => {
      if (active) return;
      if (op !== "resolve_import")
        inputSource.current = op === "restore" ? "Backup" : "CSV";
      setLoading(
        inputSource.current === "Backup" ? "Checking backup…" : "Checking CSV…",
      );
      const { runs: list, duplicates } =
        op === "import" && args.file
          ? await upload(args.file, setLoading, undefined, args.mapping)
          : await call<Imported>(op, { ...args, review: true });
      if (duplicates) {
        setDuplicates(duplicates);
        open("Import review");
        return;
      }
      if (op === "resolve_import" && !list.length) {
        open("");
        if (args.action === "skip") say("Skipped duplicate traces", "Files");
        return;
      }
      const received = await receiveTraces(list, inputSource.current);
      received.reverse();
      if (!received.length) throw Error("No traces found.");
      setRuns((old) => [...received, ...old]);
      select(received[0].id);
      setPlotFocus(false);
      setPlot(true);
      setViews([received[0].config.sweep_kind === "TIME" ? "Time" : "Linear"]);
      open("");
      fitSet((f) => f + 1);
      say(
        "Loaded " + received.length + " trace(s)",
        "Files",
        received.length === 1 ? received[0] : undefined,
      );
    }, "Files");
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
        say("Saved " + name, "Files");
        return true;
      }
    } catch (e) {
      error(e, "Files");
    }
  }
  const csv = (items: Trace[]) =>
    guard(
      async () => {
        if (active || !items.length) return;
        if (items.some((t) => t.recovering))
          throw Error("Recover the interrupted trace before exporting it.");
        const runIds = items.map((t) => t.id);
        const name =
          "HappyMeasure-" +
          (items.length > 1 ? "traces" : items[0].no) +
          ".csv";
        if (await saveCsv(name, runIds)) {
          say(
            "Saved " + name,
            "Files",
            items.length === 1 ? items[0] : undefined,
          );
          setRuns((list) =>
            list.map((t) =>
              runIds.includes(t.id) ? { ...t, exported: true } : t,
            ),
          );
          await call("export_saved", { runIds });
          items.forEach((t) =>
            change(t.id, { backupError: "", backupPending: false }),
          );
          await reviewRecovery();
        }
      },
      "Files",
      items.length === 1 ? items[0] : undefined,
    );
  const discardUnsaved = (runId: string) =>
    guard(async () => {
      await call("discard_unsaved", { runId, confirmed: true });
      await reviewRecovery();
      record(
        "Confirmed close without saving",
        "Backup",
        "Warning",
        runs.find((t) => t.id === runId),
      );
    });
  const retryBackup = (runId: string) =>
    guard(
      async () => {
        const result = await call<{ saved: boolean }>("backup", { runId });
        if (result.saved === false) {
          change(runId, { backupPending: true });
          await reviewRecovery(true);
          return;
        }
        change(runId, { backupError: "", backedUp: true });
        await reviewRecovery();
        say(
          "Recovery copy saved",
          "Backup",
          runs.find((t) => t.id === runId),
        );
      },
      "Backup",
      runs.find((t) => t.id === runId),
    );
  const acknowledgeOff = () =>
    guard(async () => {
      await call("verified_by_operator", { confirmed: true });
      record("Operator recorded output OFF at instrument", "Output");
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
    reviewRecovery,
    updates,
    retryBackup,
    discardUnsaved,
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
    busy: busy || !!starting || updates.installing,
    starting,
    updated,
    reading: readingStatus(active ? current : undefined),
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
    canFocus,
    plotFocus: canFocus && plotFocus,
    setPlotFocus,
    setup,
    setSetup,
    modal,
    newInterruption,
    dismissInterruption,
    open,
    fit,
    fitSet,
    timeJump,
    batchPins,
    compareInterval(id: string, a: number, b: number) {
      if (active || starting || busy || incomplete?.id === id) return;
      setBatchPins({ id, a, b });
      open("Batch intervals");
    },
    locateInterval,
    jumpTo,
    error,
    say,
    change,
    profile,
    connectionError,
    setConnectionError,
    verifying,
    packageTest,
    connect,
    disconnect,
    start,
    control,
    ingest,
    workspaceDraft,
    saveWorkspace,
    openWorkspace,
    remove,
    download,
    csv,
  };
}
export type Bench = ReturnType<typeof useBench>;
