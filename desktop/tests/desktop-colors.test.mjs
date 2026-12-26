import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

// Named foreground/background pairs used by reports, hints and actions.
// This guard does not measure compositing, antialiasing or disabled controls.
const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const tokens = (selector) => {
  const body = css.split(selector + " {")[1].split("}")[0];
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[\da-f]{6}|white);/gi)].map(
      ([, name, color]) => [name, color],
    ),
  );
};
function luminance(color) {
  if (color === "white") return 1;
  assert.match(color, /^#[a-f0-9]{6}$/i);
  const [r, g, b] = color
    .slice(1)
    .match(/../g)
    .map((pair) => {
      const v = parseInt(pair, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
for (const theme of ["light", "dark"])
  test(
    theme +
      " theme keeps named status, reading and action text at 4.5:1 or above",
    () => {
      const colors = {
        white: "white",
        ...tokens(".app"),
        ...(theme === "dark" ? tokens(".dark") : {}),
      };
      for (const [text, background] of [
        ["ink", "paper"],
        ["mid", "base"],
        ["muted", "paper"],
        ["muted", "soft"],
        ["muted", "base"],
        ["green", "tint"],
        ["teal", "paper"],
        ["caution", "paper"],
        ["caution", "caution-bg"],
        ["error", "redbg"],
        ["error", "paper"],
        ["white", "action"],
        ["white", "stop"],
      ]) {
        const fg = luminance(colors[text]) + 0.05,
          bg = luminance(colors[background]) + 0.05;
        const ratio = Math.max(fg / bg, bg / fg);
        assert.ok(
          ratio >= 4.5,
          text + " on " + background + " has contrast " + ratio.toFixed(2),
        );
      }
    },
  );
