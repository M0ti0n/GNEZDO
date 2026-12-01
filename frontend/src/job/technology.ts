// Technology tables (Settings -> Machines -> Technology): per machine, the cutting values for each
// thickness. A technology (e.g. "ST37 80 A O2/Air") is used for the materials tagged on it and the
// thicknesses in its range; its rows hold kerf, speeds, pierce time, lead lengths and gaps.

import type { Technology } from "./machine";

export interface TechRow {
  thicknessMm: number;
  kerfMm: number;
  /** Cutting speed [mm/min] (laser: E001, fast) */
  speed: number;
  /** Speed for small holes [mm/min] (laser: E003, slow) */
  smallHoleSpeed: number;
  /** Laser: E002, medium speed [mm/min] (contours up to "Medium (E002) up to"); 0 = the fast one */
  midSpeed?: number;
  /** Laser: E004, trace speed [mm/min] (marking); 0 = the fast one */
  traceSpeed?: number;
  /** Laser: quick pierce time [s] (LVD #102), for the estimates of contours started with a quick pierce
   *  (Inline cut); 0 = not counted */
  quickPierceS?: number;
  /** Holes up to this size are small holes [mm] */
  smallHoleMm: number;
  /** Pierce time [s] */
  pierceS: number;
  /** Torch down and up again for a contour [s] (plasma: its height control), for the time estimates; 0 = not counted */
  torchS?: number;
  holeLeadInMm: number;
  holeLeadOutMm: number;
  /** Gap between the lead-in and lead-out points along the contour [mm]: + cuts past the start, − leaves a tab */
  holeGapMm?: number;
  /** Arc leads: radius [mm] */
  holeLeadRadiusMm?: number;
  outLeadInMm: number;
  outLeadOutMm: number;
  outGapMm?: number;
  /** Arc leads on the outline: radius [mm] */
  outLeadRadiusMm: number;
  /** Common pierce: the lead-out of each outline started from the pierce point (Process → Common pierce,
   *  To the corner) [mm]; its lead-in is the way from the pierce point. 0 / missing: none */
  cpLeadOutMm?: number;
  /** Loop corners (Auto cut → Loop corners): at a sharp corner the cut goes on past it this far [mm] ... */
  loopOutMm?: number;
  /** ... turns round in a loop of this radius [mm] (0 / missing: no loops) ... */
  loopRadiusMm?: number;
  /** ... and comes back in to the corner along the next edge from this far [mm] */
  loopInMm?: number;
  /** Round corners: each sharp corner (its sides meeting at 5° to 165°) of the outlines and holes cut on a
   *  round of this radius [mm] (job/roundCorners.ts); 0 / missing: sharp */
  roundMm?: number;
  /** Round corners: a tip (sides meeting under 5°, a straight edge running into a tangent circle) cut off on a
   *  round of this radius [mm], as far back as it needs; 0 / missing: sharp */
  roundTipMm?: number;
  /** Angled leads: lead-in / lead-out angle to the edge [°]; 0 = the type's default (corner 90°, angled 45°) */
  leadInAngle?: number;
  leadOutAngle?: number;
  partGapMm: number;
  borderMm: number;
  /** Remnant cuts: where the cut starts / ends from a sheet edge it runs to [mm]: + inside the sheet (an
   *  uncut bridge), − beyond the edge (off the plate) */
  remGapInMm?: number;
  remGapOutMm?: number;
  /** Remnant cuts: distance kept from the parts [mm]; 0 = Settings → Stock → Remnants */
  remMinDistMm?: number;
  /** Remnant cuts: lead-in / lead-out [mm] (the type: Leads & cutting) */
  remLeadInMm?: number;
  remLeadOutMm?: number;
  /** Laser: a contour up to this size (its longer side) is cut as a middle / little one (LVD E002 / E003);
   *  0 = not used */
  midSizeMm?: number;
  littleSizeMm?: number;
  /** Laser: pierce every contour first, then cut them (LVD #516): 1 = on, 0 = off */
  prePierce?: number;
  /** Laser: the machine's technology program for this row (LVD M98P..., e.g. 6050 = mild steel 5 mm); 0 = not set */
  techProgram?: number;
  /** Laser: AUTO CUT traces first, over the whole sheet, in the order of the shortest rapids: 1 = on,
   *  0 = off; not set = on from 4 mm up */
  traceShortest?: number;
  /** Micro joints (Process -> Micro joint): their length [mm] (0 = 1 mm) */
  mjGapMm?: number;
  /** after a micro joint the cut starts again with: 1 = a normal pierce, 2 = a quick pierce, 0 = no pierce */
  mjPierce?: number;
  /** Material tags of the technology this thickness is not for (not stocked or not cut in it): the
   *  thickness is left out of that material's thickness lists (import, part and sheet properties). The
   *  row's values still cut a sheet of it. Missing: for every tag. */
  skip?: string[];
  /** Other values of an imported table, kept as they came (by their name there) */
  extra?: Record<string, number>;
}

