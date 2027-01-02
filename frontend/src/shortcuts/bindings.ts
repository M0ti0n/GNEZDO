import { api } from "../api/api";
import { ALL_PLACES, COMMANDS, JOB, commandById, tabsIn, type Command, type KeyTab, type Place } from "./commands";

/**
 * Which key starts which command: each user's own, kept on the server (so it follows them to any PC)
 * and in this browser (so the keys work before the server answers, and in the demo).
 *
 * A key is a letter or Shift + a letter (`KeyL`, `Shift+KeyL`), or a side mouse button (`Mouse4`,
 * `Mouse5`). Ctrl and Alt combinations stay GNEZDO's and the browser's.
 */
export type KeyName = string;
/** A command's key and second key ("" = none). */
export type KeyPair = [KeyName, KeyName];

/** A pie menu: six slots round the pointer. A TOOL pie holds its screen's strip buttons; an ACTION pie
 *  holds actions (done at once) from any screen, grayed where they can't run. */
export interface Pie {
  id: string;
  name: string;
  kind: "tool" | "action";
  /** where its key listens (an action pie may listen everywhere) */
  tab: KeyTab;
  color: PieColor;
  /** six command ids, clockwise from the top ("" = empty) */
  slots: string[];
}
export type PieColor = "blue" | "red" | "green" | "yellow" | "plum" | "brown" | "orange";
export const PIE_COLORS: Record<PieColor, { c: string; tint: string; ink: string; label: string }> = {
  blue: { c: "#3aa9d9", tint: "#ccecf8", ink: "#0d5873", label: "Blue" },
  red: { c: "#d8262c", tint: "#fde0de", ink: "#8c1418", label: "Red" },
  green: { c: "#4fb04f", tint: "#cfeecf", ink: "#2d6316", label: "Green" },
  yellow: { c: "#e0a800", tint: "#fdf1c7", ink: "#6b4f00", label: "Yellow" },
  plum: { c: "#8a4fb3", tint: "#f1e6f8", ink: "#57297a", label: "Plum" },
  brown: { c: "#a8683a", tint: "#f4e3d6", ink: "#5c3415", label: "Brown" },
  orange: { c: "#e8730c", tint: "#fde8d2", ink: "#8a3d00", label: "Orange" },
};

export interface ShortcutSet {
  v: 1;
  /** only what has a key; a command id, or `pie:<id>` for a pie */
  keys: Record<string, KeyPair>;
  pies: Pie[];
}

/** Something a key can start: a command, or a pie (opened round the pointer). */
export interface Bindable { id: string; label: string; tab: KeyTab; pie?: Pie; cmd?: Command }
export const pieKeyId = (p: Pie) => `pie:${p.id}`;
export function bindables(s: ShortcutSet): Bindable[] {
  return [
    ...COMMANDS.map((c) => ({ id: c.id, label: c.label, tab: c.tab, cmd: c })),
    ...s.pies.map((p) => ({ id: pieKeyId(p), label: `${p.name} pie`, tab: p.tab, pie: p })),
  ];
}
/** May a command sit in a pie's slots? */
export function fitsPie(p: Pie, c: Command): boolean {
  return p.kind === "tool" ? c.tab === p.tab && !!c.strip : c.kind === "action";
}

/** The standard set GNEZDO comes with (Reset to defaults brings it back). */
export const DEFAULT_SHORTCUTS: ShortcutSet = {
  v: 1,
  pies: [
    { id: "drawing", name: "Drawing", kind: "tool", tab: "import", color: "blue", slots: ["import.line", "import.circle", "import.arc", "import.rect", "import.offset", "import.chamfer"] },
    { id: "nest", name: "Nest", kind: "tool", tab: "manual", color: "red", slots: ["manual.arrange", "manual.stackV", "manual.stackH", "manual.stackGrid", "manual.alignEdge", "manual.commonCut"] },
    { id: "cut", name: "Cut", kind: "tool", tab: "process", color: "plum", slots: ["process.autoCut", "process.leadInOut", "process.breakCut", "process.microJoint", "process.cornerLoop", "process.manualCut"] },
    { id: "sheet", name: "Sheet", kind: "action", tab: "job", color: "orange", slots: ["job.delProcess", "job.autoCutQuick", "job.delCut", "job.delUndo", "job.delRemnant", "everywhere.fit"] },
  ],
  keys: {
    "pie:drawing": ["KeyD", ""], "pie:nest": ["KeyN", ""], "pie:cut": ["KeyC", ""], "pie:sheet": ["KeyX", ""],
    "import.line": ["KeyL", ""], "import.circle": ["KeyC", ""], "import.arc": ["KeyA", ""], "import.rect": ["KeyR", ""],
    "import.trim": ["KeyT", ""], "import.extend": ["KeyE", ""], "import.offset": ["KeyO", ""], "import.move": ["KeyM", ""],
    "manual.arrange": ["KeyA", ""], "manual.stackGrid": ["KeyG", ""],
    "everywhere.fit": ["KeyF", ""],
  },
};

