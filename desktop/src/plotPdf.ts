import {
  decimal,
  numbers,
  type Box,
  type Figure,
  type Lettering,
} from "./plotVector.ts";

// The PDF stream contains ASCII operators and hex-encoded text only.
// Keep Unicode for copying and search, including log exponents and Ω.
function utf16(text: string) {
  return text
    .split("")
    .map((c) => c.charCodeAt(0).toString(16).padStart(4, "0"))
    .join("");
}

const superscripts = "⁰¹²³⁴⁵⁶⁷⁸⁹⁻";
const colors = new Map<string, string>();
function rgb(color: string) {
  let value = colors.get(color);
  if (!value) {
    value = numbers(
      [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255),
    );
    colors.set(color, value);
  }
  return value;
}

// Helvetica and Symbol cover plot labels. For a device name outside the
// standard PDF fonts, trace its local glyphs into paths. A single browser
// layout preserves script shaping and combining marks, with no external font.
function outline(label: Lettering) {
  const scale = 8;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(label.width * scale) + 32;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  ctx.font =
    (label.bold ? "600 " : "400 ") +
    label.size * scale +
    "px Inter, Arial, sans-serif";
  ctx.fillText(label.text, 16, 128, label.width * scale);
  const { width: w, height: h } = canvas;
  const { data } = ctx.getImageData(0, 0, w, h);
  // Follow the half-coverage boundary of each glyph, including its holes.
  // Shared horizontal / vertical edge IDs join adjacent cells into closed
  // contours. The PDF stores only these paths, with no background image.
  const alpha = (i: number) => data[4 * i + 3];
  const next = new Map<number, number>();
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      const a = alpha(i) >= 128,
        b = alpha(i + 1) >= 128,
        c = alpha(i + w + 1) >= 128,
        d = alpha(i + w) >= 128;
      if (a === b && b === c && c === d) continue;
      const top = 2 * i,
        right = top + 3,
        bottom = top + 2 * w,
        left = top + 1;
      if (!a && b) next.set(top, !c ? right : !d ? bottom : left);
      if (!b && c) next.set(right, !d ? bottom : !a ? left : top);
      if (!c && d) next.set(bottom, !a ? left : !b ? top : right);
      if (!d && a) next.set(left, !b ? top : !c ? right : bottom);
    }
  const path: string[] = [];
  const resolution = 8;
  for (const start of next.keys()) {
    let edge = start;
    const verts: [number, number][] = [];
    do {
      const i = Math.floor(edge / 2),
        vertical = edge % 2;
      const t = (127.5 - alpha(i)) / (alpha(i + (vertical ? w : 1)) - alpha(i));
      const x = Math.round(
        ((i % w) - 16 + 0.5 + (vertical ? 0 : t)) * resolution,
      );
      const y = Math.round(
        (Math.floor(i / w) - 128 + 0.5 + (vertical ? t : 0)) * resolution,
      );
      const a = verts.at(-2),
        b = verts.at(-1);
      if (a && b && (x - a[0]) * (b[1] - a[1]) === (y - a[1]) * (b[0] - a[0]))
        verts.pop();
      verts.push([x, y]);
      const n = next.get(edge);
      if (n === undefined)
        throw Error("Unable to outline a label. Try SVG instead.");
      next.delete(edge);
      edge = n;
    } while (edge !== start);
    for (const [j, [x, y]] of verts.entries())
      path.push(x + " " + y + (j ? " l" : " m"));
    path.push("h");
  }
  const unit = 1 / (resolution * scale);
  return `q ${unit} 0 0 ${unit} ${numbers([label.x, label.baseline])} cm\n${path.join("\n")} f* Q`;
}

