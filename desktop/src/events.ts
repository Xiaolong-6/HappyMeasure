export const severity = ["Info", "Warning", "Error"] as const;
export type Severity = (typeof severity)[number];
export const categories = [
  "Connection",
  "Measurement",
  "Output",
  "Backup",
  "Files",
  "App",
  "Legacy",
] as const;
export type Category = (typeof categories)[number];

export type LogEvent = {
  at: string;
  level: Severity;
  category: Category;
  message: string;
  trace?: { key: string; no: string; name: string };
};
export const eventLimit = 200;

// Old entries contain only a local clock and free text. Preserve them verbatim,
// without inferring the date, severity, device, or outcome from their wording.
export function readEvents(raw: unknown): LogEvent[] {
  if (!Array.isArray(raw)) return [];
  const result: LogEvent[] = [];
  for (const value of raw) {
    if (typeof value === "string")
      result.push({
        at: "",
        level: "Info",
        category: "Legacy",
        message: value,
      });
    else if (
      value &&
      typeof value === "object" &&
      typeof value.message === "string" &&
      severity.includes(value.level) &&
      categories.includes(value.category) &&
      typeof value.at === "string" &&
      ((value.category === "Legacy" && !value.at) ||
        Number.isFinite(Date.parse(value.at)))
    ) {
      const { at, level, category, message, trace } = value;
      const item: LogEvent = { at, level, category, message };
      if (
        category !== "Legacy" &&
        trace &&
        typeof trace.key === "string" &&
        trace.key &&
        typeof trace.no === "string" &&
        trace.no &&
        typeof trace.name === "string"
      )
        item.trace = { key: trace.key, no: trace.no, name: trace.name };
      result.push(item);
    }
    if (result.length === eventLimit) break;
  }
  return result;
}

export function formatEvent(e: LogEvent): string {
  if (e.category === "Legacy") return e.message;
  return [
    e.at,
    e.level,
    e.category,
    e.trace && "#" + e.trace.no + " " + e.trace.name,
    e.message,
  ]
    .filter(Boolean)
    .join("   ");
}

export function filterEvents(
  events: LogEvent[],
  query: string,
  level: string,
  category: string,
  trace: string,
) {
  const match = query.trim().toLowerCase();
  return events.filter(
    (e) =>
      (!level || (e.category !== "Legacy" && e.level === level)) &&
      (!category || e.category === category) &&
      (!trace || e.trace?.key === trace) &&
      (!match || formatEvent(e).toLowerCase().includes(match)),
  );
}

export function eventGuidance(event: LogEvent) {
  if (event.level === "Info" || event.category === "Legacy") return "";
  switch (event.category) {
    case "Output":
    case "Measurement":
    case "Connection":
      return "Check output on the instrument. Resolve any shutdown warning before reconnecting. Preserve partial readings before retrying.";
    case "Backup":
      return "Review unsaved measurements. Retry the backup or save the CSV to a writable folder before closing.";
    case "Files":
      return "Check the file, available space and folder permissions. Keep the original file while retrying.";
    default:
      return "Save the log and note which action triggered this message.";
  }
}
