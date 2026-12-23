import { memo } from "react";
import type { CutContour } from "../job/cutPath";
import { cutBody } from "../job/loopCorners";
import { hypot } from "../job/detMath";

/**
 * A sheet's cut path, drawn for speed: a handful of paths (all outlines of a kind in one, all leads in
 * one, all arrows in one, all dots in one) instead of a few elements per contour, and drawn again only
 * when the cut path changes or the zoom moves a whole step (the arrows' size and spacing follow the
 * zoom in steps; line widths and dots keep their size on the screen through --u). A big processed
 * sheet has thousands of contours: before, every move of the mouse rebuilt them all.
 */

type Pt = [number, number];

/** A small open arrowhead at p pointing along d (unit), `size` long (sheet mm): its path. */
export const arrowHead = (p: [number, number], d: [number, number], size: number) => {
  const n: [number, number] = [-d[1], d[0]];
  const tip: [number, number] = [p[0] + (d[0] * size) / 2, p[1] + (d[1] * size) / 2];
  const w = (s: number): string => `${(tip[0] - d[0] * size + n[0] * size * 0.55 * s).toFixed(2)} ${(tip[1] - d[1] * size + n[1] * size * 0.55 * s).toFixed(2)}`;
  return `M${w(1)}L${tip[0].toFixed(2)} ${tip[1].toFixed(2)}L${w(-1)}`;
};

/** Arrows along a cut contour, about one per `every` mm (at least one), as [point, direction]. */
export function arrowsAlong(pts: [number, number][], every: number, minLen: number): [[number, number], [number, number]][] {
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(l); total += l; }
  if (total < minLen) return [];
  const count = Math.max(1, Math.min(8, Math.floor(total / every)));
  const out: [[number, number], [number, number]][] = [];
  for (let k = 0; k < count; k++) {
    let at = ((k + 0.5) / count) * total;
    for (let i = 0; i < segs.length; i++) {
      if (at <= segs[i] || i === segs.length - 1) {
        const a = pts[i], b = pts[i + 1], l = segs[i] || 1, f = Math.min(1, at / l);
        out.push([[a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], [(b[0] - a[0]) / l, (b[1] - a[1]) / l]]);
        break;
      }
      at -= segs[i];
    }
  }
  return out;
}


/** The zoom (screen px per sheet mm) in steps of √2: what the arrows are sized and spaced by. */
export const zoomStep = (s: number) => Math.pow(2, Math.round(Math.log2(Math.max(1e-6, s)) * 2) / 2);

const line = (pts: Pt[]) => pts.map(([x, y], k) => `${k ? "L" : "M"}${x} ${y}`).join("");
/** dots: a point drawn as a round line end (its size set by the line width, in screen px) */
const dots = (ps: Pt[]) => ps.map(([x, y]) => `M${x} ${y}h0`).join("");
/** a width in screen px: --u (sheet mm per screen px) is set once on the sheet's group, so a zoom changes
 *  one value instead of every line's style (non-scaling-stroke would do the same, but draws much slower) */
const px = (n: number) => `calc(var(--u) * ${n})`;

export const CutLayer = memo(function CutLayer({ list, rapids, now, arrows, rapidArrows, zoom }: {
  list: readonly CutContour[];
  rapids: readonly (readonly [Pt, Pt])[];
  /** the contour being cut (simulation) */
  now?: CutContour;
  arrows: boolean; rapidArrows: boolean;
  /** zoomStep(screen px per mm) */
  zoom: number;
}) {
  const bodies = new Map<string, string[]>();
  const arrowsBy = new Map<string, string[]>();
  const ins: string[] = [], outs: string[] = [], ends: Pt[] = [], pierces: Pt[] = [];
  let nowBody = "";
  for (const c of list) {
    const key = `cut-${c.kind}${c.common ? " cut-common" : ""}`;
    const body = line(cutBody(c) as Pt[]);
    if (c === now) nowBody = body;
    else (bodies.get(key) ?? bodies.set(key, []).get(key)!).push(body);
    if (c.leadIn.length > 1) ins.push(line(c.leadIn as Pt[]));
    if (c.leadOut.length > 1) outs.push(line(c.leadOut as Pt[]));
    if (arrows) {
      const a = arrowsAlong(c.pts as Pt[], 220 / zoom, 30 / zoom).map(([p, d]) => arrowHead(p, d, 4.5 / zoom));
      if (a.length) (arrowsBy.get(key) ?? arrowsBy.set(key, []).get(key)!).push(...a);
    }
    // where it pierces (green) and, with no lead-out, where it ends (red)
    const pierce = (c.leadIn[0] ?? c.pts[0]) as Pt | undefined;
    if (!c.leadOut.length && c !== now && c.pts.length) ends.push(c.pts[c.pts.length - 1] as Pt);
    if (pierce) pierces.push(pierce);
  }
  const ra: string[] = [];
  if (rapidArrows) {
    const size = 5 / zoom;
    for (const [a, b] of rapids) {
      const l = hypot(b[0] - a[0], b[1] - a[1]);
      if (l >= 4 * size) ra.push(arrowHead([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [(b[0] - a[0]) / l, (b[1] - a[1]) / l], size));
    }
  }
  const width = (key: string) => (key.startsWith("cut-trace") ? 1.2 : 1.6);
  return (
    <>
      {rapids.length > 0 && <path className="cut-rapid" d={rapids.map(([a, b]) => `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`).join("")} style={{ strokeWidth: px(0.8), strokeDasharray: `${px(4)} ${px(3)}`, strokeLinecap: "butt" }} />}
      {ra.length > 0 && <path className="cut-rapid cut-arrow" d={ra.join("")} style={{ strokeWidth: px(0.7) }} />}
      {[...bodies].map(([key, ds]) => <path key={key} className={key} d={ds.join("")} style={{ strokeWidth: px(width(key)) }} />)}
      {nowBody && <path className={`cut-${now!.kind} cut-now`} d={nowBody} style={{ strokeWidth: px(1.6) }} />}
      {ins.length > 0 && <path className="cut-in" d={ins.join("")} style={{ strokeWidth: px(1.6) }} />}
      {outs.length > 0 && <path className="cut-out" d={outs.join("")} style={{ strokeWidth: px(1.6) }} />}
      {[...arrowsBy].map(([key, ds]) => <path key={`a${key}`} className={`${key} cut-arrow`} d={ds.join("")} style={{ strokeWidth: px(0.9) }} />)}
      {ends.length > 0 && <path className="cut-dot cut-end" d={dots(ends)} style={{ strokeWidth: px(3.6) }} />}
      {pierces.length > 0 && <path className="cut-dot cut-pierce" d={dots(pierces)} style={{ strokeWidth: px(3.6) }} />}
    </>
  );
});
