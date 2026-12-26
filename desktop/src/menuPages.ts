import {
  ChartSpline,
  ChartColumn,
  Search,
  ClipboardList,
  History,
  FolderOpen,
  Info,
  PanelLeft,
  Settings2,
  SlidersHorizontal,
  FileInput,
  AlertTriangle,
  BookOpen,
  Cable,
  Columns3,
  Ellipsis,
  GitCompareArrows,
  Table2,
  type LucideIcon,
} from "lucide-react";

// Keep the command bar, its overflow menu and the corresponding dialog titles in sync.
export const actions = [
  ["Plot", ChartSpline],
  ["Setup", PanelLeft],
  ["Presets", SlidersHorizontal],
  ["Restore", History],
  ["Analysis", ChartColumn],
  ["Log", ClipboardList],
  ["Settings", Settings2],
  ["About", Info],
] as const;

const tools = new Map<string, LucideIcon>([
  ["Quick commands", Search],
  ["Batch intervals", ChartColumn],
  ["Experiment workspace", FolderOpen],
  ["Classic import", FileInput],
  ["Import review", FileInput],
  ["Compare settings", GitCompareArrows],
  ["Columns", Columns3],
  ["Plot options", Settings2],
  ["View data", Table2],
  ["Details", BookOpen],
  ["Output & wiring", Cable],
  ["Trace actions", Ellipsis],
  ["Review output", AlertTriangle],
  ["Recovery", AlertTriangle],
]);

export function pageIcon(page: string) {
  return (
    tools.get(page) ??
    actions.find(
      ([name]) => name === page && name !== "Plot" && name !== "Setup",
    )?.[1]
  );
}

export function needsIdle(key: string) {
  return [
    "Presets",
    "Settings",
    "Restore",
    "Analysis",
    "Batch summary",
    "Batch intervals",
    "Experiment workspace",
    "Hardware",
    "Trace actions",
  ].includes(key);
}
