import { call, type Imported } from "./bridge";
import { num } from "./model";
import type { Samples } from "./samples";

const blockBytes = 768 * 1024;
const pageRows = 32768;

function encode(bytes: Uint8Array) {
  // Keep the fallback small enough for WebViews with a low argument limit.
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (native.toBase64) return native.toBase64();
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
function decode(data: string) {
  const native = Uint8Array as typeof Uint8Array & {
    fromBase64?: (s: string) => Uint8Array;
  };
  if (native.fromBase64) return native.fromBase64(data);
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let n = 0; n < raw.length; n++) bytes[n] = raw.charCodeAt(n);
  return bytes;
}

// Do not materialize a multi-million row CSV in the WebView, Tauri and
// Python at once. Byte slices also preserve BOM and UTF-8 across boundaries.
export async function upload(
  file: File,
  show: (msg: string) => void,
  workspace?: object,
  mapping?: object,
) {
  const label = workspace ? "workspace" : "CSV";
  if (!workspace && !mapping && file.size <= blockBytes)
    return call<Imported>("import", { csv: await file.text(), review: true });
  const { token } = await call<{ token: string }>("import_begin", {
    size: file.size,
  });
  try {
    for (let offset = 0; offset < file.size; offset += blockBytes) {
      const block = file.slice(offset, offset + blockBytes);
      const data = encode(new Uint8Array(await block.arrayBuffer()));
      const { received } = await call<{ received: number }>("import_block", {
        token,
        offset,
        data,
      });
      if (received !== offset + block.size)
        throw Error("File upload interrupted.");
      show(
        "Reading " +
          label +
          " · " +
          Math.floor((100 * received) / file.size) +
          "%",
      );
    }
    show("Checking " + label + "…");
    return await call<Imported>(
      "import_finish",
      workspace ? { token, workspace } : { token, mapping, review: true },
    );
  } catch (e) {
    await call("import_abort", { token }).catch(() => {});
    throw e;
  }
}

type Page = {
  runId: string;
  count: number;
  offset: number;
  rows: number;
  packed: string;
};

export async function loadTraces(
  list: Imported["runs"],
  create: (item: Imported["runs"][number]) => Samples,
  show: (msg: string) => void,
) {
  const total = list.reduce((n, item) => n + item.count, 0);
  let loaded = 0,
    progress = -1;
  try {
    for (const item of list) {
      const points = create(item);
      points.reserve(item.count);
      while (points.length < item.count) {
        const offset = points.length;
        const batch = await call<Page>("sample_page", {
          runId: item.runId,
          offset,
        });
        if (
          batch.runId !== item.runId ||
          batch.offset !== offset ||
          batch.count !== item.count ||
          batch.rows !== Math.min(pageRows, item.count - offset)
        )
          throw Error("Imported trace sequence mismatch.");
        const bytes = decode(batch.packed);
        if (bytes.length !== 24 * batch.rows)
          throw Error("Incomplete sample page.");
        points.appendPacked(bytes);
        loaded += batch.rows;
        const step = Math.floor((loaded * 50) / total);
        if (step !== progress && total > 8192) {
          progress = step;
          show("Loading " + num(loaded) + " / " + num(total) + " points");
        }
      }
    }
  } catch (e) {
    // Drop only the newly registered copies. The original CSV or backup
    // remains intact and can be reopened without phantom duplicate records.
    for (const { runId } of list)
      await call("remove", { runId }).catch(() => {});
    throw e;
  }
}
