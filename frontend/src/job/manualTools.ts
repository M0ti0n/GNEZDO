// Manual nest tools on the selected parts: Mirror V / H, Stack V / H / grid and Arrange (a small,
// quick nest of the selected parts into the free space of the sheet).
import { api } from "../api/api";
import type { Origin } from "./machine";
import { unlocked, type PlacedPart } from "./nest";
import { blockPoses, blockSizes, type CommonLayout } from "./commonCut";
import {
  clearOf, partLoops, placed, slideDistance, transform, unionBox,
  type Box, type Dir, type Placed, type Pt,
} from "./manualGeom";
import { atan2, cos, hypot, sin } from "./detMath";

/** A part's nesting rules (part settings): rotation steps and whether it may be mirrored. */
export interface PartRules { rotations: number[]; mirror: boolean }
const rulesCache = new Map<string, Promise<PartRules>>();
/** A part's rules changed (Part properties saved): read them again next time. */
export const forgetPartRules = (id?: string) => { if (id) rulesCache.delete(id); else rulesCache.clear(); };

export function partRules(id: string): Promise<PartRules> {
  let r = rulesCache.get(id);
  if (!r) {
    r = api.part(id).then((d) => ({ rotations: d.rotations ?? [], mirror: !!d.mirror })).catch(() => ({ rotations: [90], mirror: false }));
    rulesCache.set(id, r);
  }
  return r;
}

const norm = (a: number) => ((Math.round(a * 1e6) / 1e6 % 360) + 360) % 360;

/**
 * Mirror V: flipped left-right about the middle of the selection's box; Mirror H: top-bottom. The
 * box stays where it is.
 */
export function mirrorGroup(list: PlacedPart[], ids: number[], box: Box, axis: "v" | "h"): PlacedPart[] {
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const next = list.slice();
  for (const i of ids) {
    const p = list[i];
    // a flip across x = cx: angle -> -angle; across y = cy: angle -> 180 - angle; and mirrored
    next[i] = axis === "v"
      ? { ...p, x: 2 * cx - p.x, angle: norm(-p.angle), mirror: !p.mirror }
      : { ...p, y: 2 * cy - p.y, angle: norm(180 - p.angle), mirror: !p.mirror };
  }
  return next;
}

/** Directions away from the machine's 0,0 (the way stacks grow), in the sheet frame (y down). */
const away = (origin: Origin) => ({ sx: origin.endsWith("right") ? -1 : 1, sy: origin.startsWith("bottom") ? -1 : 1 });

const BIG: Box = { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 };

/** The shortest step between copies of a group along x or y that keeps the gap (copies nest along their outlines). */
function pitch(group: Placed[], refs: PlacedPart[], pathOf: (id: string) => string | undefined, gap: number, axis: "x" | "y", sign: number): number {
  const g = unionBox(group.map((q) => q.box));
  const ext = axis === "x" ? g.x1 - g.x0 : g.y1 - g.y0;
  const far = ext + gap + 4;
  const copy = shifted(refs, pathOf, axis === "x" ? sign * far : 0, axis === "y" ? sign * far : 0);
  const back: Dir = axis === "x" ? (sign > 0 ? "left" : "right") : (sign > 0 ? "up" : "down");
  const t = slideDistance(copy, group, BIG, gap, back);
  return Math.max(far - t, 1);
}

function shifted(refs: PlacedPart[], pathOf: (id: string) => string | undefined, dx: number, dy: number): Placed[] {
  return refs.flatMap((p) => { const path = pathOf(p.partId); return path ? [placed(path, { ...p, x: p.x + dx, y: p.y + dy })] : []; });
}

/**
 * Stack: copies of the selection, one next to the other away from the machine's 0,0 (V: along Y,
 * H: along X, grid: rows and columns), each as close as the gap allows, until the next copy would
 * reach the edge of the sheet or another part. Returns the new list and how many copies were added.
 */
export function stack(list: PlacedPart[], ids: number[], kind: "v" | "h" | "grid", pathOf: (id: string) => string | undefined,
  usable: Box, gap: number, origin: Origin, outline?: Pt[][],
  /** pieces per part that may still be added (required less nested; missing: no limit), and pieces one copy on this sheet adds */
  left?: Map<string, number>, per = 1): { list: PlacedPart[]; added: number; full: boolean } {
  const refs = ids.map((i) => list[i]);
  const group = shifted(refs, pathOf, 0, 0);
  if (!group.length) return { list, added: 0, full: false };
  // the pieces one copy of the group adds, per part
  const need = new Map<string, number>();
  for (const p of refs) need.set(p.partId, (need.get(p.partId) ?? 0) + per);
  const room = new Map(left ?? []);
  let full = false;
  const { sx, sy } = away(origin);
  const px = kind !== "v" ? pitch(group, refs, pathOf, gap, "x", sx) : 0;
  const py = kind !== "h" ? pitch(group, refs, pathOf, gap, "y", sy) : 0;
  const all: Placed[] = list.flatMap((p) => { const path = pathOf(p.partId); return path ? [placed(path, p)] : []; });
  const out = list.slice();
  let added = 0;
  const tryAt = (i: number, j: number) => {
    if ([...need].some(([id, n]) => room.has(id) && room.get(id)! < n)) { full = true; return false; }
    const dx = i * px * sx, dy = j * py * sy;
    const copy = shifted(refs, pathOf, dx, dy);
    if (!clearOf(copy, all, usable, gap, outline)) return false;
    for (const p of refs) out.push({ ...unlocked(p), x: p.x + dx, y: p.y + dy });
    all.push(...copy);
    for (const [id, n] of need) if (room.has(id)) room.set(id, room.get(id)! - n);
    added++;
    return true;
  };
  const LIMIT = 2000;
  if (kind === "v") for (let j = 1; j < LIMIT && tryAt(0, j); j++);
  else if (kind === "h") for (let i = 1; i < LIMIT && tryAt(i, 0); i++);
  else {
    // the grid grows by a whole column, then a whole row, in turn (1x1, 2x1, 2x2, 3x2, ...), so it
    // stays about square instead of a long first row; a side that is blocked (the edge, another
    // part) stops growing and the other goes on. When the pieces still needed run out, the line
    // being added is filled as far as they go.
    const copies = () => Math.min(...[...need].map(([id, n]) => room.has(id) ? Math.floor(room.get(id)! / n) : Infinity));
    const fits = (i: number, j: number) => clearOf(shifted(refs, pathOf, i * px * sx, j * py * sy), all, usable, gap, outline);
    const line = (cells: [number, number][]) => {
      if (!cells.every(([i, j]) => fits(i, j))) return false;
      const n = Math.min(cells.length, copies());
      for (const [i, j] of cells.slice(0, n)) tryAt(i, j);
      if (n < cells.length) full = true;
      return n > 0;
    };
    let cols = 1, rows = 1, colOk = true, rowOk = true;
    while (!full && (colOk || rowOk) && cols * rows < LIMIT) {
      if (colOk) {
        colOk = line(Array.from({ length: rows }, (_, j) => [cols, j] as [number, number]));
        if (colOk) cols++;
      }
      if (full) break;
      if (rowOk) {
        rowOk = line(Array.from({ length: cols }, (_, i) => [i, rows] as [number, number]));
        if (rowOk) rows++;
      }
    }
  }
  return { list: out, added, full };
}

// ---------------------------------------------------------------------------------------------
// Arrange: the selected parts nested again into the free space of the sheet (the other parts stay),
// as compactly as possible, in about a second and a half.
//
// The sheet is a grid of cells (about 1-2 mm). Cells are taken by the other parts grown by the gap,
// by the trims and the sheet's outline. Each selected part, in each allowed rotation (and mirrored
// when it may be), is a mask of every cell its material touches; a part goes where its mask meets
// no taken cell, so the gap is always kept (a little more, up to two cells). Parts are placed one by
// one, the biggest first, each where it ends nearest the machine's 0,0 (along one axis, then the
// other); a band limits how far the group may spread along the second axis. Several orders, bands
// and both axes are tried while there is time; the layout whose box has the smallest area wins.
// Last, each part is slid towards 0,0 on its exact outline to take up the cells' slack.
// ---------------------------------------------------------------------------------------------

interface Mask {
  na: number; nb: number;          // cells along a, b
  runs: Int32Array[];              // per row (a): pairs b0, b1 of the taken cells
  dil: Uint8Array;                 // the mask grown by k cells: (na + 2k) x (nb + 2k)
  offA: number; offB: number;      // the outline's lowest a, b [mm] at translation 0
  extA: number; extB: number;      // its size [mm]
  angle: number; mirror: boolean;
  area: number;
}

