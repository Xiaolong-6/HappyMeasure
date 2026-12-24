import test from "node:test";
import assert from "node:assert/strict";
import { svgFigure } from "../src/plotVector.ts";
import { pdfFigure } from "../src/plotPdf.ts";

function figure(text) {
  const mark = { color: "#007871", opacity: 1 };
  return {
    width: 320,
    height: 180,
    shapes: [
      {
        kind: "path",
        ...mark,
        clip: [10, 20, 280, 130],
        stroke: 1.7,
        segments: [
          ["M", 0, 15],
          ["L", 300, 140],
          ["M", 308, 100],
          ["L", 310, 90],
        ],
        dash: [8, 12],
        offset: 0,
      },
      {
        kind: "label",
        ...mark,
        x: 8,
        baseline: 170,
        size: 12,
        width: 110,
        text,
      },
    ],
  };
}

test("SVG preserves clip, discontinuities and editable escaped Unicode labels", () => {
  const text = svgFigure(figure("电流 2 µA\u0000</text><script>&"));
  assert.match(text, /clip-path="url\(#plot0\)"/);
  assert.match(text, /d="M0 15L300 140M308 100L310 90"/);
  assert.match(text, /电流 2 µA�&lt;\/text&gt;&lt;script&gt;&amp;/);
  assert.doesNotMatch(text, /<(script|image)|\u0000/);
  const invalid = figure("Sample");
  invalid.shapes[0].segments[0][1] = Infinity;
  assert.throws(() => svgFigure(invalid), /Fit the axes/);
});

test("PDF stores vector paths with stable byte offsets, literal units and no executable labels", () => {
  const label = "µA 10⁻⁶ · Ω ) /JavaScript";
  const pdf = pdfFigure(figure(label), { measureText: () => ({ width: 6 }) });
  assert.match(pdf, /10 20 280 130 re W n/);
  assert.match(pdf, /0 15 m\n300 140 l\n308 100 m\n310 90 l/);
  assert.ok(
    pdf.includes(Buffer.from(label, "utf16le").swap16().toString("hex")),
  );
  assert.doesNotMatch(pdf, /\/JavaScript|\/Image/);
  const offset = Number(pdf.match(/startxref\s+(\d+)/)[1]);
  const xref = pdf.slice(offset).split("\n");
  assert.equal(xref[0], "xref");
  for (let id = 1; id <= 4; id++) {
    const pos = Number(xref[id + 2].slice(0, 10));
    assert.ok(pdf.startsWith(id + " 0 obj", pos));
  }
  const bytes = Number(pdf.match(/\/Length (\d+)/)[1]);
  assert.equal(
    Buffer.byteLength(pdf.split("\nstream\n")[1].split("\nendstream")[0]),
    bytes,
  );
});
