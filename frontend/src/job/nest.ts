// Nesting runs from the job tab: what is sent to the server (parts, stock, mode) and what comes back.
// The server runs the nesting engine; this works in the demo too when GNEZDO.exe serves the pages.
import { api } from "../api/api";
import type { JobPart } from "../api/types";
import type { CustomNestSettings } from "../components/CustomNestDialog";
import { DEFAULT_PART_GAP_MM, MACHINE_LIMIT, defaultTrims, fitsMachine, type StockSheet } from "./stock";
import type { Origin } from "./machine";
import { loadNestingRules, type LastSheetGoal } from "./nestRules";
import { diag, diagHeaders } from "./diag";
import { checkGeometry, commonLineIds, type Entity } from "../import/geometry";
import { liveContours, type CommonOrder, type CutRule, type SheetCut } from "./cutPath";
import { cutBody } from "./loopCorners";
import { reusesPierce } from "./commonPierce";
import type { SheetRemnant } from "./remnant";
import { cos, hypot, sin } from "./detMath";
import type { CommonPierceOptions } from "./commonPierce";
import type { InlineOptions } from "./inlineCut";

/** manual: a solution started by Add sheet (Manual nest), nested by hand */
export type NestMode = "fast" | "thorough" | "custom" | "manual";

export const NEST_MODE_LABEL: Record<NestMode, string> = { fast: "Fast nest", thorough: "Thorough nest", custom: "Custom nest", manual: "Manual nest" };

/** Distances until the technology tables exist [mm]. */
export const PART_GAP_MM = 5;
export const EDGE_GAP_MM = 5;

export interface NestRequestPart {
  id: string; name: string; path: string; qty: number;
  rotations: number[]; mirror: boolean; material: string; thicknessMm: number;
  /** Custom with common cut: the part's marked common cut lines, in the path's frame (y down, box corner at 0,0) */
  commonEdges?: [number, number, number, number][];
}

export interface NestRequestSheet {
  id: string; material: string; thicknessMm: number; lengthMm: number; widthMm: number;
  /** null: as many as needed */
  qty: number | null; source: string;
  /** gap from each edge to the parts by the machine's axes (X-, Y- at its 0,0) [mm] */
  trims: { xMinus: number; xPlus: number; yMinus: number; yPlus: number };
  partGapMm: number;
  kerfMm?: number;
  /** a shaped sheet (DXF): loops, mm, y down; first the outline, then holes */
  outline?: [number, number][][];
}

export interface NestRequest {
  mode: NestMode;
  /** the sheet corner the parts are packed towards (the machine's 0,0) */
  origin: Origin;
  minutes: number | null;
  stopAfterMinutes: number | null;
  partGapMm: number;
  edgeGapMm: number;
  /** Rules -> Nesting rules: how much a block's box may grow [%] */
  blockMarginPct?: number;
  /** Rules -> Nesting rules: search step (each round this many times wider than the last) */
  searchGrowth?: number;
  /** Custom: the share of the minutes for the cleanup after the nest [%] (Rules: 10-60, default 35). */
  cleanupPct?: number;
  /** Thorough: its minutes (2, 3, 4) and their share for the cleanup [%] (Rules). */
  thoroughMinutes?: number;
  thoroughCleanupPct?: number;
  /** Thorough / Custom: the cleanup's re-nesting tries side by side (Rules). */
  cleanupSideBySide?: boolean;   // false: one after another; left out: auto (by the PC's threads)
  /** Fast: the cleanup also re-nests the last sheet with the emptiest ones (Rules). */
  fastCleanup?: boolean;
  /** true: two main nests on a PC with 8+ threads (Rules -> Second nest: Auto); false or left out: one. */
  secondNest?: boolean;
  /** Rules -> Nesting rules: the last sheet's parts into the smallest box at 0,0, or as short as can be along X / Y */
  lastSheet?: "box" | "x" | "y";
  /** blocks before the nest (Custom when chosen, experimental) */
  blocks?: boolean;
  /** Custom: parts with common cut join into blocks along their marked lines (parts with Common cut ticked) */
  commonCut?: boolean;
  parts: NestRequestPart[];
  sheets: NestRequestSheet[];
  /**
   * Continuing a solution: its sheets with the parts already on them (they stay where they are);
   * `parts` are then only what is still missing, nested into these sheets first, then onto new ones.
   */
  fixedSheets?: FixedSheet[];
}

