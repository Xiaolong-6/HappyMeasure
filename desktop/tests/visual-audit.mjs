import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Use the same placement code as the running Vite app and measure help text
// in the actual portal with the current font, theme and available space.
// These are layout probes, separate from the real mouse/keyboard workflows.
async function measureSurface() {
  const { placement } = await import("/src/help/placement.ts");
  const dialog = document.querySelector("dialog[open]");
  const host = dialog ?? document.querySelector(".app");
  const viewport = { width: innerWidth, height: innerHeight };
  const rect = (el) => el?.getBoundingClientRect();
  const inside = (r) =>
    r &&
    r.width > 0 &&
    r.height > 0 &&
    r.left >= -1 &&
    r.top >= -1 &&
    r.right <= innerWidth + 1 &&
    r.bottom <= innerHeight + 1;
  const hit = (el) => {
    const r = rect(el);
    return el.contains(
      document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
    );
  };
  const issues = [];
  if (dialog) {
    for (const selector of [
      ".dialogHead h2",
      ".dialogHead button",
      ".dialogStop button",
    ]) {
      const control = dialog.querySelector(selector);
      if (!control && selector === ".dialogStop button") continue;
      if (!inside(rect(control)) || !hit(control))
        issues.push("Inaccessible " + selector);
    }
    const content = dialog.querySelector(".content");
    if (content.scrollWidth > content.clientWidth + 1)
      issues.push("Uncontained horizontal overflow");
  }
  const stop = rect(
    host.querySelector(".dialogStop, .runActions, .remotePanel .danger"),
  );
  const hints = [];
  const probes = [];
  for (const anchor of host.querySelectorAll("[data-tip]")) {
    const { tip, help, detail, shortcut } = anchor.dataset;
    const entry = { title: tip };
    hints.push(entry);
    if (!tip?.trim() || !help?.trim()) issues.push("Missing help for " + tip);
    if (!anchor.getClientRects().length || !hit(anchor)) {
      entry.status = "outside or covered";
      continue;
    }
    // Never dispatch input events, move focus or scroll into another state.
    const box = document.createElement("div");
    box.className = "hmTooltip";
    box.style.visibility = "hidden";
    box.setAttribute("aria-hidden", "true");
    const line = (kind, text) => {
      const el = document.createElement("div");
      el.className = "hmTip" + kind;
      el.textContent = text;
      box.append(el);
      return el;
    };
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("width", "15");
    icon.setAttribute("height", "15");
    line("Title", tip).prepend(icon);
    line("Body", help);
    if (detail) line("Detail", detail);
    if (shortcut) line("Keys", shortcut);
    probes.push({ box, anchor, entry });
  }
  try {
    for (const { box, anchor } of probes)
      (anchor.closest("[popover]") ?? host).append(box);
    for (const { box, anchor, entry } of probes) {
      const size = rect(box);
      const sidebar = rect(anchor.closest(".editor, .monitor, [popover]"));
      const pos = placement(rect(anchor), size, viewport, stop, sidebar);
      if (!pos) {
        // At extreme density the product deliberately suppresses a hint
        // rather than obstructing Stop. Keep those cases in the inventory.
        entry.status = "no safe space";
        continue;
      }
      entry.side = pos.side;
      const r = new DOMRect(pos.left, pos.top, size.width, size.height);
      if (!inside(r) || box.scrollWidth > box.clientWidth + 1)
        issues.push("Clipped help for " + entry.title);
      if (
        stop &&
        r.left < stop.right &&
        r.right > stop.left &&
        r.top < stop.bottom &&
        r.bottom > stop.top
      )
        issues.push("Help covers run controls for " + entry.title);
    }
  } finally {
    for (const { box } of probes) box.remove();
  }
  // Exclude the help bodies, field values, DOM contents and screenshots.
  return { theme: host.closest(".dark") ? "Dark" : "Light", hints, issues };
}

export function visualAudit(dir) {
  const states = [];
  return {
    async record(page, name) {
      const state = await page.evaluate(measureSurface);
      states.push({ name, ...state });
      if (state.issues.length) {
        await this.save();
        assert.fail(name + " · " + state.issues.join(", "));
      }
      assert.ok(name.startsWith(state.theme + "-"), name + " theme");
    },
    async save() {
      const hints = states.flatMap((s) => s.hints);
      const placed = hints.filter((h) => h.side);
      const report = {
        method:
          "DOM anchor centers, CSS measurement and placement. No synthetic hover.",
        captures: states.length,
        anchors: hints.length,
        placements: placed.length,
        titlesPlaced: new Set(placed.map((h) => h.title)).size,
        noSpace: hints.filter((h) => h.status === "no safe space").length,
        issues: states.flatMap((s) => s.issues).length,
        states,
      };
      await writeFile(join(dir, "visual-audit.json"), JSON.stringify(report));
    },
  };
}
