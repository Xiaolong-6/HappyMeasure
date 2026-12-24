import { paint, plotSnapshots } from "./plotCanvas.ts";
import { night, light } from "./canvas.ts";

export type Box = [number, number, number, number];
export type Segment = ["M" | "L" | "C", ...number[]];
type Mark = {
  color: string;
  opacity: number;
  clip?: Box;
};
export type Lettering = Mark & {
  kind: "label";
  text: string;
  x: number;
  baseline: number;
  width: number;
  size: number;
  bold: boolean;
  mono: boolean;
};
export type Shape =
  | Lettering
  | (Mark & { kind: "box"; box: Box })
  | (Mark & {
      kind: "path";
      segments: Segment[];
      stroke: number;
      dash: number[];
      offset: number;
    });

export interface Figure {
  width: number;
  height: number;
  shapes: Shape[];
}

export function decimal(n: number) {
  // PDF does not support exponential notation. Never publish invalid geometry.
  if (!Number.isFinite(n) || Math.abs(n) > 1e12)
    throw Error("Fit the axes before exporting this magnification.");
  return String(Math.round(n * 1000) / 1000);
}
export const numbers = (list: number[]) => list.map(decimal).join(" ");

// Reuse the live renderer and its projection cache. Only measurement and
// style state use a browser context. Geometry remains in logical pixels.
export function vectorFigure(
  width: number,
  height: number,
  dark: boolean,
  charts: { canvas: HTMLCanvasElement; x: number; y: number }[],
  drawLabels: (ctx: CanvasRenderingContext2D) => void,
): Figure {
  const shapes: Shape[] = [
    {
      kind: "box",
      box: [0, 0, width, height],
      color: dark ? night.bg : light.bg,
      opacity: 1,
    },
  ];
  let budget = 180000;
  function count() {
    if (--budget < 0)
      throw Error("Too many vector elements. Show fewer traces or save a PNG.");
  }
  function record(
    ox: number,
    oy: number,
    draw: (ctx: CanvasRenderingContext2D) => void,
  ) {
    const ctx = document.createElement("canvas").getContext("2d")!;
    const front: Shape[] = [],
      back: Shape[] = [];
    const marks = () =>
      ctx.globalCompositeOperation === "destination-over" ? back : front;
    let clip: Box | undefined, box: Box | undefined;
    const clips: (Box | undefined)[] = [];
    const save = ctx.save.bind(ctx),
      restore = ctx.restore.bind(ctx);
    const style = (color: string | CanvasGradient | CanvasPattern): Mark => {
      count();
      if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))
        throw Error("Unsupported plot color.");
      return { color, clip, opacity: ctx.globalAlpha };
    };
    let segments: Segment[] = [];
    const path = (stroke: number) => {
      if (!segments.length) return;
      marks().push({
        kind: "path",
        segments,
        stroke,
        dash: ctx.getLineDash(),
        offset: ctx.lineDashOffset,
        ...style(stroke ? ctx.strokeStyle : ctx.fillStyle),
      });
    };
    ctx.save = () => {
      save();
      clips.push(clip);
    };
    ctx.restore = () => {
      restore();
      clip = clips.pop();
    };
    ctx.rect = (x, y, w, h) => {
      box = [x + ox, y + oy, w, h];
    };
    ctx.clip = () => {
      clip = box;
    };
    ctx.fillRect = (x, y, w, h) => {
      marks().push({
        kind: "box",
        box: [x + ox, y + oy, w, h],
        ...style(ctx.fillStyle),
      });
    };
    ctx.fillText = (text, x, y, maxWidth = Infinity) => {
      const m = ctx.measureText(text);
      const width = Math.min(maxWidth, m.width);
      if (!width) return;
      const size = Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 12);
      const align =
        ctx.textAlign === "center" ? 0.5 : ctx.textAlign === "right" ? 1 : 0;
      marks().push({
        kind: "label",
        text,
        width,
        x: x + ox - align * width,
        baseline:
          y +
          oy -
          (m.alphabeticBaseline ??
            (ctx.textBaseline === "middle" ? -size * 0.36 : 0)),
        size,
        bold: parseInt(ctx.font, 10) >= 550,
        mono: ctx.font.includes("Mono"),
        ...style(ctx.fillStyle),
      });
    };
    ctx.beginPath = () => {
      segments = [];
      box = undefined;
    };
    ctx.moveTo = (x, y) => {
      count();
      segments.push(["M", x + ox, y + oy]);
    };
    ctx.lineTo = (x, y) => {
      count();
      segments.push(["L", x + ox, y + oy]);
    };
    // Plot markers are circles. Four cubic segments work in both formats.
    ctx.arc = (x, y, r) => {
      const k = r * 0.55228475;
      x += ox;
      y += oy;
      segments.push(
        ["M", x + r, y],
        ["C", x + r, y + k, x + k, y + r, x, y + r],
        ["C", x - k, y + r, x - r, y + k, x - r, y],
        ["C", x - r, y - k, x - k, y - r, x, y - r],
        ["C", x + k, y - r, x + r, y - k, x + r, y],
      );
    };
    ctx.fill = () => path(0);
    ctx.stroke = () => path(ctx.lineWidth);
    draw(ctx);
    // Axes and later full traces are painted behind the first trace.
    // The overlap accents then sit on top of those continuous paths.
    for (const shape of back.reverse()) shapes.push(shape);
    for (const shape of front) shapes.push(shape);
  }
  for (const { canvas, x, y } of charts) {
    const snapshot = plotSnapshots.get(canvas);
    if (!snapshot) throw Error("Wait for the plots to finish drawing.");
    record(x, y, (ctx) => {
      const proxy = {
        ownerDocument: canvas.ownerDocument,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
        getContext: () => ctx,
      } as unknown as HTMLCanvasElement;
      const overlay = document.createElement("canvas");
      paint(proxy, overlay, snapshot.options, snapshot.zoom, canvas);
    });
  }
  record(0, 0, drawLabels);
  return { width, height, shapes };
}