export interface FixedSheet {
  /** the sheet's place in the solution */
  index: number;
  id: string; material: string; thicknessMm: number; lengthMm: number; widthMm: number;
  outline?: [number, number][][];
  trims?: { xMinus: number; xPlus: number; yMinus: number; yPlus: number };
  partGapMm?: number; kerfMm?: number;
  parts: { path: string; x: number; y: number; angle: number; mirror: boolean }[];
}

export interface PlacedPart {
  partId: string; x: number; y: number; angle: number; mirror: boolean;
  /** Manual nest: pinned where it is (drag, arrow keys, slides and Arrange leave it); parts locked
   * together share the number, and unlocking one unlocks them all */
  lock?: number;
}

/** The part without its lock (a copy of a locked part comes out free). */
export const unlocked = (p: PlacedPart): PlacedPart => { const q = { ...p }; delete q.lock; return q; };

export interface NestedSheet {
  sheetId: string; lengthMm: number; widthMm: number; material: string; thicknessMm: number;
  /** a shaped sheet: its loops (y down), first the outline */
  outline?: [number, number][][];
  /** its own gaps (from its stock sheet, or changed on this sheet) */
  trims?: { xMinus: number; xPlus: number; yMinus: number; yPlus: number };
  partGapMm?: number;
  kerfMm?: number;
  /** how many times this layout is cut (1 when missing) */
  cutNumber?: number;
  /** pre-pierce for this sheet (Post process); missing = as its Technology row says */
  prePierce?: boolean;
  parts: PlacedPart[];
  /** the cut path (Process -> Auto cut); missing = not processed */
  cut?: SheetCut;
  /** the remnant (Process -> Remnant); missing = not worked out */
  remnant?: SheetRemnant;
  /** from a run continuing a solution: the parts added to that solution's sheet at this index */
  fixedIndex?: number;
  /** a last sheet nested again on its own (Solutions → its Last sheet rule, refresh): the rule it took */
  lastGoal?: LastSheetGoal;
}

/** The last sheet of each material / thickness (by index; one with parts: a sheet added empty in Manual nest
 *  is not it): their Last sheet rule can be changed. */
export function lastSheetsOf(sheets: NestedSheet[]): Set<number> {
  const last = new Map<string, number>();
  sheets.forEach((sh, i) => { if (sh.parts.length) last.set(`${sh.material.trim().toLowerCase()}|${sh.thicknessMm}`, i); });
  return new Set(last.values());
}

/**
 * A continued solution: its sheets with the parts a run added (sheets with a fixedIndex), then the
 * run's new sheets after them.
 */
export function continuedSheets(base: NestedSheet[], added: NestedSheet[]): NestedSheet[] {
  const out = base.map((sh) => ({ ...sh }));
  const fresh: NestedSheet[] = [];
  for (const sh of added) {
    const i = sh.fixedIndex;
    if (i != null && out[i]) out[i] = { ...out[i], parts: [...out[i].parts, ...sh.parts] };
    else { const { fixedIndex: _, ...rest } = sh; void _; fresh.push(rest); }
  }
  return [...out, ...fresh];
}

/** What a solution still lacks: per part, required less nested (only parts that lack some). */
export function missingParts(parts: JobPart[], sheets: NestedSheet[]): JobPart[] {
  const have = countsOf(sheets);
  return parts.filter((jp) => jp.qty > (have[jp.part.id] ?? 0)).map((jp) => ({ ...jp, qty: jp.qty - (have[jp.part.id] ?? 0) }));
}