export interface TechSet {
  id: string;
  name: string;
  /** Material tags it is used for (S235, Mn12, ...) */
  materials: string[];
  /** Thicknesses it is used for [mm] */
  minMm: number;
  maxMm: number;
  rows: TechRow[];
  /** What it is for (e.g. the power source it was made with) */
  note?: string;
}

export type RowKey = Exclude<keyof TechRow, "extra" | "skip">;

const low = (s: string) => s.trim().toLowerCase();
/** Is this thickness row for the material (one of its technology's tags, not skipped)? */
export const rowForMaterial = (r: TechRow, material: string) => !r.skip?.some((x) => low(x) === low(material));

/** The longest lead the Technology table takes [mm] (a 1,000,000 mm lead was posted: QA GB-17). */
export const LEAD_MAX = 100;
/** The biggest E002 / E003 size limit [mm] (no limit: a typo of 80 000 made every contour slow: QA R2-17). */
export const SIZE_CLASS_MAX = 1000;
/** A contour this much over a size limit still counts as within it [mm]: the outline path keeps 0.01 mm, so a
 *  4 mm hole may measure 4.004 (was 0.01 mm: a 4.009 mm contour took the 4 mm class, QA R2-16). */
export const SIZE_CLASS_TOL = 0.005;

export interface TechColumn {
  key: RowKey; label: string; unit: string; min?: number; max?: number;
  /** a whole number (a program number, a switch): 6021.5 is refused, not rounded to another program */
  whole?: boolean;
  /** the value of a row that has none set (else 0) */
  def?: (r: TechRow) => number;
}

/** From this thickness up AUTO CUT traces in the order of the shortest rapids, unless the row says otherwise [mm] */
export const TRACE_SHORTEST_FROM_MM = 4;
const traceDefault = (r: TechRow) => (r.thicknessMm >= TRACE_SHORTEST_FROM_MM - 1e-6 ? 1 : 0);

/** A row's value in a column: what is set, else the column's default. */
export const cellValue = (r: TechRow, c: TechColumn): number => r[c.key] ?? c.def?.(r) ?? 0;

/** Does AUTO CUT trace over the whole sheet in the order of the shortest rapids with this row? */
export const traceShortestOf = (r: TechRow) => (r.traceShortest ?? traceDefault(r)) === 1;

