import { defaults, type Config, type Trace } from "./model.ts";
import { routing } from "./instrumentProfile.ts";
import type { PlotView } from "./plotMath";

type Program = Omit<Config, keyof ReturnType<typeof routing>>;
export type Layout = {
  draft: Program | null;
  traces: (Pick<Trace, "name" | "visible" | "color"> & { count: number })[];
  selected: number;
  reference: number;
  views: PlotView[];
  lastN: number;
  markers: boolean;
  plot: boolean;
  setup: boolean;
};
export type Experiment = { file: File; layout: Layout };
export type OpenOptions = { replaceDraft: boolean; hideEarlier: boolean };
const fields = Object.keys(defaults).filter(
  (key) => !(key in routing(defaults)),
) as (keyof Program)[];
const supported: PlotView[] = ["Linear", "Log", "V/I", "dV/dI", "Time"];

function validProgram(draft: Program) {
  return (
    draft &&
    typeof draft === "object" &&
    Object.keys(draft).length === fields.length &&
    fields.every((key) => {
      const value = draft[key];
      return (
        typeof value === typeof defaults[key] &&
        (typeof value !== "number" || Number.isFinite(value)) &&
        (typeof value !== "string" ||
          (value.length <= 100_000 && !value.includes("\0")))
      );
    }) &&
    ["VOLT", "CURR"].includes(draft.mode) &&
    ["STEP", "ADAPTIVE", "TIME"].includes(draft.sweep_kind) &&
    draft.output_off_after_run === true
  );
}

// Omit hardware routing, remembered identity and extra legacy import fields.
export function experimentProgram(draft: Config): Program | null {
  const clean = Object.fromEntries(
    fields.map((key) => [key, draft[key]]),
  ) as Program;
  return validProgram(clean) ? clean : null;
}

export function checkedLayout(raw: unknown) {
  const layout = raw as Layout;
  if (!layout || typeof layout !== "object")
    throw Error("Missing experiment settings.");
  const {
    traces,
    selected,
    reference,
    views,
    markers,
    lastN,
    draft,
    plot,
    setup,
  } = layout;
  if (!Array.isArray(traces) || !traces.length || traces.length > 128)
    throw Error("A workspace needs 1 to 128 traces.");
  let total = 0;
  for (const t of traces) {
    if (
      !t ||
      typeof t.name !== "string" ||
      t.name.length > 100_000 ||
      typeof t.color !== "string" ||
      !/^#[a-f0-9]{6}$/i.test(t.color) ||
      typeof t.visible !== "boolean" ||
      !Number.isSafeInteger(t.count) ||
      t.count < 0
    )
      throw Error("Invalid workspace trace.");
    total += t.count;
  }
  if (total > 5_000_000)
    throw Error(
      "Workspace limit is 5,000,000 readings. Use CSV for larger sessions.",
    );
  if (
    !Number.isInteger(selected) ||
    selected < 0 ||
    selected >= traces.length ||
    !Number.isInteger(reference) ||
    reference < -1 ||
    reference >= traces.length ||
    !Array.isArray(views) ||
    !views.length ||
    views.length > supported.length ||
    views.some((v) => !supported.includes(v)) ||
    new Set(views).size !== views.length ||
    typeof plot !== "boolean" ||
    typeof setup !== "boolean" ||
    typeof markers !== "boolean" ||
    !Number.isInteger(lastN) ||
    lastN < 0 ||
    lastN > 10_000_000 ||
    (draft !== null && !validProgram(draft))
  )
    throw Error(
      "Invalid workspace settings. Current traces and draft are unchanged.",
    );
  return layout;
}

export async function inspectExperiment(file: File): Promise<Experiment> {
  if (file.size > 512 * 1024 ** 2) throw Error("Workspace exceeds 512 MiB.");
  const header = await file.slice(0, 2 * 1024 ** 2).text();
  const end = header.indexOf("\n");
  let value;
  try {
    value = end > 0 && JSON.parse(header.slice(0, end));
  } catch {
    throw Error("Cannot read the workspace header.");
  }
  if (value?.format !== "HappyMeasure workspace 1")
    throw Error("Choose a supported .hmwork file.");
  return { file, layout: checkedLayout(value.layout) };
}
