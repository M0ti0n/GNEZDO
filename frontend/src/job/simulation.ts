// Process -> Simulation: the sheet's cut path played back in time. The head goes from the machine's
// 0,0 corner to every pierce at the rapid speed, pierces (the Technology row's pierce time), cuts the
// lead-in, the contour and the lead-out at the row's speed (small holes at theirs), and so on. A part
// counts as cut out when its outline is done (a common cut block's parts: when the block's outline is).
// The times are an estimate (no acceleration).
// Pre-pierce (laser, the sheet's or its Technology row's Pre-pierce on) as the laser runs it: first a
// pass that only pierces, every contour in the cut order, then the cut path as usual without piercing
// again.

import { liveContours, originPoint, viaOf, type CutContour } from "./cutPath";
import { headOf, rapidOf, rowAsCut, type Machine, type Origin } from "./machine";
import type { NestedSheet } from "./nest";
import { remnantCutPaths } from "./remnantCut";
import type { Pt } from "./manualGeom";
import { reusesPierce } from "./commonPierce";
import { speedFor, techRowFor, type TechRow } from "./technology";
import { prePierceSplit } from "./ncProgram";
import { cutBody } from "./loopCorners";
import { cos, hypot, sin } from "./detMath";

/** Cutting speed when the Technology row has none [mm/min] */
const FALLBACK_SPEED = 2000;

interface Leg {
  /** index in the contours */
  k: number;
  phase: "rapid" | "pierce" | "cut";
  /** the pre-pierce pass */
  pre?: true;
  t0: number;
  t1: number;
  pts: Pt[];
  /** cumulative lengths along pts */
  acc: number[];
}

export interface SimTimeline {
  contours: CutContour[];
  legs: Leg[];
  total: number;
  /** the time each contour starts (its rapid) and ends */
  start: number[];
  end: number[];
  /** the time each part is cut out (its outline done) */
  partDone: Map<number, number>;
  /** the cutting speed was the Technology row's */
  fromTech: boolean;
  /** pre-pierce: how many contours are pierced first, and when that pass ends */
  pre?: { count: number; end: number };
}

const lenOf = (a: Pt, b: Pt) => hypot(b[0] - a[0], b[1] - a[1]);
const accOf = (pts: Pt[]) => { const a = [0]; for (let i = 1; i < pts.length; i++) a.push(a[i - 1] + lenOf(pts[i - 1], pts[i])); return a; };
/** The whole cut of a contour: lead-in, contour, lead-out, as one polyline */
const cutPts = (c: CutContour): Pt[] => { const b = cutBody(c); return [...c.leadIn, ...(c.leadIn.length ? b.slice(1) : b), ...(c.leadOut.length ? c.leadOut.slice(1) : [])]; };

/** rapidMmMin: the machine's rapid speed (rapidOf); prePierce: pierce every contour first; split: pre-pierce with
 *  the first `split` contours a program of their own (ncProgram.prePierceSplit): they are pierced and cut, then the rest */