/** Cells (rows along a, each nb cells) touched by the material of the loops (even-odd), OR'ed into out. */
function raster(loops: Pt[][], c: number, na: number, nb: number, out: Uint8Array) {
  if (!loops.length) return;
  let a0 = Infinity, a1 = -Infinity;
  for (const lp of loops) for (const p of lp) { a0 = Math.min(a0, p[0]); a1 = Math.max(a1, p[0]); }
  const r0 = Math.max(0, Math.floor(a0 / c) - 1), r1 = Math.min(na - 1, Math.ceil(a1 / c) + 1);
  const xs: number[] = [];
  for (let r = r0; r <= r1; r++) {
    const a = (r + 0.5) * c;
    xs.length = 0;
    for (const lp of loops) for (let i = 0; i < lp.length; i++) {
      const p = lp[i], q = lp[(i + 1) % lp.length];
      if ((p[0] <= a) !== (q[0] <= a)) xs.push(p[1] + ((a - p[0]) * (q[1] - p[1])) / (q[0] - p[0]));
    }
    xs.sort((x, y) => x - y);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const b0 = Math.max(0, Math.ceil(xs[k] / c - 0.5)), b1 = Math.min(nb - 1, Math.floor(xs[k + 1] / c - 0.5));
      for (let b = b0; b <= b1; b++) out[r * nb + b] = 1;
    }
  }
  // and every cell an edge passes through (thin parts, edges between cell centres)
  const st = c / 3;
  for (const lp of loops) for (let i = 0; i < lp.length; i++) {
    const p = lp[i], q = lp[(i + 1) % lp.length];
    const n = Math.max(1, Math.ceil(hypot(q[0] - p[0], q[1] - p[1]) / st));
    for (let j = 0; j <= n; j++) {
      const ia = Math.floor((p[0] + ((q[0] - p[0]) * j) / n) / c), ib = Math.floor((p[1] + ((q[1] - p[1]) * j) / n) / c);
      if (ia >= 0 && ia < na && ib >= 0 && ib < nb) out[ia * nb + ib] = 1;
    }
  }
}

/**
 * Growth by the gap: every cell that comes nearer than `gap` to a taken cell (cell to cell, the
 * closest points of the two). Round, so a part along a slanted edge keeps the gap and no more.
 */
function grow(m: Uint8Array, na: number, nb: number, gap: number, c: number): Uint8Array {
  if (gap <= 0) return m.slice();
  const K = Math.ceil(gap / c) + 1;
  // per row offset: how far along the row (cells of the growth)
  const half: number[] = [];
  for (let d = -K; d <= K; d++) {
    const ey = Math.max(0, Math.abs(d) - 1) * c;
    let w = -1;
    for (let x = 0; x <= K; x++) { const ex = Math.max(0, x - 1) * c; if (ex * ex + ey * ey < gap * gap - 1e-9) w = x; }
    half.push(w);
  }
  const out = new Uint8Array(na * nb);
  for (let r = 0; r < na; r++) {
    // the taken runs of this row
    const runs: number[] = [];
    for (let q = 0; q < nb; q++) if (m[r * nb + q]) { let e = q; while (e + 1 < nb && m[r * nb + e + 1]) e++; runs.push(q, e); q = e; }
    if (!runs.length) continue;
    for (let d = -K; d <= K; d++) {
      const w = half[d + K], rr = r + d;
      if (w < 0 || rr < 0 || rr >= na) continue;
      const base = rr * nb;
      for (let j = 0; j < runs.length; j += 2) {
        const s0 = Math.max(0, runs[j] - w), e0 = Math.min(nb - 1, runs[j + 1] + w);
        out.fill(1, base + s0, base + e0 + 1);
      }
    }
  }
  return out;
}

/** Per cell: the last taken cell at or before it in its row (-1: none). */
function lastTaken(occ: Uint8Array, na: number, nb: number, out: Int32Array) {
  for (let r = 0; r < na; r++) { let l = -1; for (let b = 0; b < nb; b++) { if (occ[r * nb + b]) l = b; out[r * nb + b] = l; } }
}

type Pose = { x: number; y: number; angle: number; mirror: boolean };
const ID: Pose = { x: 0, y: 0, angle: 0, mirror: false };

/** The pose that undoes p: compose(invert(p), p) is no move. */
function invert(p: Pose): Pose {
  const a = (p.angle * Math.PI) / 180, c = cos(a), s = sin(a);
  // a point x on the sheet: back in p's frame M(R(-a)(x - t)); mirrored, M R(-a) = R(a) M
  if (p.mirror) return { x: -(-p.x * c - p.y * s), y: -(-p.x * s + p.y * c), angle: norm(p.angle), mirror: true };
  return { x: -(p.x * c + p.y * s), y: -(-p.x * s + p.y * c), angle: norm(-p.angle), mirror: false };
}

/** Pose q (in a piece's frame) seen from outside a piece placed at p. */
function compose(p: Pose, q: Pose): Pose {
  const a = (p.angle * Math.PI) / 180, c = cos(a), s = sin(a);
  const qx = p.mirror ? -q.x : q.x;
  return {
    x: qx * c - q.y * s + p.x, y: qx * s + q.y * c + p.y,
    angle: norm(p.mirror ? p.angle - q.angle : p.angle + q.angle), mirror: p.mirror !== q.mirror,
  };
}

/** The angles to try: the part's rotation steps (all of them for the packer; multiples of 45° for pairing). */
function anglesOf(r: PartRules, coarse = false): number[] {
  const out = new Set<number>([0]);
  for (const st of r.rotations) if (st > 0) for (let a = 0; a < 360 - 1e-6; a += st) {
    const n = norm(a);
    if (!coarse || Math.abs(n / 45 - Math.round(n / 45)) < 1e-6) out.add(n);
  }
  return [...out];
}

/** Convex hull of points (monotone chain). */
function hull(pts: Pt[]): Pt[] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/**
 * The turns that lay an outer edge of the shape along the sheet's axes (its longest hull edges
 * first): a part with slanted sides lies straight against the edge of the sheet or its neighbors.
 */
