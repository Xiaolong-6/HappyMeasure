// All dimensions are CSS pixels in the viewport. The popup lives outside
// scrollable toolbars and table rows, even when its host is a modal dialog.
type Box = { left: number; top: number; width: number; height: number };
type Size = Pick<Box, "width" | "height">;
type Side = "top" | "bottom" | "left" | "right";
type Position = { left: number; top: number; side: Side; arrow: number };

const edge = 10,
  gap = 10;
const clamp = (x: number, min: number, max: number) =>
  Math.max(min, Math.min(x, max));

export function placement(
  anchor: Box,
  size: Size,
  viewport: Size,
  protectedArea?: Box,
  sidebar?: Box,
): Position | undefined {
  const { width, height } = size;
  const maxX = viewport.width - edge - width;
  const maxY = viewport.height - edge - height;
  const cx = anchor.left + anchor.width / 2;
  const cy = anchor.top + anchor.height / 2;
  const x = clamp(cx - width / 2, edge, maxX);
  const y = clamp(cy - height / 2, edge, maxY);
  // Dialog Stop can sit inside a padded action row. Clear the full row
  // (including the arrow gap), even when the button itself is shorter.
  const topEdge =
    protectedArea &&
    anchor.left < protectedArea.left + protectedArea.width &&
    anchor.left + anchor.width > protectedArea.left &&
    anchor.top < protectedArea.top + protectedArea.height
      ? Math.min(anchor.top, protectedArea.top)
      : anchor.top;
  const options: [Side, number, number][] = [
    ["bottom", x, anchor.top + anchor.height + gap],
    ["top", x, topEdge - height - gap],
    ["right", anchor.left + anchor.width + gap, y],
    ["left", anchor.left - width - gap, y],
  ];
  // A hint below a field would intercept clicks on the next row. Use the
  // adjacent chart area first, keeping the arrow aligned to the field.
  if (sidebar) {
    const ceiling = protectedArea
      ? Math.min(maxY, protectedArea.top - gap - height)
      : maxY;
    const row = Math.min(y, ceiling);
    options.unshift(
      ["right", sidebar.left + sidebar.width + gap, row],
      ["left", sidebar.left - width - gap, row],
    );
  }
  for (const [side, left, top] of options) {
    if (left < edge || top < edge || left > maxX || top > maxY) continue;
    if (
      protectedArea &&
      left < protectedArea.left + protectedArea.width &&
      left + width > protectedArea.left &&
      top < protectedArea.top + protectedArea.height &&
      top + height > protectedArea.top
    )
      continue;
    const vertical = side === "top" || side === "bottom";
    const arrow = vertical
      ? clamp(cx - left, 16, width - 16)
      : clamp(cy - top, 16, height - 16);
    return { left, top, side, arrow };
  }
  // With extreme zoom, leave the trigger and Stop available.
  return undefined;
}
