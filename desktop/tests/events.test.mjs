import test from "node:test";
import assert from "node:assert/strict";
import {
  readEvents,
  formatEvent,
  filterEvents,
  eventGuidance,
} from "../src/events.ts";

const item = {
  at: "2026-07-26T14:34:11.076Z",
  level: "Error",
  category: "Backup",
  message: "disk full",
  trace: { key: "A-1", no: "01", name: "LED" },
};

test("log keeps original text and handles bad preferences defensively", () => {
  const old = "12:30:45   Some earlier event";
  const events = readEvents([
    old,
    null,
    42,
    { ...item, at: "bad" },
    { ...item, level: "red" },
    { ...item, trace: { name: 42 } },
  ]);
  assert.equal(events.length, 2);
  assert.equal(formatEvent(events[0]), old);
  assert.equal(events[1].trace, undefined);
  const legacy = readEvents([{ ...item, at: "", category: "Legacy" }]);
  assert.equal(legacy[0].trace, undefined);
  assert.deepEqual(readEvents(JSON.parse(JSON.stringify(events))), events);
  assert.equal(readEvents(Array(250).fill(item)).length, 200);
  assert.deepEqual(readEvents({}), []);
});
test("log filtering preserves full exports, separates repeated trace numbers and does not infer levels", () => {
  const items = readEvents([
    item,
    { ...item, trace: { ...item.trace, key: "B-1" } },
    "Old error",
  ]);
  const all = items.map(formatEvent);
  assert.equal(filterEvents(items, "led", "Error", "Backup", "B-1").length, 1);
  assert.equal(filterEvents(items, "", "Info", "", "").length, 0);
  assert.equal(filterEvents(items, "disk", "", "Files", "").length, 0);
  assert.equal(filterEvents(items, "error", "", "", "").length, 3);
  assert.deepEqual(items.map(formatEvent), all);
  assert.match(all[0], /#01 LED.*disk full/);
  assert.match(eventGuidance(item), /CSV/);
  assert.match(eventGuidance({ ...item, category: "Output" }), /instrument/);
  assert.equal(eventGuidance({ ...item, level: "Info" }), "");
});