/** Pieces per part of a solution: every sheet's parts times its cut number. */
export function countsOf(sheets: NestedSheet[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const sh of sheets) for (const p of sh.parts) out[p.partId] = (out[p.partId] ?? 0) + (sh.cutNumber ?? 1);
  return out;
}

/**
 * What no longer fits on a sheet after its size or trims were changed by hand: parts reaching past
 * the trims (by the machine's axes, from the origin corner) or off the sheet.
 */
export function sheetProblems(sheet: NestedSheet, parts: Map<string, { path: string }>, origin: Origin = "top-left"): { outside: number } {
  const t = sheet.trims;
  const right = origin.endsWith("right"), bottom = origin.startsWith("bottom");
  // trims on screen: X- / Y- are at the origin corner
  const left = t ? (right ? t.xPlus : t.xMinus) : 0, rgt = t ? (right ? t.xMinus : t.xPlus) : 0;
  const top = t ? (bottom ? t.yPlus : t.yMinus) : 0, bot = t ? (bottom ? t.yMinus : t.yPlus) : 0;
  const tol = 0.05;
  let outside = 0;
  for (const p of sheet.parts) {
    const part = parts.get(p.partId);
    if (!part) continue;
    const e = placedExtentOf(part.path, p);
    if (e.minX < left - tol || e.minY < top - tol || e.maxX > sheet.lengthMm - rgt + tol || e.maxY > sheet.widthMm - bot + tol) outside++;
  }
  return { outside };
}

export interface NestResult {
  state: "done" | "stopped" | "error";
  seconds: number;
  sheets: NestedSheet[];
  /** nested pieces per part id */
  nested: Record<string, number>;
  skipped: { partId: string; reason: string }[];
  valid: boolean;
  errors: string[];
  /** when the nest found its best layout [s from the start of the run] (the last of the materials) */
  bestAt?: number | null;
  /** Custom with common cut: per material, the block size used (share 0: none) and the trials */
  commonCut?: { material: string; thicknessMm: number; share: number; blocks?: number; sharedLines?: number; sheets?: number; note?: string;
    trials?: { share: number; sheets: number; equiv: number; failed?: boolean }[] }[] | null;
}

export interface NestGroupProgress {
  material: string; thicknessMm: number;
  stage: "waiting" | "prepare" | "nest" | "improve" | "done" | "error";
  sheets?: number; waste?: number; error?: string;
  /** when the nest found the best layout so far [s from the start of the run] */
  bestAt?: number;
}

/** When the nest found its best layout: of the finished result, or (running) the latest of its materials so far. */
export function bestFoundAt(run: NestRun | null | undefined): number | null {
  if (run?.result) return typeof run.result.bestAt === "number" ? run.result.bestAt : null;
  const at = (run?.groups ?? []).map((g) => g.bestAt).filter((x): x is number => typeof x === "number");
  return at.length ? Math.max(...at) : null;
}

export interface NestRun {
  id: string;
  state: "queued" | "running" | "done" | "stopped" | "error";
  stopAsked: boolean;
  seconds: number;
  groups?: NestGroupProgress[];
  result?: NestResult;
  /** while it runs: the best layout found so far */
  best?: { sheets: NestedSheet[] };
  error?: string;
}

/** A nesting of a job tab: the run going on or finished, with what was asked. */
export interface JobNest {
  mode: NestMode;
  custom?: CustomNestSettings;
  run: NestRun | null;
  /** set when the run could not start or failed */
  error?: string;
  startedAt: number;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { Accept: "application/json", "Content-Type": "application/json", ...diagHeaders() } });
  } catch {
    diag("error", `Server not reached: ${init?.method ?? "GET"} ${url}`);
    throw new Error("GNEZDO's server cannot be reached. Nesting needs GNEZDO running (start.bat).");
  }
  if (res.status === 401) { window.dispatchEvent(new Event("gnezdo:signin-needed")); throw new Error("Sign in first."); }
  if (res.status === 404 && url === "/api/nest/status") throw new Error("Nesting needs GNEZDO running (start.bat); this demo page has no server.");
  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j.detail ?? Object.values(j.errors ?? {}).flat().join(" ");
    } catch { /* not JSON */ }
    diag(res.status >= 500 ? "error" : "api", `${init?.method ?? "GET"} ${url}: ${res.status} ${detail}`);
    throw Object.assign(new Error(detail || `${res.status} ${res.statusText}`), { status: res.status });
  }
  return (await res.json()) as T;
}

