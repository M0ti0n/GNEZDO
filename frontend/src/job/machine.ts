// Machines (GNEZDO menu -> Settings -> Machines): shared by everyone, kept on the server (in the demo,
// in the browser). A job is nested for one machine: its 0,0 corner, cutting area and gaps.

/** The sheet corner where the machine's 0,0 is; nesting packs the parts towards it. */
import { techRowFor, type TechRow, type TechSet } from "./technology";
import { LEAD_TYPES, type LeadRules } from "./leads";
import type { Postprocessor } from "./postprocessor";

export type Origin = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export const ORIGINS: { id: Origin; label: string }[] = [
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
];

export type Technology = "laser" | "plasma" | "waterjet" | "other";

export const TECHNOLOGIES: { id: Technology; label: string }[] = [
  { id: "laser", label: "Laser" },
  { id: "plasma", label: "Plasma" },
  { id: "waterjet", label: "Waterjet" },
  { id: "other", label: "Other" },
];

export interface Machine {
  id: string;
  name: string;
  technology: Technology;
  /** The largest sheet it can cut [mm]. */
  cutLengthMm: number;
  cutWidthMm: number;
  origin: Origin;
  /** Default gaps of a new sheet for this machine [mm]: edges by the machine's axes, between parts. */
  trims: { xMinus: number; xPlus: number; yMinus: number; yPlus: number };
  partGapMm: number;
  /** Cutting beam diameter [mm]; 0 = not set. */
  kerfMm: number;
  /** Rapid speed for the time estimates (reports, simulation) [mm/min]; missing = the technology's default. */
  rapidMmMin?: number;
  /** For the time estimates: how long the controller's head up / move / down (and finding the sheet height)
   *  takes at a rapid move before each contour cut, each pierce of the pre-pierce pass, each trace stroke [s];
   *  0 or missing: the head stays down there (or no time counted). Only the controller decides when it lifts. */
  headS?: { cut?: number; pre?: number; trace?: number };
  /** Holes marked with the Hole tool (Import 2D) are cut this size, in % of the drawn size (the plasma
   *  cuts holes smaller than drawn: 115 = 15 % bigger); missing = 100, as drawn. */
  holeCompPct?: number;
  /** Which line properties it cuts; the others are skipped for its jobs (missing = it can). */
  lines?: Partial<Record<LineCapability, boolean>>;
  /** Writes its NC programs (Settings -> Machines -> NC output); missing = none yet. */
  postprocessor?: Postprocessor;
  /** How the automatic cut orders the parts (missing = the defaults). */
  cutOrder?: Partial<CutOrderRules>;
  /** Where the automatic cut puts which lead pair (Settings -> Machines -> Leads & cutting); missing = the defaults. */
  leads?: Partial<LeadRules>;
  /** Technology tables: cutting values per material and thickness (Settings -> Machines -> Technology). */
  technologies?: TechSet[];
  /** Where the server writes this machine's files (Settings -> Machines -> Machine -> Folders). Not in an exported machine file. */
  folders?: Partial<MachineFolders>;
}

/** A machine's folders, paths on the GNEZDO server (or a network share it reaches). */
export interface MachineFolders {
  /** NC programs go here. */
  nc: string;
  /** No NC folder: the NC program is downloaded in the browser instead (else it cannot be written). */
  ncDownload: boolean;
  /** Job files go here, when jobFile is ticked. */
  jobs: string;
  /** Every job saved for the machine is also written as a file (the database stays the main copy). */
  jobFile: boolean;
}

export const foldersOf = (m: Machine | undefined): MachineFolders => ({ nc: "", ncDownload: false, jobs: "", jobFile: false, ...(m?.folders ?? {}) });

/** Line properties of a part a machine may or may not do (contours it always cuts). */
export type LineCapability = "commonCut" | "openCut" | "trace" | "hole";

export const LINE_CAPABILITIES: { id: LineCapability; label: string; help: string }[] = [
  { id: "commonCut", label: "Common cut", help: "Shared straight edges of neighboring parts cut once" },
  { id: "openCut", label: "Open cut", help: "Cut along open lines (slits)" },
  { id: "trace", label: "Tracing", help: "Marking / engraving lines, not cut through" },
  { id: "hole", label: "Holes", help: "Holes cut at the small-hole speed (off: every hole at the cutting speed; a laser keeps its E003 class)" },
];

