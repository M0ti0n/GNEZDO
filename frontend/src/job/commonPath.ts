// Common cut in the cut path (Process -> Auto cut): parts nested a kerf apart along their marked
// common cut lines (job/commonCut.ts) make a block. A block is cut as: every member's tracing, open
// cuts and holes, then each shared line once along the middle of the kerf gap (no kerf compensation,
// pierced outside the block where the line reaches its edge), then one outline around the whole
// block. Scrap the members close in (a ring of parts) is cut before the shared lines, as a hole.

import { sharedLines, type CommonEdge } from "./commonCut";
import type { CommonLead } from "./leads";
import { pointIn, type Box, type Pt } from "./manualGeom";
import { cos, hypot, sin } from "./detMath";

export interface CommonBlock {
  /** the parts' indexes (sheet.parts) */
  members: number[];
  /** the shared lines, sheet frame, merged where they continue each other */
  lines: [Pt, Pt][];
  /** the block's outline(s), sheet frame, in the members' outline sense */
  outer: Pt[][];
  /** scrap the members close in (holes of the block), the other sense */
  inner: Pt[][];
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const len = (a: Pt) => hypot(a[0], a[1]);
const area2 = (lp: Pt[]) => lp.reduce((s, p, i) => { const q = lp[(i + 1) % lp.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);

function distSeg(p: Pt, a: Pt, b: Pt): number {
  const d = sub(b, a), L2 = dot(d, d);
  const t = L2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / L2)) : 0;
  return len(sub(p, add(a, mul(d, t))));
}
const distLine = (p: Pt, a: Pt, b: Pt) => { const d = sub(b, a), L = len(d) || 1; return Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / L; };

/** Shared lines that continue each other (a row or grid of parts) become one line. */
function mergeLines(lines: [Pt, Pt][], kerf: number): [Pt, Pt][] {
  const out = lines.map((l) => [l[0], l[1]] as [Pt, Pt]);
  let again = true;
  while (again) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length && !again; j++) {
      const [a, b] = out[i], [c, d] = out[j];
      const u = sub(b, a), L = len(u);
      if (L < 1e-6) continue;
      const e: Pt = [u[0] / L, u[1] / L];
      const v = sub(d, c), Lv = len(v) || 1;
      if (Math.abs(e[0] * v[1] - e[1] * v[0]) / Lv > 1e-3) continue;        // not parallel
      if (distLine(c, a, b) > 0.2 || distLine(d, a, b) > 0.2) continue;       // not on one line
      const ts = [0, L, dot(sub(c, a), e), dot(sub(d, a), e)];
      const lo1 = 0, hi1 = L, lo2 = Math.min(ts[2], ts[3]), hi2 = Math.max(ts[2], ts[3]);
      if (lo2 > hi1 + kerf + 0.5 || lo1 > hi2 + kerf + 0.5) continue;        // apart
      const lo = Math.min(...ts), hi = Math.max(...ts);
      out[i] = [add(a, mul(e, lo)), add(a, mul(e, hi))];
      out.splice(j, 1);
      again = true;
    }
  }
  return out;
}