const LOCAL = "gnezdo.shortcuts";
const KEY_RE = /^(Shift\+)?Key[A-Z]$|^Mouse[45]$/;
export const isKeyName = (k: string) => KEY_RE.test(k);

/** A set as read (from the server, this browser or an older version): unknown commands and keys dropped. */
export function normalizeShortcuts(raw: unknown): ShortcutSet {
  const keys: Record<string, KeyPair> = {};
  const src = (raw && typeof raw === "object" && (raw as { keys?: unknown }).keys) || null;
  if (!src || typeof src !== "object") return structuredClone(DEFAULT_SHORTCUTS);
  // pies: as saved (an older set without them gets the standard ones)
  const rawPies = (raw as { pies?: unknown }).pies;
  const pies: Pie[] = !Array.isArray(rawPies) ? structuredClone(DEFAULT_SHORTCUTS.pies) : rawPies.flatMap((x): Pie[] => {
    if (!x || typeof x !== "object") return [];
    const o = x as Partial<Pie>;
    const kind = o.kind === "action" ? "action" : "tool";
    const tab = (["import", "job", "manual", "process", "everywhere"] as KeyTab[]).includes(o.tab as KeyTab) ? o.tab as KeyTab : "import";
    if (!o.id || (kind === "tool" && tab === "everywhere")) return [];
    const p: Pie = { id: String(o.id).slice(0, 40), name: String(o.name ?? "Pie").slice(0, 30), kind, tab, color: (o.color && o.color in PIE_COLORS ? o.color : "blue") as PieColor, slots: [] };
    p.slots = Array.from({ length: 6 }, (_, i) => { const id = Array.isArray(o.slots) ? String(o.slots[i] ?? "") : ""; const c = commandById.get(id); return c && fitsPie(p, c) ? id : ""; });
    return [p];
  });
  const pieIds = new Set(pies.map(pieKeyId));
  if (!Array.isArray(rawPies)) for (const id of pieIds) if (DEFAULT_SHORTCUTS.keys[id]) keys[id] = [...DEFAULT_SHORTCUTS.keys[id]] as KeyPair;
  for (const [id, pair] of Object.entries(src as Record<string, unknown>)) {
    if ((!commandById.has(id) && !pieIds.has(id)) || !Array.isArray(pair)) continue;
    const a = typeof pair[0] === "string" && isKeyName(pair[0]) ? pair[0] : "";
    const b = typeof pair[1] === "string" && isKeyName(pair[1]) ? pair[1] : "";
    if (a || b) keys[id] = [a || b, a ? b : ""];
  }
  return { v: 1, keys, pies };
}

export function loadLocalShortcuts(): ShortcutSet {
  try { const s = localStorage.getItem(LOCAL); return s ? normalizeShortcuts(JSON.parse(s)) : structuredClone(DEFAULT_SHORTCUTS); }
  catch { return structuredClone(DEFAULT_SHORTCUTS); }
}

/** The user's set on the server (null: never saved there, or no server). */
export async function loadServerShortcuts(): Promise<ShortcutSet | null> {
  try { const v = await api.mySetting<unknown>("shortcuts"); return v ? normalizeShortcuts(v) : null; }
  catch { return null; }
}

export function saveShortcuts(s: ShortcutSet): Promise<void> {
  try { localStorage.setItem(LOCAL, JSON.stringify(s)); } catch { /* kept for this session */ }
  return api.saveMySetting("shortcuts", s).catch(() => undefined);
}

/** The key a keyboard event is, or null when it can't be a shortcut (not a letter; Ctrl, Alt or Meta held). */
export function keyOfEvent(e: KeyboardEvent): KeyName | null {
  if (e.ctrlKey || e.metaKey || e.altKey || !/^Key[A-Z]$/.test(e.code)) return null;
  return `${e.shiftKey ? "Shift+" : ""}${e.code}`;
}
export const keyOfMouse = (button: number): KeyName | null => (button === 3 ? "Mouse4" : button === 4 ? "Mouse5" : null);

