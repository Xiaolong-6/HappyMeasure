// Time is measured between attempts, including failed attempts. A network
// failure on startup must not start a retry loop or hold up the instrument.
const day = 24 * 60 * 60 * 1000;

function validTimestamp(value: unknown, now: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= now
  );
}

export function nextUpdateCheck(last: unknown, now: number): number {
  return validTimestamp(last, now) ? Math.max(0, day - (now - last)) : 0;
}

export type UpdateResult =
  | { status: "unpublished"; installed: boolean }
  | { status: "current"; installed: boolean; version: string }
  | {
      status: "available";
      installed: boolean;
      installable?: boolean;
      version: string;
      notes?: string;
    };

// Keep the signed installer request in native SemVer. Use the same short
// label as the running engine and GitHub release tags for human comparison.
export function versionLabel(version: string): string {
  return version.replace(/^(\d+\.\d+)\.0(?=-|$)/, "$1").replace("-beta.", "b");
}

// Only a live native reply can advertise or install an update. History
// retains no installer details, release notes, error text or machine data.
export type UpdateHistory = {
  checkedAt: number;
  status?: UpdateResult["status"] | "failed";
  feed?: { version: string; seenAt: number };
};

export function readHistory(
  last: unknown,
  raw: unknown,
  now: number,
): UpdateHistory {
  const checkedAt = validTimestamp(last, now) ? last : 0;
  const history: UpdateHistory = { checkedAt };
  const cached = raw as Partial<UpdateHistory> | null;
  if (!checkedAt || !cached) return history;
  if (
    cached.checkedAt === checkedAt &&
    (cached.status === "failed" ||
      cached.status === "unpublished" ||
      cached.status === "available" ||
      cached.status === "current")
  )
    history.status = cached.status;
  const feed = cached.feed;
  if (
    feed &&
    typeof feed.version === "string" &&
    /^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(feed.version) &&
    validTimestamp(feed.seenAt, checkedAt)
  )
    history.feed = { version: feed.version, seenAt: feed.seenAt };
  return history;
}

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
