import { ChevronLeft, ChevronRight } from "lucide-react";
import { num } from "./model";

export const pageSize = 5;

export function Pager({
  count,
  offset,
  set,
}: {
  count: number;
  offset: number;
  set: (n: number) => void;
}) {
  if (count <= pageSize) return null;
  return (
    <div className="row analysisPager">
      <small>
        {num(offset + 1)}–{num(Math.min(offset + pageSize, count))} of{" "}
        {num(count)}
      </small>
      <button
        className="outline"
        aria-label="Previous page"
        disabled={!offset}
        onClick={() => set(offset - pageSize)}
      >
        <ChevronLeft />
      </button>
      <button
        className="outline"
        aria-label="Next page"
        disabled={offset + pageSize >= count}
        onClick={() => set(offset + pageSize)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}