export const nestApi = {
  status: () => call<{ available: boolean; reason: string | null }>("/api/nest/status"),
  start: (r: NestRequest) => call<NestRun>("/api/nest", { method: "POST", body: JSON.stringify(r) }),
  get: (id: string) => call<NestRun>(`/api/nest/${id}`),
  stop: (id: string) => call<NestRun>(`/api/nest/${id}/stop`, { method: "POST" }),
};

const sameKey = (m1: string, t1: number, m2: string, t2: number) =>
  m1.trim().toLowerCase() === m2.trim().toLowerCase() && Math.abs(t1 - t2) < 1e-6;

/** What to tell the user before starting, or null when the job can be nested. */
export function nestProblem(parts: JobPart[] | undefined, stock: StockSheet[]): string | null {
  if (!parts?.length) return "Add parts to the job first.";
  const withQty = parts.filter((jp) => jp.qty > 0);
  if (!withQty.length) return "Set Qty req for the parts to nest.";
  if (!stock.length) return "Add stock sheets first (STOCK panel, Add from).";
  const n = stock.findIndex((s) => s.lengthMm > 0 && s.widthMm > 0 && !fitsMachine(s.lengthMm, s.widthMm));
  if (n >= 0) return `Sheet ${n + 1} (${stock[n].lengthMm} × ${stock[n].widthMm} mm) is bigger than the machine's cutting area (${MACHINE_LIMIT.join(" × ")} mm): change or turn it first.`;
  const z = stock.findIndex((s) => !(s.lengthMm > 0 && s.widthMm > 0));
  if (z >= 0 && stock.every((s) => !(s.lengthMm > 0 && s.widthMm > 0))) return `Sheet ${z + 1} has no size: fill in its length and width.`;
  const usable = withQty.filter((jp) => stock.some((s) => sameKey(s.material, s.thicknessMm, jp.part.material, jp.part.thicknessMm)));
  if (!usable.length) return "No stock sheet matches the parts' material and thickness.";
  return null;
}

/** The request for a job: parts with their nesting rules (fetched per part), the stock sheets. */
/** Common cut blocks only in Custom nest with its Common cut box ticked (Fast and Thorough: never). */
export async function buildRequest(parts: JobPart[], stock: StockSheet[], mode: NestMode, custom?: CustomNestSettings, origin: Origin = "top-left"): Promise<NestRequest> {
  const withQty = parts.filter((jp) => jp.qty > 0);
  const common = mode === "custom" && !!custom?.commonCut;
  const details = await Promise.all(withQty.map((jp) =>
    api.part(jp.part.id).then(async (d) => ({
      rotations: d.rotations, mirror: d.mirror,
      // common cut: only for parts that allow it (their Common cut nesting rule)
      commonEdges: common && d.commonCut ? await commonEdgesOf(jp.part.id) : undefined,
    }))
      .catch(() => ({ rotations: [90], mirror: false, commonEdges: undefined }))));
  return {
    mode,
    origin,
    minutes: mode === "custom" ? custom?.minutes ?? null : null,
    stopAfterMinutes: mode === "custom" ? custom?.stopAfterMinutes ?? null : null,
    // blocks: Custom as chosen in its pop-up (experimental); Fast and Thorough never (on real jobs
    // they never beat the standard nest)
    blocks: mode === "custom" ? !!custom?.blocks : false,
    commonCut: common,
    partGapMm: PART_GAP_MM,
    edgeGapMm: EDGE_GAP_MM,
    blockMarginPct: loadNestingRules().blockMarginPct,
    searchGrowth: loadNestingRules().searchGrowth,
    cleanupPct: loadNestingRules().cleanupPct,
    thoroughMinutes: loadNestingRules().thoroughMinutes,
    thoroughCleanupPct: loadNestingRules().thoroughCleanupPct,
    cleanupSideBySide: loadNestingRules().cleanupSideBySide === "off" ? false : undefined,
    fastCleanup: loadNestingRules().fastCleanup,
    secondNest: loadNestingRules().secondNest === "auto",
    lastSheet: loadNestingRules().lastSheet,
    parts: withQty.map((jp, i) => ({
      id: jp.part.id, name: jp.part.name, path: jp.part.path, qty: jp.qty,
      rotations: details[i].rotations, mirror: details[i].mirror,
      material: jp.part.material, thicknessMm: jp.part.thicknessMm,
      ...(details[i].commonEdges?.length ? { commonEdges: details[i].commonEdges } : {}),
    })),
    sheets: stock.map((s) => ({
      id: s.id, material: s.material, thicknessMm: s.thicknessMm, lengthMm: s.lengthMm, widthMm: s.widthMm,
      qty: s.unlimited ? null : s.qty, source: s.source, ...(s.priority ? { priority: s.priority } : {}),
      trims: s.trims ?? defaultTrims(), partGapMm: s.partGapMm ?? DEFAULT_PART_GAP_MM, kerfMm: s.kerfMm, outline: s.outline,
    })),
  };
}

