// Round corners (Technology → Round corners: a radius for corners of 5° and more, a tip radius for sharper
// ones; 0 = off): each sharp corner of a contour cut on a small round of its radius, tangent to both of its sides, so the head keeps its speed through it instead
// of stopping and burning the corner of a thick plate (as Libellula's corner rounding does). Outside and
// inside corners, outlines and holes. A very sharp tip (a straight edge running into a tangent circle, at
// almost 0°) is cut off as far back as the round of that radius needs, however far that is: a thin tip would
// only burn away. A side that is an arc (in the cut path: points 7.5° apart on a circle) is rounded against
// the circle itself, not against its chords.
//
// Not rounded: the contour's start and end and a corner within GUARD of them (its lead is there, or a micro
// joint's or break's gap: as Libellula keeps the corner a hole's lead is 2 mm from), a corner a loop is at
// (job/loopCorners.ts: a loop keeps the corner sharp), a turn under MIN_TURN (not a corner: an arc's chords
// turn by 7.5°), and where the round does not fit between the corners next to it. With the kerf
// compensated by the control (G41), a round on the scrap side of the cut needs a radius above half the kerf
// (the beam's centre goes round it on a radius smaller by half the kerf): `scrap` gives that side and `thin`
// the radius up to which such rounds are left out.

type Pt = [number, number];

/** Not a corner: a turn under this [°] (an arc's chords turn by 7.5° at most). */
const MIN_TURN = 15;
/** A curve drawn as straight pieces (a circle as a polygon of 20 sides, a spline flattened): three or more
 *  points in a row each turning the same way by less than this [°]. Not corners: left as they are. */
const FACET = 22.5;
/** No round within this [mm] of the contour's start and end (along it). */
export const ROUND_GUARD = 3;
/** Points on a circle: within this [mm] of it. */
const ON = 0.01;
/** A tip: a corner whose sides meet at less than this [°] (at the corner, an arc side along its tangent). */
export const TIP_DEG = 5;
/** An arc side's chords: at most this [°] of its circle each (the drawing's arcs: 7.5°). */
const ARC_CHORD = 8.5;
/** A round's chords: at most this [°] of it (the NC writer finds arcs of 3 chords or more, each ≤ 8°). */
const STEP = 7.5;

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const unit = (a: Pt): Pt => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const left = (d: Pt): Pt => [-d[1], d[0]];

/** One side of a corner, going away from it: a straight edge (from the corner along u) or an arc of a
 *  circle; `pts` its points from the corner on (the corner first), as far as it goes on. */
type Side = { line: true; u: Pt; pts: Pt[] } | { line: false; o: Pt; r: number; ccw: boolean; pts: Pt[] };

function circleThrough(a: Pt, b: Pt, c: Pt): { o: Pt; r: number } | null {
  const d = 2 * cross(sub(b, a), sub(c, a));
  if (Math.abs(d) < 1e-9) return null;
  const ba = sub(b, a), ca = sub(c, a), b2 = dot(ba, ba), c2 = dot(ca, ca);
  const o: Pt = [a[0] + (ca[1] * b2 - ba[1] * c2) / d, a[1] + (ba[0] * c2 - ca[0] * b2) / d];
  return { o, r: len(sub(a, o)) };
}

/** The side of a corner along `run` (the corner first, then the points going away from it). */
function sideOf(run: Pt[]): Side | null {
  if (run.length < 2 || len(sub(run[1], run[0])) < 1e-9) return null;
  // an arc: the corner and the next three points on one circle, every chord turning the same way and short
  // (an arc's chords are 7.5° at most: the corners of a rectangle lie on one circle too)
  if (run.length >= 4) {
    const c = circleThrough(run[0], run[1], run[2]);
    const short = (a: Pt, b: Pt) => !!c && len(sub(b, a)) <= 2 * c.r * Math.sin((ARC_CHORD * Math.PI) / 360);
    if (c && c.r < 20000 && short(run[0], run[1]) && short(run[1], run[2])) {
      const t1 = cross(sub(run[1], run[0]), sub(run[2], run[1]));
      let k = 2;
      while (k + 1 < run.length && Math.abs(len(sub(run[k + 1], c.o)) - c.r) < ON && short(run[k], run[k + 1])
        && cross(sub(run[k], run[k - 1]), sub(run[k + 1], run[k])) * t1 > 0) k++;
      if (k >= 3) return { line: false, o: c.o, r: c.r, ccw: t1 > 0, pts: run.slice(0, k + 1) };
    }
  }
  // a straight edge: as far as the points go on in line with it
  const u = unit(sub(run[1], run[0]));
  let k = 1;
  while (k + 1 < run.length && Math.abs(cross(u, sub(run[k + 1], run[0]))) < ON && dot(u, sub(run[k + 1], run[k])) > 0) k++;
  return { line: true, u, pts: run.slice(0, k + 1) };
}