function lettering(s: Lettering, ctx: CanvasRenderingContext2D) {
  const text = s.text;
  const span = `/Span << /ActualText <FEFF${utf16(text)}> >> BDC`;
  const charCodes = Array.from(text);
  if (
    charCodes.some(
      (c) => !/[ -~\u00a0-\u00ff−Ω…]/.test(c) && !superscripts.includes(c),
    )
  ) {
    // An invisible space carries the marked text on readers that index
    // only text-showing operators. The visible lettering is outlined.
    return `${span}\nBT /F1 ${s.size} Tf 3 Tr 1 0 0 -1 ${numbers([s.x, s.baseline])} Tm <20> Tj 0 Tr ET\n${outline(s)}\nEMC`;
  }
  ctx.font =
    (s.bold ? "bold " : "") +
    s.size +
    "px " +
    (s.mono ? "Courier New, monospace" : "Arial, sans-serif");
  const widths = charCodes.map((c) => ctx.measureText(c).width);
  const scale = s.width / widths.reduce((x, v) => x + v, 0);
  let x = s.x;
  const ops = [span, "BT"];
  let run = "",
    prev = "";
  for (const [i, c] of charCodes.entries()) {
    const superIndex = superscripts.indexOf(c);
    const font = c === "Ω" ? 4 : s.mono ? 3 : s.bold ? 2 : 1;
    const byte =
      c === "Ω"
        ? 87
        : c === "…"
          ? 133
          : c === "−"
            ? 45
            : superIndex === 10
              ? 45
              : superIndex >= 0
                ? 48 + superIndex
                : c.charCodeAt(0);
    const size = s.size * (superIndex >= 0 ? 0.68 : 1);
    const y = s.baseline - (superIndex >= 0 ? s.size * 0.37 : 0);
    const style = `/F${font} ${decimal(size)} Tf`;
    if (style !== prev) {
      if (run) ops.push("<" + run + "> Tj");
      ops.push(`${style} ${decimal(scale)} 0 0 -1 ${numbers([x, y])} Tm`);
      prev = style;
      run = "";
    }
    run += byte.toString(16).padStart(2, "0");
    x += widths[i] * scale;
  }
  ops.push("<" + run + "> Tj ET", "EMC");
  return ops.join("\n");
}

export function pdfFigure(
  { width, height, shapes }: Figure,
  ctx: CanvasRenderingContext2D,
) {
  const alpha = new Map<number, string>();
  const scale = Math.min(0.75, 14400 / Math.max(width, height));
  const size = numbers([width * scale, height * scale]);
  const stream = [
    `q ${decimal(scale)} 0 0 ${decimal(-scale)} 0 ${decimal(height * scale)} cm 1 J 1 j`,
  ];
  let labelBytes = 0;
  let clip: Box | undefined,
    previous = "";
  for (const s of shapes) {
    if (clip !== s.clip) {
      if (clip) stream.push("Q");
      if (s.clip) stream.push("q " + numbers(s.clip) + " re W n");
      clip = s.clip;
      previous = "";
    }
    if (!alpha.has(s.opacity)) alpha.set(s.opacity, "/G" + alpha.size);
    const stroke = s.kind === "path" && s.stroke;
    const style =
      alpha.get(s.opacity) + " gs " + rgb(s.color) + (stroke ? " RG" : " rg");
    if (style !== previous) stream.push(style);
    previous = style;
    if (s.kind === "label") {
      const label = lettering(s, ctx);
      labelBytes += label.length;
      if (labelBytes > 8 * 1024 * 1024)
        throw Error(
          "PDF captions too large. Show fewer traces or save an SVG.",
        );
      stream.push(label);
    } else if (s.kind === "box") stream.push(numbers(s.box) + " re f");
    else {
      if (s.stroke)
        stream.push(
          `${decimal(s.stroke)} w [${numbers(s.dash)}] ${decimal(s.offset)} d`,
        );
      for (const [command, ...args] of s.segments)
        stream.push(numbers(args) + " " + command.toLowerCase());
      stream.push(s.stroke ? "S" : "f");
    }
  }
  if (clip) stream.push("Q");
  stream.push("Q");
  const content = stream.join("\n");
  const states = Array.from(
    alpha,
    ([value, name]) =>
      `${name} << /CA ${decimal(value)} /ca ${decimal(value)} >>`,
  ).join(" ");
  const fonts = ["Helvetica", "Helvetica-Bold", "Courier", "Symbol"]
    .map(
      (font, i) =>
        `/F${i + 1} << /Type /Font /Subtype /Type1 /BaseFont /${font}${i < 3 ? " /Encoding /WinAnsiEncoding" : ""} >>`,
    )
    .join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size}] /Resources << /Font << ${fonts} >> /ExtGState << ${states} >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const entries = ["0000000000 65535 f "];
  for (const [i, body] of objects.entries()) {
    entries.push(pdf.length.toString().padStart(10, "0") + " 00000 n ");
    pdf += i + 1 + " 0 obj\n" + body + "\nendobj\n";
  }
  return (
    pdf +
    `xref\n0 ${entries.length}\n${entries.join("\n")}\ntrailer\n<< /Size ${entries.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`
  );
}
