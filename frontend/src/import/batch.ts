import { checkGeometry, fixMarkRules, quantityFromName, roleOf, type Drawing } from "./geometry";
import { DxfError } from "./dxf";
import { drawingBaseName, isDrawingName, readDrawingFile } from "./drawingFile";
import { applyRules, type ImportRules, type Rotation } from "./rules";
import { isNameLine } from "./markings";
import { nestLimits, type StepPart } from "./step/stepPart";

/** One file in the import list. */
export interface ImportItem {
  id: string;
  fileName: string;          // as dropped, with extension
  name: string;              // without extension, used as part name
  qty: number | null;        // from the file name: last number before the extension
  state: "reading" | "ready" | "failed" | "dwg";
  error?: string;
  drawing?: Drawing;
  ignored?: Record<string, number>;
  declaredUnits?: string;
  /** the drawing was scaled to mm from declaredUnits (Import list → Read as ...) */
  unitsApplied?: boolean;
  checked: boolean;          // Check lines has run on it (or it was opened)
  processed: boolean;
  /** Process all found a part with the same project and name in the database; process it by hand to replace it. */
  duplicate?: boolean;
  /** Opened from the database (EDIT): the part's own properties, used by Process instead of the batch's. */
  source?: { partId: string; name: string; project: string; description: string; material: string; thicknessMm: string;
    rotations: Rotation[]; mirror: boolean; filler: boolean; commonCut: boolean };
  /** Rotations and mirror the part got when it was processed. */
  applied?: { rotations: Rotation[]; mirror: boolean; filler: boolean; commonCut: boolean };
  /** A flat pattern sent from the 3D Extractor: that part's id there. */
  from3d?: string;
  /** The New part tab: drawn on an empty canvas, not in the list until it is named (Save to list) or saved. */
  sketch?: boolean;
  /** Drawn in Import 2D (the New part; also once named): its Geometry check runs only when CHECK is pressed. */
  drawnHere?: boolean;
  /** A part made by a special tool: which tool, values and part (the same again replaces it). */
  fitting?: string;
  /** the file it was read from (name, size, date): the same file added again is not listed twice */
  fileKey?: string;
  /** Mirror ticked for this part by hand although it has tracing (the tracing rule only sets the default). */
  mirrorOk?: boolean;
  /** What the part itself asks of nesting and saving (a flat pattern from 3D: its thickness, foil, grain). */
  own?: { material?: string; thicknessMm?: string; noMirror?: boolean; rotations?: Rotation[]; grain?: "x" | "y"; foil?: boolean };
}

/** The Properties for one part: the list's, with what the part itself asks (a STEP part's thickness, foil, grain). */
export function itemProps(item: ImportItem, props: BatchProperties): BatchProperties {
  const o = item.own;
  if (!o) return props;
  return {
    ...props,
    ...(o.material ? { material: o.material } : {}),
    ...(o.thicknessMm ? { thicknessMm: o.thicknessMm } : {}),
    ...(o.rotations ? { rotations: [...o.rotations] } : {}),
    ...(o.noMirror ? { mirror: false } : {}),
  };
}

/** A STEP part's own values from its settings (thickness found, foil, grain). */
export function ownOf(step: StepPart): ImportItem["own"] {
  const lim = nestLimits(step.settings);
  // the flat pattern is turned so that its grain runs along X
  const surf = { ...(step.settings.grain !== "none" ? { grain: "x" as const } : {}), ...(step.settings.foil ? { foil: true } : {}) };
  // a bent part is not mirrored either: turned over, its top side (bend marks, the side the bends come up
  // from) would lie underneath
  const bent = step.info.bends > 0 ? { noMirror: true } : {};
  return { ...(step.info.thickness ? { thicknessMm: String(step.info.thickness) } : {}), ...lim, ...bent, ...surf };
}

/** Properties (Import panel): used for every part in the list, kept for the next import. */
export interface BatchProperties {
  project: string;
  description: string;
  material: string;
  thicknessMm: string;
  /** Rules: rotation steps the nesting may use, and whether parts may be mirrored. */
  rotations: Rotation[];
  mirror: boolean;
  /** Filler: nested only into gaps among the other parts (see filler.ts). */
  filler: boolean;
  /** Common cut: may share straight cut lines with neighboring parts (see commonCut.ts); off by default. */
  commonCut: boolean;
}

/** New properties start from the import rules in Settings. */
export const propertiesFrom = (rules: ImportRules): BatchProperties => ({
  project: "", description: "", material: "", thicknessMm: "",
  rotations: [...rules.defaultRotations],
  mirror: rules.mirrorWithoutTracing,
  filler: rules.defaultFiller,
  commonCut: rules.commonOnOutline,
});

const PROPS_KEY = "gnezdo.importProperties";

/**
 * The list's properties carry over: they are kept in this browser, so the next import
 * (and the next visit) starts with the last values instead of the Settings defaults.
 */
