import { tip } from "./help/tip";
import {
  instrumentHelp,
  terminalHelp,
  senseHelp,
  verifyHelp,
} from "./help/measurement";
import { useLayoutEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Cable,
  FlaskConical,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { call } from "./bridge";
import { Diagnostic } from "./DeskTools";
import { Check, Field, Seg } from "./Setup";
import { FirstConnection } from "./FirstConnection";
import { baudRates, missingPort } from "./instrumentProfile";
import { defaults, type Config, type DeviceInfo } from "./model";
import type { Bench } from "./useBench";
import "./instrumentSetup.css";

export function Wiring({
  c,
  compact = false,
}: {
  c: Config;
  compact?: boolean;
}) {
  const height = compact ? 112 : 94;
  const sense = compact ? 44 : 36;
  return (
    <div className="wiring">
      <span>SMU</span>
      <svg
        viewBox={"0 0 300 " + height}
        height="94"
        width="100%"
        aria-label="Requested terminal wiring"
      >
        {["HI", "LO"].map((s, i) => {
          const y = (v: number) => (i ? height - v : v);
          return (
            <g key={s} fill="currentColor" fontSize="11" textAnchor="middle">
              <path
                d={"M0 " + y(19) + "H300"}
                stroke="currentColor"
                strokeWidth="2"
              />
              <circle cx="284" cy={y(19)} r="3" />
              <text x="150" y={compact ? y(19) + 5 : i ? 89 : 13}>
                Force {s}
              </text>
              {c.sense_mode === "4W" && (
                <>
                  <path
                    d={"M0 " + y(sense) + "H284V" + y(19)}
                    stroke="currentColor"
                    strokeDasharray="5 3"
                    fill="none"
                  />
                  <text x="150" y={compact ? y(sense) + 5 : i ? 54 : 32}>
                    Sense {s}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
      <span>DUT</span>
    </div>
  );
}

export function InstrumentSetup({ b }: { b: Bench }) {
  const [cfg, edit] = useState(b.draft);
  const [allow, setAllow] = useState(
    !!b.profile?.autoVerify && !b.profile.debug,
  );
  const patch = (change: Partial<Config>) => {
    if (
      change.port !== undefined ||
      change.baud_rate !== undefined ||
      (change.debug !== undefined && change.debug !== cfg.debug)
    )
      setAllow(false);
    edit((old) => ({ ...old, ...change }));
    b.setConnectionError("");
    b.setProblem("");
  };
  const simulators = b.info.models;
  const model = simulators.includes(cfg.debug_model)
    ? cfg.debug_model
    : simulators.includes(defaults.debug_model)
      ? defaults.debug_model
      : simulators[0];
  const chooseSimulator = () =>
    b.connect({ ...cfg, debug: true, debug_model: model }, false);
  const present = b.info.ports.includes(cfg.port);
  const missing = !cfg.debug && cfg.port && !present;
  const issue = b.connectionError || (missing ? missingPort(cfg.port) : "");
  const alert = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (issue) alert.current?.scrollIntoView({ block: "nearest" });
  }, [issue]);
  const detect = () =>
    b.guard(async () => {
      const { ports, portDescriptions } =
        await call<Pick<DeviceInfo, "ports" | "portDescriptions">>("ports");
      b.infoSet({ ...b.info, ports, portDescriptions });
      b.setConnectionError("");
    }, "Connection");
  return (
    <div className="instrumentSetup">
      {issue && (
        <div
          ref={alert}
          role="alert"
          className={"warning connectionError" + (missing ? " portHint" : "")}
        >
          {issue}
        </div>
      )}
      <fieldset disabled={b.busy}>
        <section className="targetSetup">
          <Seg
            labels={["Serial instrument", "Simulator"]}
            help={instrumentHelp.target}
            value={cfg.debug ? "Simulator" : "Serial instrument"}
            set={(s) => patch({ debug: s === "Simulator" })}
          />
          {cfg.debug ? (
            <>
              <Field label="Simulator model" help={instrumentHelp.model}>
                <select
                  aria-label="Simulator model"
                  value={model ?? ""}
                  onChange={(e) => patch({ debug_model: e.target.value })}
                >
                  {simulators.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </Field>
              <p className="verifyHint">
                <FlaskConical />
                Simulated data only. This model will open automatically next
                time.
              </p>
            </>
          ) : (
            <>
              <div className="pair portFields">
                <Field
                  label="Serial port"
                  help={{
                    ...instrumentHelp.port,
                    detail: b.info.portDescriptions?.[cfg.port],
                  }}
                >
                  <select
                    value={cfg.port}
                    onChange={(e) => patch({ port: e.target.value })}
                  >
                    <option value="">Select a port</option>
                    {cfg.port && !present && (
                      <option value={cfg.port} disabled>
                        {cfg.port} · missing
                      </option>
                    )}
                    {b.info.ports.map((p) => (
                      <option key={p} value={p}>
                        {b.info.portDescriptions?.[p]
                          ? p + " — " + b.info.portDescriptions[p]
                          : p}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Baud rate" help={instrumentHelp.baud}>
                  <select
                    value={cfg.baud_rate}
                    onChange={(e) => patch({ baud_rate: +e.target.value })}
                  >
                    {baudRates.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="between detectLine">
                <span role="status">
                  {b.info.ports.length
                    ? b.info.ports.length +
                      (b.info.ports.length === 1
                        ? " port found"
                        : " ports found")
                    : "No ports found"}
                </span>
                <button onClick={detect} {...tip(instrumentHelp.detect)}>
                  <RefreshCw />
                  Detect COM
                </button>
              </div>
              {!b.info.ports.length && !missing && (
                <p className="portHint">
                  Check the cable and USB adapter driver, then select Detect
                  COM.
                </p>
              )}
              <div className="autoPermission">
                <Check
                  label="Verify automatically on startup"
                  help={instrumentHelp.automatic}
                  on={allow}
                  set={setAllow}
                />
                <p>
                  Use this port and baud rate only. If the instrument changes,
                  ask me to verify again.
                </p>
              </div>
            </>
          )}
        </section>
        <section className="routingSetup">
          <strong>
            <Cable />
            Measurement wiring
          </strong>
          <div className="pair">
            <div className="field" role="group" aria-label="Terminals">
              <span>Terminals</span>
              <Seg
                labels={["Front", "Rear"]}
                help={terminalHelp}
                value={cfg.terminal === "REAR" ? "Rear" : "Front"}
                set={(s) => patch({ terminal: s === "Rear" ? "REAR" : "FRON" })}
              />
            </div>
            <div className="field" role="group" aria-label="Sensing">
              <span>Sensing</span>
              <Seg
                labels={["2-wire", "4-wire"]}
                help={senseHelp}
                value={cfg.sense_mode === "2W" ? "2-wire" : "4-wire"}
                set={(s) => patch({ sense_mode: s[0] + "W" })}
              />
            </div>
          </div>
          <Wiring c={cfg} compact />
        </section>
      </fieldset>
      {!cfg.debug && (
        <>
          <FirstConnection
            disabled={b.busy || b.packageTest || b.updates.installing}
          />
          <Diagnostic key={cfg.port + ":" + cfg.baud_rate} b={b} c={cfg} />
        </>
      )}
      <div className="verifyActions">
        {b.device ? (
          <button
            className="outline"
            {...tip(instrumentHelp.disconnect)}
            disabled={b.busy}
            onClick={() => {
              setAllow(false);
              void b.disconnect();
            }}
          >
            <Unplug />
            Disconnect
          </button>
        ) : (
          !cfg.debug && (
            <button
              className="outline"
              {...tip(instrumentHelp.simulator)}
              disabled={b.busy || !model}
              onClick={chooseSimulator}
            >
              <FlaskConical />
              Use simulator
            </button>
          )
        )}
        {cfg.debug ? (
          <button
            className="primary connect"
            {...tip(instrumentHelp.simulator)}
            disabled={b.busy || !model}
            onClick={chooseSimulator}
          >
            <FlaskConical />
            Use simulator
          </button>
        ) : (
          <button
            className="primary connect"
            {...tip(verifyHelp(present))}
            disabled={b.busy || !present}
            onClick={() => b.connect(cfg, allow)}
          >
            <ShieldCheck />
            {b.verifying ? "Verifying…" : "Verify & continue"}
          </button>
        )}
      </div>
    </div>
  );
}

export function InstrumentHeading({ b }: { b: Bench }) {
  return (
    <div className="instrumentHeading">
      <h2>Instrument setup</h2>
      {b.device ? (
        <span>
          <CheckCircle2 />
          {b.device.debug ? "Simulator" : b.device.label}
          {!b.device.debug && !b.device.fast && " · Standard only"}
        </span>
      ) : (
        <p>
          Verify the instrument identity and output-off state before measuring.
        </p>
      )}
    </div>
  );
}
