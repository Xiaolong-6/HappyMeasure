import { invoke } from "@tauri-apps/api/core";
import type {
  Config,
  Status,
  RangeInfo,
  RangeEvent,
  PauseEvent,
} from "./model";
import type { XYPoint } from "./TracePlot";
export type Chunk = {
  runId: string;
  points: XYPoint[];
  offset: number;
  count: number;
  total: number | null;
  state: Status;
  output?: boolean | null;
  outputVerified?: boolean;
  pausePending?: boolean;
  activeElapsedS?: number;
  backupSaved?: boolean;
  backupError?: string;
  rangeEvents?: RangeEvent[];
  pauseEvents?: PauseEvent[];
  started?: string;
  warning?: string;
  error?: string;
  range?: RangeInfo;
};
export type Imported = {
  duplicates?: number;
  runs: {
    runId: string;
    name: string;
    config: Config;
    knownSettings?: string[];
    configIssue?: string;
    count: number;
    total: number | null;
    state: Status;
    warning: string;
    error: string;
    started: string;
    rangeEvents: RangeEvent[];
    pauseEvents: PauseEvent[];
    elapsedBasis: string;
  }[];
};
type Request = { op: string; id: string };
type Reply<T> = { id: string; ok: boolean; data: T; error?: string };
declare global {
  interface Window {
    __hmTestExchange?: (r: Request) => Promise<Reply<unknown>>;
    __hmTestSave?: (name: string, bytes: number[]) => Promise<string>;
  }
}
let seq = 0;
export async function call<T = void>(
  op: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const request = { ...args, op, id: String(++seq) };
  const reply =
    import.meta.env.DEV && window.__hmTestExchange
      ? ((await window.__hmTestExchange(request)) as Reply<T>)
      : await invoke<Reply<T>>("engine", { request });
  if (reply.id !== request.id) throw Error("Unexpected engine reply.");
  if (!reply.ok) throw Error(reply.error || "Command failed.");
  return reply.data;
}
export function append(points: XYPoint[], runId: string, batch: Chunk) {
  if (
    batch.runId !== runId ||
    batch.offset !== points.length ||
    batch.count < batch.offset + batch.points.length ||
    (!batch.points.length && batch.count > batch.offset)
  )
    throw Error("Trace sequence mismatch. Check the recovery file.");
  for (const point of batch.points) points.push(point);
}
export async function saveFile(name: string, data: string | Blob) {
  const bytes = Array.from(
    typeof data === "string"
      ? new TextEncoder().encode(data)
      : new Uint8Array(await data.arrayBuffer()),
  );
  return import.meta.env.DEV && window.__hmTestSave
    ? window.__hmTestSave(name, bytes)
    : invoke<string | null>("save_file", { name, bytes, runIds: null });
}

// In the packaged app the native dialog opens first. CSV bytes never have
// to cross the WebView boundary or use the system temporary directory.
export async function saveCsv(name: string, runIds: string[]) {
  if (import.meta.env.DEV && window.__hmTestSave) {
    const { csv } = await call<{ csv: string }>("export", { runIds });
    return saveFile(name, csv);
  }
  return invoke<string | null>("save_file", { name, bytes: [], runIds });
}
