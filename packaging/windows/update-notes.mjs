// The native updater displays up to 500 Unicode scalar values. Keep a single
// release paragraph for both the app and the GitHub release page.
export function checkNotes(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || /^#|[\r\n]/u.test(text) || [...text].length > 500)
    throw Error(
      "Provide a nonempty one-line update summary of up to 500 characters.",
    );
  return text;
}

export function updateNotes(source, label, override) {
  if (override?.trim()) return checkNotes(override);
  const [title, ...body] = source.trim().split(/\r?\n/);
  const expected = "# HappyMeasure " + label;
  if (![expected, expected + " · development"].includes(title.trim()))
    throw Error("Update RELEASE_NOTES_NEXT.md for HappyMeasure " + label + ".");
  const paragraph = body
    .join("\n")
    .trim()
    .split(/\n\s*\n/, 1)[0];
  return checkNotes(paragraph.replace(/\s*\n\s*/g, " "));
}
