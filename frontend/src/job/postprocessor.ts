// Postprocessors: a machine's NC output is written by a small JavaScript file it carries
// (Settings -> Machines -> NC output; it goes with Export / Import machine). The file defines
//
//   function postprocess(program) { ...; return "the NC program as text"; }
//
// and gets the sheet's cutting path as below (coordinates in mm, from the sheet's 0,0 corner as the
// machine has it, X along the sheet's length). Contours come in cut order; each starts at its pierce
// point and its segments include the lead-in (first) and lead-out (last). Segments are lines and arcs
// (arcs found again from the drawing's points, at most 180° each: job/ncArcs.ts).

import type { TechRow } from "./technology";

export interface NcPt { x: number; y: number }
export type NcSeg =
  | { k: "line"; to: NcPt }
  /** Arc to `to` around `c`; clockwise or not. A full circle has `to` = its start. */
  | { k: "arc"; to: NcPt; c: NcPt; cw: boolean };

export interface NcContour {
  /** outer: a part's outline, inner: a hole / window, open: an open cut (no kerf compensation), trace: marking */
  kind: "outer" | "inner" | "open" | "trace";
  start: NcPt;
  segs: NcSeg[];
  /** How many of the first / last segments are the lead-in / lead-out */
  leadIn: number;
  leadOut: number;
  /** Size of the contour itself (without leads) [mm] */
  widthMm: number;
  heightMm: number;
  /** Laser: its class as GNEZDO's estimates have it (1: E001 fast, 2: E002 medium, 3: E003 slow, 4: E004
   *  trace), by its size against the Technology row's limits; a postprocessor writes it as it is */
  sizeClass?: 1 | 2 | 3 | 4;
  /** Cut at the small-hole speed (marked as a hole in the importer, or set by hand); missing = by size */
  small?: boolean;
  /** Starts again right after a micro joint (no lead-in): pierce as the Technology row's MJ restart says;
   *  an inline cut's stretch: pierce as Process → Inline cut says */
  restart?: "pierce" | "quick" | "none";
  /** Process → Inline cut: a stretch of a contour, cut in a pass with others (one after another, all
   *  parts' stretches of the passes in a row); widthMm / heightMm are the whole contour's */
  inline?: boolean;
  /** cut against the contour's own direction: kerf compensation right (G42) instead of left (G41) */
  rev?: boolean;
  /** GNEZDO's: the contour's place in the sheet's cut order (Post process → Restart counters; the
   *  remnant's cuts: none) */
  cutNo?: number;
  /** Process → Movement: the rapid to `start` goes through these points first (in order) */
  via?: NcPt[];
  /** Which part it belongs to (its name), for comments */
  part?: string;
  /** The part's number on the sheet (program.parts); a common cut block's shared lines and outline: every member in `partNos` */
  partNo?: number;
  partNos?: number[];
}

