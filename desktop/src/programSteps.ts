// Describe uniform runs of adjacent *validated* setpoints only. Never infer a
// step across a decimated interval or interpret this as an Adaptive row number.
export function stepSpans(values: number[], total?: number | null) {
  if (total !== values.length || values.length < 3) return [];
  const spans: { start: number; end: number; step: number }[] = [];
  const tolerance = 32 * Number.EPSILON * Math.max(...values.map(Math.abs));
  for (let i = 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    const prev = spans.at(-1);
    if (
      prev &&
      Math.abs(prev.step - delta) <= tolerance &&
      Math.sign(prev.step) === Math.sign(delta)
    )
      prev.end = i;
    else spans.push({ start: i - 1, end: i, step: delta });
    if (spans.length > 5) return [];
  }
  return spans;
}