/** A part's common cut lines in its outline's frame (as the thumbnail path: y down, box corner at 0,0). */
export async function commonEdgesOf(partId: string): Promise<[number, number, number, number][]> {
  const g = await api.partGeometry(partId).catch(() => null);
  return g ? commonEdgesIn(g.entities) : [];
}

/** Every straight line of the outline but those left out (the part's Common cut decides whether they count). */
export function commonEdgesIn(entities: Entity[]): [number, number, number, number][] {
  const ids = commonLineIds(entities);
  const lines = entities.filter((e) => ids.has(e.id));
  if (!lines.length) return [];
  const report = checkGeometry(entities);
  const box = report.contours.find((c) => c.closed && c.outer)?.box ?? report.box;
  const r = (n: number) => +n.toFixed(3);
  return lines.flatMap((e) => (e.kind === "line" ? [[r(e.a.x - box.minX), r(box.maxY - e.a.y), r(e.b.x - box.minX), r(box.maxY - e.b.y)] as [number, number, number, number]] : []));
}

/** What a Custom nest with common cut did, for the message when it ends; null without common cut. */
export function commonCutNote(r: NestResult | null | undefined): string | null {
  const list = r?.commonCut;
  if (!list?.length) return null;
  return list.map((c) => {
    const pre = list.length > 1 ? `${c.material} ${c.thicknessMm} mm: ` : "";
    const none = c.trials?.find((t) => t.share === 0 && !t.failed);
    const withBlocks = c.trials?.filter((t) => t.share > 0 && !t.failed) ?? [];
    if (c.note) return `${pre}common cut not used: ${c.note.charAt(0).toLowerCase()}${c.note.slice(1)}`;
    if (!c.blocks) {
      const b = withBlocks.length ? Math.min(...withBlocks.map((t) => t.sheets)) : null;
      const failed = c.trials?.some((t) => t.share > 0 && t.failed);
      return `${pre}common cut not used: ${b !== null && none ? `in the trials blocks took ${b} ${b === 1 ? "sheet" : "sheets"}, without ${none.sheets}` : failed ? "no layout was found with the blocks" : "no blocks were made"}`;
    }
    const cmp = none ? (none.sheets < (c.trials?.find((t) => t.share === c.share)?.sheets ?? 0)
      ? ` (in the trials without it: ${none.sheets} ${none.sheets === 1 ? "sheet" : "sheets"})` : "") : "";
    return `${pre}common cut: ${c.blocks} ${c.blocks === 1 ? "block" : "blocks"}, ${c.sharedLines} shared ${c.sharedLines === 1 ? "line" : "lines"}${cmp}`;
  }).join(" · ");
}

