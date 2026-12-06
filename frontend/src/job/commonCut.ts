// Common cut in Manual nest: parts whose marked common cut lines (importer, Common cut tool) lie on
// each other, a kerf apart, share that line: it is cut once. Here: the lines of a part on a sheet,
// which placed parts share a line (they may come closer than the part gap there), where a dragged
// part snaps to share one, and the blocks Arrange makes of copies of a part (as the auto nest does,
// nestprep/commoncut.py).
import { api } from "../api/api";
import { commonEdgesOf, type PlacedPart } from "./nest";
import { partLoops, pointIn, transform, type Pt } from "./manualGeom";
import { atan2, cos, hypot, sin } from "./detMath";

/** A marked line of a part (part frame: the thumbnail path's, y down) with its outward normal. */
export interface CommonEdge { a: Pt; b: Pt; n: Pt; len: number }

const MIN_EDGE = 10;

const edgeCache = new Map<string, { at: number; lines: Promise<[number, number, number, number][]> }>();
/** A part's common cut lines when it has the Common cut nesting rule ticked (else none). Looked up
 * again after a minute: the rule or the drawing may have been changed meanwhile (part properties). */
export function partCommonLines(partId: string): Promise<[number, number, number, number][]> {
  let r = edgeCache.get(partId);
  if (!r || Date.now() - r.at > 60_000) {
    r = { at: Date.now(), lines: api.part(partId).then((d) => (d.commonCut ? commonEdgesOf(partId) : []), () => []) };
    edgeCache.set(partId, r);
  }
  return r.lines;
}

/** The lines with their outward normals (lines that are not on the part's outside are left out). */
export function commonEdges(path: string, lines: [number, number, number, number][]): CommonEdge[] {
  const outer = partLoops(path)[0];
  if (!outer) return [];
  const out: CommonEdge[] = [];
  for (const [x1, y1, x2, y2] of lines) {
    const len = hypot(x2 - x1, y2 - y1);
    if (len < MIN_EDGE) continue;
    const d: Pt = [(x2 - x1) / len, (y2 - y1) / len];
    let n: Pt = [d[1], -d[0]];
    const m: Pt = [(x1 + x2) / 2, (y1 + y2) / 2];
    const inA = pointIn(outer, m[0] + n[0] * 0.3, m[1] + n[1] * 0.3), inB = pointIn(outer, m[0] - n[0] * 0.3, m[1] - n[1] * 0.3);
    if (inA === inB) continue;            // a window's edge, or not on the outline
    if (inA) n = [-n[0], -n[1]];
    out.push({ a: [x1, y1], b: [x2, y2], n, len });
  }
  return out;
}

/** The part's lines on the sheet. */
export function placedEdges(p: Pick<PlacedPart, "x" | "y" | "angle" | "mirror">, edges: CommonEdge[]): CommonEdge[] {
  const f = transform(p);
  const g = transform({ x: 0, y: 0, angle: p.angle, mirror: p.mirror });
  return edges.map((e) => ({ a: f(e.a), b: f(e.b), n: g(e.n), len: e.len }));
}

const dot = (p: Pt, q: Pt) => p[0] * q[0] + p[1] * q[1];

/**
 * Where two lines face each other: parallel, normals opposite, `sep` apart across (from e's line
 * to f's, along e's normal) and overlapping along e by `over` mm (from t0 to t1 along e).
 */
function facing(e: CommonEdge, f: CommonEdge): { sep: number; over: number; t0: number; t1: number } | null {
  if (dot(e.n, f.n) > -0.9995) return null;
  const d: Pt = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len];
  const sep = dot([f.a[0] - e.a[0], f.a[1] - e.a[1]], e.n);
  const fa = dot([f.a[0] - e.a[0], f.a[1] - e.a[1]], d), fb = dot([f.b[0] - e.a[0], f.b[1] - e.a[1]], d);
  const t0 = Math.max(0, Math.min(fa, fb)), t1 = Math.min(e.len, Math.max(fa, fb));
  return { sep, over: t1 - t0, t0, t1 };
}

/**
 * Placed parts that share a common cut line (the pair may be closer than the part gap), and the
 * shared lines (sheet frame) to draw. Lines within `kerf` + a little, overlapping by 1 mm or more.
 */