function edgeAngles(loops: Pt[][], most = 4): number[] {
  // real sides of the outline that lie on its hull (outer edges a neighbor or the sheet edge can
  // lie against; not a hull line across a notch, which would tilt an L or a T for nothing)
  const h = hull(loops.flat());
  const onHull = (p: Pt) => h.some((q) => Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6);
  const edges: { l: number; a: number }[] = [];
  for (const lp of loops) for (let i = 0; i < lp.length; i++) {
    const a = lp[i], b = lp[(i + 1) % lp.length];
    if (!onHull(a) || !onHull(b)) continue;
    edges.push({ l: hypot(b[0] - a[0], b[1] - a[1]), a: (atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI });
  }
  edges.sort((x, y) => y.l - x.l);
  edges.splice(most);
  const out: number[] = [];
  for (const e of edges) for (let k = 0; k < 4; k++) {
    const a = norm(-e.a + 90 * k);
    if (!out.some((o) => Math.abs(((o - a + 540) % 360) - 180) > 179.5)) out.push(a);
  }
  return out;
}

/** The smallest box area of the shape over the turns that lay a hull edge along an axis. */
function minBoxArea(loops: Pt[][], gap: number): number {
  const pts = loops.flat();
  let best = Infinity;
  for (const a of [0, ...edgeAngles(loops, 8)]) {
    const r = (a * Math.PI) / 180, c = cos(r), s = sin(r);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { const u = x * c - y * s, v = x * s + y * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    best = Math.min(best, (x1 - x0 + gap) * (y1 - y0 + gap));
  }
  return best;
}

// -- pairing prepass ------------------------------------------------------------------------------
// Two copies of a part, one turned (or mirrored) against the other, often take much less room than
// two apart (triangles into a rectangle, an L into an L, a T against a mirrored T). The best pair of a
// part never changes (same drawing, rules and gap), so it is worked out once and kept in this browser.

const PAIR_STORE = "gnezdo.arrangePairs";
let pairCache: Map<string, Pose | null> | null = null;
function pairs(): Map<string, Pose | null> {
  if (!pairCache) {
    pairCache = new Map();
    try {
      const v = JSON.parse(localStorage.getItem(PAIR_STORE) ?? "[]") as [string, Pose | null][];
      for (const [k, p] of v) pairCache.set(k, p);
    } catch { /* none kept */ }
  }
  return pairCache;
}
function keepPairs() {
  try { localStorage.setItem(PAIR_STORE, JSON.stringify([...pairs()].slice(-400))); } catch { /* this session only */ }
}
function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const pairKey = (path: string, r: PartRules, gap: number) => `v4|${hash(path)}|${r.rotations.join(",")}|${r.mirror ? 1 : 0}|${gap}`;

/**
 * The best pair of a part: the second copy's pose against the first (at 0,0, not turned), or null
 * when pairing does not save room. Undefined: not worked out by the deadline (tried again next time).
 */
export function bestPair(path: string, r: PartRules, gap: number, deadline = Infinity): Pose | null | undefined {
  const key = pairKey(path, r, gap);
  const cache = pairs();
  if (cache.has(key)) return cache.get(key)!;
  // only the outline counts: a copy slid against the part from outside never meets its holes (and the
  // holes' many points - circles - made this slow enough to run out of time and never pair)
  const outer = partLoops(path)[0];
  if (!outer?.length) return null;
  path = `M${outer.map((q) => `${q[0]} ${q[1]}`).join("L")}Z`;
  const A = placed(path, { ...ID, partId: "" });
  const ab = A.box;
  // a part alone and a pair are both judged turned the best way (a slanted pair lies straight later)
  const single = minBoxArea(A.loops, gap);
  const K = 16;
  let best: { pose: Pose; area: number }[] = [];
  for (const mirror of r.mirror ? [false, true] : [false]) for (const angle of anglesOf(r, true)) {
    if (performance.now() > deadline) return undefined;
    const B0 = placed(path, { partId: "", x: 0, y: 0, angle, mirror });
    const bb = B0.box;
    for (const axis of ["x", "y"] as const) {
      // the second copy beside the first (right of it / below it), at K places across, slid against it;
      // and lined up with it: ends level or centred (where a copy turned 180° interlocks: trapezoids,
      // L shapes - the K places alone never land exactly there)
      const lo = axis === "x" ? ab.y0 - bb.y1 : ab.x0 - bb.x1, hi = axis === "x" ? ab.y1 - bb.y0 : ab.x1 - bb.x0;
      const [a0, a1, b0, b1] = axis === "x" ? [ab.y0, ab.y1, bb.y0, bb.y1] : [ab.x0, ab.x1, bb.x0, bb.x1];
      const across = [...Array.from({ length: K }, (_, k) => lo + ((k + 0.5) / K) * (hi - lo)), a0 - b0, a1 - b1, (a0 + a1 - b0 - b1) / 2];
      for (const o of across) {
      const far = axis === "x" ? ab.x1 + gap + 2 - bb.x0 : ab.y1 + gap + 2 - bb.y0;
      const pose: Pose = axis === "x" ? { x: far, y: o, angle, mirror } : { x: o, y: far, angle, mirror };
      const B = placed(path, { ...pose, partId: "" });
      const t = slideDistance([B], [A], BIG, gap, axis === "x" ? "left" : "up");
      if (t > (axis === "x" ? ab.x1 - ab.x0 + bb.x1 - bb.x0 : ab.y1 - ab.y0 + bb.y1 - bb.y0) + 2 * gap) continue;   // passes by
      const fin: Pose = axis === "x" ? { ...pose, x: pose.x - t } : { ...pose, y: pose.y - t };
      const area = minBoxArea([...A.loops, ...placed(path, { ...fin, partId: "" }).loops], gap);
      best.push({ pose: fin, area });
      }
    }
    best.sort((a, b) => a.area - b.area);
    best = best.slice(0, 6);
  }
  // worth it only when the pair takes clearly less room than two copies apart; checked on the outlines
  let out: Pose | null = null;
  for (const b of best) {
    if (b.area > 2 * single * 0.92) break;
    if (clearOf([placed(path, { ...b.pose, partId: "" })], [A], BIG, gap)) { out = b.pose; break; }
  }
  cache.set(key, out);
  keepPairs();
  return out;
}

export interface ArrangeInput {
  list: PlacedPart[]; ids: number[];
  pathOf: (id: string) => string | undefined;
  rules: Map<string, PartRules>;
  lengthMm: number; widthMm: number; usable: Box; outline?: Pt[][]; edgeGap: number; gap: number; origin: Origin;
  /** the whole time for it, prepass included [ms] */
  budgetMs?: number;
  /** without the pairing prepass (to compare) */
  noPairs?: boolean;
  /** Common cut (the Manual nest tool): parts that join along their common cut lines, by part id; their
   * copies are arranged as blocks (as big as fit, split evenly, or half that; the tighter wins) */
  common?: Map<string, CommonLayout>;
  /** Parts already joined into common cut blocks (indices into list, all in ids): each moves as one piece */
  blocks?: number[][];
}

/** What the packer places: one part, or a pair of the same part placed as one. */
interface Piece { key: string; partId: string; members: { li: number; rel: Pose }[]; pose0?: Pose }

/** A moment for the page between steps (redraw, pointer), when the last one was over `ms` ago. */
function breather(ms = 50) {
  let at = performance.now();
  return async () => {
    if (performance.now() - at < ms) return;
    // a new task: the browser draws a frame in between when one is due
    await new Promise<void>((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); r(); }; ch.port2.postMessage(0); });
    at = performance.now();
  };
}