/** Where `p` lies along a side from its corner [mm] (Infinity: beyond its end, or behind the corner). */
function along(s: Side, p: Pt): number {
  if (s.line) {
    const t = dot(sub(p, s.pts[0]), s.u);
    return t >= -1e-9 && t <= len(sub(s.pts[s.pts.length - 1], s.pts[0])) + 1e-9 ? Math.max(0, t) : Infinity;
  }
  // the angle from the corner to p the way the side goes round, within the side's own sweep
  const ang = (q: Pt) => Math.atan2(q[1] - s.o[1], q[0] - s.o[0]);
  const sweep = (a: number) => { let d = s.ccw ? a - ang(s.pts[0]) : ang(s.pts[0]) - a; while (d < -1e-9) d += 2 * Math.PI; while (d >= 2 * Math.PI) d -= 2 * Math.PI; return d; };
  let total = 0;
  for (let k = 1; k < s.pts.length; k++) total += Math.abs(Math.asin(Math.min(1, len(sub(s.pts[k], s.pts[k - 1])) / (2 * s.r)))) * 2;
  const d = sweep(ang(p));
  return d <= total + 1e-9 ? d * s.r : Infinity;
}

/** The centres at distance r from a side, on the side `n` (+1 left of the way the side goes away from the
 *  corner, -1 right): a line, or a circle. */
function offsetOf(s: Side, r: number, n: 1 | -1): { line: true; p: Pt; u: Pt } | { line: false; o: Pt; r: number } | null {
  if (s.line) return { line: true, p: add(s.pts[0], mul(left(s.u), n * r)), u: s.u };
  // going away from the corner round a circle: its centre on the left when it turns left
  const inside = (n > 0) === s.ccw;
  const R = inside ? s.r - r : s.r + r;
  return R > 1e-6 ? { line: false, o: s.o, r: R } : null;
}

function meet(a: NonNullable<ReturnType<typeof offsetOf>>, b: NonNullable<ReturnType<typeof offsetOf>>): Pt[] {
  if (a.line && b.line) {
    const den = cross(a.u, b.u);
    if (Math.abs(den) < 1e-12) return [];
    const t = cross(sub(b.p, a.p), b.u) / den;
    return [add(a.p, mul(a.u, t))];
  }
  if (a.line || b.line) {
    const L = (a.line ? a : b) as { p: Pt; u: Pt }, C = (a.line ? b : a) as { o: Pt; r: number };
    const f = sub(L.p, C.o), B = dot(f, L.u), Cc = dot(f, f) - C.r * C.r, D = B * B - Cc;
    if (D < 0) return [];
    const q = Math.sqrt(D);
    return [add(L.p, mul(L.u, -B - q)), add(L.p, mul(L.u, -B + q))];
  }
  const A = a as { o: Pt; r: number }, B = b as { o: Pt; r: number };
  const d = len(sub(B.o, A.o));
  if (d < 1e-9 || d > A.r + B.r || d < Math.abs(A.r - B.r)) return [];
  const x = (d * d + A.r * A.r - B.r * B.r) / (2 * d), h = Math.sqrt(Math.max(0, A.r * A.r - x * x));
  const ex = unit(sub(B.o, A.o)), m = add(A.o, mul(ex, x));
  return [add(m, mul(left(ex), h)), add(m, mul(left(ex), -h))];
}

/** A side's direction at its corner, going away from it. */
function tangent(s: Side): Pt {
  if (s.line) return s.u;
  const rad = sub(s.pts[0], s.o);
  return unit(s.ccw ? left(rad) : mul(left(rad), -1));
}

/** The point of a side nearest the centre c (where a round about c touches it). */
function touch(s: Side, c: Pt): Pt {
  if (s.line) return add(s.pts[0], mul(s.u, dot(sub(c, s.pts[0]), s.u)));
  return add(s.o, mul(unit(sub(c, s.o)), s.r));
}

