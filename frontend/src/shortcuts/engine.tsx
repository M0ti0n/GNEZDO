import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { actionOf, loadKeys } from "../job/manualKeys";
import { commandById, placesText, type Place } from "./commands";
import { commandOfKey, keyOfEvent, keyOfMouse, loadLocalShortcuts, loadServerShortcuts, saveShortcuts, type KeyName, type ShortcutSet } from "./bindings";

/**
 * The keys at work: one listener for the whole app. A key is looked up in the tabs listening where it
 * was pressed; its command then runs through the handler the screen on show registered for it, or a
 * short note says why it can't (another place, or the screen's own reason, e.g. "no parts selected").
 */

/** What a screen does for a command, and why it can't now (null: it can). */
export interface CommandHandler {
  run: () => void;
  why?: () => string | null;
  /** every view on show that registered it runs it (Fit: the 3D part and its flat pattern side by side) */
  together?: boolean;
}

interface Ctx {
  set: ShortcutSet;
  setSet: (s: ShortcutSet) => void;
  register: (id: string, h: { current: CommandHandler }) => () => void;
}
const ShortcutCtx = createContext<Ctx | null>(null);

/** A text field takes the letters typed in it; Import 2D's empty typing box lets a letter through (a key
 *  pressed while a tool waits for a length switches the tool; once something is typed, letters go in). */
function typingIn(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName !== "INPUT") return false;
  const inp = el as HTMLInputElement;
  if (["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(inp.type)) return false;
  if (inp.closest(".dyn-in") && !inp.value) return false;
  return true;
}

export function ShortcutProvider({ place, onNotice, children }: {
  /** where the user is now (asked at each key: the views change without this component knowing) */
  place: () => Place;
  onNotice: (text: string) => void;
  children: ReactNode;
}) {
  const [set, setState] = useState<ShortcutSet>(loadLocalShortcuts);
  const setRef = useRef(set);
  setRef.current = set;
  const placeRef = useRef(place); placeRef.current = place;
  const noticeRef = useRef(onNotice); noticeRef.current = onNotice;
  const handlers = useRef(new Map<string, { current: CommandHandler }[]>());

  // the user's own set from the server (another PC may have changed it)
  useEffect(() => { void loadServerShortcuts().then((s) => { if (s) setState(s); }); }, []);
  const setSet = useCallback((s: ShortcutSet) => { setState(s); void saveShortcuts(s); }, []);

  const register = useCallback((id: string, h: { current: CommandHandler }) => {
    const list = handlers.current.get(id) ?? [];
    list.push(h);
    handlers.current.set(id, list);
    return () => { const l = handlers.current.get(id) ?? []; handlers.current.set(id, l.filter((x) => x !== h)); };
  }, []);

  useEffect(() => {
    const press = (key: KeyName, e: Event): void => {
      if (document.querySelector(".dlg-backdrop")) return;
      const p = placeRef.current();
      const cmd = commandOfKey(setRef.current, p, key);
      if (!cmd) return;
      e.preventDefault();
      e.stopPropagation();
      if (!cmd.places.includes(p)) { noticeRef.current(`${cmd.label} works ${placesText(cmd)}`); return; }
      const list = handlers.current.get(cmd.id) ?? [];
      const h = list.at(-1)?.current;
      if (!h) { noticeRef.current(`${cmd.label} can't be used here now`); return; }
      const why = h.why?.() ?? null;
      if (why) { noticeRef.current(`${cmd.label}: ${why}`); return; }
      if (h.together) list.forEach((x) => { if (x.current.together) x.current.run(); }); else h.run();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || typingIn(e.target)) return;
      const key = keyOfEvent(e);
      if (!key) return;
      // the manual nest move and turn keys come first on a sheet
      const p = placeRef.current();
      if ((p === "manualEdit" || p === "processEdit") && !e.shiftKey && actionOf(loadKeys(), e.code)) return;
      press(key, e);
    };
    // the side mouse buttons: Back and Forward in a browser, stopped while GNEZDO is open (they would
    // leave the page); a key when one is set
    const onMouseDown = (e: MouseEvent) => {
      const key = keyOfMouse(e.button);
      if (!key) return;
      e.preventDefault();
      press(key, e);
    };
    const stop = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) e.preventDefault(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", stop, true);
    window.addEventListener("auxclick", stop, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", stop, true);
      window.removeEventListener("auxclick", stop, true);
    };
  }, []);

  const value = useMemo(() => ({ set, setSet, register }), [set, setSet, register]);
  return <ShortcutCtx.Provider value={value}>{children}</ShortcutCtx.Provider>;
}

/** A screen's handlers for its commands, while it is shown (the latest one registered wins). */
export function useCommands(map: Record<string, CommandHandler>): void {
  const ctx = useContext(ShortcutCtx);
  const refs = useRef(new Map<string, { current: CommandHandler }>());
  for (const [id, h] of Object.entries(map)) {
    const r = refs.current.get(id);
    if (r) r.current = h; else refs.current.set(id, { current: h });
  }
  const ids = Object.keys(map).sort().join("|");
  useEffect(() => {
    if (!ctx) return;
    const offs = [...refs.current.entries()].filter(([id]) => id in map).map(([id, r]) => ctx.register(id, r));
    return () => offs.forEach((f) => f());
  }, [ctx, ids]);   // eslint-disable-line react-hooks/exhaustive-deps
}

/** The user's shortcut set and its setter (Settings), or the defaults outside the provider. */
export function useShortcutSet(): { set: ShortcutSet; setSet: (s: ShortcutSet) => void } {
  const ctx = useContext(ShortcutCtx);
  const [local, setLocal] = useState<ShortcutSet>(loadLocalShortcuts);
  return ctx ? { set: ctx.set, setSet: ctx.setSet } : { set: local, setSet: (s) => { setLocal(s); void saveShortcuts(s); } };
}

/** The key of a command as shown on its strip button ("" = none). */
export function useKeyOf(): (id: string | undefined) => string {
  const ctx = useContext(ShortcutCtx);
  return useCallback((id) => (id && ctx ? ctx.set.keys[id]?.[0] ?? "" : ""), [ctx]);
}

export { commandById };