/** A member's outline without what lies on the shared lines: the pieces left, in outline order. */
function piecesOf(loop: Pt[], lines: [Pt, Pt][], half: number): Pt[][] | null {
  const tol = half + 0.3;
  // split the outline where a shared line starts or ends along an edge lying on it
  const pts: Pt[] = [];
  const n = loop.length;
  for (let k = 0; k < n; k++) {
    const a = loop[k], b = loop[(k + 1) % n];
    pts.push(a);
    const d = sub(b, a), L = len(d);
    if (L < 1e-6) continue;
    const ts: number[] = [];
    for (const [p, q] of lines) {
      if (distLine(a, p, q) > tol || distLine(b, p, q) > tol) continue;
      for (const e of [p, q]) { const t = dot(sub(e, a), d) / (L * L); if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
    }
    ts.sort((x, y) => x - y).forEach((t) => pts.push(add(a, mul(d, t))));
  }
  const m = pts.length;
  const shared = pts.map((a, k) => {
    const b = pts[(k + 1) % m];
    const mid = mul(add(a, b), 0.5);
    return lines.some(([p, q]) => distLine(a, p, q) <= tol && distLine(b, p, q) <= tol && distSeg(mid, p, q) <= tol);
  });
  if (!shared.some((s) => s)) return null;
  // start after a shared edge: every piece runs between two shared edges
  const s0 = shared.findIndex((s, k) => s && !shared[(k + 1) % m]);
  if (s0 < 0) return [];   // the whole outline is shared
  const out: Pt[][] = [];
  let cur: Pt[] | null = null;
  for (let c = 1; c <= m; c++) {
    const k = (s0 + c) % m;
    if (shared[k]) { if (cur) { cur.push(pts[k]); out.push(cur); cur = null; } continue; }
    if (!cur) cur = [pts[k]];
    else cur.push(pts[k]);
  }
  if (cur) { cur.push(pts[(s0 + 1) % m]); out.push(cur); }
  return out;
}

/** The pieces joined across the kerf gaps into closed loops (null: they do not close). */
function joinPieces(pieces: Pt[][], kerf: number): Pt[][] | null {
  const left = pieces.filter((p) => p.length > 1).slice();
  const loops: Pt[][] = [];
  const reach = kerf + 0.8;
  while (left.length) {
    let loop = left.shift()!.slice();
    for (let guard = 0; guard < 10000; guard++) {
      const end = loop[loop.length - 1];
      if (len(sub(end, loop[0])) <= reach && loop.length > 2) break;   // closed
      let k = -1, best = Infinity;
      left.forEach((p, j) => { const d = len(sub(p[0], end)); if (d < best) { best = d; k = j; } });
      if (k < 0 || best > reach) return null;
      loop = loop.concat(left.splice(k, 1)[0]);
    }
    if (len(sub(loop[loop.length - 1], loop[0])) < 1e-6) loop.pop();
    loops.push(loop);
  }
  return loops;
}

/**
 * The blocks of the sheet: parts (outline, sheet frame, all in one sense) whose common cut lines lie
 * a kerf apart. Parts in no block are left out; a block whose outline does not close is left out too
 * (its parts are then cut one by one).
 */
export function commonBlocks(parts: { i: number; outer: Pt[]; box: Box; edges: CommonEdge[] }[], kerf: number): CommonBlock[] {
  const withEdges = parts.filter((p) => p.edges.length && p.outer.length > 2);
  const parent = new Map<number, number>(withEdges.map((p) => [p.i, p.i]));
  const find = (x: number): number => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
  const pairLines = new Map<string, [Pt, Pt][]>();
  for (let a = 0; a < withEdges.length; a++) for (let b = a + 1; b < withEdges.length; b++) {
    const A = withEdges[a], B = withEdges[b];
    const s = sharedLines([{ edges: A.edges, box: A.box }, { edges: B.edges, box: B.box }], kerf);
    if (!s.lines.length) continue;
    pairLines.set(`${A.i}|${B.i}`, s.lines);
    parent.set(find(A.i), find(B.i));
  }
  const groups = new Map<number, number[]>();
  for (const p of withEdges) { const r = find(p.i); groups.set(r, [...(groups.get(r) ?? []), p.i]); }
  const by = new Map(withEdges.map((p) => [p.i, p]));
  const out: CommonBlock[] = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const set = new Set(members);
    const raw: [Pt, Pt][] = [];
    for (const [k, ls] of pairLines) { const [x, y] = k.split("|").map(Number); if (set.has(x) && set.has(y)) raw.push(...ls); }
    const pieces: Pt[][] = [];
    let ok = true;
    for (const i of members) {
      const pc = piecesOf(by.get(i)!.outer, raw, kerf / 2);
      if (!pc) { ok = false; break; }
      pieces.push(...pc);
    }
    const loops = ok ? joinPieces(pieces, kerf) : null;
    if (!loops || !loops.length) continue;
    const sense = Math.sign(area2(by.get(members[0])!.outer));
    out.push({
      members,
      lines: mergeLines(raw, kerf),
      outer: loops.filter((lp) => Math.sign(area2(lp)) === sense),
      inner: loops.filter((lp) => Math.sign(area2(lp)) !== sense),
    });
  }
  return out;
}

/**
 * A shared line as it is cut: from the end that reaches the block's edge, out past the other end when
 * that one reaches the edge too. Leads (`type`): in line or at an angle (`angIn` / `angOut` degrees
 * from the line), pierced outside the block `ext` mm away; "none": pierced on the line's end.
 * `inside(p)`: p is in a member (not scrap). The end nearer `near` first when both reach the edge.
 */
