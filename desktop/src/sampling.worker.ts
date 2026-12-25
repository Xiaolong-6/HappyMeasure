import { analyze, type Snapshot } from "./sampling";

self.onmessage = ({ data }: MessageEvent<Snapshot>) => {
  try {
    const result = analyze(data);
    const transfer = [];
    if (result.timing) transfer.push(result.timing.rights.buffer);
    if (result.unpaused) transfer.push(result.unpaused.rights.buffer);
    self.postMessage(result, { transfer });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "Analysis failed.",
    });
  }
};
