import { api } from "../api/api";
import { COMMANDS, commandById, tabsIn, tabsTogether, type Command, type KeyTab, type Place } from "./commands";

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

export interface ShortcutSet {
  v: 1;
  /** only the commands with a key; a command missing here has none */
  keys: Record<string, KeyPair>;
}

/** The standard set GNEZDO comes with (Reset to defaults brings it back). */
export const DEFAULT_SHORTCUTS: ShortcutSet = {
  v: 1,
  keys: {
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
  for (const [id, pair] of Object.entries(src as Record<string, unknown>)) {
    if (!commandById.has(id) || !Array.isArray(pair)) continue;
    const a = typeof pair[0] === "string" && isKeyName(pair[0]) ? pair[0] : "";
    const b = typeof pair[1] === "string" && isKeyName(pair[1]) ? pair[1] : "";
    if (a || b) keys[id] = [a || b, a ? b : ""];
  }
  return { v: 1, keys };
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

/** The command a key starts in a place (the place's tabs, in order), or null. */
export function commandOfKey(s: ShortcutSet, place: Place, key: KeyName): Command | null {
  const tabs = tabsIn(place);
  for (const t of tabs) {
    const hit = COMMANDS.find((c) => c.tab === t && (s.keys[c.id]?.[0] === key || s.keys[c.id]?.[1] === key));
    if (hit) return hit;
  }
  return null;
}

/** Another command that already has this key where they could both listen, or null. */
export function clashOf(s: ShortcutSet, id: string, key: KeyName): Command | null {
  const me = commandById.get(id);
  if (!me || !key) return null;
  return COMMANDS.find((c) => c.id !== id && tabsTogether(c.tab, me.tab) && (s.keys[c.id]?.[0] === key || s.keys[c.id]?.[1] === key)) ?? null;
}

/** The keys already used by commands that listen together with a tab (for the keyboard pop-up). */
export function keysUsedWith(s: ShortcutSet, tab: KeyTab): Map<KeyName, Command> {
  const m = new Map<KeyName, Command>();
  for (const c of COMMANDS) {
    if (!tabsTogether(c.tab, tab)) continue;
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
  return { v: 1, keys };
}