export function sharedLineCut(l: [Pt, Pt], inside: (p: Pt) => boolean, near: Pt, ext: number, extOut: number, kerf: number,
  type: CommonLead = "inline", angIn = 45, angOut = 45): { pts: Pt[]; leadIn: Pt[]; leadOut: Pt[] } {
  const [a, b] = l;
  const d = sub(b, a), L = len(d) || 1, e: Pt = [d[0] / L, d[1] / L];
  const beyond = kerf / 2 + 0.6;
  const openA = !inside(add(a, mul(e, -beyond))), openB = !inside(add(b, mul(e, beyond)));
  let s = a, t = b, u = e, so = openA, to = openB;
  if ((openB && !openA) || (openA === openB && len(sub(b, near)) < len(sub(a, near)))) { s = b; t = a; u = mul(e, -1); so = openB; to = openA; }
  if (type === "none") return { pts: [s, t], leadIn: [], leadOut: [] };
  // at an angle: to the side where the pierce is not in a part (left of the line when both are free)
  const n: Pt = [-u[1], u[0]];
  const ai = (Math.min(85, Math.max(5, angIn)) * Math.PI) / 180, ao = (Math.min(85, Math.max(5, angOut)) * Math.PI) / 180;
  const dirIn = (side: number): Pt => type === "angled" ? add(mul(u, -cos(ai)), mul(n, side * sin(ai))) : mul(u, -1);
  const dirOut = (side: number): Pt => type === "angled" ? add(mul(u, cos(ao)), mul(n, side * sin(ao))) : u;
  const sideIn = !inside(add(s, mul(dirIn(1), ext))) ? 1 : -1, sideOut = !inside(add(t, mul(dirOut(1), extOut))) ? 1 : -1;
  return {
    pts: [s, t],
    leadIn: so && ext > 0 ? [add(s, mul(dirIn(sideIn), ext)), s] : [],
    leadOut: to && extOut > 0 ? [t, add(t, mul(dirOut(sideOut), extOut))] : [],
  };
}

// ------------------------------------------------------------------ SNAKE (Auto cut → Common cut → Snake)
//
// A block that is a full grid of equal rectangles can be cut row by row instead of in straight lines
// across it: the row's holes, then one path through the row (down a side, along the bottom of one part,
// up between it and the next, along the top of the next, ...), which frees the parts one after another;
// the next row comes back the other way. The lines along the rows are cut half by one row's path, half
// by the next one's; the outer edge's halves no path takes are cut on their own, the first row's before
// its path, the last row's after it. Everything is cut on the kerf as nested (the shared lines down the
// middle of the kerf gap, the block's edge half a kerf out): no compensation by the control.

/** One step of a block cut as a snake: a row's insides (holes, open cuts, tracing), or a cut. */
export type SnakeStep =
  | { kind: "insides"; members: number[] }
  | { kind: "cut"; pts: Pt[]; leadIn: Pt[]; leadOut: Pt[]; frees: number[] };

/**
 * The snake for a block (null: not a full grid of equal sharp-cornered rectangles a kerf apart: it is cut
 * as a grid of lines). `outerOf`: a member's outline (sheet frame). `near`: where the head is (the row and the end
 * nearest it first). `ext` / `extOut`: the lead-in / lead-out outside the block (0: none). `sweep`: the cut
 * rule's direction (a unit vector to the side the cut starts on: rows square to it, the first one there).
 */