export interface RoundOpts {
  /** a corner not to round (a loop is there) */
  keep?: (p: Pt) => boolean;
  /** the scrap side of the cut (scrapN in cutPath.ts: 1 left as the machine sees it): rounds whose centre is
   *  on it and whose radius is not above `thin` (half the kerf) are left out; missing: all rounded */
  scrap?: (d: Pt) => Pt;
  thin?: number;
  /** (tests) each round made: its centre, radius and the points it starts and ends at */
  onRound?: (c: Pt, r: number, a: Pt, b: Pt, k: number) => void;
}

/** The radius of a round at a corner whose sides meet at `deg` [°] (0: none). */
export type RoundRadius = number | ((deg: number) => number);

/** Round corners' radii (Technology: Radius, Tip radius) as a RoundRadius: tips (under TIP_DEG) get `tip`. */
export const radiusFor = (r: number, tip: number): RoundRadius => (r === tip ? r : (deg: number) => (deg < TIP_DEG ? tip : r));

/**
 * The cut path's points with its sharp corners rounded (the radius r): open (a piece of a contour) or closed
 * (the first point again at the end). Its first and last points stay as they are.
 */
export function roundPath(pts: Pt[], r: RoundRadius, o: RoundOpts = {}): Pt[] {
  const n = pts.length;
  if ((typeof r === "number" && !(r > 0)) || n < 3) return pts;
  // the length along the path to each point: the guard at its start and end
  const at: number[] = [0];
  for (let k = 1; k < n; k++) at.push(at[k - 1] + len(sub(pts[k], pts[k - 1])));
  const total = at[n - 1];
  // the points out, each with its index in pts (-1: a round's)
  const out: { p: Pt; i: number }[] = [{ p: pts[0], i: 0 }];
  // the last round's end: a corner's side back goes no further
  let tail: { idx: number; p: Pt } = { idx: 0, p: pts[0] };
  // each point's turn [°, left +] (a closed contour's first and last: round its start)
  const closed = len(sub(pts[0], pts[n - 1])) < 1e-6;
  const turnOf = (a: Pt, v: Pt, b: Pt) => { const din = unit(sub(v, a)), dout = unit(sub(b, v)); return Math.atan2(cross(din, dout), dot(din, dout)) * 180 / Math.PI; };
  const turns = pts.map((v, i) => (i > 0 && i < n - 1 ? turnOf(pts[i - 1], v, pts[i + 1]) : closed && n > 3 ? turnOf(pts[n - 2], v, pts[1]) : 0));
  const at3 = (i: number) => (closed ? turns[((i % (n - 1)) + (n - 1)) % (n - 1)] : turns[i] ?? 0);
  const soft = (i: number, sign: number) => { const t = at3(i); return t * sign > 1e-6 && Math.abs(t) < FACET; };
  // a point of a curve drawn as straight pieces: it and the points next to it soft, the same way
  const facet = (i: number) => {
    const sg = Math.sign(turns[i]);
    if (!soft(i, sg)) return false;
    const b = soft(i - 1, sg), f = soft(i + 1, sg);
    return (b && f) || (b && soft(i - 2, sg)) || (f && soft(i + 2, sg));
  };
  let k = 1;
  while (k < n - 1) {
    const v = pts[k];
    const turn = turns[k];
    const corner = Math.abs(turn) >= MIN_TURN && !facet(k) && at[k] >= ROUND_GUARD && total - at[k] >= ROUND_GUARD && !o.keep?.(v);
    const made = corner ? roundAt(pts, k, r, turn > 0 ? 1 : -1, tail, at, total, o) : null;
    if (!made) { out.push({ p: v, i: k }); k++; continue; }
    // the points the round cuts across: out again (a very sharp tip's run back along its sides)
    while (out.length > 1 && out[out.length - 1].i > made.aIdx) out.pop();
    out.push({ p: made.a, i: -1 }, ...made.arc.map((p) => ({ p, i: -1 })), { p: made.b, i: -1 });
    tail = { idx: made.bIdx, p: made.b };
    k = made.bIdx + 1;
  }
  out.push({ p: pts[n - 1], i: n - 1 });
  // points that came out on top of each other (a round starting or ending on a point)
  const res = out.map((x) => x.p);
  return res.filter((p, j) => j === 0 || len(sub(p, res[j - 1])) > 1e-6);
}

/** The round at corner k (turning left: t = 1, right: -1): it starts at a (after the point aIdx) and ends
 *  at b (after the point bIdx), going round its points; null: none. */
