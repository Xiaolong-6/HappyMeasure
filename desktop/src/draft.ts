import type { Config } from "./model";

// Only record metadata belongs here. Every other field, including future
// measurement or routing settings, invalidates the plan when edited.
export function splitDraft({ device_name, operator, ...program }: Config) {
  return { program, labels: { device_name, operator } };
}

export function editDraft(
  { program, labels }: ReturnType<typeof splitDraft>,
  {
    device_name = labels.device_name,
    operator = labels.operator,
    ...changes
  }: Partial<Config>,
) {
  return {
    program: Object.keys(changes).length ? { ...program, ...changes } : program,
    labels: { device_name, operator },
  };
}

export function labelError(labels: Pick<Config, "device_name" | "operator">) {
  // Match decode_config's text guard. The engine validates the complete
  // latest configuration again on Start, including both labels.
  for (const [name, text] of [
    ["Device", labels.device_name],
    ["Comment", labels.operator],
  ]) {
    if (
      text.includes("\0") ||
      (text.length > 100_000 && Array.from(text).length > 100_000)
    )
      return "Check " + name + " text.";
  }
  return "";
}