export const isFinished = (r: NestRun | null | undefined) => !!r && (r.state === "done" || r.state === "stopped" || r.state === "error");

export const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** One nesting of a job: a run (going on or finished) shown as "Solution n" in the SOLUTIONS panel. */
export interface Solution extends JobNest {
  id: string;
  no: number;
  /** sheets (by index) locked against changes; an unlocked sheet of a finished solution can be edited */
  locked: number[];
  /** Rules → Last sheet as it was when nested (missing: nested before it was kept) */
  lastSheet?: LastSheetGoal;
  /** the corner the parts were packed towards */
  origin?: Origin;
  /** the machine it was nested for */
  machine?: string;
  /** nested for a machine of another technology than the job's now: nest again */
  outdated?: boolean;
  /** what Process was set to for it (kept with the job) */
  process?: ProcessChoices;
  /** while a run continues it: the solution as it was (back if the run fails) and the sheets it continues */
  prev?: NestRun;
  base?: NestedSheet[];
}

export const hms = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, "0")).join(":");
};

/** A colour of its own for every part of the job (by its ID in the work part list). */
export function partColor(no: number | undefined): { fill: string; stroke: string } {
  const n = no ?? 0;
  const h = (n * 137.508) % 360;  // golden angle: neighbors get far-apart hues
  // and three levels of lightness, so parts with similar hues still differ
  const l = [68, 56, 76][n % 3], sat = [62, 58, 70][n % 3];
  return { fill: `hsl(${h.toFixed(1)} ${sat}% ${l}%)`, stroke: `hsl(${h.toFixed(1)} 55% 28%)` };
}

/** Density [kg/dm³] from the material name; steel unless the name says otherwise. */
export function densityOf(material: string): number {
  const m = material.toUpperCase();
  if (/\bALU|ALMG|\bAL\b|ALUMIN/.test(m)) return 2.7;
  if (/INOX|1\.43|1\.44|1\.45|STAINLESS|AISI/.test(m)) return 7.9;
  if (/\bCU\b|COPPER/.test(m)) return 8.96;
  if (/BRASS|MESSING/.test(m)) return 8.5;   // not MS: mild steel in the laser tables
  return 7.85;
}

/** Closed loops of a part outline path ("M x y L x y ... Z"), for lengths and extents. */
export function loopsOf(path: string): [number, number][][] {
  const loops: [number, number][][] = [];
  for (const sub of path.split(/(?=[Mm])/)) {
    const nums = sub.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    if (pts.length > 2) loops.push(pts);
  }
  return loops;
}

const perimeter = (pts: [number, number][]) =>
  pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + hypot(q[0] - p[0], q[1] - p[1]); }, 0);

/** The parts' extents on a sheet: placed outline points, transformed as the engine placed them. */
export const placedExtentOf = (path: string, p: PlacedPart) => placedExtent(path, p);

function placedExtent(path: string, p: PlacedPart) {
  const a = (p.angle * Math.PI) / 180, c = cos(a), s = sin(a);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const lp of loopsOf(path)) for (const [x0, y] of lp) {
    const x = p.mirror ? -x0 : x0;
    const X = x * c - y * s + p.x, Y = x * s + y * c + p.y;
    minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y);
  }
  return { minX, minY, maxX, maxY };
}

export interface SheetStats {
  /** extents of the parts from the sheet's corner [mm] */
  cutX: number; cutY: number;
  sheetKg: number; partsKg: number;
  /** among the parts, inside the cut area */
  scrapKg: number;
  /** reusable: the remnant worked out in Process → Remnant (its pieces not discarded), else the sheet
   *  outside the cut area: the strip past it along X (the sheet's full width) and the strip beside it
   *  along Y (as long as the cut area), each when at least MIN_REMNANT_STRIP_MM wide */
  remnantKg: number; remnantPct: number;
  /** the remnant is Process → Remnant's (else the strips) */
  remnantProcessed: boolean;
  /** the rest outside the cut area and the remnant: strips too narrow to be a remnant */
  unusedKg: number; unusedPct: number;
  /** cut length [m] and pierces: processed, as its cut path cuts (leads, corner loops; trace lines not)
   *  and pierces (a common pierce's quick pierces in quickPierces); not processed, from the drawings (one
   *  pierce per closed contour) */
  cutM: number; pierces: number; quickPierces: number;
  pieces: number;
}