/** The table's columns, in groups, as shown and exported. */
export const TECH_COLUMNS: { group: string; only?: Technology[]; except?: Technology[]; cols: TechColumn[] }[] = [
  { group: "Cutting", except: ["laser"], cols: [
    { key: "kerfMm", label: "Kerf", unit: "mm" },
    { key: "speed", label: "Speed", unit: "mm/min" },
    { key: "smallHoleSpeed", label: "Small holes", unit: "mm/min" },
    { key: "smallHoleMm", label: "Small hole up to", unit: "mm" },
    { key: "pierceS", label: "Pierce", unit: "s" },
    { key: "torchS", label: "Torch down / up", unit: "s" },
  ] },
  // laser: the four speeds of the machine's own technology tables (LVD E001 - E004), to match them one to one
  { group: "Cutting", only: ["laser"], cols: [
    { key: "kerfMm", label: "Kerf", unit: "mm" },
    { key: "speed", label: "E001 Fast speed", unit: "mm/min" },
    { key: "midSpeed", label: "E002 Medium speed", unit: "mm/min" },
    { key: "smallHoleSpeed", label: "E003 Slow speed", unit: "mm/min" },
    { key: "traceSpeed", label: "E004 Trace speed", unit: "mm/min" },
    { key: "pierceS", label: "Pierce", unit: "s" },
    { key: "quickPierceS", label: "Quick pierce", unit: "s" },
  ] },
  { group: "Holes · leads", cols: [
    { key: "holeLeadInMm", label: "Lead-in", unit: "mm", max: LEAD_MAX },
    { key: "holeLeadOutMm", label: "Lead-out", unit: "mm", max: LEAD_MAX },
    { key: "holeGapMm", label: "Gap", unit: "mm", min: -1000 },
    { key: "holeLeadRadiusMm", label: "Arc radius", unit: "mm" },
  ] },
  { group: "Outline · leads", cols: [
    { key: "outLeadInMm", label: "Lead-in", unit: "mm", max: LEAD_MAX },
    { key: "outLeadOutMm", label: "Lead-out", unit: "mm", max: LEAD_MAX },
    { key: "outGapMm", label: "Gap", unit: "mm", min: -1000 },
    { key: "outLeadRadiusMm", label: "Arc radius", unit: "mm" },
  ] },
  { group: "Common pierce", cols: [
    { key: "cpLeadOutMm", label: "Lead-out", unit: "mm", max: LEAD_MAX },
  ] },
  { group: "Loop corners", cols: [
    { key: "loopOutMm", label: "Lead-out", unit: "mm", max: LEAD_MAX },
    { key: "loopRadiusMm", label: "Radius", unit: "mm", max: LEAD_MAX },
    { key: "loopInMm", label: "Lead-in", unit: "mm", max: LEAD_MAX },
  ] },
  { group: "Round corners", cols: [
    { key: "roundMm", label: "Radius", unit: "mm", max: 20 },
    { key: "roundTipMm", label: "Tip radius", unit: "mm", max: 20 },
  ] },
  { group: "Angled leads", cols: [
    { key: "leadInAngle", label: "In angle", unit: "°", max: 180 },
    { key: "leadOutAngle", label: "Out angle", unit: "°", max: 180 },
  ] },
  { group: "Gaps", cols: [
    { key: "partGapMm", label: "Parts", unit: "mm" },
    { key: "borderMm", label: "Sheet trim", unit: "mm" },
  ] },
  { group: "Remnant cut", cols: [
    { key: "remGapInMm", label: "Gap in", unit: "mm", min: -1000 },
    { key: "remGapOutMm", label: "Gap out", unit: "mm", min: -1000 },
    { key: "remMinDistMm", label: "To parts", unit: "mm" },
    { key: "remLeadInMm", label: "Lead-in", unit: "mm", max: LEAD_MAX },
    { key: "remLeadOutMm", label: "Lead-out", unit: "mm", max: LEAD_MAX },
  ] },
  { group: "Micro joint", cols: [
    { key: "mjGapMm", label: "Length", unit: "mm", def: () => 1 },
    { key: "mjPierce", label: "Restart", unit: "0 none, 1 pierce, 2 quick", max: 2, whole: true, def: () => 1 },
  ] },
  { group: "Laser", only: ["laser"], cols: [
    { key: "midSizeMm", label: "Medium (E002) up to", unit: "mm", max: SIZE_CLASS_MAX },
    { key: "littleSizeMm", label: "Slow (E003) up to", unit: "mm", max: SIZE_CLASS_MAX },
    { key: "prePierce", label: "Pre-pierce", unit: "1 = on", max: 1, whole: true },
    { key: "techProgram", label: "Tech program", unit: "no.", max: 99999, whole: true },
    { key: "traceShortest", label: "Trace shortest", unit: "1 = on", max: 1, whole: true, def: traceDefault },
  ] },
];