export function snakePlan(members: number[], outerOf: (i: number) => Pt[], kerf: number, near: Pt, ext: number, extOut: number, sweep?: Pt): SnakeStep[] | null {
  if (members.length < 2) return null;
  const first = outerOf(members[0]);
  if (first.length < 3) return null;
  // the grid's own axes: along the first member's longest edge
  let dir: Pt = [1, 0], best = 0;
  for (let k = 0; k < first.length; k++) {
    const d = sub(first[(k + 1) % first.length], first[k]), L = len(d);
    if (L > best + 1e-9) { best = L; dir = [d[0] / L, d[1] / L]; }
  }
  const U = dir, V: Pt = [-dir[1], dir[0]];
  const loc = (p: Pt): Pt => [dot(p, U), dot(p, V)];
  const world = (q: Pt): Pt => add(mul(U, q[0]), mul(V, q[1]));
  type R = { i: number; x0: number; x1: number; y0: number; y1: number };
  const rs: R[] = [];
  for (const i of members) {
    const lp = outerOf(i).map(loc);
    if (lp.length < 3) return null;
    const xs = lp.map((q) => q[0]), ys = lp.map((q) => q[1]);
    const r: R = { i, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const box = (r.x1 - r.x0) * (r.y1 - r.y0);
    if (Math.abs(Math.abs(area2(lp)) / 2 - box) > box * 0.002 + 0.5) return null;   // not a rectangle
    // sharp corners only: each corner of its box is a point of the outline, and every point lies on the
    // box's edges (rounded or chamfered corners: the straight lines would cut them square, so not a snake)
    const on = (q: Pt) => Math.min(Math.abs(q[0] - r.x0), Math.abs(q[0] - r.x1), Math.abs(q[1] - r.y0), Math.abs(q[1] - r.y1)) <= 0.05;
    if (!lp.every(on)) return null;
    for (const c of [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]] as Pt[]) if (!lp.some((q) => len(sub(q, c)) <= 0.05)) return null;
    rs.push(r);
  }
  const w = rs[0].x1 - rs[0].x0, h = rs[0].y1 - rs[0].y0;
  if (rs.some((r) => Math.abs(r.x1 - r.x0 - w) > 0.1 || Math.abs(r.y1 - r.y0 - h) > 0.1)) return null;
  const levels = (vs: number[]) => {
    const out: number[] = [];
    for (const v of [...vs].sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 0.2) out.push(v);
    return out;
  };
  const cx = levels(rs.map((r) => r.x0)), cy = levels(rs.map((r) => r.y0));
  if (cx.length * cy.length !== rs.length) return null;
  const at = (v: number, ls: number[]) => ls.findIndex((l) => Math.abs(l - v) <= 0.2);
  const cell = new Map<string, number>();
  for (const r of rs) {
    const c = at(r.x0, cx), rr = at(r.y0, cy);
    if (c < 0 || rr < 0 || cell.has(`${rr},${c}`)) return null;
    cell.set(`${rr},${c}`, r.i);
  }
  for (let k = 1; k < cx.length; k++) if (Math.abs(cx[k] - cx[k - 1] - w - kerf) > 0.3) return null;
  for (let k = 1; k < cy.length; k++) if (Math.abs(cy[k] - cy[k - 1] - h - kerf) > 0.3) return null;
  // the lines: the block's edges half a kerf out, the shared ones down the middle of the gap
  const bound = (ls: number[], size: number) => [ls[0] - kerf / 2, ...ls.slice(1).map((l) => l - kerf / 2), ls[ls.length - 1] + size + kerf / 2];
  const xb = bound(cx, w), yb = bound(cy, h);
  // rows along the block's longer side (with a sweep: across it, the first row on the side it points to);
  // a = along the rows, b = across
  const along = sweep ? Math.abs(dot(U, sweep)) <= Math.abs(dot(V, sweep)) : xb[xb.length - 1] - xb[0] >= yb[yb.length - 1] - yb[0];
  const ab = along ? xb : yb, bb = along ? yb : xb;
  const C = ab.length - 1, Rn = bb.length - 1;
  const P = (a: number, b: number): Pt => world(along ? [a, b] : [b, a]);
  const memberAt = (row: number, col: number) => cell.get(along ? `${row},${col}` : `${col},${row}`)!;
  const nl = loc(near), na = along ? nl[0] : nl[1], nb = along ? nl[1] : nl[0];
  // rows from the end nearest the head; lines L_0..L_R in that order
  const down = sweep ? dot(along ? V : U, sweep) < 0 : Math.abs(nb - bb[0]) <= Math.abs(nb - bb[Rn]);
  const L = (j: number) => bb[down ? j : Rn - j];
  const rowOf = (t: number) => (down ? t : Rn - 1 - t);
  const out = Math.sign(L(0) - L(1));                 // from the first row out across its first line
  // what is cut: the lines' cells (line j, column c) and the cross lines (row t, boundary k)
  const cutL = Array.from({ length: Rn + 1 }, () => new Array<boolean>(C).fill(false));
  const cutX = Array.from({ length: Rn }, () => new Array<boolean>(C + 1).fill(false));
  const freed = new Set<number>();
  const frees = () => {
    const got: number[] = [];
    for (let t = 0; t < Rn; t++) for (let c = 0; c < C; c++) {
      const m = memberAt(rowOf(t), c);
      if (!freed.has(m) && cutL[t][c] && cutL[t + 1][c] && cutX[t][c] && cutX[t][c + 1]) { freed.add(m); got.push(m); }
    }
    return got;
  };
  const steps: SnakeStep[] = [];
  /** the cells of line j no row's path takes, each on its own with its leads square out of the block */
  const edgePieces = (j: number, from: Pt, sign: number, skip: Set<number> = new Set()) => {
    const cells = cutL[j].map((d, c) => (d || skip.has(c) ? -1 : c)).filter((c) => c >= 0);
    let here = from;
    while (cells.length) {
      // the nearest piece next, cut from its end nearer the head
      let k = 0, bd = Infinity;
      cells.forEach((c, n) => { const d = Math.min(len(sub(P(ab[c], L(j)), here)), len(sub(P(ab[c + 1], L(j)), here))); if (d < bd) { bd = d; k = n; } });
      const c = cells.splice(k, 1)[0];
      let s = P(ab[c], L(j)), e = P(ab[c + 1], L(j));
      if (len(sub(e, here)) < len(sub(s, here))) [s, e] = [e, s];
      const n = sub(P(ab[c], L(j) + sign), P(ab[c], L(j)));
      cutL[j][c] = true;
      steps.push({ kind: "cut", pts: [s, e], leadIn: ext > 0 ? [add(s, mul(n, ext)), s] : [], leadOut: extOut > 0 ? [e, add(e, mul(n, extOut))] : [], frees: frees() });
      here = e;
    }
    return here;
  };
  // the first row starts at the end of the block nearest the head
  let side = Math.abs(na - ab[0]) <= Math.abs(na - ab[C]) ? 0 : C;
  let head = near;
  for (let t = 0; t < Rn; t++) {
    const cols = side === 0 ? [...Array(C).keys()] : [...Array(C).keys()].reverse();
    const bounds = side === 0 ? [...Array(C + 1).keys()] : [...Array(C + 1).keys()].reverse();
    steps.push({ kind: "insides", members: cols.map((c) => memberAt(rowOf(t), c)) });
    // the path starts on the row's first line (going across first) or on its second: whichever takes
    // just the first line's cells not cut yet (the first row: on its first line)
    const takes = (startFirst: boolean) => cols.filter((_, n) => (n % 2 === 1) === startFirst);
    let startFirst = true;
    if (t > 0) {
      const open = new Set(cols.filter((c) => !cutL[t][c]));
      const fits = (sf: boolean) => { const tk = takes(sf); return tk.length === open.size && tk.every((c) => open.has(c)); };
      if (fits(true)) startFirst = true; else if (fits(false)) startFirst = false; else return null;
    } else head = edgePieces(0, head, out, new Set(takes(true)));   // the first line's cells the path does not take, first
    // the path
    let lv = startFirst ? t : t + 1;
    const pts: Pt[] = [P(ab[bounds[0]], L(lv))];
    for (let n = 0; n < C; n++) {
      lv = lv === t ? t + 1 : t;
      pts.push(P(ab[bounds[n]], L(lv)));
      cutX[t][bounds[n]] = true;
      cutL[lv][cols[n]] = true;
      pts.push(P(ab[bounds[n + 1]], L(lv)));
    }
    lv = lv === t ? t + 1 : t;
    pts.push(P(ab[bounds[C]], L(lv)));
    cutX[t][bounds[C]] = true;
    // in line with its first and last stretch, from outside the block
    const s = pts[0], e = pts[pts.length - 1];
    const o0 = sub(P(ab[bounds[0]] + (side === 0 ? -1 : 1), L(startFirst ? t : t + 1)), s);
    const o1 = sub(P(ab[bounds[C]] + (side === 0 ? 1 : -1), L(lv)), e);
    steps.push({ kind: "cut", pts, leadIn: ext > 0 ? [add(s, mul(o0, ext)), s] : [], leadOut: extOut > 0 ? [e, add(e, mul(o1, extOut))] : [], frees: frees() });
    head = e;
    side = side === 0 ? C : 0;
  }
  // the last line's cells no path took
  edgePieces(Rn, head, -out);
  return freed.size === members.length ? steps : null;
}