/** A strip beside the cut area narrower than this is not counted as remnant [mm] (Process → Remnant's
 *  default shortest remnant edge). */
export const MIN_REMNANT_STRIP_MM = 100;

/** processedA: the area of Process → Remnant's pieces (remnantArea in remnant.ts); null / missing: none */
export function sheetStats(sheet: NestedSheet, parts: Map<string, { path: string; areaMm2: number }>, origin: Origin = "top-left", processedA: number | null = null): SheetStats {
  const t = sheet.thicknessMm, rho = densityOf(sheet.material);
  const kg = (areaMm2: number) => (areaMm2 * t * rho) / 1e6;  // mm² · mm → dm³ (1e6 mm³)
  let cutX = 0, cutY = 0, partsArea = 0, cut = 0, pierces = 0;
  for (const p of sheet.parts) {
    const part = parts.get(p.partId);
    if (!part) continue;
    // the cut area is measured from the origin corner
    const e = placedExtent(part.path, p);
    const right = origin.endsWith("right"), bottom = origin.startsWith("bottom");
    cutX = Math.max(cutX, right ? sheet.lengthMm - e.minX : e.maxX);
    cutY = Math.max(cutY, bottom ? sheet.widthMm - e.minY : e.maxY);
    partsArea += part.areaMm2;
    const loops = loopsOf(part.path);
    cut += loops.reduce((s, lp) => s + perimeter(lp), 0);
    pierces += loops.length;
  }
  // processed: what its cut path cuts and pierces (QA R3-18: the drawings gave 0.666 m for a plate the
  // program cut 0.808 m of with its corner loops, and 4 pierces where Common pierce made 1 and 3 quick)
  let quick = 0;
  const live = sheet.cut ? liveContours(sheet) : [];
  if (live.length) {
    cut = 0; pierces = 0;
    const lenOf = (pl: [number, number][]) => pl.reduce((s, p, k) => (k ? s + hypot(p[0] - pl[k - 1][0], p[1] - pl[k - 1][1]) : 0), 0);
    live.forEach((c, k) => {
      if (c.kind === "trace") return;
      cut += lenOf(c.leadIn) + lenOf(cutBody(c)) + lenOf(c.leadOut);
      const how = c.inline ? c.inline.pierce : reusesPierce(live, k) ? "quick" : "pierce";
      if (how === "pierce") pierces++; else if (how === "quick") quick++;
    });
  }
  const L = sheet.lengthMm, W = sheet.widthMm;
  cutX = Math.min(L, cutX); cutY = Math.min(W, cutY);
  // a shaped sheet (remnant, DXF): its own area (outline less holes); the strips are measured on its extents
  const shoelace = (lp: [number, number][]) => Math.abs(lp.reduce((a, p, i) => { const q = lp[(i + 1) % lp.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const sheetA = sheet.outline?.length ? shoelace(sheet.outline[0]) - sheet.outline.slice(1).reduce((a, lp) => a + shoelace(lp), 0) : L * W;
  const cutA = cutX * cutY;
  // no Process → Remnant: the sheet outside the cut area (the parts kept in the corner at 0,0 leave an L of
  // two strips: past the cut area along X, the sheet's full width; beside it along Y, the cut area's length)
  const stripX = L - cutX >= MIN_REMNANT_STRIP_MM ? (L - cutX) * W : 0;
  const stripY = W - cutY >= MIN_REMNANT_STRIP_MM ? cutX * (W - cutY) : 0;
  const remnantA = processedA !== null ? Math.min(processedA, Math.max(0, sheetA - partsArea)) : Math.min(stripX + stripY, Math.max(0, sheetA - cutA));
  const unusedA = Math.max(0, sheetA - cutA - remnantA);
  return {
    cutX, cutY, pieces: sheet.parts.length,
    sheetKg: kg(sheetA), partsKg: kg(partsArea), scrapKg: kg(Math.max(0, cutA - partsArea)),
    remnantKg: kg(remnantA), remnantPct: (100 * remnantA) / sheetA, remnantProcessed: processedA !== null,
    unusedKg: kg(unusedA), unusedPct: (100 * unusedA) / sheetA,
    cutM: cut / 1000, pierces, quickPierces: quick,
  };
}


/**
 * What Process was set to for a solution: the cut rule and Loop corners (Auto cut), Common pierce's and
 * Inline cut's options. Kept with the job, so whoever processes it gets the same cut path (QA R3-10: each
 * browser had its own, two users got other G-code). Not set yet: what this browser used last.
 */
export interface ProcessChoices {
  rule?: CutRule;
  loopCorners?: boolean;
  /** Auto cut → Common cut: grid or snake */
  commonOrder?: CommonOrder;
  commonPierce?: CommonPierceOptions;
  inline?: InlineOptions;
}

/** A finished solution as it is stored with the job. */
export interface SavedSolution {
  id: string; no: number; mode: NestMode; custom?: CustomNestSettings; origin?: Origin;
  state: "done" | "stopped"; seconds: number; locked: number[]; result: NestResult;
  machine?: string; outdated?: boolean; process?: ProcessChoices; lastSheet?: LastSheetGoal;
}

/** What a job stores of its nesting: every finished solution and the one shown (later: post-processed in Process). */
export interface JobNests { selected: string | null; solutions: SavedSolution[] }

/** The job's solutions to save: the finished ones (running and failed ones are not kept). */
export function nestsOfJob(list: Solution[], selected: string | null): JobNests | null {
  const done = list.filter((s) => s.run?.result && (s.run.state === "done" || s.run.state === "stopped"));
  if (!done.length) return null;
  return {
    selected: done.some((s) => s.id === selected) ? selected : done[done.length - 1].id,
    solutions: done.map((s) => ({
      id: s.id, no: s.no, mode: s.mode, custom: s.custom, origin: s.origin, machine: s.machine, outdated: s.outdated, ...(s.process ? { process: s.process } : {}),
      ...(s.lastSheet ? { lastSheet: s.lastSheet } : {}),
      state: s.run!.state === "stopped" ? "stopped" : "done", seconds: s.run!.seconds, locked: s.locked, result: s.run!.result!,
    })),
  };
}

/** A saved job's solutions back in the SOLUTIONS panel; null when it has none. */
export function solutionsFromSaved(nest: unknown): { list: Solution[]; sel: { sol: string | null; sheet: number } } | null {
  const n = nest as Partial<JobNests> & Partial<SavedSolution> | null;
  // a job saved with one solution only (before all solutions were kept)
  const saved: SavedSolution[] = n?.solutions ?? (n?.result ? [{ ...(n as SavedSolution), id: "saved", no: 1, locked: [] }] : []);
  const list: Solution[] = saved.filter((x) => x.result?.sheets?.length).map((x) => ({
    id: x.id, no: x.no, mode: x.mode ?? "fast", custom: x.custom, origin: x.origin, machine: x.machine, outdated: x.outdated, locked: x.locked ?? [], startedAt: 0,
    ...(x.process ? { process: x.process } : {}), ...(x.lastSheet ? { lastSheet: x.lastSheet } : {}),
    run: { id: x.id, state: x.state ?? "done", stopAsked: false, seconds: x.seconds ?? 0, result: x.result },
  }));
  if (!list.length) return null;
  const sel = list.some((x) => x.id === n?.selected) ? n!.selected! : list[list.length - 1].id;
  return { list, sel: { sol: sel, sheet: 0 } };
}
