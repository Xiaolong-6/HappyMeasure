// Cargo and npm use SemVer. Windows filenames use the Python runtime label.
export function runtimeLabel(version) {
  const match = /^(\d+\.\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version);
  if (!match) throw Error("Unsupported desktop version.");
  return (
    match[1] +
    (match[2] === "0" ? "" : "." + match[2]) +
    (match[3] ? "b" + match[3] : "")
  );
}