export function sharedLines(parts: { edges: CommonEdge[]; box: { x0: number; y0: number; x1: number; y1: number } }[], kerf: number):
  { pairs: Set<string>; lines: [Pt, Pt][] } {
  const pairs = new Set<string>();
  const lines: [Pt, Pt][] = [];
  const tol = 0.25;
  for (let i = 0; i < parts.length; i++) {
    const A = parts[i];
    if (!A.edges.length) continue;
    for (let j = i + 1; j < parts.length; j++) {
      const B = parts[j];
      if (!B.edges.length) continue;
      if (A.box.x0 > B.box.x1 + kerf + 1 || B.box.x0 > A.box.x1 + kerf + 1 || A.box.y0 > B.box.y1 + kerf + 1 || B.box.y0 > A.box.y1 + kerf + 1) continue;
      for (const e of A.edges) for (const f of B.edges) {
        const r = facing(e, f);
        if (!r || r.over < 1 || r.sep < -0.05 || r.sep > kerf + tol) continue;
        pairs.add(`${i}|${j}`);
        const d: Pt = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len];
        const h = r.sep / 2;
        const p0: Pt = [e.a[0] + d[0] * r.t0 + e.n[0] * h, e.a[1] + d[1] * r.t0 + e.n[1] * h];
        const p1: Pt = [e.a[0] + d[0] * r.t1 + e.n[0] * h, e.a[1] + d[1] * r.t1 + e.n[1] * h];
        lines.push([p0, p1]);
      }
    }
  }
  return { pairs, lines };
}

/**
 * Snap while dragging: the move [dx, dy] that brings one of the moving lines onto a line of a
 * still part, `kerf` apart (and their ends together when they are near), when one is within
 * `reach` mm; null: nothing near.
 */
export function snapMove(moving: CommonEdge[], still: CommonEdge[], kerf: number, reach: number): [number, number] | null {
  let best: { d: number; v: [number, number] } | null = null;
  for (const e of still) for (const f of moving) {
    const r = facing(e, f);
    if (!r || r.over <= 0) continue;
    const across = kerf - r.sep;                 // along e.n: f is moved to sep = kerf
    if (Math.abs(across) > reach) continue;
    let v: [number, number] = [e.n[0] * across, e.n[1] * across];
    // ends near each other: lined up too
    const d: Pt = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len];
    const fa = dot([f.a[0] - e.a[0], f.a[1] - e.a[1]], d), fb = dot([f.b[0] - e.a[0], f.b[1] - e.a[1]], d);
    let along = Infinity;
    for (const fe of [fa, fb]) for (const ee of [0, e.len]) if (Math.abs(ee - fe) < Math.abs(along)) along = ee - fe;
    if (Math.abs(along) <= reach) v = [v[0] + d[0] * along, v[1] + d[1] * along];
    const dist = Math.abs(across) + (Math.abs(along) <= reach ? Math.abs(along) * 0.5 : 0);
    if (!best || dist < best.d) best = { d: dist, v };
  }
  return best?.v ?? null;
}

// -- blocks for Arrange ------------------------------------------------------------------------

export type Pose = { x: number; y: number; angle: number; mirror: boolean };
const ID: Pose = { x: 0, y: 0, angle: 0, mirror: false };

/**
 * How copies of a part join: a row (one shift), a grid (two shifts), a chain (every other copy turned 180
 * degrees, sharing one marked line and then another: trapezoids, triangles; t1 the turned copy, t2 the
 * shift from a copy to the next one the same way round) or a pair turned 180 degrees.
 */
export interface CommonLayout {
  kind: "row" | "grid" | "chain" | "pair"; t1: Pose; t2?: Pose;
  /** grid: every other row steps back by t1 times this (1 or -1), so the block stands upright, not leaning
   *  (hexagons); none: each row moves on by t2 */
  zig?: number;
  /** chain: the shift from a chain to the next one beside it, sharing lines (right triangles: squares in
   * columns, a column joined to the next across the legs); none: chains stand alone */
  across?: Pose;
}