/** The column groups shown for a machine's technology (all when not known). */
export const techColumnsFor = (technology?: Technology) => TECH_COLUMNS.filter((g) =>
  // the laser's Cutting replaces the others' (a machine of no known kind: the others')
  g.except ? !(technology && g.except.includes(technology))
  : g.group === "Cutting" ? !!technology && !!g.only?.includes(technology)
  : !g.only || !technology || g.only.includes(technology));

/** Laser: a contour's class as the LVD output writes it (E001 fast .. E004 trace): its longer side
 *  against "Medium (E002) up to" / "Slow (E003) up to" (outlines too), a trace E004, an open cut E001. */
export function laserClass(row: TechRow, c: { kind: string; w: number; h: number }): 1 | 2 | 3 | 4 {
  if (c.kind === "trace") return 4;
  if (c.kind === "open") return 1;
  const size = Math.max(c.w, c.h);
  if ((row.littleSizeMm ?? 0) > 0 && size <= row.littleSizeMm! + SIZE_CLASS_TOL) return 3;
  if ((row.midSizeMm ?? 0) > 0 && size <= row.midSizeMm! + SIZE_CLASS_TOL) return 2;
  return 1;
}

/** A contour's cutting speed [mm/min] for the time estimates. Laser: by its class (E001 - E004, as the
 *  machine cuts it); a speed not set: the fast one. Else: the cutting speed, small holes (marked, or up
 *  to "Small hole up to") at the small-hole speed. */
export function speedFor(row: TechRow, c: { kind: string; w: number; h: number; small?: boolean }, laser: boolean): number {
  if (laser) {
    const e = laserClass(row, c);
    const v = e === 2 ? row.midSpeed : e === 3 ? row.smallHoleSpeed : e === 4 ? row.traceSpeed : row.speed;
    return v && v > 0 ? v : row.speed;
  }
  const small = c.kind === "inner" && (c.small || (row.smallHoleMm > 0 && (c.w + c.h) / 2 <= row.smallHoleMm));
  return small && row.smallHoleSpeed > 0 ? row.smallHoleSpeed : row.speed;
}

export const emptyRow = (thicknessMm: number): TechRow => ({
  thicknessMm, kerfMm: 0, speed: 0, smallHoleSpeed: 0, smallHoleMm: 0, pierceS: 0,
  holeLeadInMm: 0, holeLeadOutMm: 0, holeGapMm: 0, holeLeadRadiusMm: 0, outLeadInMm: 0, outLeadOutMm: 0, outGapMm: 0, outLeadRadiusMm: 0, cpLeadOutMm: 0, loopOutMm: 0, loopRadiusMm: 0, loopInMm: 0, roundMm: 0, roundTipMm: 0,
  leadInAngle: 0, leadOutAngle: 0, partGapMm: 0, borderMm: 0,
  remGapInMm: 0, remGapOutMm: 0, remMinDistMm: 0, remLeadInMm: 0, remLeadOutMm: 0,
  midSizeMm: 0, littleSizeMm: 0, prePierce: 0, techProgram: 0, mjGapMm: 1, mjPierce: 1, midSpeed: 0, traceSpeed: 0, quickPierceS: 0,
});