/** The machine's cut order rules for Generate path, in this rank: always (not switchable) holes and
 * tracing first, the outline last, and a part lying inside another part's outline / window before that
 * part (no islands); then, when ticked, significantly bigger parts last (heat expansion). These outrank
 * the order the operator picks under AUTO CUT (direction, shortest travel, small to big, ...). */
export interface CutOrderRules {
  /** Significantly bigger parts last, so heat expansion does not shift the plate. "Last" within the big
   * part's bounding box only: the AUTO CUT order (e.g. left to right) runs as usual up to the box, then
   * cuts every part in the box (touching it counts) in the same order, then the big part, then carries
   * on past the box. Parts away from the box are not held back. */
  bigLast: boolean;
  /** "Significantly bigger": area over this many times the sheet's median part ... */
  bigTimesMedian: number;
  /** ... or over this share of the sheet [%] */
  bigSheetPct: number;
  /** Tracing first, over the whole sheet (not part by part), in the order of the shortest rapids:
   *  each trace line next is the one whose nearer end is nearest, cut from that end. */
  traceShortest: boolean;
}

export const DEFAULT_CUT_ORDER: CutOrderRules = { bigLast: true, bigTimesMedian: 5, bigSheetPct: 20, traceShortest: false };

export const cutOrderOf = (m: Machine | undefined): CutOrderRules => {
  const r = { ...DEFAULT_CUT_ORDER, ...(m?.cutOrder ?? {}) };
  // machines saved earlier also carry directions and holes / inside first: directions go to AUTO CUT, the rest is always on
  return { bigLast: r.bigLast, bigTimesMedian: r.bigTimesMedian, bigSheetPct: r.bigSheetPct, traceShortest: !!r.traceShortest };
};

/** Rapid speed assumed when a machine has none set [mm/min]: plasma as on the HACO (14,000), laser a guess. */
export const DEFAULT_RAPID_MM_MIN: Record<Technology, number> = { laser: 20000, plasma: 14000, waterjet: 20000, other: 20000 };

/** Hole compensation as a factor (1 = as drawn); kept between 50 % and 200 %. */
export const holeCompOf = (m: Machine | undefined): number => {
  const p = m?.holeCompPct;
  return p && p > 0 ? Math.min(200, Math.max(50, p)) / 100 : 1;
};

/** The machine's rapid speed for the time estimates [mm/min]. */
/** The machine's head up / down times [s] (Machine.headS), 0 where not set. */
export const headOf = (m: Machine | undefined) => ({ cut: m?.headS?.cut || 0, pre: m?.headS?.pre || 0, trace: m?.headS?.trace || 0 });

export const rapidOf = (m: Machine | undefined): number =>
  (m?.rapidMmMin && m.rapidMmMin > 0 ? m.rapidMmMin : DEFAULT_RAPID_MM_MIN[m?.technology ?? "laser"]) ?? 20000;

/** Does the machine do this line property? */
export const machineCan = (m: Machine | undefined, c: LineCapability) => m?.lines?.[c] !== false;

/** A Technology row as this machine cuts with it: Holes unticked (What it cuts), no small-hole speed (every
 *  hole at the cutting speed). A laser keeps it: there it is the E003 class's speed, the machine's own. */
export const rowAsCut = <R extends Pick<TechRow, "smallHoleSpeed">>(m: Machine, row: R): R =>
  !machineCan(m, "hole") && m.technology !== "laser" ? { ...row, smallHoleSpeed: 0 } : row;

/** A deleted machine, remembered: its saved jobs keep its id (a machine added again under its name offers to take them). */
export interface DeletedMachine { id: string; name: string; at: string;
  /** the whole machine as it was (settings, technology tables, postprocessor, folders): Restore brings it back */
  machine?: Machine }
export interface MachineList { defaultId: string; list: Machine[]; deleted?: DeletedMachine[] }