function roundAt(pts: Pt[], k: number, rr: RoundRadius, t: 1 | -1, tail: { idx: number; p: Pt }, at: number[], total: number, o: RoundOpts): { a: Pt; b: Pt; aIdx: number; bIdx: number; arc: Pt[] } | null {
  const v = pts[k];
  // the sides: back from the corner (not past the last round's end) and on from it (not into the guard)
  // (the guard: a side's last point is where it starts, on the edge it is on)
  const guardAt = (i: number, d: number): Pt => { const l = at[i + 1] - at[i]; return add(pts[i], mul(sub(pts[i + 1], pts[i]), l > 0 ? (d - at[i]) / l : 0)); };
  const backIdx: number[] = [k];
  let j = k - 1;
  for (; j > tail.idx && (tail.idx > 0 || at[j] >= ROUND_GUARD - 1e-9); j--) backIdx.push(j);
  // the point before where the round can start
  const backEnd = j;
  const back: Pt[] = [...backIdx.map((i) => pts[i]), tail.idx > 0 || j < 0 ? tail.p : guardAt(j, ROUND_GUARD)];
  const fwdIdx: number[] = [k];
  for (j = k + 1; j < pts.length && total - at[j] >= ROUND_GUARD - 1e-9; j++) fwdIdx.push(j);
  const fwd: Pt[] = fwdIdx.map((i) => pts[i]);
  if (j < pts.length) fwd.push(guardAt(j - 1, total - ROUND_GUARD));
  // going back from the corner the turn is the other way: the round's centre on its side -t, on the side
  // t of the way on
  const sIn = sideOf(back), sOut = sideOf(fwd);
  if (!sIn || !sOut) return null;
  // the radius, by the angle the sides meet at (an arc's along its tangent at the corner)
  const r = typeof rr === "number" ? rr : rr(Math.acos(Math.max(-1, Math.min(1, dot(tangent(sIn), tangent(sOut))))) * 180 / Math.PI);
  if (!(r > 0)) return null;
  const oIn = offsetOf(sIn, r, (-t) as 1 | -1), oOut = offsetOf(sOut, r, t);
  if (!oIn || !oOut) return null;
  let best: { c: Pt; a: Pt; b: Pt; da: number; db: number } | null = null;
  for (const c of meet(oIn, oOut)) {
    const a = touch(sIn, c), b = touch(sOut, c);
    const da = along(sIn, a), db = along(sOut, b);
    if (!Number.isFinite(da) || !Number.isFinite(db)) continue;
    // the round turns the way the corner does
    if (cross(sub(a, c), sub(b, c)) * t <= 0) continue;
    if (!best || da + db < best.da + best.db) best = { c, a, b, da, db };
  }
  if (!best) return null;
  // on the scrap side with the radius not above half the kerf: none
  if (o.scrap && r <= (o.thin ?? Infinity) && dot(sub(best.c, v), o.scrap(sub(v, pts[k - 1]))) > 0) return null;
  // the points it cuts across: on each side, those nearer the corner than where it touches
  let ia = 0;
  while (ia + 1 < sIn.pts.length && along(sIn, sIn.pts[ia + 1]) < best.da - 1e-9) ia++;
  let ib = 0;
  while (ib + 1 < sOut.pts.length && along(sOut, sOut.pts[ib + 1]) < best.db - 1e-9) ib++;
  // back: sIn.pts[ia] is the last point cut across (the corner itself when ia = 0); the round starts after
  // the point before it
  const aIdx = ia + 1 < backIdx.length ? backIdx[ia + 1] : backEnd;
  const bIdx = fwdIdx[Math.min(ib, fwdIdx.length - 1)];
  // its chords, at most STEP each
  const a0 = Math.atan2(best.a[1] - best.c[1], best.a[0] - best.c[0]);
  let sw = Math.atan2(best.b[1] - best.c[1], best.b[0] - best.c[0]) - a0;
  if (t > 0) while (sw <= 0) sw += 2 * Math.PI; else while (sw >= 0) sw -= 2 * Math.PI;
  const m = Math.max(3, Math.ceil(Math.abs(sw) * 180 / Math.PI / STEP));
  o.onRound?.(best.c, r, best.a, best.b, k);
  const arc: Pt[] = [];
  for (let i = 1; i < m; i++) arc.push([best.c[0] + r * Math.cos(a0 + (sw * i) / m), best.c[1] + r * Math.sin(a0 + (sw * i) / m)]);
  return { a: best.a, b: best.b, aIdx, bIdx, arc };
}
