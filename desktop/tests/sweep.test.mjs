import test from "node:test";
import assert from "node:assert/strict";
import { project } from "../src/plotMath.ts";
import { Samples } from "../src/samples.ts";
import {
  initialComparison,
  probeRows,
  sweepTable,
  sweepTurn,
} from "../src/plotTools.ts";
function sweep(id, x, mode = "VOLT") {
  return project(
    {
      id,
      no: id,
      name: "Test",
      mode,
      color: "#123",
      points: x.map((v, i) => [v, 1 - i, i]),
    },
    "Linear",
    0,
  );
}

test("single-turn sweeps use original samples in either source direction and count the turn once", () => {
  for (const sign of [-1, 1]) {
    const s = sweep("01", [0, sign, 2 * sign, sign, 0]);
    const pick = (index, filter = "Both") =>
      probeRows([s], { id: "01", index, x: s.x[index] }, "A", filter);
    assert.deepEqual(
      pick(3).map((r) => [r.leg, r.index, r.value, r.change]),
      [
        ["Forward", 1, 0, null],
        ["Reverse", 3, -2, -2],
      ],
    );
    assert.deepEqual(pick(1), pick(3));
    assert.deepEqual(
      pick(2).map((r) => r.index),
      [2, undefined],
    );
    assert.equal(pick(2)[1].change, null);
    assert.equal(pick(3, "Forward")[0].index, 1);
    assert.equal(pick(1, "Reverse")[0].index, 3);
    const x = sign;
    const table = sweepTable(pick(3), x, "A");
    assert.ok(table.includes("Selected (V)\tRecorded (V)\tReading (A)"));
    assert.ok(table.endsWith("01\tReverse\t4\t" + x + "\t" + x + "\t-2\t-2\t"));
  }
});

test("unequal grids, partial returns and missing samples keep their own indices", () => {
  const series = [
    sweep("01", [0, 1, 2, 1.2, 0]),
    sweep("02", [2, 1, 0, 1]),
    sweep("03", [2, 1, 0]),
  ];
  const anchor = { id: "01", index: 1, x: 1 };
  const rows = probeRows(series, anchor, "A", "Both");
  assert.deepEqual(
    rows.map((r) => r.index),
    [1, undefined, 1, 3, 1],
  );
  assert.equal(rows[1].text, "No sample");
  assert.deepEqual(
    rows.map((r) => r.change),
    [null, null, null, -2, null],
  );
  assert.equal(probeRows(series, anchor, "A", "Reverse")[2].text, "No return");
  const { s, i } = initialComparison([series[1]], 1, () => true, true);
  assert.equal(s.x[i], 1);
  assert.equal(s.start + i, 3);
  assert.deepEqual(
    probeRows([series[1]], { id: "02", index: 0, x: 2 }, "A", "Both").map(
      (r) => r.index,
    ),
    [0, undefined],
  );
});

test("no legs for holds, plateaus, unresolved neighbouring commands, multi-cycle or Time", () => {
  for (const x of [
    [0, 0],
    [0, 1, 1, 0],
    [1, 1 + Number.EPSILON, 2, 1],
    [0, 1, 0, 1, 0],
    [0, NaN, 2],
  ]) {
    const s = sweep("01", x);
    assert.equal(sweepTurn(s.trace), -1);
    const anchor = { id: "01", index: 0, x: x[0] };
    assert.equal(probeRows([s], anchor, "A", "Both")[0].index, 0);
    for (const direction of ["Forward", "Reverse"])
      assert.equal(
        probeRows([s], anchor, "A", direction)[0].text,
        "Unclear leg",
      );
  }
  assert.equal(
    sweepTurn({
      ...sweep("01", [0, 1, 0]).trace,
      config: { sweep_kind: "TIME" },
    }),
    -1,
  );
  const x = [1 - 4 * Number.EPSILON, 2, 1 + 4 * Number.EPSILON];
  assert.equal(
    probeRows([sweep("02", x)], { id: "01", index: 0, x: 1 }, "A", "Both")[1]
      .change,
    null,
  );
});

test("live sweeps gain and lose a unique reversal as samples arrive", () => {
  const points = new Samples();
  const t = { ...sweep("01", [], "CURR").trace, points };
  points.append([
    [0, -1, 0],
    [1, -2, 1],
    [2, 3, 2],
  ]);
  assert.equal(sweepTurn(t), 0);
  points.append([[1, -4, 3]]);
  assert.equal(sweepTurn(t), 2);
  const rows = probeRows(
    [project(t, "Linear", 0)],
    { id: "01", index: 1, x: 1 },
    "V",
    "Both",
  );
  assert.equal(rows[1].change, -2);
  assert.match(sweepTable(rows, 1, "V"), /Recorded \(A\)\tReading \(V\)/);
  points.append([
    [0, 1, 4],
    [1, 2, 5],
  ]);
  assert.equal(sweepTurn(t), -1);
});