/** How a key is shown: L, Shift+L, Mouse 4. */
export function keyText(k: KeyName): string {
  if (!k) return "–";
  if (k.startsWith("Mouse")) return `Mouse ${k.slice(5)}`;
  return k.replace("Key", "");
}

/** What a key starts in a place (the place's tabs, in order), or null. */
/** A section's pie (Manual nest, Process): its key works anywhere in an open job, and opens the section. */
export const sectionPie = (p: Pie) => p.tab === "manual" || p.tab === "process";

/** Where a key of this is heard: where its tab listens; a section's pie in the whole open job. */
export function heardIn(b: { tab: KeyTab; pie?: Pie }): Place[] {
  const own = ALL_PLACES.filter((p) => tabsIn(p).includes(b.tab));
  return b.pie && sectionPie(b.pie) ? ALL_PLACES.filter((p) => own.includes(p) || JOB.includes(p)) : own;
}
const heardTogether = (a: { tab: KeyTab; pie?: Pie }, b: { tab: KeyTab; pie?: Pie }) => {
  const x = heardIn(b);
  return heardIn(a).some((p) => x.includes(p));
};

export function commandOfKey(s: ShortcutSet, place: Place, key: KeyName): Bindable | null {
  const all = bindables(s);
  const has = (c: Bindable) => s.keys[c.id]?.[0] === key || s.keys[c.id]?.[1] === key;
  for (const t of tabsIn(place)) {
    const hit = all.find((c) => c.tab === t && has(c));
    if (hit) return hit;
  }
  // another section's pie: pressing it opens that section (Work parts → Process)
  if (JOB.includes(place)) return all.find((c) => c.pie && sectionPie(c.pie) && has(c)) ?? null;
  return null;
}

/** Something else that already has this key where they could both be heard, or null. */
export function clashOf(s: ShortcutSet, id: string, key: KeyName): Bindable | null {
  const all = bindables(s);
  const me = all.find((b) => b.id === id);
  if (!me || !key) return null;
  return all.find((c) => c.id !== id && heardTogether(c, me) && (s.keys[c.id]?.[0] === key || s.keys[c.id]?.[1] === key)) ?? null;
}

/** The keys already used where this is heard too (for the keyboard pop-up). */
export function keysUsedWith(s: ShortcutSet, me: { tab: KeyTab; pie?: Pie }): Map<KeyName, Bindable> {
  const m = new Map<KeyName, Bindable>();
  for (const c of bindables(s)) {
    if (!heardTogether(c, me)) continue;
    for (const k of s.keys[c.id] ?? []) if (k) m.set(k, c);
  }
  return m;
}

/** A command's key set (empty: none); a key taken from another command is removed there first. */
export function withKey(s: ShortcutSet, id: string, slot: 0 | 1, key: KeyName): ShortcutSet {
  const keys: Record<string, KeyPair> = {};
  for (const [cid, p] of Object.entries(s.keys)) keys[cid] = [...p] as KeyPair;
  if (key) {
    const other = clashOf(s, id, key);
    if (other) {
      const p = keys[other.id];
      const q: KeyPair = [p[0] === key ? "" : p[0], p[1] === key ? "" : p[1]];
      if (q[0] || q[1]) keys[other.id] = [q[0] || q[1], q[0] ? q[1] : ""]; else delete keys[other.id];
    }
  }
  const p: KeyPair = keys[id] ? [...keys[id]] as KeyPair : ["", ""];
  p[slot] = key;
  if (p[0] === p[1]) p[1] = "";
  if (p[0] || p[1]) keys[id] = [p[0] || p[1], p[0] ? p[1] : ""]; else delete keys[id];
  return { ...s, keys };
}

/** A pie changed (or added), its keys kept. */
export const withPie = (s: ShortcutSet, p: Pie): ShortcutSet =>
  ({ ...s, pies: s.pies.some((x) => x.id === p.id) ? s.pies.map((x) => (x.id === p.id ? p : x)) : [...s.pies, p] });
/** A pie removed, with its keys. */
export function withoutPie(s: ShortcutSet, id: string): ShortcutSet {
  const keys = { ...s.keys };
  delete keys[`pie:${id}`];
  return { ...s, keys, pies: s.pies.filter((p) => p.id !== id) };
}
