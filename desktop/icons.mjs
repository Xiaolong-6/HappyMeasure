// The same SVG feeds the React header, the Windows icon group and Tk.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const sizes = [256, 128, 96, 64, 56, 48, 40, 32, 28, 24, 20, 16];
const asset = (ext) =>
  new URL("../src/keith_ivt/assets/happymeasure." + ext, import.meta.url);
const svg = await readFile(
  new URL("./src/happymeasure.svg", import.meta.url),
  "base64",
);
const args = process.argv.slice(2);
const write = args.length === 1 && args[0] === "--write";

function pack(frames) {
  // ICONDIR followed by one 16-byte ICONDIRENTRY per RGBA PNG.
  const table = Buffer.alloc(6 + 16 * frames.length);
  table.writeUInt16LE(1, 2);
  table.writeUInt16LE(frames.length, 4);
  let offset = table.length;
  frames.forEach((frame, i) => {
    const pos = 6 + i * 16;
    table[pos] = table[pos + 1] = sizes[i] % 256;
    table.writeUInt16LE(1, pos + 4);
    table.writeUInt16LE(32, pos + 6);
    table.writeUInt32LE(frame.length, pos + 8);
    table.writeUInt32LE(offset, pos + 12);
    offset += frame.length;
  });
  return Buffer.concat([table, ...frames]);
}

const ico = write ? null : await readFile(asset("ico"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const frames = [];
try {
  const page = await browser.newPage();
  for (const [i, size] of sizes.entries()) {
    const pos = 6 + 16 * i;
    const start = ico?.readUInt32LE(pos + 12);
    const frame = ico?.subarray(start, start + ico.readUInt32LE(pos + 8));
    const rendered = await page.evaluate(
      async ({ svg, size, stored }) => {
        const image = new Image();
        image.src = "data:image/svg+xml;base64," + svg;
        await image.decode();
        const large = new OffscreenCanvas(1024, 1024);
        large.getContext("2d").drawImage(image, 0, 0, 1024, 1024);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(large, 0, 0, size, size);
        if (!stored) return canvas.toDataURL().split(",")[1];
        // Compare pixels, not platform-dependent PNG compression or antialiasing.
        const pixels = () => ctx.getImageData(0, 0, size, size).data;
        const expected = pixels();
        image.src = "data:image/png;base64," + stored;
        await image.decode();
        if (image.width !== size || image.height !== size)
          throw Error("Wrong icon size");
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(image, 0, 0);
        const actual = pixels();
        const difference = expected.reduce(
          (sum, v, j) => sum + Math.abs(v - actual[j]),
          0,
        );
        if (difference > expected.length * 2)
          throw Error(
            "Stale icon at " + size + " px. Run node icons.mjs --write",
          );
      },
      { svg, size, stored: frame?.toString("base64") },
    );
    frames.push(frame ?? Buffer.from(rendered, "base64"));
  }
} finally {
  await browser.close();
}
if (write) {
  await writeFile(asset("ico"), pack(frames));
  await writeFile(asset("png"), frames[0]);
} else {
  assert(ico.equals(pack(frames)), "Incorrect Windows icon directory");
  assert((await readFile(asset("png"))).equals(frames[0]), "Stale Tk icon");
  for (const path of args) {
    const exe = await readFile(path);
    frames.forEach((frame, i) =>
      assert(exe.includes(frame), path + " missing " + sizes[i] + " px icon"),
    );
  }
}
console.log(
  write ? "Wrote" : "Verified",
  sizes.length,
  "desktop icon sizes",
  write ? "" : args.join(", "),
);
