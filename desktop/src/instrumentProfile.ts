import type { Config, Connection, RangeInfo } from "./model";

export const baudRates = [9600, 19200, 38400, 57600];

export function missingPort(port: string) {
  return (
    port +
    " is unavailable. Reconnect the adapter and select Detect COM, or choose another port."
  );
}

const simulatedRanges = Array.from({ length: 12 }, (_, i) =>
  Number("1e" + (i - 12)),
);

// Serial capabilities belong to this verified session only. Never infer them
// from a stored profile, the display name or a previously loaded trace.
export function fixedRanges(device: Connection | undefined, unit: "A" | "V") {
  if (!device || device.debug) return [];
  const values = unit === "A" ? device.currentRangesA : device.voltageRangesV;
  return Array.isArray(values)
    ? values.filter((v) => Number.isFinite(v) && v > 0)
    : [];
}

export function currentChoices(device?: Connection, range?: RangeInfo) {
  const simulated = !!device?.debug;
  const options = simulated
    ? simulatedRanges
    : fixedRanges(device, "A").filter((v) =>
        range?.allowedRangesA === undefined
          ? true
          : Array.isArray(range.allowedRangesA) &&
            range.allowedRangesA.includes(v),
      );
  const actual = range?.actual_range_A;
  const lock = !!(
    range?.telemetry &&
    actual &&
    (simulated || options.includes(actual))
  );
  return { options, lock, simulated };
}

// The saved choice is deliberately separate from presets, traces and drafts.
// Copy only these fields out of storage, never a program or an output flag.
type Choice = Pick<
  Config,
  "debug" | "debug_model" | "port" | "baud_rate" | "terminal" | "sense_mode"
>;
export type InstrumentProfile = Choice & {
  version: 1;
  autoVerify: boolean;
  identityKey?: string;
};

function keyValid(key: unknown): key is string {
  return typeof key === "string" && /^[0-9a-f]{64}$/.test(key);
}

export function routing(c: Choice): Choice {
  return {
    debug: c.debug,
    debug_model: c.debug_model,
    port: c.port,
    baud_rate: c.baud_rate,
    terminal: c.terminal,
    sense_mode: c.sense_mode,
  };
}

export function readProfile(value: unknown): InstrumentProfile | undefined {
  if (!value || typeof value !== "object") return;
  const c = value as InstrumentProfile;
  if (
    c.version !== 1 ||
    typeof c.debug !== "boolean" ||
    typeof c.autoVerify !== "boolean" ||
    typeof c.port !== "string" ||
    typeof c.debug_model !== "string" ||
    !c.debug_model.trim() ||
    !baudRates.includes(c.baud_rate) ||
    !["FRON", "REAR"].includes(c.terminal) ||
    !["2W", "4W"].includes(c.sense_mode) ||
    (!c.debug && !c.port.trim())
  )
    return;
  const autoVerify = c.autoVerify && (c.debug || keyValid(c.identityKey));
  return {
    version: 1,
    ...routing(c),
    autoVerify,
    identityKey: !c.debug && autoVerify ? c.identityKey : undefined,
  };
}

export function verifiedProfile(
  cfg: Config,
  response: Connection,
  consent: boolean,
): InstrumentProfile {
  const identityKey =
    !cfg.debug && consent && keyValid(response.identityKey)
      ? response.identityKey
      : undefined;
  return {
    version: 1,
    ...routing(cfg),
    autoVerify: cfg.debug || !!identityKey,
    identityKey,
  };
}

export function disarm(c: InstrumentProfile): InstrumentProfile {
  return { ...c, autoVerify: false, identityKey: undefined };
}

// Remove a previous permission first. A quota error while saving a replacement
// must not silently authorize a previously selected port on the next launch.
export function storeProfile(profile: InstrumentProfile): boolean {
  try {
    localStorage.removeItem("hm:instrument");
    localStorage.setItem("hm:instrument", JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}