export const newTechnology = (name = "New technology"): TechSet => ({
  id: `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, name, materials: [], minMm: 0, maxMm: 0, rows: [],
});

const byThickness = (a: TechRow, b: TechRow) => a.thicknessMm - b.thicknessMm;

/** A new thickness: a copy of the next thicker row (else the next thinner one), with the new thickness. */
export function addThickness(t: TechSet, thicknessMm: number): TechSet {
  if (!(thicknessMm > 0) || t.rows.some((r) => Math.abs(r.thicknessMm - thicknessMm) < 1e-6)) return t;
  const rows = [...t.rows].sort(byThickness);
  const from = rows.find((r) => r.thicknessMm > thicknessMm) ?? rows[rows.length - 1];
  const row: TechRow = from ? { ...from, extra: from.extra && { ...from.extra }, skip: from.skip && [...from.skip], thicknessMm } : emptyRow(thicknessMm);
  return { ...t, rows: [...rows, row].sort(byThickness) };
}

/** Is this row used (its thickness in the technology's range)? A range of 0-0 means all. */
export const inRange = (t: TechSet, mm: number) => (!t.minMm && !t.maxMm) || (mm >= t.minMm - 1e-6 && mm <= (t.maxMm || Infinity) + 1e-6);

/** The materials the machines have a technology for: every material tag of their Technology tables
 *  (a table without tags takes any material, so it names none). One spelling each, A to Z. */
export function techMaterials(techSets: (TechSet[] | undefined)[]): string[] {
  const by = new Map<string, string>();
  for (const techs of techSets) for (const t of techs ?? []) for (const m of t.materials) {
    const k = m.trim().toLowerCase();
    if (k && !by.has(k)) by.set(k, m.trim());
  }
  return [...by.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** The thicknesses the machines have a Technology row for with this material (any material: all). */
export function techThicknesses(techSets: (TechSet[] | undefined)[], material: string): number[] {
  const m = material.trim().toLowerCase();
  const out = new Set<number>();
  for (const techs of techSets) for (const t of techs ?? []) {
    if (m && t.materials.length && !t.materials.some((x) => x.trim().toLowerCase() === m)) continue;
    // a row not for this material (its tag unticked on the row) is left out
    for (const r of t.rows) if (r.thicknessMm > 0 && inRange(t, r.thicknessMm) && (!m || !t.materials.length || rowForMaterial(r, m))) out.add(r.thicknessMm);
  }
  return [...out].sort((a, b) => a - b);
}

/** The row for a material and thickness: from the first technology tagged with that material whose range has it. */
export function techRowFor(techs: TechSet[] | undefined, material: string, thicknessMm: number): { tech: TechSet; row: TechRow } | null {
  const m = material.trim().toLowerCase();
  for (const tech of techs ?? []) {
    // no material tags: any material (on plasma only the thickness matters)
    if (tech.materials.length && !tech.materials.some((x) => x.toLowerCase() === m)) continue;
    if (!inRange(tech, thicknessMm)) continue;
    const row = tech.rows.find((r) => Math.abs(r.thicknessMm - thicknessMm) < 1e-6);
    if (row) return { tech, row };
  }
  return null;
}

// ---------------------------------------------------------------- import: dBASE (.DBF) table

/** The fields of a HACO material table (S_MAT.DBF), as named in its GEO / TIME / geolim files. */
const DBF_FIELDS: Partial<Record<RowKey, string>> = {
  kerfMm: "S13", speed: "S101", smallHoleSpeed: "S102", smallHoleMm: "S65", pierceS: "S107",
  holeLeadInMm: "S10", holeLeadOutMm: "S11", holeLeadRadiusMm: "S12", outLeadInMm: "S40", outLeadOutMm: "S41", outLeadRadiusMm: "S42",
  partGapMm: "S17", borderMm: "S18",
};

/** Reads a dBASE III table: field names and the rows (deleted ones left out), values as text. */
export function readDbf(buf: ArrayBuffer): { fields: string[]; rows: Record<string, string>[] } {
  const b = new DataView(buf), u8 = new Uint8Array(buf);
  if (buf.byteLength < 33) throw new Error("Not a dBASE table (too short)");
  const n = b.getUint32(4, true), headLen = b.getUint16(8, true), recLen = b.getUint16(10, true);
  const fields: { name: string; len: number }[] = [];
  for (let o = 32; o + 32 <= headLen && u8[o] !== 0x0d; o += 32) {
    let name = "";
    for (let i = 0; i < 11 && u8[o + i]; i++) name += String.fromCharCode(u8[o + i]);
    fields.push({ name: name.trim(), len: u8[o + 16] });
  }
  if (!fields.length || headLen + n * recLen > buf.byteLength + 1) throw new Error("Not a dBASE table");
  const dec = new TextDecoder("windows-1250");
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < n; i++) {
    const at = headLen + i * recLen;
    if (u8[at] === 0x2a) continue;                       // deleted
    let p = at + 1;
    const row: Record<string, string> = {};
    for (const f of fields) { row[f.name] = dec.decode(u8.subarray(p, p + f.len)).trim(); p += f.len; }
    rows.push(row);
  }
  return { fields: fields.map((f) => f.name), rows };
}

/** "ST37-80A-O2-AIR" -> "ST37 80 A O2/Air" */
function techName(code: string) {
  const parts = code.split("-").filter(Boolean);
  const gas = (g: string) => (g.length > 2 ? g[0] + g.slice(1).toLowerCase() : g);
  if (parts.length >= 2 && /^\d+A$/i.test(parts[1])) return `${parts[0]} ${parts[1].slice(0, -1)} A${parts.length > 2 ? " " + parts.slice(2).map(gas).join("/") : ""}`;
  return code;
}

/** Technologies from a material table (.DBF): one per technology name, a row per thickness. */
export function technologiesFromDbf(buf: ArrayBuffer): TechSet[] {
  const { fields, rows } = readDbf(buf);
  const has = (f: string) => fields.includes(f);
  if (!has("TECH") || !has("DIKTE")) throw new Error("This table has no TECH and DIKTE (thickness) columns");
  const num = (v: string | undefined) => { const x = parseFloat((v ?? "").replace(",", ".")); return Number.isFinite(x) ? x : 0; };
  const mapped = new Set(Object.values(DBF_FIELDS));
  const groups = new Map<string, TechSet>();
  for (const r of rows) {
    const code = r.TECH?.trim();
    const t = num(r.DIKTE);
    if (!code || !(t > 0)) continue;
    let tech = groups.get(code);
    if (!tech) { tech = { ...newTechnology(techName(code)), materials: [] }; groups.set(code, tech); }
    const row = emptyRow(t);
    for (const [k, f] of Object.entries(DBF_FIELDS)) (row as unknown as Record<string, number>)[k] = num(r[f!]);
    const extra: Record<string, number> = {};
    for (const f of fields) if (/^S\d+$/.test(f) && !mapped.has(f) && num(r[f])) extra[f] = num(r[f]);
    row.extra = extra;
    tech.rows.push(row);
  }
  return [...groups.values()].map((t) => {
    const rows = t.rows.sort(byThickness);
    return { ...t, rows, minMm: rows[0].thicknessMm, maxMm: rows[rows.length - 1].thicknessMm };
  });
}

// ---------------------------------------------------------------- import: CSV

/** Every column's heading as the CSV export writes it ("Holes Lead-in mm"), for every kind of machine. */
function csvHeadings(): Map<string, RowKey> {
  const m = new Map<string, RowKey>();
  for (const g of TECH_COLUMNS) for (const c of g.cols) m.set(`${g.group.replace(" · leads", "")} ${c.label} ${c.unit}`.toLowerCase(), c.key);
  return m;
}

/** CSV text into rows of cells (";" as GNEZDO writes it and a spreadsheet saves it here; "," or a tab when the
 *  heading has no ";"); quoted cells may hold the separator, quotes ("") and line breaks. */
function csvCells(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/**
 * Technologies from a CSV as Technology → Export CSV writes it (and as a spreadsheet saves it back): a row per
 * thickness, the technology's name, material tags and range on each. Its material tags and range come with
 * it; `keys`: the columns it has (a table imported over one of the same name keeps the values of the others).
 */
export function technologiesFromCsv(text: string): { techs: TechSet[]; keys: RowKey[]; unknown: string[] } {
  const cells = csvCells(text);
  const head = (cells[0] ?? []).map((h) => h.trim());
  const at = (name: string) => head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const iName = at("Technology"), iMat = at("Materials"), iFrom = at("Used from mm"), iTo = at("Used to mm"), iT = at("Thickness mm"), iFor = at("Thickness for materials");
  if (iName < 0 || iT < 0) throw new Error("Not a GNEZDO technology table: its first row needs the columns Technology and Thickness mm (as Export CSV writes them)");
  const known = csvHeadings();
  const cols: { i: number; key: RowKey }[] = [];
  const unknown: string[] = [];
  head.forEach((h, i) => {
    if ([iName, iMat, iFrom, iTo, iT, iFor].includes(i) || !h) return;
    const key = known.get(h.toLowerCase());
    if (key) cols.push({ i, key }); else unknown.push(h);
  });
  // a number as typed: "0.2" or "0,2"; empty: not set
  const num = (v: string | undefined) => { const s = (v ?? "").trim().replace(",", "."); if (!s) return null; const x = Number(s); return Number.isFinite(x) ? x : NaN; };
  const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const groups = new Map<string, TechSet>();
  cells.slice(1).forEach((r, n) => {
    const name = (r[iName] ?? "").trim();
    const t = num(r[iT]);
    if (!name && t === null) return;
    if (!name || t === null || !(t > 0)) throw new Error(`Line ${n + 2}: a technology name and a thickness above 0 are needed`);
    let tech = groups.get(name.toLowerCase());
    if (!tech) {
      tech = { ...newTechnology(name), materials: iMat >= 0 ? list(r[iMat]) : [], minMm: num(r[iFrom]) ?? 0, maxMm: num(r[iTo]) ?? 0 };
      groups.set(name.toLowerCase(), tech);
    }
    if (tech.rows.some((x) => Math.abs(x.thicknessMm - t) < 1e-6)) throw new Error(`Line ${n + 2}: ${name} has ${t} mm twice`);
    const row = emptyRow(t);
    for (const c of cols) {
      const v = num(r[c.i]);
      if (v === null) continue;
      if (Number.isNaN(v)) throw new Error(`Line ${n + 2}, ${head[c.i]}: "${r[c.i]}" is not a number`);
      (row as unknown as Record<string, number>)[c.key] = v;
    }
    // the materials this thickness is not for (Thickness for materials: the ones it is for)
    if (iFor >= 0) {
      const forM = list(r[iFor]).map((m) => m.toLowerCase());
      const skip = tech.materials.filter((m) => !forM.includes(m.toLowerCase()));
      if (skip.length) row.skip = skip;
    }
    tech.rows.push(row);
  });
  if (!groups.size) throw new Error("There are no rows in this table");
  const techs = [...groups.values()].map((t) => ({ ...t, rows: t.rows.sort(byThickness) }));
  return { techs, keys: cols.map((c) => c.key), unknown };
}

// ---------------------------------------------------------------- export: CSV

export function technologiesCsv(techs: TechSet[], technology?: Technology): string {
  const groups = techColumnsFor(technology);
  const cols = groups.flatMap((g) => g.cols);
  const q = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ["Technology", "Materials", "Used from mm", "Used to mm", "Thickness mm", "Thickness for materials", ...cols.map((c) => `${g(c.key)} ${c.label} ${c.unit}`)];
  function g(k: RowKey) { return groups.find((x) => x.cols.some((c) => c.key === k))!.group.replace(" · leads", ""); }
  const lines = [head.map(q).join(";")];
  for (const t of techs) for (const r of t.rows)
    lines.push([t.name, t.materials.join(", "), String(t.minMm), String(t.maxMm), String(r.thicknessMm), t.materials.filter((m) => rowForMaterial(r, m)).join(", "), ...cols.map((c) => String(cellValue(r, c)))].map(q).join(";"));
  return lines.join("\r\n") + "\r\n";
}
