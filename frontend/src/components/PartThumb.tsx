import { useEffect, useRef, useState } from "react";
import type { PartSummary } from "../api/types";
import { MarkPaths, usePartMarks } from "./PartMarks";

/** Part outline with holes, scaled to fit the box; with `marks`, its tracing and open cut lines too (read from its drawing).
 *  marks "visible": read once the thumbnail comes into view (long lists: a part's drawing only for what is seen). */
export function PartThumb({ part, size = 64, marks = false, margin = 0.06 }: {
  part: Pick<PartSummary, "w" | "h" | "path"> & { id?: string }; size?: number; marks?: boolean | "visible";
  /** the room around the part, a share of its bigger side */
  margin?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(marks !== "visible");
  useEffect(() => {
    if (marks !== "visible" || seen) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [marks, seen]);
  const m = usePartMarks(marks && seen && part.id ? [part.id] : []);
  const pad = Math.max(part.w, part.h) * margin;
  return (
    <svg ref={ref} className="part-thumb" width={size} height={size}
      viewBox={`${-pad} ${-pad} ${part.w + 2 * pad} ${part.h + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={part.path} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
      <MarkPaths marks={part.id ? m.get(part.id) : undefined} />
    </svg>
  );
}

export const sizeLabel = (p: Pick<PartSummary, "w" | "h">) => `${Math.round(p.w)} × ${Math.round(p.h)}`;
