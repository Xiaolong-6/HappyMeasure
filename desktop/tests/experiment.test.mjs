import assert from "node:assert/strict";
import test from "node:test";
import {
  checkedLayout,
  experimentProgram,
  inspectExperiment,
} from "../src/experimentFile.ts";
import { defaults } from "../src/model.ts";

const draft = experimentProgram({
  ...defaults,
  port: "private",
  operator: "A, Ω",
  autoVerify: true,
  identityKey: "sensitive",
});
const layout = {
  draft,
  selected: 0,
  reference: -1,
  traces: [{ name: "Study", visible: false, color: "#abcd12", count: 10 }],
  views: ["Linear", "Log"],
  markers: true,
  lastN: 0,
  plot: true,
  setup: false,
};

test("A workspace can save a draft without carrying connection authority", () => {
  for (const key of [
    "port",
    "debug",
    "terminal",
    "baud_rate",
    "sense_mode",
    "autoVerify",
    "identityKey",
  ])
    assert.ok(!(key in draft));
  assert.equal(draft.operator, "A, Ω");
  assert.equal(experimentProgram({ ...defaults, step: NaN }), null);
  assert.equal(checkedLayout(layout), layout);
  checkedLayout({ ...layout, draft: null });
});

test("Reject untrusted display or draft values before import", () => {
  const item = layout.traces[0];
  for (const update of [
    { draft: { ...draft, port: "injected" } },
    { draft: { ...draft, output_off_after_run: false } },
    { draft: { ...draft, sweep_kind: "MANUAL_OUTPUT" } },
    { selected: -1 },
    { reference: 1 },
    { markers: null },
    { lastN: -1 },
    { views: ["Log", "Log"] },
    { views: ["other"] },
    { traces: [{ ...item, color: "red" }] },
    { traces: [{ ...item, count: 5_000_001 }] },
    { traces: [] },
  ])
    assert.throws(() => checkedLayout({ ...layout, ...update }));
});

test("Preview only the bounded initial record before asking to open", async () => {
  const line =
    JSON.stringify({ format: "HappyMeasure workspace 1", layout }) + "\n";
  const file = new File([line, "more data"], "session.hmwork");
  assert.deepEqual((await inspectExperiment(file)).layout, layout);
  for (const text of [
    "{\n",
    "{}",
    "{}\n",
    line.replace("workspace 1", "workspace 2"),
  ])
    await assert.rejects(inspectExperiment(new File([text], "bad.hmwork")));
  await assert.rejects(inspectExperiment({ size: 512 * 1024 ** 2 + 1 }), /512/);
});