export function simTimeline(contours: CutContour[], from: Pt, row: TechRow | null, rapidMmMin: number, laser = false, prePierce = false,
  /** the nest angle of a part (index): a contour's size class is measured as the part is drawn */
  angleOf: (part: number) => number = () => 0, split = 0,
  /** the machine's head up / down at a rapid move [s] (Machine.headS): before a cut, a pre-pierce, a trace;
   *  a row with its own torch time (plasma) counts that instead */
  head: { cut: number; pre: number; trace: number } = { cut: 0, pre: 0, trace: 0 }): SimTimeline {
  const fromTech = !!row && row.speed > 0;
  const speed = fromTech ? row!.speed : FALLBACK_SPEED;
  const legs: Leg[] = [];
  const start: number[] = [], end: number[] = [];
  const partDone = new Map<number, number>();
  let t = 0, at = from;
  // how it pierces, as the NC program does (job/ncProgram.ts): an inline cut's stretch as Inline cut says,
  // an outline in a common pierce's hole pierced already a quick pierce, a piece after a micro joint as
  // the row's MJ restart says (0 none, 1 pierce, 2 quick); a trace not at all
  const mj = (["none", "pierce", "quick"] as const)[row?.mjPierce ?? 1] ?? "pierce";
  const pierceOf = (c: CutContour, k: number): "pierce" | "quick" | "none" =>
    c.kind === "trace" ? "none" : c.inline ? c.inline.pierce : reusesPierce(contours, k) ? "quick" : c.restart ? mj : "pierce";
  const pierces = (c: CutContour, k: number) => pierceOf(c, k) !== "none";
  // how long: the row's pierce (or quick pierce) and torch time
  const pierceS = (c: CutContour, k: number) => (pierceOf(c, k) === "quick" ? row?.quickPierceS || 0 : row?.pierceS || 0) + (row?.torchS || 0);
  // the machine's head time at a rapid move, where the row has no torch time of its own
  const torch = (row?.torchS || 0) > 0;
  const headCut = torch ? 0 : head.cut, headPre = torch ? 0 : head.pre;
  const headTrace = torch ? row!.torchS! : head.trace;
  // the pre-pierce pass: to each pierce point (the machine's own moves), pierce only
  const prePierced = new Set<number>();
  let preEnd = 0;
  const groups: [number, number][] = prePierce && split > 0 && split < contours.length ? [[0, split], [split, contours.length]] : [[0, contours.length]];
  for (const [g0, g1] of groups) {
    if (prePierce) {
      contours.forEach((c, k) => {
        if (k < g0 || k >= g1) return;
        const path = cutPts(c);
        if (!path.length || !pierces(c, k)) return;
        const p0 = path[0];
        const d = lenOf(at, p0);
        if (d > 0.01) { const dt = (d / rapidMmMin) * 60; legs.push({ k, phase: "rapid", pre: true, t0: t, t1: t + dt, pts: [at, p0], acc: [0, d] }); t += dt; }
        const dt = pierceS(c, k) + headPre;
        legs.push({ k, phase: "pierce", pre: true, t0: t, t1: t + dt, pts: [p0], acc: [0] }); t += dt;
        prePierced.add(k);
        at = p0;
      });
    }
    preEnd = t;
    contours.forEach((c, k) => {
      if (k < g0 || k >= g1) return;
      const path = cutPts(c);
      start.push(t);
      if (!path.length) { end.push(t); return; }
      const p0 = path[0];
      // the rapid, through Movement's points
      const rp: Pt[] = [at, ...viaOf(c, contours[k - 1]), p0];
      const racc = accOf(rp), d = racc[racc.length - 1];
      if (d > 0.01) { const dt = (d / rapidMmMin) * 60; legs.push({ k, phase: "rapid", t0: t, t1: t + dt, pts: rp, acc: racc }); t += dt; }
      if (c.kind === "trace" && headTrace > 0) {
        // a trace: the head (torch) down and up again too
        legs.push({ k, phase: "pierce", t0: t, t1: t + headTrace, pts: [p0], acc: [0] }); t += headTrace;
      }
      if (pierces(c, k) && !prePierced.has(k)) {
        const dt = pierceS(c, k) + headCut;
        if (dt > 0) { legs.push({ k, phase: "pierce", t0: t, t1: t + dt, pts: [p0], acc: [0] }); t += dt; }
      } else if (pierces(c, k) && headCut > 0) {
        // pierced in the pre-pierce pass: the head down at it again to cut
        legs.push({ k, phase: "pierce", t0: t, t1: t + headCut, pts: [p0], acc: [0] }); t += headCut;
      }
      // its speed: laser by its class (E001 - E004, its size without the leads), else small holes slower
      let v = speed;
      if (fromTech) {
        // (in the part's own frame, as the NC program measures it: the class does not change with the nest angle)
        const ang = (angleOf(c.parts?.[0] ?? c.part) * Math.PI) / 180, ca = cos(ang), sa = sin(ang);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [px, py] of c.pts) {
          const x = px * ca + py * sa, y = -px * sa + py * ca;
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        }
        v = speedFor(row!, { kind: c.kind, w: x1 - x0, h: y1 - y0, small: c.small }, laser);
      }
      const acc = accOf(path);
      const dt = (acc[acc.length - 1] / v) * 60;
      legs.push({ k, phase: "cut", t0: t, t1: t + dt, pts: path, acc });
      t += dt;
      end.push(t);
      at = path[path.length - 1];
      if (c.kind === "outer") for (const p of c.parts ?? [c.part]) partDone.set(p, t);
      for (const p of c.frees ?? []) partDone.set(p, t);   // a common cut snake frees parts as it goes
    });
  }
  return { contours, legs, total: t, start, end, partDone, fromTech, ...(prePierced.size ? { pre: { count: prePierced.size, end: preEnd } } : {}) };
}

/** A sheet's cut path played back as the machine runs its program: the contours, then the remnant's cuts
 *  (open cuts, as the NC program has them); pre-pierce (laser) the sheet's own, else its row's. */