function escapeXml(text: string) {
  return text
    .replace(
      /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
      "�",
    )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function svgFigure({ width, height, shapes }: Figure) {
  const rectangle = ([x, y, w, h]: Box) =>
    `x="${decimal(x)}" y="${decimal(y)}" width="${decimal(w)}" height="${decimal(h)}"`;
  const clips = new Map<Box, string>();
  const body: string[] = [];
  let previous: Box | undefined;
  for (const s of shapes) {
    if (s.clip !== previous) {
      if (previous) body.push("</g>");
      previous = s.clip;
      if (s.clip) {
        if (!clips.has(s.clip)) clips.set(s.clip, "plot" + clips.size);
        body.push(`<g clip-path="url(#${clips.get(s.clip)})">`);
      }
    }
    const alpha = s.opacity === 1 ? "" : ` opacity="${decimal(s.opacity)}"`;
    if (s.kind === "label") {
      const family = s.mono
        ? "JetBrains Mono, Consolas, monospace"
        : "Inter, Arial, sans-serif";
      body.push(
        `<text x="${decimal(s.x)}" y="${decimal(s.baseline)}" fill="${s.color}" font-family="${family}" font-size="${s.size}" font-weight="${s.bold ? 600 : 400}" textLength="${decimal(s.width)}" lengthAdjust="spacingAndGlyphs">${escapeXml(s.text)}</text>`,
      );
    } else if (s.kind === "box") {
      body.push(`<rect ${rectangle(s.box)} fill="${s.color}"${alpha}/>`);
    } else {
      const d = s.segments
        .map(([command, ...coords]) => command + numbers(coords))
        .join("");
      const line = s.stroke
        ? `fill="none" stroke="${s.color}" stroke-width="${decimal(s.stroke)}"`
        : `fill="${s.color}"`;
      const dash = s.dash.length
        ? ` stroke-dasharray="${numbers(s.dash)}" stroke-dashoffset="${decimal(s.offset)}"`
        : "";
      body.push(`<path d="${d}" ${line}${dash}${alpha}/>`);
    }
  }
  if (previous) body.push("</g>");
  const defs = Array.from(
    clips,
    ([box, id]) => `<clipPath id="${id}"><rect ${rectangle(box)}/></clipPath>`,
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${decimal(width)}" height="${decimal(height)}" viewBox="0 0 ${numbers([width, height])}" stroke-linecap="round" stroke-linejoin="round" xml:space="preserve">`,
    "<defs>",
    ...defs,
    "</defs>",
    ...body,
    "</svg>",
  ].join("\n");
}
