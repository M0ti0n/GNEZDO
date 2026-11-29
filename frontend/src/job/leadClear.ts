// Leads clear of the other parts, as Auto cut keeps them (QA R3-07): not in another part's material and
// not on or near its lines. A lead-out in line with an edge that lines up with the next part's edge stays
// out of that part's material but runs along its line, in its kerf: that edge is cut twice.

import { hypot } from "./detMath";
import { segDist } from "./loopCorners";
import { partLoops, pointIn, transform, type Pt } from "./manualGeom";
import type { NestedSheet } from "./nest";

/** Off another part's lines at least this [mm], as Auto cut's leads: 1 mm, or twice the kerf. */
export const leadClearance = (kerfMm: number) => Math.max(1, 2 * (kerfMm || 0));

type Box = { x0: number; y0: number; x1: number; y1: number };
export type PlacedPart = { loops: Pt[][]; box: Box } | null;

/** The sheet's parts as they lie on it (index: the sheet's part). */
export function placedParts(sheet: Pick<NestedSheet, "parts">, paths: Map<string, string>): PlacedPart[] {
  return sheet.parts.map((p) => {
    const path = paths.get(p.partId);
    if (!path) return null;
    const f = transform(p);
    const loops = partLoops(path).map((lp) => lp.map(f));
    if (!loops[0]?.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of loops[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { loops, box: { x0, y0, x1, y1 } };
  });
}

/** A point clear of every part but `own`: not in its material, at least `clr` off its lines. */
export function clearOfOthers(all: PlacedPart[], own: number[], clr: number): (p: Pt) => boolean {
  return (p) => {
    for (let j = 0; j < all.length; j++) {
      const g = all[j];
      if (!g || own.includes(j)) continue;
      if (p[0] < g.box.x0 - clr || p[0] > g.box.x1 + clr || p[1] < g.box.y0 - clr || p[1] > g.box.y1 + clr) continue;
      for (const lp of g.loops) for (let i = 0; i < lp.length; i++) if (segDist(p, lp[i], lp[(i + 1) % lp.length]) < clr) return false;
      if (pointIn(g.loops[0], p[0], p[1]) && !g.loops.slice(1).some((h) => pointIn(h, p[0], p[1]))) return false;
    }
    return true;
  };
}

/** Points along a polyline from its start, `step` mm apart (with its corners). */
function samples(pl: Pt[], step: number): { p: Pt; s: number; seg: number }[] {
  const out: { p: Pt; s: number; seg: number }[] = [];
  let s0 = 0;
  for (let k = 1; k < pl.length; k++) {
    const a = pl[k - 1], b = pl[k], L = hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
    for (let j = k === 1 ? 0 : 1; j <= n; j++) out.push({ p: [a[0] + (b[0] - a[0]) * (j / n), a[1] + (b[1] - a[1]) * (j / n)], s: s0 + (L * j) / n, seg: k });
    s0 += L;
  }
  return out;
}

/** The polyline's length [mm]. */
export const runLength = (pl: Pt[]) => pl.reduce((s, p, k) => (k ? s + hypot(p[0] - pl[k - 1][0], p[1] - pl[k - 1][1]) : 0), 0);

/**
 * A lead-out from its start (on the contour) as far as it stays clear: the whole of it, or cut back to
 * the last clear point (checked every 0.1 mm); none when not even 0.3 mm is.
 */
export function clearRun(pl: Pt[], ok: (p: Pt) => boolean): Pt[] {
  if (pl.length < 2) return pl;
  const sm = samples(pl, 0.1);
  let last = -1;
  for (let i = 0; i < sm.length; i++) { if (!ok(sm[i].p)) break; last = i; }
  if (last === sm.length - 1) return pl;
  if (last < 0 || sm[last].s < 0.3) return [];
  const e = sm[last];
  return [...pl.slice(0, e.seg), e.p];
}
