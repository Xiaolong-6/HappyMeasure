// One growable column per quantity. A trace publishes its new length only
// after validating a complete page. Published samples are never overwritten.
export type XYPoint = [number, number, number];

const ROW_BYTES = 3 * Float64Array.BYTES_PER_ELEMENT;

function checkCount(count: number) {
  if (!Number.isSafeInteger(count) || count < 0)
    throw Error("Invalid sample count.");
}

function grow(column: Float64Array, capacity: number) {
  const values = new Float64Array(capacity);
  values.set(column);
  return values;
}

export class Samples {
  private size = 0;
  private sourceValues: Float64Array;
  private measuredValues: Float64Array;
  private times: Float64Array;

  constructor(expectedCount = 0) {
    checkCount(expectedCount);
    this.sourceValues = new Float64Array(expectedCount);
    this.measuredValues = new Float64Array(expectedCount);
    this.times = new Float64Array(expectedCount);
  }

  get length() {
    return this.size;
  }

  // Plotting borrows these views for read-only access. Limit each view to
  // published rows so a pending page or spare capacity cannot affect a plot.
  get source() {
    return this.sourceValues.subarray(0, this.size);
  }
  get measured() {
    return this.measuredValues.subarray(0, this.size);
  }
  get elapsed() {
    return this.times.subarray(0, this.size);
  }

  reserve(count: number) {
    checkCount(count);
    if (count <= this.times.length) return;
    // Publish the replacement columns together, even under memory pressure.
    const source = grow(this.sourceValues, count);
    const measured = grow(this.measuredValues, count);
    const elapsed = grow(this.times, count);
    this.sourceValues = source;
    this.measuredValues = measured;
    this.times = elapsed;
  }

  private prepare(rows: number) {
    const required = this.size + rows;
    if (required > this.times.length) {
      // A file can reserve exactly once. Live runs grow only as rows arrive.
      this.reserve(Math.max(required, 128, Math.ceil(this.size * 1.25)));
    }
  }

  private write(i: number, x: number, y: number, t: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(t))
      throw Error("Invalid sample value.");
    this.sourceValues[i] = x;
    this.measuredValues[i] = y;
    this.times[i] = t;
  }

  append(rows: readonly XYPoint[]) {
    this.prepare(rows.length);
    let next = this.size;
    for (const row of rows) {
      if (row.length !== 3) throw Error("Invalid sample row.");
      this.write(next++, row[0], row[1], row[2]);
    }
    this.size = next;
  }

  // The wire order is source, measured, elapsed. DataView also handles
  // unaligned slices and hosts with a different native byte order.
  appendPacked(bytes: Uint8Array) {
    if (bytes.byteLength % ROW_BYTES) throw Error("Incomplete sample row.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.prepare(bytes.byteLength / ROW_BYTES);
    let next = this.size;
    for (let p = 0; p < bytes.byteLength; p += ROW_BYTES) {
      this.write(
        next++,
        view.getFloat64(p, true),
        view.getFloat64(p + 8, true),
        view.getFloat64(p + 16, true),
      );
    }
    this.size = next;
  }

  at(index: number): XYPoint | undefined {
    const i = index < 0 ? this.size + index : index;
    if (i < 0 || i >= this.size || !Number.isInteger(i)) return;
    return [this.sourceValues[i], this.measuredValues[i], this.times[i]];
  }

  // The table and sparkline request bounded windows of complete rows.
  slice(start: number, end = this.size): XYPoint[] {
    const clamp = (i: number) =>
      i < 0 ? Math.max(this.size + i, 0) : Math.min(i, this.size);
    const first = clamp(start);
    const stop = clamp(end);
    const rows: XYPoint[] = [];
    for (let i = first; i < stop; i++) rows.push(this.at(i)!);
    return rows;
  }
}
