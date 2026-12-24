import test from "node:test";
import assert from "node:assert/strict";
import {
  axisDefaults,
  readBounds,
  intervalBounds,
  initialComparison,
  probeRows,
} from "../src/plotTools.ts";
import { project } from "../src/plotMath.ts";
import { parse } from "../src/model.ts";
const trace = (id, points) => ({
  id,
  name: "D" + id,
  no: id,
  mode: "VOLT",
  points,
  color: "#123",
});
const spec = {
  x: { name: "Voltage", unit: "mV", base: "V" },
  y: { name: "Current", unit: "µA", base: "A" },
  extent: {
    x: { lo: -0.2, hi: 0.65 },
    y: { lo: -1e-6, hi: 1.234567890123456e-5 },
  },
};
test("manual bounds use plotted units and keep untouched values at full precision", () => {
  const initial = axisDefaults(spec);
  assert.deepEqual(initial.slice(0, 3), ["-200", "650", "-1"]);
  assert.deepEqual(readBounds(spec, initial), spec.extent);
  assert.deepEqual(readBounds(spec, ["-0.1 V", "5e2", "-10nA", "300 uA"]), {
    x: { lo: -0.1, hi: 0.5 },
    y: { lo: -1e-8, hi: 3e-4 },
  });
  for (const bad of ["-1 A", "", "--0.1", "1.2 kΩ", "1e+30457", "700"])
    assert.equal(typeof readBounds(spec, [bad, ...initial.slice(1)]), "string");
  assert.equal(Number.isNaN(parse("1 kΩ", "A")), true);
  const rspec = { ...spec, y: { name: "Resistance", unit: "MΩ", base: "Ω" } };
  assert.deepEqual(readBounds(rspec, ["-200", "650", "5 kΩ", "1"]).y, {
    lo: 5000,
    hi: 1e6,
  });
});
test("Time uses seconds or unitless indices, log limits are magnitudes", () => {
  const log = {
    x: { name: "Elapsed time", base: "s", unit: "ms" },
    y: { name: "|Current|", unit: "A", base: "A", log: true },
    extent: { x: { lo: 0, hi: 1 }, y: { lo: -9, hi: -6 } },
  };
  assert.deepEqual(axisDefaults(log), ["0", "1000", "1e-9", "0.000001"]);
  assert.deepEqual(readBounds(log, ["12 ms", "5 s", "1nA", "100µA"]), {
    x: { lo: 0.012, hi: 5 },
    y: { lo: -9, hi: -4 },
  });
  for (const invalid of ["0", "-1", "1s", "Infinity", "1e-500"])
    assert.equal(typeof readBounds(log, ["0", "5", invalid, "1"]), "string");
  const index = { ...log, x: { name: "Point index", base: "", unit: "" } };
  assert.equal(typeof readBounds(index, ["0", "5s", "1e-9", "1e-6"]), "string");
  assert.deepEqual(readBounds(index, ["1", "100", "1e-9", "1e-6"]).x, {
    lo: 1,
    hi: 100,
  });
});
test("shared X matches original samples across directions without interpolation or choosing a branch", () => {
  const sweep = (id, x) =>
    project(
      trace(
        id,
        x.map((v, i) => [v, i * 1e-6, i]),
      ),
      "Linear",
      0,
    );
  const curves = [
    sweep("01", [0, 1, 2]),
    sweep("02", [1, 0.5, 0]),
    sweep("03", [0.8, 1.2]),
    sweep("04", [0, 1, 2, 1]),
    sweep("05", [1, 1]),
    sweep("06", [1.0000000000001, 2]),
  ];
  const result = probeRows(curves, { id: "01", index: 1, x: 1 }, "A");
  assert.deepEqual(
    result.map((r) => r.index),
    [1, 0, undefined, undefined, undefined, undefined],
  );
  assert.deepEqual(
    result.map((r) => r.text),
    ["1 µA", "0 A", "No sample", "Repeated X", "Repeated X", "No sample"],
  );
  const reverse = probeRows(curves, { id: "04", index: 3, x: 1 }, "A");
  assert.equal(reverse[3].index, 3);
  assert.equal(reverse[3].text, "3 µA");
});
test("the first comparison looks for a measured X on both grids, while a deliberate unmatched pick stays unmatched", () => {
  const series = [10, 25].map((step) =>
    project(
      trace(
        String(step),
        Array.from({ length: 500 / step + 1 }, (_, i) => [
          (i * step) / 1000,
          i * 1e-6,
          i,
        ]),
      ),
      "Linear",
      0,
    ),
  );
  const { s, i } = initialComparison(series, 0.225, () => true);
  assert.ok([0.2, 0.25].includes(s.x[i]));
  assert.equal(
    probeRows(series, { id: "25", index: 9, x: 0.225 }, "A")[0].text,
    "No sample",
  );
});
test("probe reports undefined log values and uses magnitudes at nonzero readings", () => {
  const log = [-1e-12, 0].map((v, n) =>
    project(trace(String(n), [[0.2, v, 0]]), "Log", 0),
  );
  const rows = probeRows(log, { id: "0", index: 0, x: 0.2 }, "A");
  assert.deepEqual(
    rows.map((r) => r.text),
    ["1 pA", "Undefined"],
  );
});
test("interval focus holds both original samples outside Last N by time or by index", () => {
  const data = trace(
    "01",
    Array.from({ length: 200 }, (_, i) => [1, i * 1e-6, i + (i > 10 ? 10 : 0)]),
  );
  const jump = { id: data.id, a: 10, b: 11 };
  for (const indexed of [true, false]) {
    const limits = intervalBounds(data, jump, indexed);
    const s = project(data, "Time", 5, indexed, limits.x);
    assert.ok(s.start <= 10 && s.x.length + s.start >= 12);
    const x = indexed ? 11 : 10;
    assert.ok(limits.x.lo < x);
    assert.ok(limits.x.hi > (indexed ? 12 : 21));
    const rows = probeRows([s], { id: data.id, index: 10, x }, "A");
    assert.equal(rows[0].index, 10);
    assert.equal(rows[0].text, "10 µA");
  }
  assert.equal(intervalBounds(data, { ...jump, b: 15 }, false), null);
  assert.equal(intervalBounds(data, { ...jump, id: "02" }, true), null);
});
