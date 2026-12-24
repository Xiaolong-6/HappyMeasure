export const light = {
  bg: "#ffffff",
  fg: "#243947",
  muted: "#4b6477",
  grid: "#e8eef2",
  zero: "#b1c2cf",
  axis: "#829dac",
  border: "#cfdbe1",
  cross: "#708795",
  hint: "#f5f8fa",
};
export const night = {
  bg: "#16232e",
  fg: "#edf4fa",
  muted: "#b0c1ce",
  grid: "#293b48",
  zero: "#516979",
  axis: "#7592a2",
  border: "#3f5260",
  cross: "#afc8d6",
  hint: "#1b2c39",
};
export const ui = '"Inter Variable", Inter, system-ui, sans-serif';
export const mono = '"JetBrains Mono Variable", Consolas, monospace';
export type Context = CanvasRenderingContext2D;
export type Point = { x: number; y: number };

export function prepare(canvas: HTMLCanvasElement) {
  const dpr = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const width = Math.round(w * dpr),
    height = Math.round(h * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = "middle";
  return { ctx, w, h, dpr };
}

export function dot(
  c: Context,
  x: number,
  y: number,
  r: number,
  color: string,
  edge?: string,
) {
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fillStyle = color;
  c.fill();
  if (edge) {
    c.strokeStyle = edge;
    c.lineWidth = 1.6;
    c.stroke();
  }
}

export function line(
  c: Context,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
) {
  c.strokeStyle = color;
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}
