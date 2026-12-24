// Time is measured between attempts, including failed attempts. A network
// failure on startup must not start a retry loop or hold up the instrument.
const day = 24 * 60 * 60 * 1000;

export function nextUpdateCheck(last: unknown, now: number): number {
  if (
    typeof last !== "number" ||
    !Number.isSafeInteger(last) ||
    last <= 0 ||
    last > now
  )
    return 0;
  return Math.max(0, day - (now - last));
}

export type UpdateResult =
  | { status: "current" | "unpublished"; installed: boolean }
  | {
      status: "available";
      installed: boolean;
      installable?: boolean;
      version: string;
      notes?: string;
    };

// This controls the UI only. The native host checks engine state again
// immediately before shutdown. A simulated reading can also be unsaved.
export function updateBlocker(b: {
  active: string;
  busy: boolean;
  starting: string;
  incomplete?: unknown;
  outputFault: boolean;
  output: boolean | null;
  device?: unknown;
  recovery: { pending: unknown[] };
}): string {
  if (b.active || b.starting) return "Wait for the measurement to finish.";
  if (b.busy) return "Wait for the current operation to finish.";
  if (b.incomplete) return "Recover the interrupted trace first.";
  if (b.outputFault || b.output === true || (b.device && b.output !== false))
    return "Resolve the output warning or verify output off before installing.";
  if (b.recovery.pending.length)
    return "Review unsaved measurements before installing.";
  return "";
}