export const newMachine = (n: number, base?: Partial<Machine>): Machine => ({
  id: `m${Date.now().toString(36)}${n}`, name: `Machine ${n}`, technology: "laser",
  cutLengthMm: 3000, cutWidthMm: 1500, origin: "top-left",
  trims: { xMinus: 5, xPlus: 5, yMinus: 5, yPlus: 5 }, partGapMm: 5, kerfMm: 0,
  ...base,
});

/**
 * A machine as it can be used: its numbers as numbers (a text "3000" or "4,5" read as one), sizes over 0, gaps
 * and kerf 0 or more, a known technology, 0,0 corner and lead types. QA R3-17: a machine file with a
 * cutting length of "3000" (text: "3000" + 0.5 made "30000.5"), null or -1 switched the sheet size check
 * off, an origin "middle" was taken and the program written in a frame nobody knew. The machine (numbers
 * as numbers); a text: what is wrong, by its field.
 */
export function checkMachine(m: Machine): Machine | string {
  const of = `machine ${JSON.stringify(m?.name ?? "")}`;
  if (!m || typeof m !== "object") return "not a machine";
  const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.trim().replace(",", ".")) : NaN);
  const out: Machine = { ...m, trims: { ...(m.trims ?? {}) } as Machine["trims"] };
  const need = (label: string, v: unknown, ok: (n: number) => boolean, what: string): number | string => {
    const n = num(v);
    return Number.isFinite(n) && ok(n) ? n : `${of}: ${label} is ${JSON.stringify(v ?? null)}: it must be ${what}`;
  };
  for (const [k, label] of [["cutLengthMm", "the cutting length"], ["cutWidthMm", "the cutting width"]] as const) {
    const n = need(label, m[k], (x) => x > 0, "a number over 0 (mm)");
    if (typeof n === "string") return n;
    out[k] = n;
  }
  for (const [k, label] of [["partGapMm", "the part gap"], ["kerfMm", "the kerf"]] as const) {
    const n = need(label, m[k] ?? 0, (x) => x >= 0, "a number, 0 or more (mm)");
    if (typeof n === "string") return n;
    out[k] = n;
  }
  if (!m.trims || typeof m.trims !== "object") return `${of}: the sheet trims are ${JSON.stringify(m.trims ?? null)}: they must be four numbers (X−, X+, Y−, Y+)`;
  for (const k of ["xMinus", "xPlus", "yMinus", "yPlus"] as const) {
    const n = need(`the sheet trim ${k}`, m.trims[k] ?? 0, (x) => x >= 0, "a number, 0 or more (mm)");
    if (typeof n === "string") return n;
    out.trims[k] = n;
  }
  for (const [k, label] of [["rapidMmMin", "the rapid speed"], ["holeCompPct", "the hole size"]] as const) {
    if (m[k] === undefined || m[k] === null) { delete out[k]; continue; }
    const n = need(label, m[k], (x) => x > 0, "a number over 0");
    if (typeof n === "string") return n;
    out[k] = n;
  }
  if (!TECHNOLOGIES.some((t) => t.id === m.technology)) return `${of}: the technology is ${JSON.stringify(m.technology ?? null)}: it must be one of ${TECHNOLOGIES.map((t) => t.id).join(", ")}`;
  if (!ORIGINS.some((o) => o.id === m.origin)) return `${of}: the 0,0 corner (origin) is ${JSON.stringify(m.origin ?? null)}: it must be one of ${ORIGINS.map((o) => o.id).join(", ")}`;
  const lr = m.leads ?? {};
  for (const k of ["outCorner", "outOther", "holeCorner", "holeOther"] as const) {
    const v = lr[k];
    if (v !== undefined && !LEAD_TYPES.some((t) => t.id === v)) return `${of}: the lead type ${k} is ${JSON.stringify(v)}: it must be one of ${LEAD_TYPES.map((t) => t.id).join(", ")}`;
  }
  if (lr.place !== undefined && !ORIGINS.some((o) => o.id === lr.place)) return `${of}: the lead place is ${JSON.stringify(lr.place)}: it must be one of ${ORIGINS.map((o) => o.id).join(", ")}`;
  if (lr.sharpMaxDeg !== undefined) {
    const n = need("the sharp corner angle", lr.sharpMaxDeg, (x) => x > 0 && x < 180, "a number of degrees between 0 and 180");
    if (typeof n === "string") return n;
    out.leads = { ...lr, sharpMaxDeg: n };
  }
  return out;
}