function samples(loops: Pt[][], step = 2): Pt[] {
  const out: Pt[] = [];
  for (const lp of loops) for (let i = 0; i < lp.length; i++) {
    const a = lp[i], b = lp[(i + 1) % lp.length];
    const n = Math.max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return out;
}

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy || 1e-18;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

/** Copy B (at pose) keeps the gap from copy A (at 0) except within the gap of the shared line; never inside it. */
function clear(path: string, pose: Pose, gap: number, shared?: [Pt, Pt], onlyOverlap = false): boolean {
  const loops = partLoops(path);
  const f = transform(pose);
  const A = loops, B = loops.map((lp) => lp.map(f));
  const inMat = (L: Pt[][], x: number, y: number) => pointIn(L[0], x, y) && !L.slice(1).some((h) => pointIn(h, x, y));
  for (const [P, Q] of [[A, B], [B, A]] as [Pt[][], Pt[][]][]) {
    let pts = samples(P);
    if (shared) pts = pts.filter((p) => segDist(p, shared[0], shared[1]) > gap + 0.05);
    const step = Math.max(1, Math.floor(pts.length / 400));
    for (let i = 0; i < pts.length; i += step) if (inMat(Q, pts[i][0], pts[i][1])) return false;
    if (onlyOverlap) continue;
    const qs = samples(Q, 1);
    for (const p of pts) for (const q of qs) if (Math.abs(p[0] - q[0]) < gap && Math.abs(p[1] - q[1]) < gap && hypot(p[0] - q[0], p[1] - q[1]) < gap - 0.6) return false;
  }
  return true;
}

/** The smallest rectangle (at any angle) around copies of the part at these poses: its area. */
function blockRect(path: string, poses: Pose[]): number {
  const outer = partLoops(path)[0] ?? [];
  const pts: Pt[] = [];
  for (const p of poses) { const f = transform(p); for (const q of outer) pts.push(f(q)); }
  // the smallest rectangle has a side along an edge of the points' hull: try each edge's direction
  const dirs = new Set<number>();
  for (let k = 0; k < poses.length; k++) for (let i = 0; i < outer.length; i++) {
    const a = pts[k * outer.length + i], b = pts[k * outer.length + ((i + 1) % outer.length)];
    if (hypot(b[0] - a[0], b[1] - a[1]) > 0.5) dirs.add(Math.round(((atan2(b[1] - a[1], b[0] - a[0]) % Math.PI) + Math.PI) % Math.PI * 1000) / 1000);
  }
  if (!dirs.size) dirs.add(0);
  let best = Infinity;
  for (const t of dirs) {
    const c = cos(t), s = sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of pts) { const u = x * c + y * s, v = -x * s + y * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    best = Math.min(best, (u1 - u0) * (v1 - v0));
  }
  return best;
}

const layoutCache = new Map<string, CommonLayout | null>();
/** How copies of the part join along its common cut lines (null: they do not). */
export function commonLayout(path: string, edges: CommonEdge[], kerf: number, gap: number): CommonLayout | null {
  const key = `${path}|${JSON.stringify(edges.map((e) => [e.a, e.b]))}|${kerf}|${gap}`;
  if (layoutCache.has(key)) return layoutCache.get(key)!;
  const shifts: { t: Pose; len: number }[] = [];
  for (const e1 of edges) for (const e2 of edges) {
    if (e1 === e2 || Math.abs(e1.len - e2.len) > 0.5 || dot(e1.n, e2.n) > -0.999) continue;
    const m1: Pt = [(e1.a[0] + e1.b[0]) / 2, (e1.a[1] + e1.b[1]) / 2], m2: Pt = [(e2.a[0] + e2.b[0]) / 2, (e2.a[1] + e2.b[1]) / 2];
    const t: Pose = { x: m1[0] - m2[0] + e1.n[0] * kerf, y: m1[1] - m2[1] + e1.n[1] * kerf, angle: 0, mirror: false };
    const d: Pt = [(e1.b[0] - e1.a[0]) / e1.len, (e1.b[1] - e1.a[1]) / e1.len];
    if (Math.abs((m2[0] + t.x - m1[0]) * d[0] + (m2[1] + t.y - m1[1]) * d[1]) > 0.5) continue;
    if (shifts.some((s) => (Math.abs(s.t.x - t.x) < 0.01 && Math.abs(s.t.y - t.y) < 0.01) || (Math.abs(s.t.x + t.x) < 0.01 && Math.abs(s.t.y + t.y) < 0.01))) continue;
    if (clear(path, t, gap, [e1.a, e1.b]) && clear(path, { ...t, x: 2 * t.x, y: 2 * t.y }, gap)) shifts.push({ t, len: e1.len });
  }
  // the longest lines first; of lines as long, the shift that runs along x or y (rows square to the sheet:
  // a hexagon's rows across, not up a slant)
  const slant = (t: { x: number; y: number }) => Math.min(Math.abs(t.x), Math.abs(t.y)) / (hypot(t.x, t.y) || 1);
  shifts.sort((p, q) => (Math.abs(q.len - p.len) > 0.5 ? q.len - p.len : slant(p.t) - slant(q.t)));
  let out: CommonLayout | null = null;
  if (shifts.length) {
    const s1 = shifts[0].t;
    const s2 = shifts.slice(1).find(({ t }) => Math.abs(s1.x * t.y - s1.y * t.x) > 1e-6
      && [1, -1].every((k) => clear(path, { x: s1.x + k * t.x, y: s1.y + k * t.y, angle: 0, mirror: false }, gap, undefined, true)));
    out = s2 ? { kind: "grid", t1: s1, t2: s2.t } : { kind: "row", t1: s1 };
    // hexagons (and the like): the second shift goes half a copy along the rows, so a grid of them leans (a
    // parallelogram); when the rows can also join half a copy the other way (a third shift), every other
    // row steps back: the block stands upright (a rectangle with stepped sides)
    if (s2) {
      const t2 = s2.t, p = (t2.x * s1.x + t2.y * s1.y) / (s1.x * s1.x + s1.y * s1.y);
      if (Math.abs(Math.abs(2 * p) - 1) < 0.02) {
        const c = -Math.round(2 * p);
        const t3 = { x: t2.x + c * s1.x, y: t2.y + c * s1.y };
        if (shifts.some(({ t }) => (Math.abs(t.x - t3.x) < 0.05 && Math.abs(t.y - t3.y) < 0.05) || (Math.abs(t.x + t3.x) < 0.05 && Math.abs(t.y + t3.y) < 0.05))) out.zig = c;
      }
    }
  } else {
    // turned 180 degrees about a marked line's middle: a pair; two such lines: a chain of any length
    const mid = (e: CommonEdge): Pt => [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
    const turn = (e: CommonEdge): Pose => ({ x: 2 * mid(e)[0] + e.n[0] * kerf, y: 2 * mid(e)[1] + e.n[1] * kerf, angle: 180, mirror: false });
    const turns = edges.slice().sort((p, q) => q.len - p.len).filter((e) => clear(path, turn(e), gap, [e.a, e.b]));
    // the tightest chain wins (a block of 4 in the smallest rectangle), not the longest lines: a
    // trapezoid with every line marked chains along its slanted sides, side by side, rather than
    // turning about its long and short sides into a tall stack
    let best: { l: CommonLayout; rect: number } | null = null;
    for (const e1 of turns) for (const e2 of turns) {
      if (e1 === e2) continue;
      // the next copy the same way round: two half turns, one about each line
      const m1 = mid(e1), m2 = mid(e2);
      const T0: Pt = [2 * (m1[0] - m2[0]) + (e1.n[0] - e2.n[0]) * kerf, 2 * (m1[1] - m2[1]) + (e1.n[1] - e2.n[1]) * kerf];
      // the turned copy may slide along e1 (it still shares it): by as much as makes the copies the same
      // way round stack straight across e2, not stepping sideways a little each time (a right triangle
      // turned about its long side: the kerf there moves the turned copy 0.14 mm sideways per square)
      const d1: Pt = [(e1.b[0] - e1.a[0]) / e1.len, (e1.b[1] - e1.a[1]) / e1.len], d2: Pt = [(e2.b[0] - e2.a[0]) / e2.len, (e2.b[1] - e2.a[1]) / e2.len];
      const slides = [0];
      if (Math.abs(dot(d1, d2)) > 0.1) {
        const s = -dot(T0, d2) / dot(d1, d2);
        if (Math.abs(s) > 1e-4 && Math.abs(s) <= Math.min(2, e1.len / 4)) slides.unshift(s);
      }
      for (const s of slides) {
        const T: Pose = { x: T0[0] + s * d1[0], y: T0[1] + s * d1[1], angle: 0, mirror: false };
        if (hypot(T.x, T.y) < 1) continue;
        const t1 = { ...turn(e1), x: turn(e1).x + s * d1[0], y: turn(e1).y + s * d1[1] };
        // copies that do not share a line keep the gap: one and the next the same way round (T; it may
        // touch the first at the end of e1, as triangles in a row do at their base corners), one and the
        // turned copy after that (t1 + T); the neighbours share e1 / e2 (checked with the turns)
        const ok = (s === 0 || clear(path, t1, gap, [e1.a, e1.b])) && clear(path, T, gap, [e1.a, e1.b]) && clear(path, { ...t1, x: t1.x + T.x, y: t1.y + T.y }, gap);
        if (!ok) continue;
        const l: CommonLayout = { kind: "chain", t1, t2: T };
        // the tightest block; of blocks as tight, the chain that runs along x or y (equilateral triangles in
        // rows across the sheet, not up a slant)
        const rect = blockRect(path, blockPoses(l, 4));
        const tie = 0.005 * (best?.rect ?? 0);
        if (!best || rect < best.rect - tie || (rect <= best.rect + tie && slant(T) < slant(best.l.t2!) - 1e-3)) best = { l, rect };
        break;
      }
    }
    // chains side by side, sharing lines too: a grid of chains
    if (best) {
      const across = chainAcross(path, edges, kerf, best.l);
      if (across) best.l.across = across;
    }
    // no chain: the tightest pair
    const pair = turns.map((e) => ({ l: { kind: "pair", t1: turn(e) } as CommonLayout, rect: blockRect(path, [ID, turn(e)]) }))
      .reduce<{ l: CommonLayout; rect: number } | null>((p, q) => (!p || q.rect < p.rect - 0.5 ? q : p), null);
    out = best?.l ?? pair?.l ?? null;
  }
  layoutCache.set(key, out);
  return out;
}

/** Copies at these poses: does any overlap another (a point of one inside the other)? Touching is fine. */
function overlapAny(path: string, A: Pose[], B: Pose[]): boolean {
  const loops = partLoops(path);
  const placed = (ps: Pose[]) => ps.map((p) => {
    const L = loops.map((lp) => lp.map(transform(p)));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of L[0] ?? []) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { L, pts: samples(L), box: { x0, y0, x1, y1 } };
  });
  const inMat = (L: Pt[][], x: number, y: number) => pointIn(L[0], x, y) && !L.slice(1).some((h) => pointIn(h, x, y));
  const PA = placed(A), PB = placed(B);
  for (const p of PA) for (const q of PB) {
    if (p.box.x0 > q.box.x1 || q.box.x0 > p.box.x1 || p.box.y0 > q.box.y1 || q.box.y0 > p.box.y1) continue;
    for (const [P, Q] of [[p, q], [q, p]]) for (const [x, y] of P.pts) if (inMat(Q.L, x, y)) return true;
  }
  return false;
}

/**
 * The shift that puts a chain beside another, sharing lines with it (null: none). Edges of a copy and of
 * its turned neighbour facing the other way, the same length, a kerf apart. When those lines run along
 * the chain, the chain beside slides along them to stand square to the first (columns side by side,
 * not stepping up).
 */
function chainAcross(path: string, edges: CommonEdge[], kerf: number, l: CommonLayout): Pose | null {
  const T = l.t2!, TT = T.x * T.x + T.y * T.y;
  const E = [...placedEdges(ID, edges), ...placedEdges(l.t1, edges)];
  const col = blockPoses(l, 6);
  const shiftAll = (ps: Pose[], S: Pt) => ps.map((p) => ({ ...p, x: p.x + S[0], y: p.y + S[1] }));
  const tried: Pt[] = [];
  let best: { S: Pt; len: number } | null = null;
  for (const e1 of E) for (const e2 of E) {
    if (Math.abs(e1.len - e2.len) > 0.5 || dot(e1.n, e2.n) > -0.999) continue;
    const d1: Pt = [(e1.b[0] - e1.a[0]) / e1.len, (e1.b[1] - e1.a[1]) / e1.len];
    let S: Pt = [(e1.a[0] + e1.b[0] - e2.a[0] - e2.b[0]) / 2 + e1.n[0] * kerf, (e1.a[1] + e1.b[1] - e2.a[1] - e2.b[1]) / 2 + e1.n[1] * kerf];
    if (Math.abs(d1[0] * T.y - d1[1] * T.x) / Math.sqrt(TT) < 0.02) { const k = dot(S, [T.x, T.y]) / TT; S = [S[0] - k * T.x, S[1] - k * T.y]; }
    if (Math.abs(S[0] * T.y - S[1] * T.x) < 1e-3 * Math.sqrt(TT) || hypot(S[0], S[1]) < 1) continue;
    if (tried.some((t) => (Math.abs(t[0] - S[0]) < 0.01 && Math.abs(t[1] - S[1]) < 0.01) || (Math.abs(t[0] + S[0]) < 0.01 && Math.abs(t[1] + S[1]) < 0.01))) continue;
    tried.push(S);
    // the chains share lines (1 mm or more of each line facing), and do not overlap
    const right = shiftAll(col, S);
    const A = col.flatMap((p) => placedEdges(p, edges)), B = right.flatMap((p) => placedEdges(p, edges));
    let shared = 0;
    for (const e of A) for (const f of B) { const r = facing(e, f); if (r && r.over >= 1 && Math.abs(r.sep - kerf) < 0.02) shared += r.over; }
    if (shared < e1.len) continue;
    if (overlapAny(path, col, right) || overlapAny(path, col, shiftAll(col, [2 * S[0], 2 * S[1]]))) continue;
    if (!best || shared > best.len + 0.5) best = { S, len: shared };
  }
  return best ? { x: best.S[0], y: best.S[1], angle: 0, mirror: false } : null;
}

/** The copies of an a (x b) block, in the first copy's frame. */
export function blockPoses(l: CommonLayout, a: number, b = 1): Pose[] {
  if (l.kind === "pair") return [ID, l.t1];
  if (l.kind === "chain") {
    const T = l.t2!, S = l.across ?? ID;
    const out: Pose[] = [];
    for (let j = 0; j < (l.across ? b : 1); j++) for (let i = 0; i < a; i++) {
      const k = Math.floor(i / 2);
      out.push(i % 2 ? { ...l.t1, x: l.t1.x + k * T.x + j * S.x, y: l.t1.y + k * T.y + j * S.y } : { x: k * T.x + j * S.x, y: k * T.y + j * S.y, angle: 0, mirror: false });
    }
    return out;
  }
  const t2 = l.t2 ?? ID;
  const out: Pose[] = [];
  for (let j = 0; j < (l.kind === "grid" ? b : 1); j++) {
    const k = j * (l.kind === "grid" ? 1 : 0), back = l.zig ? l.zig * Math.floor(j / 2) : 0;
    for (let i = 0; i < a; i++)
      out.push({ x: (i + back) * l.t1.x + k * t2.x, y: (i + back) * l.t1.y + k * t2.y, angle: 0, mirror: false });
  }
  return out;
}

/**
 * Blocks for k copies of a part that fit a w x h area (either way round): [a, b] per block, the
 * biggest blocks first; `share` of the biggest block that fits sets their size (1: as big as fits;
 * 0: the copies split evenly into as few blocks as fit: 8 copies when 5 fit make 4 + 4, not 5 + 3).
 */
export function blockSizes(path: string, l: CommonLayout, k: number, w: number, h: number, share: number): [number, number][] {
  const loops = partLoops(path);
  const size = (a: number, b: number) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of blockPoses(l, a, b)) { const f = transform(p); for (const q of loops[0] ?? []) { const [x, y] = f(q); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
    return [x1 - x0, y1 - y0];
  };
  const fits = (a: number, b: number) => { const [bw, bh] = size(a, b); return (bw <= w && bh <= h) || (bh <= w && bw <= h); };
  let sizes: [number, number][] = [];
  if (l.kind === "pair") sizes = k >= 2 && fits(2, 1) ? [[2, 1]] : [];
  else {
    for (let b = 1; b <= (l.kind === "grid" || l.across ? k : 1); b++) for (let a = 1; a * b <= k; a++) {
      if (a * b < 2) continue;
      if (!fits(a, b)) break;
      sizes.push([a, b]);
    }
  }
  if (!sizes.length) return [];
  const kmax = Math.max(...sizes.map(([a, b]) => a * b));
  const best = (n: number): [number, number] | null => {
    const c = sizes.filter(([a, b]) => a * b <= n);
    if (!c.length) return null;
    const sq = ([a, b]: [number, number]) => { const [bw, bh] = size(a, b); return Math.max(bw, bh) / Math.max(1e-9, Math.min(bw, bh)); };
    return c.reduce((p, q) => (q[0] * q[1] > p[0] * p[1] || (q[0] * q[1] === p[0] * p[1] && sq(q) < sq(p)) ? q : p));
  };
  const first = best(Math.max(2, share > 0 ? Math.ceil(kmax * share) : Math.ceil(k / Math.ceil(k / kmax))));
  if (!first) return [];
  const out: [number, number][] = [];
  let left = k;
  const n = first[0] * first[1];
  while (left >= n) { out.push(first); left -= n; }
  if (left >= 2) { const r = best(left); if (r) out.push(r); }
  return out;
}
