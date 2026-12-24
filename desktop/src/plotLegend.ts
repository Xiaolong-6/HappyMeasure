import type { Trace } from "./model";

// Keep names, meter, PNG legend and curves paired. The original palette
// lives on each record, only its rendering on a dark surface changes.
const darkInk: Record<string, string> = {
  "#007d78": "#53e1c4",
  "#e4703c": "#ff9d67",
  "#4271cc": "#80afff",
  "#9260cf": "#bf99ff",
  "#bf467c": "#f983b8",
  "#9a7e14": "#f0ca55",
};
export function plotColor(t: Trace, dark: boolean) {
  return dark ? (darkInk[t.color] ?? t.color) : t.color;
}

// Lay out bounded text at the real font size. Native fillText(maxWidth)
// squeezes long device names to the point where they look like a barcode.
export function legendLines(
  name: string,
  width: number,
  measure: (s: string) => number,
): string[] {
  const lines: string[] = [];
  // Bound the text measured for even a pathological imported CSV header.
  const text = Array.from(name.slice(0, 1024));
  let start = 0;
  while (start < text.length && lines.length < 3) {
    const last = lines.length === 2;
    const fits = (end: number) =>
      measure(
        text.slice(start, end).join("") +
          (last && end < text.length ? "…" : ""),
      ) <= width;
    if (fits(text.length) && name.length <= 1024) {
      lines.push(text.slice(start).join(""));
      break;
    }
    let low = start + 1,
      high = text.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (fits(mid)) low = mid;
      else high = mid - 1;
    }
    if (!last) {
      const space = text.lastIndexOf(" ", low);
      if (space > start + (low - start) * 0.6) low = space + 1;
    }
    lines.push(text.slice(start, low).join("").trimEnd() + (last ? "…" : ""));
    start = low;
  }
  return lines;
}
