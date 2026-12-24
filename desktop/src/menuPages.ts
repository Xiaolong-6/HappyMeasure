import {
  ChartSpline,
  ClipboardList,
  History,
  Info,
  PanelLeft,
  Settings2,
  SlidersHorizontal,
  FileInput,
} from "lucide-react";

// Keep the command bar, its overflow menu and the corresponding dialog titles in sync.
export const actions = [
  ["Plot", ChartSpline],
  ["Setup", PanelLeft],
  ["Presets", SlidersHorizontal],
  ["Restore", History],
  ["Log", ClipboardList],
  ["Settings", Settings2],
  ["About", Info],
] as const;

export function pageIcon(page: string) {
  if (page === "Classic import") return FileInput;
  return actions.find(
    ([name]) => name === page && name !== "Plot" && name !== "Setup",
  )?.[1];
}