export interface NcPart {
  /** as in NcContour.partNo */
  no: number;
  name?: string;
  /** The box around the part's contours (machine coordinates, without leads) */
  box: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface NcProgram {
  /** Program name (the sheet's / file's) */
  name: string;
  /** A note for the operator, as a comment at the program's start: a sheet cut with two programs (pre-pierce
   *  with parts done first: A then B, the same 0,0) says which it is */
  note?: string;
  sheet: { lengthMm: number; widthMm: number; thicknessMm: number; material: string };
  /** The Technology row for the sheet (speeds, pierce time, ...; `extra` holds an imported table's other columns) */
  tech: Partial<TechRow> & { name?: string };
  contours: NcContour[];
  /** The sheet's parts that have contours (by partNo) */
  parts?: NcPart[];
}

export interface Postprocessor {
  name: string;
  /** NC file extension, e.g. ".nc" */
  extension: string;
  source: string;
  /** The NC program's name (the file's, and the one in the program): {jobname} the job's name, {#} the
   *  sheet's number; missing = "{jobname}_{#}" */
  fileName?: string;
  /** Only letters and digits in the program's name (the rest left out): for controls that refuse others */
  plainName?: boolean;
  /** With plainName: the letter (or digit) each other character becomes, e.g. "X": MIHA2280_1 → MIHA2280X1;
   *  missing: left out */
  plainChar?: string;
  /** Post process shows RESTART HELP: for a clicked contour, where the program restarts it (the
   *  postprocessor's counters) */
  restartHelp?: boolean;
}

export const DEFAULT_NC_NAME = "{jobname}_{#}";

/** The NC program's name for a sheet (sheetNo from 1), without the extension. */
export function ncNameOf(pp: Pick<Postprocessor, "fileName" | "plainName" | "plainChar"> | undefined, jobName: string, sheetNo: number): string {
  const t = pp?.fileName?.trim() || DEFAULT_NC_NAME;
  let name = t.replace(/\{jobname\}/gi, jobName.trim()).replace(/\{#\}/g, String(sheetNo));
  if (pp?.plainName) {
    const c = /^[A-Za-z0-9]$/.test(pp.plainChar ?? "") ? pp.plainChar! : "";
    name = name.trim().replace(/[^A-Za-z0-9]/g, c);
  }
  name = name.replace(/[\\/:*?"<>|]+/g, "_").trim();   // never a character a file name cannot have
  return name || `${sheetNo}`;
}

/** Where the machine restarts a contour: the program's counters (LVD: #530 the placement, #529 the
 *  contour in it). A postprocessor that knows them returns { text, counters } (one per program contour,
 *  null where none) instead of the text alone. */
export interface NcCounter {
  /** LVD: #530 (the placement) and #529 (the contour in it) */
  part?: number; contour?: number;
  /** a program without counters: the block (N) where the contour starts, and its pierce point from 0,0 */
  block?: number; at?: NcPt;
}

/** Runs a postprocessor's source on a program: the NC text (and its restart counters), or why it failed. */
export function runPostprocessor(source: string, program: NcProgram): { ok: true; text: string; counters?: (NcCounter | null)[] } | { ok: false; error: string } {
  let fn: unknown;
  try {
    fn = new Function(`"use strict";\n${source}\n;return typeof postprocess === "function" ? postprocess : undefined;`)();
  } catch (e) {
    return { ok: false, error: `The postprocessor does not load: ${(e as Error).message}` };
  }
  if (typeof fn !== "function") return { ok: false, error: "The postprocessor has no function postprocess(program)" };
  try {
    const out = (fn as (p: NcProgram) => unknown)(structuredClone(program));
    if (typeof out === "string") return { ok: true, text: out };
    const o = out as { text?: unknown; counters?: unknown } | null;
    if (o && typeof o.text === "string") return { ok: true, text: o.text, ...(Array.isArray(o.counters) ? { counters: o.counters as (NcCounter | null)[] } : {}) };
    return { ok: false, error: "postprocess(program) did not return text" };
  } catch (e) {
    return { ok: false, error: `The postprocessor failed: ${(e as Error).message}` };
  }
}

/** A small sheet to try a postprocessor on: a 200 × 100 plate with a Ø30 hole and a slot, leads in place. */
export function sampleProgram(tech: NcProgram["tech"], thicknessMm = 10): NcProgram {
  const hole: NcContour = {
    kind: "inner", start: { x: 60, y: 50 }, leadIn: 1, leadOut: 0, widthMm: 30, heightMm: 30,
    segs: [{ k: "line", to: { x: 75, y: 50 } }, { k: "arc", to: { x: 75, y: 50 }, c: { x: 60, y: 50 }, cw: false }],
  };
  const slot: NcContour = {
    kind: "inner", start: { x: 140, y: 50 }, leadIn: 1, leadOut: 1, widthMm: 40, heightMm: 12,
    segs: [
      { k: "line", to: { x: 140, y: 44 } }, { k: "line", to: { x: 154, y: 44 } },
      { k: "arc", to: { x: 154, y: 56 }, c: { x: 154, y: 50 }, cw: false }, { k: "line", to: { x: 126, y: 56 } },
      { k: "arc", to: { x: 126, y: 44 }, c: { x: 126, y: 50 }, cw: false }, { k: "line", to: { x: 140, y: 44 } },
      { k: "line", to: { x: 140, y: 50 } },
    ],
  };
  const outline: NcContour = {
    kind: "outer", start: { x: 208, y: 0 }, leadIn: 1, leadOut: 1, widthMm: 200, heightMm: 100,
    segs: [
      { k: "line", to: { x: 200, y: 0 } }, { k: "line", to: { x: 0, y: 0 } }, { k: "line", to: { x: 0, y: 100 } },
      { k: "line", to: { x: 200, y: 100 } }, { k: "line", to: { x: 200, y: 0 } }, { k: "line", to: { x: 200, y: -8 } },
    ],
  };
  return {
    name: "SAMPLE", sheet: { lengthMm: 300, widthMm: 200, thicknessMm, material: "S235" }, tech,
    contours: [hole, slot, outline].map((c) => ({ ...c, part: "Sample plate", partNo: 0 })),
    parts: [{ no: 0, name: "Sample plate", box: { minX: 0, minY: 0, maxX: 200, maxY: 100 } }],
  };
}

/** A plain ISO postprocessor (absolute coordinates), the starting point for a machine without its own. */
export const GENERIC_POSTPROCESSOR: Postprocessor = {
  name: "Generic ISO (absolute)",
  extension: ".nc",
  source: `// GNEZDO generic ISO postprocessor: absolute coordinates, kerf compensation left (G41).
// Change it to suit the machine; see program in Settings > Machines > NC output.
// The codes below are placeholders: set the machine's own.
const BEAM_ON = "M07", BEAM_OFF = "M08";            // pierce and cut
const QUICK_ON = "M07 (QUICK PIERCE)";              // after a micro joint / in a common pierce's hole
const NO_PIERCE_ON = "M07 (NO PIERCE)";             // after a micro joint with MJ restart "none"
const MARK_ON = "M14", MARK_OFF = "M15";            // tracing (marking): not cut through
function postprocess(p) {
  const out = [];
  let n = 0;
  const N = (s) => { n += 10; out.push("N" + n + " " + s); };
  const f = (v) => (Math.round(v * 1000) / 1000).toFixed(3).replace(/\\.?0+$/, "") || "0";
  out.push("%", "(" + p.name + " - " + p.sheet.material + " " + p.sheet.thicknessMm + " mm)");
  N("G90 G21 G40");
  for (const c of p.contours) {
    // the rapid, through Process > Movement's points first
    for (const q of [...(c.via || []), c.start]) N("G00 X" + f(q.x) + " Y" + f(q.y));
    const trace = c.kind === "trace";
    const feed = trace ? (p.tech.traceSpeed || p.tech.speed) : c.kind === "inner" && c.small ? (p.tech.smallHoleSpeed || p.tech.speed) : p.tech.speed;
    const comp = c.kind === "open" || trace ? "" : c.rev ? "G42 " : "G41 ";
    N(trace ? MARK_ON : c.restart === "none" ? NO_PIERCE_ON : c.restart === "quick" ? QUICK_ON : BEAM_ON);
    let pos = c.start;
    c.segs.forEach((s, i) => {
      const head = i === 0 ? comp + "F" + Math.round(feed || 0) + " " : "";
      if (s.k === "line") N(head + "G01 X" + f(s.to.x) + " Y" + f(s.to.y));
      else N(head + (s.cw ? "G02" : "G03") + " X" + f(s.to.x) + " Y" + f(s.to.y) + " I" + f(s.c.x - pos.x) + " J" + f(s.c.y - pos.y));
      pos = s.to;
    });
    N(trace ? MARK_OFF : BEAM_OFF);
    if (comp) N("G40");
  }
  N("G00 X0 Y0");
  N("M30");
  out.push("%");
  return out.join("\\r\\n") + "\\r\\n";
}
`,
};