export function sheetTimeline(sheet: NestedSheet, machine: Machine, origin: Origin): SimTimeline {
  const r0 = techRowFor(machine.technologies, sheet.material, sheet.thicknessMm)?.row;
  const row = r0 ? rowAsCut(machine, r0) : null;
  const laser = machine.technology === "laser";
  const prePierce = laser && (sheet.prePierce ?? !!row?.prePierce);
  const from = originPoint(sheet, origin);
  const live = liveContours(sheet), last = live[live.length - 1];
  const at = last ? last.leadOut[last.leadOut.length - 1] ?? last.pts[last.pts.length - 1] : from;
  const rem = live.length ? remnantCutPaths(sheet, machine, at).map((r): CutContour => ({ part: -1, kind: "open", ...r })) : [];
  return simTimeline([...live, ...rem], from, row, rapidOf(machine), laser, prePierce, (i) => sheet.parts[i]?.angle ?? 0, prePierceSplit(sheet, machine), headOf(machine));
}

/** The polyline cut `d` mm along */
function cutTo(pts: Pt[], acc: number[], d: number): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (acc[i] <= d) { out.push(pts[i]); continue; }
    const s = acc[i] - acc[i - 1];
    const f = s > 0 ? (d - acc[i - 1]) / s : 0;
    out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]);
    break;
  }
  return out;
}

export interface SimState {
  /** the contour the head is at (contours before it are done); contours.length: all done */
  k: number;
  phase: "rapid" | "pierce" | "cut" | "start" | "done";
  head: Pt;
  /** the contours cut so far, the one being cut as far as it is */
  shown: CutContour[];
  /** the one being cut (in shown) */
  current?: CutContour;
  /** rapids so far (the current one as far as the head is) */
  rapids: [Pt, Pt][];
  /** parts cut out */
  done: Set<number>;
  /** pre-pierce: the holes pierced in the pre-pierce pass and not cut yet */
  pierced: Pt[];
  /** in the pre-pierce pass: the contour being pierced (1 = the first) of how many */
  prePierce?: { at: number; of: number };
}

export function simAt(tl: SimTimeline, t: number, from: Pt): SimState {
  const done = new Set<number>();
  for (const [p, at] of tl.partDone) if (at <= t + 1e-9) done.add(p);
  if (t <= 0 || !tl.legs.length) return { k: 0, phase: "start", head: from, shown: [], rapids: [], done, pierced: [] };
  const rapids: [Pt, Pt][] = [];
  const shown: CutContour[] = [];
  const pierced = new Map<number, Pt>();
  // the pre-pierce pass's rapids only while it runs (then the cutting's)
  const inPre = !!tl.pre && t < tl.pre.end;
  let preAt = 0, prePierce: SimState["prePierce"];
  let head = from, k = tl.contours.length, phase: SimState["phase"] = "done", current: CutContour | undefined;
  for (const leg of tl.legs) {
    if (leg.t1 <= t) {
      if (leg.phase === "rapid" && !!leg.pre === inPre) for (let i = 1; i < leg.pts.length; i++) rapids.push([leg.pts[i - 1], leg.pts[i]]);
      if (leg.phase === "pierce" && leg.pre) { pierced.set(leg.k, leg.pts[0]); preAt++; }
      if (leg.phase === "cut") { shown.push(tl.contours[leg.k]); pierced.delete(leg.k); }
      head = leg.pts[leg.pts.length - 1];
      continue;
    }
    // the leg the head is on
    k = leg.k; phase = leg.phase;
    if (leg.pre) prePierce = { at: preAt + 1, of: tl.pre!.count };
    const f = leg.t1 > leg.t0 ? (t - leg.t0) / (leg.t1 - leg.t0) : 1;
    const d = f * leg.acc[leg.acc.length - 1];
    if (leg.phase === "rapid") {
      const part = cutTo(leg.pts, leg.acc, d);
      head = part[part.length - 1];
      for (let i = 1; i < part.length; i++) rapids.push([part[i - 1], part[i]]);
    } else if (leg.phase === "pierce") head = leg.pts[0];
    else {
      const part = cutTo(leg.pts, leg.acc, d);
      head = part[part.length - 1];
      const c = tl.contours[leg.k];
      // drawn as an open run so far (no lead colors while it is being cut)
      current = { ...c, pts: part, leadIn: [], leadOut: [] };
      shown.push(current);
      pierced.delete(leg.k);
    }
    break;
  }
  return { k, phase, head, shown, current, rapids, done, pierced: [...pierced.values()], ...(prePierce ? { prePierce } : {}) };
}

/** m:ss (h:mm:ss from an hour) */
export function clock(s: number): string {
  const v = Math.max(0, Math.round(s));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), sec = v % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}
