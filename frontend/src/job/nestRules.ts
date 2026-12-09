// GNEZDO menu -> Rules -> Nesting rules. Shared on the server (an admin changes them); this browser keeps
// the copy last loaded, which the nest reads.

export interface NestingRules {
  /** Arrange (manual nest): the arranged parts go towards the machine's 0,0; off: they are packed where they are. */
  arrangeToOrigin: boolean;
  /** Thorough / Custom nest: how much a block's box may grow to take a bigger part [% of its width or height]. */
  blockMarginPct: number;
  /** Automatic nest: each search round this many times wider than the last (PackingSolver: 1.5). */
  searchGrowth: number;
  /** Custom nest: the share of the minutes for the cleanup after the nest [%] (the nest gets the rest). */
  cleanupPct: number;
  /** Thorough / Custom nest: the cleanup's re-nesting tries side by side or one after another; auto: side by side
   *  only on a PC with 8 or more threads. */
  cleanupSideBySide: SideBySide;
  /** Fast nest: the cleanup also nests the last sheet again with the emptiest ones (up to 10 s more). */
  fastCleanup: boolean;
  /** Automatic nest: the last sheet's parts packed into the smallest box at the machine's 0,0 ("box"), or as short as they can be along X or Y. */
  lastSheet: LastSheetGoal;
}

export type LastSheetGoal = "box" | "x" | "y";
/** The Last sheet rules by name (Settings → Rules; Solutions → a last sheet). */
export const LAST_GOAL_LABEL: Record<LastSheetGoal, string> = { box: "Smallest box at 0,0", x: "Shortest along X", y: "Shortest along Y" };
export const LAST_GOAL_SHORT: Record<LastSheetGoal, string> = { box: "Smallest box", x: "Shortest X", y: "Shortest Y" };

export const SEARCH_GROWTH_MIN = 1.2;
export const SEARCH_GROWTH_MAX = 2.0;

export const CLEANUP_PCT_MIN = 10;
export const CLEANUP_PCT_MAX = 60;

export const DEFAULT_NESTING_RULES: NestingRules = { arrangeToOrigin: true, blockMarginPct: 10, searchGrowth: 1.5, cleanupPct: 35, cleanupSideBySide: "auto", fastCleanup: false, lastSheet: "box" };

export type SideBySide = "auto" | "on" | "off";

const STORE = "gnezdo.nestingRules";

/** Nesting rules as saved, filled up with the defaults; null: none saved. */
export function normalizeNestingRules(raw: unknown): NestingRules | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = { ...DEFAULT_NESTING_RULES, ...(raw as Partial<NestingRules>) };
  if (typeof r.cleanupPct !== "number" || !Number.isFinite(r.cleanupPct)) r.cleanupPct = DEFAULT_NESTING_RULES.cleanupPct;
  r.cleanupPct = Math.min(CLEANUP_PCT_MAX, Math.max(CLEANUP_PCT_MIN, Math.round(r.cleanupPct)));
  // the earlier test builds saved a checkbox: on (its default) becomes auto, off stays off
  const side: unknown = r.cleanupSideBySide;
  r.cleanupSideBySide = side === false || side === "off" ? "off" : side === "on" ? "on" : "auto";
  return ["box", "x", "y"].includes(r.lastSheet) ? r : { ...r, lastSheet: "box" };
}

export function loadNestingRules(): NestingRules {
  try { return normalizeNestingRules(JSON.parse(localStorage.getItem(STORE) ?? "null")) ?? DEFAULT_NESTING_RULES; }
  catch { return DEFAULT_NESTING_RULES; }
}

export function saveNestingRules(r: NestingRules) {
  try { localStorage.setItem(STORE, JSON.stringify(r)); } catch { /* this session only */ }
}