export function loadProperties(rules: ImportRules): BatchProperties {
  const base = propertiesFrom(rules);
  try {
    const raw = localStorage.getItem(PROPS_KEY);
    return raw ? { ...base, ...JSON.parse(raw) } : base;
  } catch {
    return base;
  }
}

export function saveProperties(p: BatchProperties) {
  try { localStorage.setItem(PROPS_KEY, JSON.stringify(p)); } catch { /* kept for this session only */ }
}


/**
 * Mirror for one part. With "allow mirror for parts without tracing" on, a new part that has
 * tracing (engraving, markings) is not mirrored by default, so its engraving is not reversed (a Part name alone
 * doesn't count: it is flipped back on a mirrored part, see nameSpans); open cut does not block it. Mirror ticked
 * for the part by hand (mirrorOk) mirrors it all the same. Otherwise the Mirror tick decides alone.
 */
export const mirrorFor = (item: ImportItem, props: BatchProperties, rules: ImportRules) =>
  item.own?.noMirror ? false : item.mirrorOk ? true : mirrorBlocked(item, rules) ? false : props.mirror;

/** The tracing rule is about this part: a new part (not one opened from the database, whose own Mirror stands)
 *  that has tracing, with the rule on. */
export const mirrorTraced = (item: ImportItem, rules: ImportRules) =>
  !item.source && rules.mirrorWithoutTracing && hasTracing(item);

/** Not mirrored because of the tracing rule (and Mirror not ticked for it by hand). */
export const mirrorBlocked = (item: ImportItem, rules: ImportRules) =>
  mirrorTraced(item, rules) && !item.mirrorOk;

export const hasTracing = (item: ImportItem) =>
  !!item.drawing?.entities.some((e) => roleOf(e) === "trace" && !isNameLine(e));

/**
 * What the list shows for a part:
 *   ok        - only closed contours (open lines are marked as tracing or open cut): ready to process
 *   attention - open lines that are neither tracing nor open cut
 */
export type Verdict = "reading" | "failed" | "dwg" | "unchecked" | "attention" | "duplicate" | "ok" | "processed";

export interface ItemStatus {
  verdict: Verdict;
  openContours: number;       // problems that block processing
  problems: string[];         // their labels with counts, for the list
  splines: number;
}

/** The check runs once per version of a drawing: the list asks for it on every redraw. */
const checks = new WeakMap<object, ReturnType<typeof checkGeometry>>();
function checkedOnce(entities: Drawing["entities"]) {
  let r = checks.get(entities);
  if (!r) checks.set(entities, (r = checkGeometry(entities)));
  return r;
}

export function statusOf(item: ImportItem): ItemStatus {
  if (item.state !== "ready" || !item.drawing) {
    const verdict: Verdict = item.state === "dwg" ? "dwg" : item.state === "reading" ? "reading" : "failed";
    return { verdict, openContours: 0, problems: [], splines: 0 };
  }
  const report = checkedOnce(item.drawing.entities);
  // as the part's own Geometry check: every problem is to be fixed first, a contour inside a hole too (most
  // often a hole drawn over again, like a circle left in a slot) and splines (To polyline: lines and arcs)
  const blocking = report.checks.filter((c) => c.count > 0);
  const open = blocking.reduce((n, c) => n + c.count, 0);
  const splines = report.checks.find((c) => c.id === "splines")?.count ?? 0;
  const verdict: Verdict = !item.checked ? "unchecked" : open > 0 ? "attention"
    : item.processed ? "processed" : item.duplicate ? "duplicate" : "ok";
  return { verdict, openContours: open, problems: blocking.map((c) => `${c.label.toLowerCase()}${c.count > 1 ? ` (${c.count})` : ""}`), splines };
}

let seq = 0;

/** New list entry for a dropped file (DXF, DWG or SVG); read by readItem. */
export function newItem(file: File): ImportItem {
  const name = drawingBaseName(file.name);
  return {
    id: `imp-${Date.now().toString(36)}-${++seq}`,
    fileName: file.name, fileKey: `${file.name}|${file.size}|${file.lastModified}`, name, qty: quantityFromName(name),
    state: "reading",
    checked: false, processed: false,
  };
}

export async function readItem(item: ImportItem, file: File, rules: ImportRules): Promise<ImportItem> {
  if (item.state === "dwg") return item;
  try {
    const { drawing, ignored, declaredUnits } = await readDrawingFile(file);
    // roles come from layers and colors; the outer contour is always plain cutting and a closed
    // contour never open cut, whatever color it was drawn in
    const { entities } = fixMarkRules(applyRules(drawing.entities, rules));
    return { ...item, state: "ready", drawing: { ...drawing, id: item.id, entities }, ignored, declaredUnits };
  } catch (e) {
    return { ...item, state: "failed", error: e instanceof DxfError ? e.message : `Could not read the file (${(e as Error).message})` };
  }
}

export const isDrawingFile = (f: File) => isDrawingName(f.name);