// ------------------------------------------------------------------ SNAKE, ANY SHAPE
//
// Blocks of other straight-edged parts (triangles, hexagons, trapezoids, rows and pairs of them, a grid
// with a row not full): every line of the block is one edge of a graph (each part's outline half a kerf
// out; two parts' lines on the same place are one shared line, cut once). The block is cut row by row
// from the head's side: the row's holes, then its lines in as few, long paths as they allow: first the
// near side (the block's edge, or the line the row before cut), then the sides and the lines inside the
// row (a zig-zag that frees the parts on the near side one by one), and the far side (the line it shares
// with the next row) last, which frees the rest. A row of right triangles paired into squares is one
// path: along the bottom, up the side, diagonal and up across, up the far side, back along the top. A
// line is never cut when that would leave a part not free yet hanging only on other loose parts (a piece
// cut out of the sheet with parts still to be cut in it). A path starts in a kerf already cut (no lead)
// where it can, else on the block's edge (a lead from outside). Rounded parts stay grid (their arcs would
// be cut as many little lines).

/** The snake for a block of any straight-edged parts (null: not for this block: it is cut as a grid). */
export function graphSnake(members: number[], outerOf: (i: number) => Pt[], kerf: number, near: Pt, ext: number, extOut: number,
  keep: (from: Pt, to: Pt) => Pt = (_f, t) => t, sweep?: Pt): SnakeStep[] | null {
  if (members.length < 2 || members.length > 800) return null;
  // points this close are one (parts nested a kerf apart meet at a corner within about a kerf: three
  // corners round a junction, each half a kerf out): the cut passes through their middle
  const h = kerf / 2, TOL = Math.max(0.03, kerf + 0.05);
  // the parts' outlines (counter-clockwise, no extra points) and half a kerf out
  const offs: Pt[][] = [];
  const SIN_MIN = Math.sin((12 * Math.PI) / 180);
  for (const m of members) {
    let lp = outerOf(m).slice();
    if (lp.length > 2 && len(sub(lp[0], lp[lp.length - 1])) < 1e-6) lp.pop();
    // points on a straight line dropped
    lp = lp.filter((q, i) => {
      const a = lp[(i - 1 + lp.length) % lp.length], b = lp[(i + 1) % lp.length];
      const u = sub(q, a), v = sub(b, q), lu = len(u), lv = len(v);
      return lu > 1e-6 && lv > 1e-6 && Math.abs((u[0] * v[1] - u[1] * v[0]) / (lu * lv)) > 1e-3;
    });
    if (lp.length < 3 || lp.length > 40) return null;
    if (area2(lp) < 0) lp.reverse();
    const n = lp.length;
    for (let i = 0; i < n; i++) {
      const a = lp[(i - 1 + n) % n], q = lp[i], b = lp[(i + 1) % n];
      const u = sub(q, a), v = sub(b, q), lu = len(u), lv = len(v);
      if (lv < 1) return null;                                                  // a tiny edge: an arc's
      if (lu < 5 && lv < 5) return null;                                        // short edges in a row: a small arc's (a rounded corner)
      if (Math.abs((u[0] * v[1] - u[1] * v[0]) / (lu * lv)) < SIN_MIN && dot(u, v) > 0) return null;   // a slight turn: an arc
    }
    const nrm = (a: Pt, b: Pt): Pt => { const d = sub(b, a), L = len(d); return [d[1] / L, -d[0] / L]; };
    offs.push(lp.map((q, i) => {
      const n1 = nrm(lp[(i - 1 + n) % n], q), n2 = nrm(q, lp[(i + 1) % n]);
      const k = 1 + dot(n1, n2);
      return k < 0.05 ? add(q, mul(n2, h)) : add(q, mul(add(n1, n2), h / k));
    }));
  }
  // the points (the same within TOL, linked: a point near one near another is the same point too, so
  // corners a kerf apart round a junction become one however they lie), on a grid for finding them
  const CELL = 5;
  const all: Pt[] = offs.flat();
  const up = all.map((_, i) => i);
  const root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const grid = new Map<string, number[]>();
  all.forEach((q, i) => {
    const cx = Math.floor(q[0] / CELL), cy = Math.floor(q[1] / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
      for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (len(sub(all[j], q)) <= TOL) { const a = root(i), b = root(j); if (a !== b) up[a] = b; }
    const k = `${cx},${cy}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  const pts: Pt[] = [];
  const sums: { s: Pt; n: number }[] = [];
  const idOfRoot = new Map<number, number>();
  const ids = all.map((q, i) => {
    const r = root(i);
    let j = idOfRoot.get(r);
    if (j === undefined) { j = pts.length; idOfRoot.set(r, j); pts.push(q); sums.push({ s: [0, 0], n: 0 }); }
    sums[j].s = add(sums[j].s, q); sums[j].n++;
    return j;
  });
  sums.forEach((x, j) => { pts[j] = mul(x.s, 1 / x.n); });
  const cells = new Map<string, number[]>();
  pts.forEach((q, j) => { const k = `${Math.floor(q[0] / CELL)},${Math.floor(q[1] / CELL)}`; (cells.get(k) ?? cells.set(k, []).get(k)!).push(j); });
  const raw: { a: number; b: number; owner: number }[] = [];
  let base = 0;
  offs.forEach((lp, k) => { lp.forEach((_, i) => raw.push({ a: ids[base + i], b: ids[base + (i + 1) % lp.length], owner: k })); base += lp.length; });
  // each edge cut at the points on it (another part's corner): the pieces two parts share are one line
  type Seg = { a: number; b: number; owners: number[]; nrm: Pt };
  const segs: Seg[] = [];
  const byKey = new Map<string, number>();
  for (const e of raw) {
    const A = pts[e.a], B = pts[e.b], d = sub(B, A), L = len(d);
    if (L < 1e-9) continue;
    const u: Pt = [d[0] / L, d[1] / L];
    const on: { t: number; j: number }[] = [{ t: 0, j: e.a }, { t: L, j: e.b }];
    const x0 = Math.min(A[0], B[0]) - TOL, x1 = Math.max(A[0], B[0]) + TOL, y0 = Math.min(A[1], B[1]) - TOL, y1 = Math.max(A[1], B[1]) + TOL;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++)
      for (const j of cells.get(`${cx},${cy}`) ?? []) {
        if (j === e.a || j === e.b) continue;
        const w = sub(pts[j], A), t = dot(w, u);
        if (t > TOL && t < L - TOL && Math.abs(w[0] * u[1] - w[1] * u[0]) <= TOL) on.push({ t, j });
      }
    on.sort((p, q) => p.t - q.t);
    for (let i = 1; i < on.length; i++) {
      const a = on[i - 1].j, b = on[i].j;
      if (a === b) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const got = byKey.get(key);
      if (got !== undefined) { if (!segs[got].owners.includes(e.owner)) segs[got].owners.push(e.owner); continue; }
      byKey.set(key, segs.length);
      segs.push({ a, b, owners: [e.owner], nrm: [u[1], -u[0]] });
    }
  }
  const at = pts.map(() => [] as number[]);
  segs.forEach((g, i) => { at[g.a].push(i); at[g.b].push(i); });
  const outline = segs.map((g) => g.owners.length === 1);
  const mine = members.map(() => [] as number[]);
  segs.forEach((g, i) => g.owners.forEach((k) => mine[k].push(i)));
  // rows across the block's shorter way, from the head's side (with a sweep, the cut rule's: rows square to
  // it, the first on the side it points to): parts whose spans across the rows overlap
  // by half or more are one row (right triangles paired into squares, triangles up and down in a row);
  // hexagons in stepped rows overlap by a quarter: rows of their own
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const alongX = sweep ? Math.abs(sweep[1]) >= Math.abs(sweep[0]) : Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const A = (q: Pt) => (alongX ? q[0] : q[1]), B = (q: Pt) => (alongX ? q[1] : q[0]);
  const bs = pts.map(B), b0 = Math.min(...bs), b1 = Math.max(...bs);
  const fromLow = sweep ? (alongX ? sweep[1] : sweep[0]) < 0 : Math.abs(B(near) - b0) <= Math.abs(B(near) - b1);
  const fwd: Pt = alongX ? [0, fromLow ? 1 : -1] : [fromLow ? 1 : -1, 0];      // from one row to the next
  const span = offs.map((lp) => { const v = lp.map((q) => (fromLow ? B(q) : -B(q))); return [Math.min(...v), Math.max(...v)] as [number, number]; });
  const rowOf = new Array<number>(members.length).fill(0);
  {
    const order = members.map((_, k) => k).sort((p, q) => span[p][0] - span[q][0]);
    let ref: [number, number] | null = null, r = -1;
    for (const k of order) {
      const [p0, p1] = span[k];
      const ov = ref ? Math.min(p1, ref[1]) - Math.max(p0, ref[0]) : -1;
      if (!ref || ov < 0.5 * Math.min(p1 - p0, ref[1] - ref[0])) { ref = [p0, p1]; r++; }
      rowOf[k] = r;
    }
  }
  const rows = Math.max(...rowOf) + 1;
  // each line's class in its row: 0 the near side (the block's edge toward the head, or the line the row
  // before cut), 1 the sides and the lines inside the row, 2 the far side (the line shared with the next
  // row, or the block's edge away from the head): cut last, it frees what hangs on it
  const rowOfSeg = segs.map((g) => Math.min(...g.owners.map((k) => rowOf[k])));
  const cls = segs.map((g, i) => {
    const r = rowOfSeg[i];
    if (g.owners.some((k) => rowOf[k] > r)) return 2;
    if (g.owners.length === 1) { const f = dot(g.nrm, fwd); return f > 0.3 ? 2 : f < -0.3 ? 0 : 1; }
    return 1;
  });
  // the paths
  const cut = segs.map(() => false);
  const touched = pts.map(() => false);
  const onEdge = pts.map((_, j) => at[j].some((i) => outline[i]));
  let head = near;
  const freed = new Set<number>(), inside = new Set<number>();
  const steps: SnakeStep[] = [];
  const free = (q: Pt) => !offs.some((lp) => pointIn(lp, q[0], q[1]));
  const other = (i: number, j: number) => (segs[i].a === j ? segs[i].b : segs[i].a);
  /** cutting line i would leave a part not free yet hanging only on other loose parts, not on the sheet
   *  (a piece of the block cut loose before its parts are: it can tilt or move under the head) */
  const loosens = (i: number) => {
    cut[i] = true;
    const done = mine.map((ls) => ls.every((s2) => cut[s2]));
    const held = members.map(() => false), todo: number[] = [];
    members.forEach((_, k) => { if (!done[k] && mine[k].some((s2) => outline[s2] && !cut[s2])) { held[k] = true; todo.push(k); } });
    while (todo.length) {
      const k = todo.pop()!;
      for (const s2 of mine[k]) if (!cut[s2]) for (const o of segs[s2].owners) if (!held[o] && !done[o]) { held[o] = true; todo.push(o); }
    }
    cut[i] = false;
    return members.some((_, k) => !done[k] && !held[k]);
  };
  for (let row = 0; row < rows; row++) {
    const T = segs.map((_, i) => rowOfSeg[i] === row);
    const leftIn = () => T.some((t, i) => t && !cut[i]);
    if (!leftIn()) continue;
    // the row's holes (open cuts, tracing) before its lines
    const ins = members.map((_, k) => k).filter((k) => rowOf[k] === row && !inside.has(k));
    if (ins.length) { ins.forEach((k) => inside.add(k)); steps.push({ kind: "insides", members: ins.map((k) => members[k]) }); }
    const uncutAt = (j: number) => at[j].reduce((n, i) => n + (T[i] && !cut[i] ? 1 : 0), 0);
    let origin: Pt | null = null;          // where the row's first path started: the row's parts from there on
    let strict = true;
    while (leftIn()) {
      const rankA = (i: number) => (origin ? Math.abs(A(mul(add(pts[segs[i].a], pts[segs[i].b]), 0.5)) - A(origin)) : 0);
      /** the lines on from j, best first: lowest class, then nearest the row's start, straight on */
      const options = (j: number, dir: Pt | null) => at[j].filter((i) => T[i] && !cut[i]).map((i) => {
        const d = sub(pts[other(i, j)], pts[j]), L = len(d);
        const turn = dir ? 1 - dot(dir, [d[0] / L, d[1] / L]) : 0;
        return { i, k: cls[i] * 1e9 + rankA(i) + turn * 1e-3 };
      }).sort((p, q) => p.k - q.k);
      // where: a point the row's lines meet at an odd number of (fewest paths), in a kerf already cut
      // (no pierce) rather than on the block's edge, with a line that can be cut; the lowest class, then
      // nearest the head
      const starts: { j: number; k: number }[] = [];
      for (let j = 0; j < pts.length; j++) {
        if (!touched[j] && !onEdge[j]) continue;
        const n = uncutAt(j);
        if (!n) continue;
        const c = Math.min(...at[j].filter((i) => T[i] && !cut[i]).map((i) => cls[i]));
        starts.push({ j, k: (touched[j] ? 0 : 1e15) + (n % 2 ? 0 : 1e14) + c * 1e12 + len(sub(pts[j], head)) });
      }
      starts.sort((p, q) => p.k - q.k);
      const v = starts.find((x) => !strict || options(x.j, null).some((o) => !loosens(o.i)))?.j ?? -1;
      if (v < 0) {
        if (!strict) return null;
        strict = false;                     // no way without a loose piece: the least bad
        continue;
      }
      if (!origin) origin = pts[v];
      const startTouched = touched[v];
      const path = [v];
      let j = v, dir: Pt | null = null;
      for (;;) {
        const o = options(j, dir).find((x) => !strict || !loosens(x.i));
        if (!o) break;
        cut[o.i] = true;
        const n = other(o.i, j), d = sub(pts[n], pts[j]), L = len(d);
        dir = [d[0] / L, d[1] / L];
        touched[j] = true; touched[n] = true;
        j = n; path.push(j);
        if (!strict) break;
      }
      strict = true;
      // the leads: from outside the block, in line with the first / last line or square to the edge
      const P = path.map((q) => pts[q]);
      const leadAt = (q: number, along: Pt, L: number): Pt[] => {
        if (L <= 0 || !onEdge[q]) return [];
        const ns = at[q].filter((i) => outline[i]).map((i) => segs[i].nrm);
        const nAvg = ns.reduce((s2, x) => add(s2, x), [0, 0] as Pt), nl = len(nAvg);
        for (const d of [along, ...(nl > 1e-6 ? [mul(nAvg, 1 / nl)] : [])]) {
          const end = keep(pts[q], add(pts[q], mul(d, L)));
          if (len(sub(end, pts[q])) < 0.2) continue;
          if (free(end) && free(add(pts[q], mul(sub(end, pts[q]), 0.5)))) return [end];
        }
        return [];
      };
      const d0 = sub(P[0], P[1]), dl = sub(P[P.length - 1], P[P.length - 2]);
      const li = startTouched ? [] : leadAt(path[0], mul(d0, 1 / len(d0)), ext);
      const lo = leadAt(path[path.length - 1], mul(dl, 1 / len(dl)), extOut);
      const got: number[] = [];
      members.forEach((_, k) => { if (!freed.has(k) && mine[k].every((i) => cut[i])) { freed.add(k); got.push(members[k]); } });
      steps.push({ kind: "cut", pts: P, leadIn: li.length ? [li[0], P[0]] : [], leadOut: lo.length ? [P[P.length - 1], lo[0]] : [], frees: got });
      head = P[P.length - 1];
    }
  }
  return freed.size === members.length ? steps : null;
}

export { pointIn };