/** Runs in steps, giving the page a moment between them (the busy ring turns, the pointer moves). */
export async function arrange(inp: ArrangeInput): Promise<PlacedPart[] | null> {
  const pause = breather();
  const { list, ids, pathOf, lengthMm: L, widthMm: W, usable, outline, edgeGap, gap, origin } = inp;
  const rules = new Map(inp.rules);   // with the rules of the joined blocks added
  const t0 = performance.now(), budget = inp.budgetMs ?? 1500;
  const right = origin.endsWith("right"), bottom = origin.startsWith("bottom");
  // u, v: from the machine's 0,0 inwards
  const toUV = ([x, y]: Pt): Pt => [right ? L - x : x, bottom ? W - y : y];
  const c = Math.max(0.5, Math.sqrt((L * W) / 1.2e6));
  const k = Math.ceil(gap / c) + 1;   // how far the growth reaches [cells]
  const sel = new Set(ids);
  const others = list.filter((_, i) => !sel.has(i));
  const all = ids.filter((i) => pathOf(list[i].partId));
  if (!all.length) return null;
  // blocks already joined (common cut) are pieces of their own; the other parts are chosen one by one
  const blocks = (inp.blocks ?? []).map((b) => b.filter((i) => all.includes(i))).filter((b) => b.length >= 2);
  const inBlock = new Set(blocks.flat());
  const chosen = all.filter((i) => !inBlock.has(i));
  const ruleOf = (id: string) => rules.get(id) ?? { rotations: [90], mirror: false };
  // the time: the prepass a third, but at least 1 s (a pair is worked out once, then remembered: a pair
  // not finished in time was lost and worked out again from the start next time, so a slow part never
  // paired); the packing keeps its two thirds after it, less what the last steps take
  const pairEnd = t0 + Math.max(1000, budget * 0.33);
  const lastSteps = Math.min(budget * 0.15, 60 + 6 * all.length);
  let packEnd = t0 + budget - lastSteps;

  // -- the pieces: every part alone, and (when pairs save room) the parts of a kind two by two -------
  const singles: Piece[] = chosen.map((li) => ({ key: list[li].partId, partId: list[li].partId, members: [{ li, rel: ID }], pose0: list[li] }));
  const byPart = new Map<string, number[]>();
  for (const li of chosen) byPart.set(list[li].partId, [...(byPart.get(list[li].partId) ?? []), li]);
  const kinds = [...byPart].filter(([id, l]) => l.length >= 2 && !inp.common?.has(id)).sort((a, b) => b[1].length - a[1].length);
  const pairOf = new Map<string, Pose>();
  for (const [id] of inp.noPairs ? [] : kinds) {
    await pause();
    const pr = bestPair(pathOf(id)!, ruleOf(id), gap, pairEnd);
    if (pr) pairOf.set(id, pr);
  }
  // pairs that took long (worked out the first time) do not shorten the packing
  packEnd = Math.max(packEnd, performance.now() + budget * 0.67 - lastSteps);
  // the sets of pieces tried: every kind that pairs paired, none paired, and - a pair can be worse in
  // the group than the copies apart (two trapezoids side by side vs stacked) - each kind paired alone
  // and each kind left out; at most 8 sets (they share the time)
  const setOf = (paired: Set<string>): Piece[] => {
    const ps: Piece[] = [];
    for (const [id, l] of byPart) {
      const pr = paired.has(id) ? pairOf.get(id) : undefined;
      let j = 0;
      if (pr) for (; j + 1 < l.length; j += 2) ps.push({ key: `pair:${id}`, partId: id, members: [{ li: l[j], rel: ID }, { li: l[j + 1], rel: pr }] });
      for (; j < l.length; j++) ps.push(singles[chosen.indexOf(l[j])]);
    }
    return ps;
  };
  const sets: Piece[][] = [];
  const pairable = [...pairOf.keys()];
  if (pairable.length) {
    const choices: Set<string>[] = [new Set(pairable)];
    if (pairable.length > 1) {
      for (const id of pairable) choices.push(new Set([id]));
      if (pairable.length > 2) for (const id of pairable) choices.push(new Set(pairable.filter((x) => x !== id)));
    }
    for (const ch of choices.slice(0, 7)) sets.push(setOf(ch));   // the paired sets first
  }
  sets.push(singles);

  // common cut: copies of a kind that joins become blocks; the block sizes take the place of the sets above
  if (inp.common?.size) {
    const uw = usable.x1 - usable.x0, uh = usable.y1 - usable.y0;
    const blockSets: Piece[][] = [];
    const seen = new Set<string>();
    for (const share of [1, 0, 0.5]) {
      const ps: Piece[] = [];
      let sig = "";
      for (const [id, l] of byPart) {
        const lay = inp.common.get(id);
        const sizes = lay ? blockSizes(pathOf(id)!, lay, l.length, uw, uh, share) : [];
        let j = 0;
        for (const [a, b] of sizes) {
          const rels = blockPoses(lay!, a, b);
          ps.push({ key: `cc:${id}:${a}x${b}`, partId: id, members: rels.map((rel, m) => ({ li: l[j + m], rel })) });
          j += rels.length;
          sig += `${id}:${a}x${b};`;
        }
        for (; j < l.length; j++) ps.push(singles[chosen.indexOf(l[j])]);
      }
      if (sig && !seen.has(sig)) { seen.add(sig); blockSets.push(ps); }
    }
    if (blockSets.length) { sets.length = 0; sets.push(...blockSets); }
  }
  // the blocks already joined go into every set as they are (turned only as a whole: the rules of every
  // part in them allow it)
  if (blocks.length) {
    const blockPieces: Piece[] = blocks.map((b) => {
      const back = invert(list[b[0]]);
      const ids = [...new Set(b.map((i) => list[i].partId))];
      const rs = ids.map(ruleOf);
      const id = `blk:${b[0]}`;
      rules.set(id, { ...rs[0], rotations: rs[0].rotations.filter((r) => rs.every((q) => q.rotations.includes(r))), mirror: rs.every((q) => q.mirror) });
      return { key: id, partId: id, members: b.map((li) => ({ li, rel: compose(back, list[li]) })), pose0: list[b[0]] };
    });
    if (!sets.length) sets.push([]);
    for (const set of sets) set.push(...blockPieces);
  }

  // the allowed poses of a piece: its rotations (and mirrored when allowed); a part alone also the pose it has now
  // the allowed poses of a piece: its rotation steps (and mirrored when allowed); a part alone also
  // the pose it has now; and the turns that lay its longest outer edges along the sheet's axes
  const poseCache = new Map<string, { angle: number; mirror: boolean }[]>();
  const poses = (pc: Piece): { angle: number; mirror: boolean }[] => {
    const key = `${pc.key}|${pc.pose0 ? `${norm(pc.pose0.angle)}|${pc.pose0.mirror}` : ""}`;
    const hit = poseCache.get(key);
    if (hit) return hit;
    const r = ruleOf(pc.partId);
    const mirrors = r.mirror ? [false, true] : pc.pose0?.mirror ? [false, true] : [false];
    const out: { angle: number; mirror: boolean }[] = [];
    for (const m of mirrors) {
      if (m && !r.mirror && !pc.pose0?.mirror) continue;
      const angles: number[] = [];
      const add = (a: number) => { if (!angles.some((o) => Math.abs(((o - a + 540) % 360) - 180) > 179.5)) angles.push(a); };
      anglesOf(r).forEach(add);
      if (pc.pose0) add(norm(pc.pose0.angle));
      edgeAngles(loopsOf(pc, 0, m)).forEach(add);
      for (const a of angles) out.push({ angle: a, mirror: m });
    }
    poseCache.set(key, out);
    return out;
  };
  /** The piece's loops at a pose (translation 0), in sheet axes. */
  const loopsOf = (pc: Piece, angle: number, mirror: boolean): Pt[][] =>
    pc.members.flatMap((m) => {
      const f = transform(compose({ x: 0, y: 0, angle, mirror }, m.rel));
      return partLoops(pathOf(list[m.li].partId)!).map((lp) => lp.map(f));
    });

  type Axis = "u" | "v";
  const ab = (axis: Axis, p: Pt): Pt => (axis === "u" ? p : [p[1], p[0]]);
  const bases = new Map<Axis, { na: number; nb: number; occ: Uint8Array; last: Int32Array }>();
  const base = (axis: Axis) => {
    let b = bases.get(axis);
    if (b) return b;
    const [la, lb] = ab(axis, [L, W]);
    const na = Math.ceil(la / c), nb = Math.ceil(lb / c);
    const occ = new Uint8Array(na * nb);
    // outside the usable area (a cell must lie wholly inside)
    const [u0, v0] = toUV([right ? usable.x1 : usable.x0, bottom ? usable.y1 : usable.y0]);
    const [u1, v1] = toUV([right ? usable.x0 : usable.x1, bottom ? usable.y0 : usable.y1]);
    const [a0, b0] = ab(axis, [u0, v0]), [a1, b1] = ab(axis, [u1, v1]);
    for (let r = 0; r < na; r++) for (let q = 0; q < nb; q++)
      if (r * c < a0 - 1e-9 || (r + 1) * c > a1 + 1e-9 || q * c < b0 - 1e-9 || (q + 1) * c > b1 + 1e-9) occ[r * nb + q] = 1;
    if (outline?.length) {
      const m = new Uint8Array(na * nb);
      const lps = outline.map((lp) => lp.map((p) => ab(axis, toUV(p))));
      raster(lps, c, na, nb, m);                 // the material and its edges; free: in it, off the edges
      const edges = new Uint8Array(na * nb);
      for (const lp of lps) for (let i = 0; i < lp.length; i++) {
        const p = lp[i], q = lp[(i + 1) % lp.length];
        const n = Math.max(1, Math.ceil(hypot(q[0] - p[0], q[1] - p[1]) / (c / 3)));
        for (let j = 0; j <= n; j++) {
          const ia = Math.floor((p[0] + ((q[0] - p[0]) * j) / n) / c), ib = Math.floor((p[1] + ((q[1] - p[1]) * j) / n) / c);
          if (ia >= 0 && ia < na && ib >= 0 && ib < nb) edges[ia * nb + ib] = 1;
        }
      }
      const off = new Uint8Array(na * nb);
      for (let i = 0; i < off.length; i++) off[i] = !m[i] || edges[i] ? 1 : 0;
      const g = grow(off, na, nb, edgeGap, c);
      for (let i = 0; i < occ.length; i++) occ[i] |= g[i];
    }
    if (others.length) {
      const m = new Uint8Array(na * nb);
      for (const p of others) {
        const path = pathOf(p.partId);
        if (!path) continue;
        const f = transform(p);
        raster(partLoops(path).map((lp) => lp.map((q) => ab(axis, toUV(f(q))))), c, na, nb, m);
      }
      const g = grow(m, na, nb, gap, c);
      for (let i = 0; i < occ.length; i++) occ[i] |= g[i];
    }
    const last = new Int32Array(na * nb);
    lastTaken(occ, na, nb, last);
    b = { na, nb, occ, last };
    bases.set(axis, b);
    return b;
  };

  const masks = new Map<string, Mask>();
  const maskOf = (axis: Axis, pc: Piece, angle: number, mirror: boolean): Mask => {
    const key = `${axis}|${pc.key}|${angle}|${mirror}`;
    let m = masks.get(key);
    if (m) return m;
    const loops = loopsOf(pc, angle, mirror).map((lp) => lp.map((q) => ab(axis, toUV(q))));
    let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
    for (const lp of loops) for (const [a, b] of lp) { a0 = Math.min(a0, a); b0 = Math.min(b0, b); a1 = Math.max(a1, a); b1 = Math.max(b1, b); }
    const na = Math.floor((a1 - a0) / c) + 1, nb = Math.floor((b1 - b0) / c) + 1;
    const cells = new Uint8Array(na * nb);
    // each part of the piece on its own (two outlines side by side: even-odd stays right per part)
    for (const mem of pc.members) {
      const f = transform(compose({ x: 0, y: 0, angle, mirror }, mem.rel));
      raster(partLoops(pathOf(list[mem.li].partId)!).map((lp) => lp.map((q) => { const [a, b] = ab(axis, toUV(f(q))); return [a - a0, b - b0] as Pt; })), c, na, nb, cells);
    }
    const runs: Int32Array[] = [];
    let area = 0;
    for (let r = 0; r < na; r++) {
      const rr: number[] = [];
      for (let q = 0; q < nb; q++) if (cells[r * nb + q]) {
        let e = q;
        while (e + 1 < nb && cells[r * nb + e + 1]) e++;
        rr.push(q, e);
        area += e - q + 1;
        q = e;
      }
      runs.push(Int32Array.from(rr));
    }
    const DA = na + 2 * k, DB = nb + 2 * k;
    const pad = new Uint8Array(DA * DB);
    for (let r = 0; r < na; r++) for (let q = 0; q < nb; q++) pad[(r + k) * DB + q + k] = cells[r * nb + q];
    m = { na, nb, runs, dil: grow(pad, DA, DB, gap, c), offA: a0, offB: b0, extA: a1 - a0, extB: b1 - b0, angle, mirror, area };
    masks.set(key, m);
    return m;
  };

  /**
   * The lowest a (then b) where the mask meets no taken cell, within b < bLim; with a range, only
   * inside it (cells: a from aLo to aHi, b from bLo).
   */
  const find = (m: Mask, occN: { na: number; nb: number; last: Int32Array }, bLim: number, aLo = 0, aHi = Infinity, bLo = 0): [number, number] | null => {
    const { na, nb, last } = occN;
    const lim = Math.min(bLim, nb);
    for (let ia = Math.max(0, aLo); ia + m.na <= Math.min(na, aHi); ia++) {
      let ib = Math.max(0, bLo);
      while (ib + m.nb <= lim) {
        let jump = -1;
        for (let r = 0; r < m.na && jump < 0; r++) {
          const rr = m.runs[r], row = (ia + r) * nb + ib;
          for (let j = 0; j < rr.length; j += 2) {
            const t = last[row + rr[j + 1]];
            if (t >= ib + rr[j]) { jump = t - rr[j] + 1; break; }
          }
        }
        if (jump < 0) return [ia, ib];
        ib = jump;
      }
    }
    return null;
  };

  const put = (m: Mask, ia: number, ib: number, st: { na: number; nb: number; occ: Uint8Array; last: Int32Array }) => {
    const { na, nb, occ, last } = st;
    const DA = m.na + 2 * k, DB = m.nb + 2 * k;
    const ra = ia - k, rb = ib - k;
    for (let r = 0; r < DA; r++) {
      const row = ra + r;
      if (row < 0 || row >= na) continue;
      let lo = nb, hi = -1;
      for (let q = 0; q < DB; q++) if (m.dil[r * DB + q]) {
        const col = rb + q;
        if (col < 0 || col >= nb) continue;
        occ[row * nb + col] = 1;
        lo = Math.min(lo, col); hi = Math.max(hi, col);
      }
      if (hi < 0) continue;
      let l = lo > 0 ? last[row * nb + lo - 1] : -1;
      for (let col = lo; col < nb; col++) {
        if (occ[row * nb + col]) l = col;
        if (col > hi && last[row * nb + col] === l) break;
        last[row * nb + col] = l;
      }
    }
  };

  // -- what is tried, per set of pieces: both axes, a few orders and bands, two rules -----------------
  type Try = { set: number; axis: Axis; order: number[]; band: number; rule: "near" | "box" };
  const plans = sets.map((pieces) => {
    const sizes = pieces.map((pc) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const lp of loopsOf(pc, 0, false)) for (const [x, y] of lp) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const w = x1 - x0, h = y1 - y0;
      return { w, h, area: (w + gap) * (h + gap) };
    });
    const total = sizes.reduce((s, z) => s + z.area, 0);
    const longest = Math.max(...sizes.map((z) => Math.max(z.w, z.h))) + 2 * c;
    const idx = pieces.map((_, i) => i);
    const orders: number[][] = [
      idx.slice().sort((a, b) => sizes[b].area - sizes[a].area),
      idx.slice().sort((a, b) => Math.max(sizes[b].w, sizes[b].h) - Math.max(sizes[a].w, sizes[a].h)),
      idx.slice().sort((a, b) => Math.min(sizes[b].w, sizes[b].h) - Math.min(sizes[a].w, sizes[a].h)),
    ];
    const side = Math.sqrt(total);
    const bands = [Infinity, side * 0.75, side, side * 1.3, side * 1.8, side * 2.6, longest].filter((b) => b >= longest);
    return { pieces, orders, bands };
  });
  const tries: Try[] = [];
  // the sets take turns, so both are tried even when the time runs short
  for (const rule of ["box", "near"] as const) for (let o = 0; o < 3; o++) for (const band of [0, 2, 1, 3, 4, 5, 6]) for (const axis of ["u", "v"] as Axis[])
    plans.forEach((pl, si) => { if (band < pl.bands.length) tries.push({ set: si, axis, order: pl.orders[o], band: pl.bands[band], rule }); });

  let best: { score: number; far: number; axis: Axis; set: number; at: { m: Mask; ia: number; ib: number }[] } | null = null;
  const run = (t: Try) => {
    const pieces = plans[t.set].pieces;
    const b = base(t.axis);
    const st = { na: b.na, nb: b.nb, occ: b.occ.slice(), last: b.last.slice() };
    const bLim = isFinite(t.band) ? Math.ceil(t.band / c) : b.nb;
    const at: { m: Mask; ia: number; ib: number }[] = new Array(pieces.length);
    let A0 = Infinity, A1 = -Infinity, B0 = Infinity, B1 = -Infinity;
    for (const i of t.order) {
      const pc = pieces[i];
      let pick: { m: Mask; ia: number; ib: number; key: number; key2: number } | null = null;
      // first inside the group's box as it is (holes, gaps between fingers, pockets): it does not grow
      if (isFinite(A0)) {
        const a0 = Math.floor(A0 / c), a1 = Math.ceil(A1 / c) + 1, b0 = Math.floor(B0 / c), b1 = Math.ceil(B1 / c) + 1;
        for (const ps of poses(pc)) {
          const m = maskOf(t.axis, pc, ps.angle, ps.mirror);
          if (m.na > a1 - a0 || m.nb > b1 - b0) continue;
          const f = find(m, st, Math.min(b1, bLim), a0, a1, b0);
          if (!f) continue;
          const key = f[0] + m.na, key2 = f[1] + m.nb;
          if (!pick || key < pick.key || (key === pick.key && key2 < pick.key2)) pick = { m, ia: f[0], ib: f[1], key, key2 };
        }
      }
      if (!pick) for (const ps of poses(pc)) {
        const m = maskOf(t.axis, pc, ps.angle, ps.mirror);
        const f = find(m, st, bLim);
        if (!f) continue;
        // near: the pose that ends nearest 0,0 along a (then b); box: the one that grows the group's box least
        let key = f[0] + m.na, key2 = f[1] + m.nb;
        if (t.rule === "box" && isFinite(A0)) {
          const a0 = Math.min(A0, f[0] * c), a1 = Math.max(A1, f[0] * c + m.extA), b0 = Math.min(B0, f[1] * c), b1 = Math.max(B1, f[1] * c + m.extB);
          key2 = key;
          key = Math.round((a1 - a0) * (b1 - b0));
        }
        if (!pick || key < pick.key || (key === pick.key && key2 < pick.key2)) pick = { m, ia: f[0], ib: f[1], key, key2 };
      }
      if (!pick) return;                       // does not fit within this band
      put(pick.m, pick.ia, pick.ib, st);
      at[i] = pick;
      A0 = Math.min(A0, pick.ia * c); A1 = Math.max(A1, pick.ia * c + pick.m.extA);
      B0 = Math.min(B0, pick.ib * c); B1 = Math.max(B1, pick.ib * c + pick.m.extB);
    }
    const score = Math.round((A1 - A0) * (B1 - B0) / 100), far = t.axis === "u" ? A1 : B1;
    if (!best || score < best.score || (score === best.score && far < best.far)) best = { score, far, axis: t.axis, set: t.set, at };
  };
  // a new run only when it can end in time (a run takes about as long as the last one)
  let last = 0;
  const timed = (t: Try) => { const s = performance.now(); run(t); last = performance.now() - s; };
  // nothing has fitted yet: the search goes on past its time, to 2.5 x the budget, then gives up (no room).
  // Before, it tried every order and band to the end: 10 - 45 s for parts that do not fit the sheet.
  const giveUp = t0 + 2.5 * budget;
  for (const t of tries) { const now = performance.now(); if (best ? now + last > packEnd : now > giveUp) break; await pause(); timed(t); }
  // with time left: shuffled orders
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  while (best && performance.now() + last < packEnd) {
    const si = Math.floor(rnd() * plans.length), pl = plans[si];
    const order = pl.orders[0].slice();
    for (let s = 0; s < Math.max(1, order.length / 3); s++) {
      const a = Math.floor(rnd() * order.length), b2 = Math.min(order.length - 1, a + 1 + Math.floor(rnd() * 3));
      [order[a], order[b2]] = [order[b2], order[a]];
    }
    await pause();
    timed({ set: si, axis: rnd() < 0.5 ? "u" : "v", order, band: pl.bands[Math.floor(rnd() * pl.bands.length)], rule: rnd() < 0.5 ? "box" : "near" });
  }
  const win = best as { axis: Axis; set: number; at: { m: Mask; ia: number; ib: number }[] } | null;
  if (!win) return null;

  // back to the sheet: the piece's lowest a, b goes to the cell; its parts follow
  const out = list.slice();
  const placedIdx: number[] = [];
  // the parts of a common cut block move together in the last step (they share their lines)
  const unitOf = new Map<number, number[]>();
  plans[win.set].pieces.forEach((pc, j) => {
    const a = win.at[j];
    if (!a) return;
    if (pc.key.startsWith("cc:") || pc.key.startsWith("blk:")) { const lis = pc.members.map((m) => m.li); for (const li of lis) unitOf.set(li, lis); }
    const da = a.ia * c - a.m.offA, db = a.ib * c - a.m.offB;
    const [du, dv] = win.axis === "u" ? [da, db] : [db, da];
    const pose: Pose = { x: right ? -du : du, y: bottom ? -dv : dv, angle: a.m.angle, mirror: a.m.mirror };
    for (const mem of pc.members) {
      out[mem.li] = { ...list[mem.li], ...compose(pose, mem.rel) };
      placedIdx.push(mem.li);
    }
  });

  // the cells' slack: each part slid towards 0,0 on its outline (across the band first, then along)
  const geoOf = (i: number) => { const path = pathOf(out[i].partId); return path ? placed(path, out[i]) : null; };
  const geos = out.map((_, i) => geoOf(i));
  const toA: Dir = right ? "right" : "left", toB: Dir = bottom ? "down" : "up";
  const dirs: Dir[] = win.axis === "u" ? [toB, toA] : [toA, toB];
  const order = placedIdx.slice().sort((p, q) => {
    const gp = geos[p]!.box, gq = geos[q]!.box;
    return (right ? -gp.x1 : gp.x0) + (bottom ? -gp.y1 : gp.y0) - ((right ? -gq.x1 : gq.x0) + (bottom ? -gq.y1 : gq.y0));
  });
  for (let round = 0; round < 2; round++) for (const i of order) {
    const unit = unitOf.get(i) ?? [i];
    if (unit[0] !== i && unitOf.has(i)) continue;      // a block moves once, with its first part
    for (const d of dirs) {
      const me = unit.map((u) => geos[u]).filter((g): g is Placed => !!g);
      if (!me.length) continue;
      const rest = geos.filter((g, j): g is Placed => !unit.includes(j) && !!g);
      const t = slideDistance(me, rest, usable, gap, d, outline, edgeGap);
      if (t < 0.3) continue;
      const [dx, dy] = d === "up" ? [0, -t] : d === "down" ? [0, t] : d === "left" ? [-t, 0] : [t, 0];
      for (const u of unit) { out[u] = { ...out[u], x: out[u].x + dx, y: out[u].y + dy }; geos[u] = geoOf(u); }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Arrange again: the search goes on from the layout the parts have now (ruin and recreate). A few
// parts, most of all those that make the group's box as big as it is, are taken out and put back
// in the best place left (inside the box first, any allowed turn); the change stays when the box
// gets smaller. Again and again while there is time; each time with other picks. On a grid of the
// group's own window (finer cells than over the whole sheet).
// ---------------------------------------------------------------------------------------------

export async function arrangeAgain(inp: ArrangeInput & { round: number }): Promise<PlacedPart[]> {
  const { list, ids, pathOf, rules, lengthMm: L, widthMm: W, usable, outline, edgeGap, gap, origin } = inp;
  const pause = breather();
  const t0 = performance.now(), end = t0 + (inp.budgetMs ?? 1500) - Math.min(150, 40 + 4 * ids.length);
  const right = origin.endsWith("right"), bottom = origin.startsWith("bottom");
  const toUV = ([x, y]: Pt): Pt => [right ? L - x : x, bottom ? W - y : y];
  const chosen = ids.filter((i) => pathOf(list[i].partId));
  if (chosen.length < 2) return list;
  const sel = new Set(chosen);
  const ruleOf = (id: string) => rules.get(id) ?? { rotations: [90], mirror: false };
  const loopsUV = (p: PlacedPart) => { const f = transform(p); return partLoops(pathOf(p.partId)!).map((lp) => lp.map((q) => toUV(f(q)))); };
  const boxOf = (lps: Pt[][]) => {
    let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
    for (const lp of lps) for (const [a, b] of lp) { a0 = Math.min(a0, a); b0 = Math.min(b0, b); a1 = Math.max(a1, a); b1 = Math.max(b1, b); }
    return { a0, b0, a1, b1 };
  };

  // the window: the group's box and some room around it, inside the usable area
  const cur = chosen.map((li) => ({ li, loops: loopsUV(list[li]) }));
  const G = cur.reduce((u, q) => { const b = boxOf(q.loops); return { a0: Math.min(u.a0, b.a0), b0: Math.min(u.b0, b.b0), a1: Math.max(u.a1, b.a1), b1: Math.max(u.b1, b.b1) }; },
    { a0: Infinity, b0: Infinity, a1: -Infinity, b1: -Infinity });
  const big = Math.max(...cur.map((q) => { const b = boxOf(q.loops); return Math.max(b.a1 - b.a0, b.b1 - b.b0); }));
  const margin = Math.max(0.25 * Math.max(G.a1 - G.a0, G.b1 - G.b0), big);
  const [ua0, va0] = toUV([right ? usable.x1 : usable.x0, bottom ? usable.y1 : usable.y0]);
  const [ua1, va1] = toUV([right ? usable.x0 : usable.x1, bottom ? usable.y0 : usable.y1]);
  const wa0 = Math.max(ua0, G.a0 - margin), wb0 = Math.max(va0, G.b0 - margin);
  const wa1 = Math.min(ua1, G.a1 + margin), wb1 = Math.min(va1, G.b1 + margin);
  const c = Math.max(0.4, Math.sqrt(((wa1 - wa0) * (wb1 - wb0)) / 0.5e6));
  const k = Math.ceil(gap / c) + 1;
  const na = Math.max(1, Math.ceil((wa1 - wa0) / c)), nb = Math.max(1, Math.ceil((wb1 - wb0) / c));
  const loc = (lps: Pt[][]) => lps.map((lp) => lp.map(([a, b]): Pt => [a - wa0, b - wb0]));

  // what does not move: outside the usable area, the sheet's outline, the other parts (grown by the gap)
  const base = new Uint8Array(na * nb);
  for (let r = 0; r < na; r++) for (let q = 0; q < nb; q++) {
    const a = wa0 + r * c, b = wb0 + q * c;
    if (a < ua0 - 1e-9 || a + c > ua1 + 1e-9 || b < va0 - 1e-9 || b + c > va1 + 1e-9) base[r * nb + q] = 1;
  }
  if (outline?.length) {
    const m = new Uint8Array(na * nb), e = new Uint8Array(na * nb);
    const lps = loc(outline.map((lp) => lp.map((p) => toUV(p))));
    raster(lps, c, na, nb, m);
    for (const lp of lps) for (let i = 0; i < lp.length; i++) {
      const p = lp[i], q = lp[(i + 1) % lp.length];
      const n = Math.max(1, Math.ceil(hypot(q[0] - p[0], q[1] - p[1]) / (c / 3)));
      for (let j = 0; j <= n; j++) {
        const ia = Math.floor((p[0] + ((q[0] - p[0]) * j) / n) / c), ib = Math.floor((p[1] + ((q[1] - p[1]) * j) / n) / c);
        if (ia >= 0 && ia < na && ib >= 0 && ib < nb) e[ia * nb + ib] = 1;
      }
    }
    const off = new Uint8Array(na * nb);
    for (let i = 0; i < off.length; i++) off[i] = !m[i] || e[i] ? 1 : 0;
    const g = grow(off, na, nb, edgeGap, c);
    for (let i = 0; i < base.length; i++) base[i] |= g[i];
  }
  {
    const m = new Uint8Array(na * nb);
    list.forEach((p, i) => {
      if (sel.has(i) || !pathOf(p.partId)) return;
      const lps = loopsUV(p), b = boxOf(lps);
      if (b.a1 < wa0 - gap || b.a0 > wa1 + gap || b.b1 < wb0 - gap || b.b0 > wb1 + gap) return;
      raster(loc(lps), c, na, nb, m);
    });
    const g = grow(m, na, nb, gap, c);
    for (let i = 0; i < base.length; i++) base[i] |= g[i];
  }

  /** The cells a shape takes, grown by the gap (indices into the window grid), from its loops in window mm. */
  const footprint = (lps: Pt[][]): Int32Array => {
    const b = boxOf(lps);
    const r0 = Math.max(0, Math.floor(b.a0 / c) - k - 1), r1 = Math.min(na - 1, Math.ceil(b.a1 / c) + k + 1);
    const q0 = Math.max(0, Math.floor(b.b0 / c) - k - 1), q1 = Math.min(nb - 1, Math.ceil(b.b1 / c) + k + 1);
    const ha = r1 - r0 + 1, hb = q1 - q0 + 1;
    if (ha <= 0 || hb <= 0) return new Int32Array(0);
    const m = new Uint8Array(ha * hb);
    raster(lps.map((lp) => lp.map(([a, bb]): Pt => [a - r0 * c, bb - q0 * c])), c, ha, hb, m);
    const g = grow(m, ha, hb, gap, c);
    const out: number[] = [];
    for (let r = 0; r < ha; r++) for (let q = 0; q < hb; q++) if (g[r * hb + q]) out.push((r + r0) * nb + q + q0);
    return Int32Array.from(out);
  };

  // the masks of the parts in their poses (window grid; translation 0: lowest a, b at the cell corner)
  type M = { na: number; nb: number; runs: Int32Array[]; dil: Uint8Array; offA: number; offB: number; extA: number; extB: number; angle: number; mirror: boolean };
  const masks = new Map<string, M>();
  const maskOf = (id: string, angle: number, mirror: boolean): M => {
    const key = `${id}|${angle}|${mirror}`;
    let m = masks.get(key);
    if (m) return m;
    const f = transform({ x: 0, y: 0, angle, mirror });
    const lps = partLoops(pathOf(id)!).map((lp) => lp.map((q) => toUV(f(q))));
    const b = boxOf(lps);
    const mna = Math.floor((b.a1 - b.a0) / c) + 1, mnb = Math.floor((b.b1 - b.b0) / c) + 1;
    const cells = new Uint8Array(mna * mnb);
    raster(lps.map((lp) => lp.map(([a, bb]): Pt => [a - b.a0, bb - b.b0])), c, mna, mnb, cells);
    const runs: Int32Array[] = [];
    for (let r = 0; r < mna; r++) {
      const rr: number[] = [];
      for (let q = 0; q < mnb; q++) if (cells[r * mnb + q]) { let e = q; while (e + 1 < mnb && cells[r * mnb + e + 1]) e++; rr.push(q, e); q = e; }
      runs.push(Int32Array.from(rr));
    }
    const DA = mna + 2 * k, DB = mnb + 2 * k, pad = new Uint8Array(DA * DB);
    for (let r = 0; r < mna; r++) for (let q = 0; q < mnb; q++) pad[(r + k) * DB + q + k] = cells[r * mnb + q];
    m = { na: mna, nb: mnb, runs, dil: grow(pad, DA, DB, gap, c), offA: b.a0, offB: b.b0, extA: b.a1 - b.a0, extB: b.b1 - b.b0, angle, mirror };
    masks.set(key, m);
    return m;
  };
  const maskFoot = (m: M, ia: number, ib: number): Int32Array => {
    const DA = m.na + 2 * k, DB = m.nb + 2 * k, out: number[] = [];
    for (let r = 0; r < DA; r++) { const row = ia - k + r; if (row < 0 || row >= na) continue;
      for (let q = 0; q < DB; q++) { const col = ib - k + q; if (col < 0 || col >= nb || !m.dil[r * DB + q]) continue; out.push(row * nb + col); } }
    return Int32Array.from(out);
  };
  const posesOf = (p: PlacedPart) => {
    const r = ruleOf(p.partId), out: { angle: number; mirror: boolean }[] = [];
    for (const mir of r.mirror || p.mirror ? [false, true] : [false]) {
      if (mir && !r.mirror && !p.mirror) continue;
      const angles: number[] = [];
      const add = (a: number) => { if (!angles.some((o) => Math.abs(((o - a + 540) % 360) - 180) > 179.5)) angles.push(a); };
      anglesOf(r).forEach(add);
      add(norm(p.angle));
      const f = transform({ x: 0, y: 0, angle: 0, mirror: mir });
      edgeAngles(partLoops(pathOf(p.partId)!).map((lp) => lp.map(f))).forEach(add);
      for (const a of angles) out.push({ angle: a, mirror: mir });
    }
    return out;
  };

  // the layout as it is: each part's cells and its box (window mm)
  type S = { foot: Int32Array; box: { a0: number; b0: number; a1: number; b1: number }; at?: { m: M; ia: number; ib: number } };
  let state: S[] = cur.map((q) => { const l = loc(q.loops); return { foot: footprint(l), box: boxOf(l) }; });
  const areaOf = (st: S[]) => {
    let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
    let sum = 0;
    for (const s of st) { a0 = Math.min(a0, s.box.a0); b0 = Math.min(b0, s.box.b0); a1 = Math.max(a1, s.box.a1); b1 = Math.max(b1, s.box.b1); sum += s.box.a1 + s.box.b1; }
    // far: how far the parts reach from 0,0 together (a step that keeps the box but packs tighter counts too)
    return { area: (a1 - a0) * (b1 - b0), far: sum, a0, b0, a1, b1 };
  };
  let now = areaOf(state);
  const occ = new Uint8Array(na * nb), last = new Int32Array(na * nb);

  const find = (m: M, bHi: number, aLo = 0, aHi = Infinity, bLo = 0): [number, number] | null => {
    const lim = Math.min(bHi, nb);
    for (let ia = Math.max(0, aLo); ia + m.na <= Math.min(na, aHi); ia++) {
      let ib = Math.max(0, bLo);
      while (ib + m.nb <= lim) {
        let jump = -1;
        for (let r = 0; r < m.na && jump < 0; r++) {
          const rr = m.runs[r], row = (ia + r) * nb + ib;
          for (let j = 0; j < rr.length; j += 2) { const t = last[row + rr[j + 1]]; if (t >= ib + rr[j]) { jump = t - rr[j] + 1; break; } }
        }
        if (jump < 0) return [ia, ib];
        ib = jump;
      }
    }
    return null;
  };
  const take = (foot: Int32Array) => {
    let lo = na, hi = -1;
    for (const i of foot) { occ[i] = 1; const r = (i / nb) | 0; lo = Math.min(lo, r); hi = Math.max(hi, r); }
    for (let r = lo; r <= hi; r++) { let l = -1; for (let q = 0; q < nb; q++) { if (occ[r * nb + q]) l = q; last[r * nb + q] = l; } }
  };

  let seed = 977 + 7919 * inp.round;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let improved = false, sideways = false;
  while (performance.now() < end) {
    await pause();
    // what to take out: one part that makes the box as big as it is (on its far sides), and up to two near it
    const n = state.length;
    const edge = state.map((_, i) => i).filter((i) => state[i].box.a1 >= now.a1 - c || state[i].box.b1 >= now.b1 - c);
    const pick = new Set<number>([edge.length && rnd() < 0.8 ? edge[Math.floor(rnd() * edge.length)] : Math.floor(rnd() * n)]);
    const extra = Math.floor(rnd() * 3);
    const p0 = [...pick][0], cx = (state[p0].box.a0 + state[p0].box.a1) / 2, cy = (state[p0].box.b0 + state[p0].box.b1) / 2;
    const near = state.map((s, i) => ({ i, d: hypot((s.box.a0 + s.box.a1) / 2 - cx, (s.box.b0 + s.box.b1) / 2 - cy) })).filter((q) => q.i !== p0).sort((x, y) => x.d - y.d);
    for (let j = 0; j < extra && j < near.length; j++) pick.add(near[Math.floor(rnd() * Math.min(near.length, 4))].i);
    // the rest stays where it is
    occ.set(base);
    const keep = state.filter((_, i) => !pick.has(i));
    for (const s of keep) for (const i of s.foot) occ[i] = 1;
    lastTaken(occ, na, nb, last);
    let box = areaOf(keep.length ? keep : [state[p0]]);
    const trial = state.slice();
    let ok = true;
    const order = [...pick].sort((x, y) => (state[y].box.a1 - state[y].box.a0) * (state[y].box.b1 - state[y].box.b0) - (state[x].box.a1 - state[x].box.a0) * (state[x].box.b1 - state[x].box.b0) || rnd() - 0.5);
    for (const i of order) {
      const p = list[chosen[i]];
      let best: { m: M; ia: number; ib: number; key: number; key2: number } | null = null;
      const ca0 = Math.floor(box.a0 / c), ca1 = Math.ceil(box.a1 / c) + 1, cb0 = Math.floor(box.b0 / c), cb1 = Math.ceil(box.b1 / c) + 1;
      const ps = posesOf(p);
      for (const pose of ps) {      // inside the box of what is there first
        const m = maskOf(p.partId, pose.angle, pose.mirror);
        if (m.na > ca1 - ca0 || m.nb > cb1 - cb0) continue;
        const f = find(m, cb1, ca0, ca1, cb0);
        if (f && (!best || f[0] + m.na < best.key || (f[0] + m.na === best.key && f[1] + m.nb < best.key2))) best = { m, ia: f[0], ib: f[1], key: f[0] + m.na, key2: f[1] + m.nb };
      }
      if (!best) for (const pose of ps) {
        const m = maskOf(p.partId, pose.angle, pose.mirror);
        const f = find(m, nb);
        if (!f) continue;
        const a0 = Math.min(box.a0, f[0] * c), a1 = Math.max(box.a1, f[0] * c + m.extA), b0 = Math.min(box.b0, f[1] * c), b1 = Math.max(box.b1, f[1] * c + m.extB);
        const key = (a1 - a0) * (b1 - b0), key2 = a1 + b1;
        if (!best || key < best.key || (key === best.key && key2 < best.key2)) best = { m, ia: f[0], ib: f[1], key, key2 };
      }
      if (!best) { ok = false; break; }
      const foot = maskFoot(best.m, best.ia, best.ib);
      take(foot);
      const b = { a0: best.ia * c, b0: best.ib * c, a1: best.ia * c + best.m.extA, b1: best.ib * c + best.m.extB };
      trial[i] = { foot, box: b, at: { m: best.m, ia: best.ia, ib: best.ib } };
      box = { ...box, a0: Math.min(box.a0, b.a0), b0: Math.min(box.b0, b.b0), a1: Math.max(box.a1, b.a1), b1: Math.max(box.b1, b.b1), area: 0, far: 0 };
    }
    if (!ok) continue;
    const t = areaOf(trial);
    const same = Math.abs(t.area - now.area) <= now.area * 1e-4;
    if ((t.area < now.area && !same) || (same && t.far < now.far - c)) {
      if (!same) improved = true;
      state = trial; now = t;
      if (same) sideways = true;
    }
  }
  if (!improved && !sideways) return list;

  // back to the sheet: the parts that moved go to their cells; then slid towards 0,0 on their outlines
  const out = list.slice();
  state.forEach((s, i) => {
    if (!s.at) return;
    const li = chosen[i], { m, ia, ib } = s.at;
    const du = wa0 + ia * c - m.offA, dv = wb0 + ib * c - m.offB;
    out[li] = { ...list[li], angle: m.angle, mirror: m.mirror, x: right ? -du : du, y: bottom ? -dv : dv };
  });
  const geoOf = (i: number) => { const path = pathOf(out[i].partId); return path ? placed(path, out[i]) : null; };
  const geos = out.map((_, i) => geoOf(i));
  const dirs: Dir[] = [bottom ? "down" : "up", right ? "right" : "left"];
  for (let round = 0; round < 2; round++) for (const i of chosen) for (const d of dirs) {
    const me = geos[i];
    if (!me) continue;
    const t = slideDistance([me], geos.filter((g, j): g is Placed => j !== i && !!g), usable, gap, d, outline, edgeGap);
    if (t < 0.3) continue;
    const [dx, dy] = d === "up" ? [0, -t] : d === "down" ? [0, t] : d === "left" ? [-t, 0] : [t, 0];
    out[i] = { ...out[i], x: out[i].x + dx, y: out[i].y + dy };
    geos[i] = geoOf(i);
  }
  const area = (l: PlacedPart[]) => { const u = unionBox(chosen.map((li) => geos[li] && l === out ? geos[li]!.box : placed(pathOf(l[li].partId)!, l[li]).box)); return (u.x1 - u.x0) * (u.y1 - u.y0); };
  return area(out) < area(list) * 0.999 ? out : list;
}

// ------------------------------------------------------------------ COMMON CUT: ONE PART, LAID OUT DIRECTLY

/**
 * Common cut on copies of one part only: no search, the layout is known. A grid of the part (marked on
 * all sides) as one block (columns × rows taking all the copies; when no grid takes them exactly, full
 * rows and the rest as a row of their own, the part gap apart), rows (two opposite lines) or pairs (one
 * line) side by side the part gap apart; packed from the area's corner nearest 0,0, turned 90° when that
 * takes more and the part may turn. Instant and with no limit on the copies.
 * The new list; { room } when the area takes fewer copies than these (that many); null when other parts
 * are in the way (Arrange's search does it then).
 */
export function commonFill(inp: {
  list: PlacedPart[]; ids: number[]; path: string; lay: CommonLayout; rules: PartRules;
  area: Box; gap: number; origin: Origin; others: Box[];
  /** the block as near this shape (the selection's box, w x h) as it goes; missing: long rows */
  shape?: { w: number; h: number };
}): (PlacedPart[] & { alone?: number }) | { room: number } | null {
  const { list, ids, path, lay, rules, area, gap, origin, others, shape } = inp;
  // how far the arrangement's proportions are from the shape the parts were in (0: the same)
  const offOf = (places: { u: Unit; x: number; y: number }[]) => {
    if (!shape || shape.w <= 0 || shape.h <= 0) return 0;
    const bw = Math.max(...places.map((p) => p.x + w(p.u))), bh = Math.max(...places.map((p) => p.y + h(p.u)));
    return Math.abs(Math.log((bw / Math.max(1e-6, bh)) / (shape.w / shape.h)));
  };
  const n = ids.length;
  const outer = partLoops(path)[0] ?? [];
  if (n < 2 || !outer.length) return null;
  const aw = area.x1 - area.x0, ah = area.y1 - area.y0;
  const turns = [0, ...(rules.rotations.some((r) => r > 0 && 90 % r === 0) ? [90] : [])];
  const boxOf = (poses: Pose[]): Box => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of poses) { const f = transform(p); for (const q of outer) { const [x, y] = f(q); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
    return { x0, y0, x1, y1 };
  };
  type Unit = { poses: Pose[]; box: Box };
  const unit = (a: number, b: number, angle: number): Unit => {
    const poses = (a * b === 1 ? [{ x: 0, y: 0, angle: 0, mirror: false }] : blockPoses(lay, a, b)).map((rel) => compose({ x: 0, y: 0, angle, mirror: false }, rel));
    return { poses, box: boxOf(poses) };
  };
  const w = (u: Unit) => u.box.x1 - u.box.x0, h = (u: Unit) => u.box.y1 - u.box.y0;
  const fits = (u: Unit) => w(u) <= aw + 1e-6 && h(u) <= ah + 1e-6;
  /** the units on shelves (rows of units along x, the part gap apart): their places, or null */
  const shelves = (units: Unit[]): { u: Unit; x: number; y: number }[] | null => {
    const out: { u: Unit; x: number; y: number }[] = [];
    let x = 0, y = 0, rowH = 0;
    for (const [i, u] of units.entries()) {
      if (!fits(u)) return null;
      // Keep the shape: the rest row under the block (4 + 4 + 4 + 1 stays so), not beside it
      if (x > 0 && (x + w(u) > aw + 1e-6 || (shape && i > 0))) { x = 0; y += rowH + gap; rowH = 0; }
      if (y + h(u) > ah + 1e-6) return null;
      out.push({ u, x, y });
      x += w(u) + gap; rowH = Math.max(rowH, h(u));
    }
    return out;
  };
  let best: { places: { u: Unit; x: number; y: number }[]; exact: boolean; off: number } | null = null;
  let room = 0;
  for (const angle of turns) {
    const tries: { units: Unit[]; exact: boolean }[] = [];
    if (lay.kind === "grid" || lay.across) {
      // copies along the block's first direction (a) and its second (b), as many as fit each way
      let amax = 0;
      while (amax < n && fits(unit(amax + 1, 1, angle))) amax++;
      let bmax = 0;
      while (bmax < n && fits(unit(1, bmax + 1, angle))) bmax++;
      room = Math.max(room, amax * bmax);
      // a grid that takes them all exactly; else full rows and the rest as a row of their own. The
      // lowest first: long rows along the sheet (fewer rows to cut)
      const cand: { units: Unit[]; exact: boolean; h: number }[] = [];
      for (let a = 1; a <= Math.min(amax, n); a++) {
        const rows = Math.floor(n / a), rest = n - rows * a;
        if (rows < 1 || rows > bmax || a * rows < 2) continue;
        const units = [unit(a, rows, angle), ...(rest >= 2 ? [unit(rest, 1, angle)] : rest === 1 ? [unit(1, 1, angle)] : [])];
        // chains of turned copies: an even number along them (whole cells: a triangle's squares)
        cand.push({ units, exact: !rest, h: h(units[0]) + (rest ? 1e6 : 0) + (lay.kind === "chain" && a % 2 ? 1e5 : 0) });
      }
      cand.sort((x, y) => x.h - y.h);
      tries.push(...cand);
    } else {
      // rows (or chains) as long as fit; pairs: the pair
      const size = lay.kind === "pair" ? 2 : (() => { let a = 1; while (a < n && fits(unit(a + 1, 1, angle))) a++; return a; })();
      if (size < 2) continue;
      const units: Unit[] = [];
      let left = n;
      while (left >= size) { units.push(unit(size, 1, angle)); left -= size; }
      if (left >= 2) units.push(unit(left, 1, angle)); else if (left === 1) units.push(unit(1, 1, angle));
      tries.push({ units, exact: !left });
      const per = Math.floor(aw / (w(units[0]) + gap) + 1e-9) * Math.floor(ah / (h(units[0]) + gap) + 1e-9);
      room = Math.max(room, Math.max(1, per) * size);
    }
    for (const t of tries) {
      const places = shelves(t.units);
      if (!places) continue;
      // Keep the shape: the arrangement (block and rest) nearest the parts' shape, in either turn; an exact
      // grid only before a not exact one of about the same shape. Long rows: the first exact one
      const o = shape ? offOf(places) : 0;
      const better = !best || (shape ? o < best.off - 0.05 || (Math.abs(o - best.off) <= 0.05 && t.exact && !best.exact) : t.exact && !best.exact);
      if (better) best = { places, exact: t.exact, off: o };
      if (t.exact && !shape) break;
    }
  }
  if (!best) return { room: Math.min(room, n - 1) };
  // to the area's corner nearest 0,0
  const right = origin.endsWith("right"), bottom = origin.startsWith("bottom");
  const out = list.slice();
  let k = 0;
  for (const { u, x, y } of best.places) {
    const tx = right ? area.x1 - x - w(u) : area.x0 + x, ty = bottom ? area.y1 - y - h(u) : area.y0 + y;
    const at: Pose = { x: tx - u.box.x0, y: ty - u.box.y0, angle: 0, mirror: false };
    for (const rel of u.poses) {
      const p = compose(at, rel), i = ids[k++];
      out[i] = { ...unlocked(list[i]), x: p.x, y: p.y, angle: norm(p.angle), mirror: p.mirror };
    }
  }
  // other parts in the way: no
  for (let j = 0; j < k; j++) {
    const b = boxOf([out[ids[j]]]);
    if (others.some((o) => b.x0 < o.x1 + gap - 1e-6 && b.x1 > o.x0 - gap + 1e-6 && b.y0 < o.y1 + gap - 1e-6 && b.y1 > o.y0 - gap + 1e-6)) return null;
  }
  // a copy left over on its own (13 = 4 × 3 + 1): not joined, the part gap from the block (said so)
  return Object.assign(out, { alone: best.places.filter((p) => p.u.poses.length === 1).length });
}
