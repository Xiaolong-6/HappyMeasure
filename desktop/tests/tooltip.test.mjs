import test from "node:test";
import assert from "node:assert/strict";
import { placement } from "../src/help/placement.ts";
import { readTip, tip } from "../src/help/tip.ts";
import { tooltipCases } from "./tooltip-cases.mjs";
import {
  headerHelp,
  pauseHelp,
  startHelp,
  stopHelp,
} from "../src/help/actions.ts";

test("shared hints have complete text and retain details through the trigger", () => {
  for (const value of tooltipCases()) {
    assert.ok(value.title.trim() && value.body.trim());
    for (const text of Object.values(value)) {
      if (text === undefined) continue;
      assert.equal(text.trim(), text, value.title);
      assert.doesNotMatch(text, /\b(?:NaN|Infinity|null)\b/, value.title);
    }
    const data = tip(value);
    const dataset = Object.fromEntries(
      Object.entries(data).map(([key, text]) => [
        key.slice("data-".length),
        text,
      ]),
    );
    assert.deepEqual(tip(readTip({ dataset })), data);
  }
});

test("tips at each window corner keep their arrow and body inside the viewport", () => {
  for (const viewport of [
    { width: 420, height: 336 },
    { width: 800, height: 600 },
  ]) {
    const size = { width: 300, height: 118 };
    for (const left of [0, viewport.width - 34]) {
      for (const top of [0, viewport.height - 32]) {
        const pos = placement(
          { left, top, width: 34, height: 32 },
          size,
          viewport,
        );
        assert.equal(pos.side, top === 0 ? "bottom" : "top");
        assert.ok(
          pos.left >= 10 && pos.left + size.width <= viewport.width - 10,
        );
        assert.ok(
          pos.top >= 10 && pos.top + size.height <= viewport.height - 10,
        );
        assert.ok(pos.arrow >= 16 && pos.arrow <= size.width - 16);
      }
    }
  }
});

test("the run controls take precedence over a hint, including at extreme zoom", () => {
  const panel = { width: 420, height: 336 };
  const button = { left: 20, top: 114, width: 50, height: 28 };
  const size = { width: 295, height: 122 };
  const run = { left: 0, top: 263, width: 420, height: 70 };
  assert.equal(placement(button, size, panel).side, "bottom");
  const pos = placement(button, size, panel, run);
  assert.equal(pos.side, "right");
  assert.ok(pos.top + size.height <= run.top);
  assert.equal(
    placement({ ...button, left: 186 }, size, panel, run),
    undefined,
  );
  assert.equal(placement(button, { ...size, width: 412 }, panel), undefined);
});

test("a Stop hint clears the padded dialog action row", () => {
  const dialog = { width: 800, height: 600 };
  const stop = { left: 650, top: 486, width: 72, height: 32 };
  const row = { left: 60, top: 470, width: 680, height: 64 };
  const size = { width: 320, height: 164 };
  const pos = placement(stop, size, dialog, row);
  assert.equal(pos.side, "top");
  assert.ok(pos.top + size.height + 10 <= row.top);
});

test("Start distinguishes unavailable, invalid, simulation and physical confirmation", () => {
  const ready = { live: false, busy: false, configured: true, invalid: "" };
  assert.match(startHelp(ready).body, /verify/);
  assert.equal(
    startHelp({ ...ready, simulation: true, invalid: "Invalid step" }).detail,
    "Invalid step",
  );
  assert.match(startHelp({ ...ready, simulation: true }).body, /simulator/);
  assert.match(
    startHelp({ ...ready, simulation: false }).body,
    /separate confirmation/,
  );
});

test("output state, pause and Stop describe uncertainty and scope the Esc shortcut", () => {
  assert.match(headerHelp.output(false, null, false, false).title, /unknown/);
  assert.match(
    headerHelp.output(false, false, true, true).title,
    /unconfirmed/,
  );
  assert.match(pauseHelp(false).body, /remain on/);
  assert.equal(stopHelp({ active: true }).shortcut, undefined);
  assert.equal(stopHelp({ active: false, mainView: true }).shortcut, undefined);
  assert.match(stopHelp({ active: true, mainView: true }).shortcut, /Esc/);
  assert.match(stopHelp({ active: true, pending: true }).body, /pending start/);
});
