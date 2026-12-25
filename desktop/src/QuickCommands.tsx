import { Command } from "cmdk";
import { useLayoutEffect, useRef } from "react";
import {
  Cable,
  ChartColumn,
  Ellipsis,
  FolderOpen,
  Info,
  PlugZap,
  SlidersHorizontal,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { actions, needsIdle } from "./menuPages";
import type { Bench } from "./useBench";
import "./quickCommands.css";

type Item = {
  page: string;
  icon: LucideIcon;
  title?: string;
  detail?: string;
  disabled?: boolean;
};
const hints: Record<string, string> = {
  Presets: "Saved programs",
  Restore: "Backups and CSV import",
  Analysis: "Time intervals and sampling gaps",
  Settings: "Display, storage and preferences",
  Log: "Session events",
  About: "Updates and project links",
};

// Navigation only. Keep Start, output, removal and file actions inside
// their normal controls, with their original checks and confirmations.
export function QuickCommands({ b }: { b: Bench }) {
  const search = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => search.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const running = !!b.active || !!b.starting;
  const t = b.current;
  const pages: Item[] = actions
    .slice(2)
    .map(([page, icon]) => ({ page, icon, detail: hints[page] }));
  const tools: Item[] = [
    {
      page: "Batch summary",
      icon: ChartColumn,
      detail: "Trace statistics and CSV export",
    },
    {
      page: "Experiment workspace",
      icon: FolderOpen,
      detail: "Save or open .hmwork",
      disabled: !!b.incomplete || b.outputFault,
    },
    {
      page: "Plot options",
      icon: SlidersHorizontal,
      detail: "Markers and Time window",
    },
    {
      page: "Details",
      icon: Info,
      title: t ? "Recorded settings" : "Next run details",
      detail: t ? "Trace " + t.no : "Program and limits",
    },
    {
      page: "View data",
      icon: Table2,
      detail: "Original readings",
      disabled: !t?.points.length,
    },
    {
      page: "Trace actions",
      icon: Ellipsis,
      detail: "Name, color and backup",
      disabled: !t,
    },
    {
      page: "Hardware",
      icon: PlugZap,
      title: "Instrument setup",
      detail: "Simulator or serial",
      disabled: !!b.incomplete || b.outputFault,
    },
    {
      page: b.outputFault ? "Recovery" : "Output & wiring",
      icon: Cable,
      detail: b.outputFault ? "Review shutdown" : "Terminals and sense",
    },
  ];
  return (
    <Command className="quickCommands" label="Quick commands" loop>
      <Command.Input
        ref={search}
        placeholder="Find a tool or view…"
        aria-label="Find a command"
        autoComplete="off"
        spellCheck={false}
      />
      <Command.List>
        <Command.Empty className="deskEmpty">
          No matching commands
        </Command.Empty>
        {[...pages, ...tools].map(
          ({ page, icon: Icon, title, detail, disabled }) => {
            const idle = running && needsIdle(page);
            return (
              <Command.Item
                key={page}
                value={page}
                keywords={[title ?? page, detail ?? ""]}
                disabled={!!disabled || idle || b.busy}
                onSelect={() => b.open(page)}
              >
                <Icon aria-hidden />
                <span>{title ?? page}</span>
                <small>{idle ? "After the run" : detail}</small>
              </Command.Item>
            );
          },
        )}
      </Command.List>
      <div className="deskNote">↑ ↓ Move　 Enter Open　 Esc Close</div>
    </Command>
  );
}
