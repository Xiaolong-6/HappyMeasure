import { analyze, type Snapshot } from "./sampling";

self.onmessage = ({ data }: MessageEvent<Snapshot>) => {
  try {
    const result = analyze(data);
    const transfer = result.timing?.rights.buffer;
    self.postMessage(result, { transfer: transfer ? [transfer] : [] });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "Analysis failed.",
    });
  }
};
