import { call } from "./bridge";

// A hung IPC promise must not keep an old output indication alive. Timing out
// abandons only the wait; it does not imply cancellation in the engine.
export class LinkTimeout extends Error {}

export function bounded<T>(
  operation: Promise<T>,
  ms: number,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
    function cancel() {
      cleanup();
      reject(new DOMException("Stop requested", "AbortError"));
    }
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new LinkTimeout("No engine acknowledgement. Check physical output."),
      );
    }, ms);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
    operation.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (reason) => {
        cleanup();
        reject(reason);
      },
    );
  });
}

export function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
    if (signal?.aborted) finish();
  });
}

export type Launch = { runId: string; total: number | null };

// The same intent can be delivered before Start, after it or repeatedly.
// Never retransmit Start to discover whether it succeeded.
export async function abortStart(launchId: string): Promise<Launch | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await bounded(
        call<Launch | { runId: null }>("abort_start", { launchId }),
        2300,
      );
      if (result.runId === null) return null;
      if (!result.runId) throw Error("Missing stop acknowledgement.");
      return result;
    } catch (reason) {
      if (attempt === 3) throw reason;
      await delay(150);
    }
  }
}

// The main WebView owns exactly one launch. Retain its cancellation token
// outside the React tree until terminal data has been accounted for.
export class LaunchGuard {
  private id = "";
  private stopping?: Promise<Launch | null>;

  begin(id: string) {
    this.id = id;
    this.stopping = undefined;
  }
  clear() {
    this.begin("");
  }
  stop(): Promise<Launch | null> {
    if (!this.id) return Promise.resolve(null);
    const id = this.id;
    return (this.stopping ??= abortStart(id).catch((error) => {
      if (this.id === id) this.stopping = undefined;
      throw error;
    }));
  }
}
export const launchGuard = new LaunchGuard();