export const DEFAULT_MACHINES: MachineList = (() => {
  const m = { ...newMachine(1), id: "laser-1", name: "Laser 1" };
  return { defaultId: m.id, list: [m] };
})();

const KEY = "gnezdo.machines";
const OLD_KEY = "gnezdo.machineSettings";  // one machine, before the list existed

/** Fills in what an older or partial list lacks. */
export function normalizeMachines(v: unknown): MachineList | null {
  const m = v as Partial<MachineList> | null;
  if (!m || !Array.isArray(m.list) || !m.list.length) return null;
  const list = m.list.map((x, i) => ({ ...newMachine(i + 1), ...x, trims: { ...newMachine(i + 1).trims, ...(x.trims ?? {}) } }));
  const deleted = Array.isArray(m.deleted) ? m.deleted.filter((d) => d && typeof d.id === "string" && !list.some((x) => x.id === d.id)) : [];
  return { defaultId: list.some((x) => x.id === m.defaultId) ? m.defaultId! : list[0].id, list, ...(deleted.length ? { deleted } : {}) };
}

/** From the browser: the saved list, else the single machine of earlier versions, else the defaults. */
export function loadLocalMachines(): MachineList {
  try {
    const saved = normalizeMachines(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    if (saved) return saved;
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? "null") as { origin?: Origin; cutLengthMm?: number; cutWidthMm?: number } | null;
    if (old) return { defaultId: "laser-1", list: [{ ...DEFAULT_MACHINES.list[0], ...old }] };
  } catch { /* defaults */ }
  return DEFAULT_MACHINES;
}

export function saveLocalMachines(m: MachineList) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* kept for this session */ }
}

export const machineOf = (m: MachineList, id: string | undefined): Machine =>
  m.list.find((x) => x.id === id) ?? m.list.find((x) => x.id === m.defaultId) ?? m.list[0];

/** A new sheet's gaps: from the machine's Technology row for the material and thickness (Gaps · Parts,
 *  Gaps · Sheet trim on all four edges, Cutting · Kerf as the cut diameter); what the row leaves empty,
 *  or a thickness without a row, from the machine's own values (Settings → Machines → Machine). */
export function gapsFor(m: Machine, material: string, thicknessMm: number): { trims: Machine["trims"]; partGapMm: number; kerfMm?: number } {
  const row = techRowFor(m.technologies, material, thicknessMm)?.row;
  const b = row && row.borderMm > 0 ? row.borderMm : null;
  const kerf = row && row.kerfMm > 0 ? row.kerfMm : m.kerfMm;
  return {
    trims: b !== null ? { xMinus: b, xPlus: b, yMinus: b, yPlus: b } : { ...m.trims },
    partGapMm: row && row.partGapMm > 0 ? row.partGapMm : m.partGapMm,
    ...(kerf > 0 ? { kerfMm: kerf } : {}),
  };
}

type Gapped = { material: string; thicknessMm: number; trims?: Machine["trims"]; partGapMm?: number; kerfMm?: number };

/** A change of a sheet's material or thickness: its gaps follow the Technology row when they were the
 *  old row's (gaps changed by hand stay). Returns the patch with the gaps added. */
export function withGaps<T extends Gapped>(m: Machine, sheet: T, patch: Partial<T>): Partial<T> {
  const material = patch.material ?? sheet.material, thicknessMm = patch.thicknessMm ?? sheet.thicknessMm;
  if (material === sheet.material && thicknessMm === sheet.thicknessMm) return patch;
  const was = gapsFor(m, sheet.material, sheet.thicknessMm);
  const same = JSON.stringify(sheet.trims ?? was.trims) === JSON.stringify(was.trims) && (sheet.partGapMm ?? was.partGapMm) === was.partGapMm && (sheet.kerfMm ?? was.kerfMm) === was.kerfMm;
  if (!same) return patch;
  const now = gapsFor(m, material, thicknessMm);
  return { ...patch, trims: now.trims, partGapMm: now.partGapMm, kerfMm: now.kerfMm } as Partial<T>;
}
