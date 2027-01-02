import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PieMenu, pieCenter, slotAt } from "./PieMenu";
import { actionOf, loadKeys } from "../job/manualKeys";
import { commandById, placesText, type Command, type Place } from "./commands";
import { commandOfKey, keyOfEvent, keyOfMouse, loadLocalShortcuts, loadServerShortcuts, pieKeyId, saveShortcuts, sectionPie, type KeyName, type Pie, type ShortcutSet } from "./bindings";
import { PinMenu } from "./PinMenu";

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
  /** one more key picks how (Auto cut: A all sheets, S this sheet); run is then not used */
  chord?: { title: string; keys: { code: string; text: string; run: () => void }[] };
}

interface Ctx {
  set: ShortcutSet;
  setSet: (s: ShortcutSet) => void;
  register: (id: string, h: { current: CommandHandler }) => () => void;
  notice: (text: string) => void;
  iconOf: (id: string) => ReactNode;
  openPin: (id: string, x: number, y: number) => void;
}

/** An open pie: where, which key opened it, when (held or tapped), the slot pointed at. */
interface OpenPie { pie: Pie; x: number; y: number; key: KeyName; at: number; hot: number; reasons: (string | null)[] }
/** Longer than this, the key was held: letting it go takes the slot pointed at. */
const HOLD_MS = 250;
/** the key without Shift (Shift may be let go first) */
const baseKey = (k: KeyName) => k.replace(/^Shift\+/, "");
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

export function ShortcutProvider({ place, onNotice, iconOf, openFor, children }: {
  /** where the user is now (asked at each key: the views change without this component knowing) */
  place: () => Place;
  /** A section's pie (Manual nest, Process) pressed: the app opens its section (Manual nest with a sheet in
   *  edit mode) and says where the pie then opens; null: it opens here, as it is. */
  openFor?: (pie: Pie, at: Place) => Place[] | null;
  onNotice: (text: string) => void;
  /** a command's icon (its strip button's) for the pies */
  iconOf: (id: string) => ReactNode;
  children: ReactNode;
}) {
  const [pie, setPieState] = useState<OpenPie | null>(null);
  const pieRef = useRef<OpenPie | null>(null);
  const setPie = (p: OpenPie | null) => { pieRef.current = p; setPieState(p); };
  const ptr = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const pickRef = useRef<(slot: number) => void>(() => {});
  const [chord, setChordState] = useState<NonNullable<CommandHandler["chord"]> | null>(null);
  const chordRef = useRef<NonNullable<CommandHandler["chord"]> | null>(null);
  const setChord = (c: NonNullable<CommandHandler["chord"]> | null) => { chordRef.current = c; setChordState(c); };
  const [pin, setPin] = useState<{ id: string; x: number; y: number } | null>(null);
  const openPin = useCallback((id: string, x: number, y: number) => setPin({ id, x, y }), []);
  const [set, setState] = useState<ShortcutSet>(loadLocalShortcuts);
  const setRef = useRef(set);
  setRef.current = set;
  const placeRef = useRef(place); placeRef.current = place;
  const openForRef = useRef(openFor); openForRef.current = openFor;
  // a pie waiting for its section to open (its key, to stop waiting)
  const waitRef = useRef<{ key: KeyName; stop: () => void } | null>(null);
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
    /** Why a command can't run here now (null: it can), the place first, then the screen's reason. */
    const reasonOf = (cmd: Command, p: Place): string | null => {
      if (!cmd.places.includes(p)) return `works ${placesText(cmd)}`;
      const h = (handlers.current.get(cmd.id) ?? []).at(-1)?.current;
      if (!h) return "can't be used here now";
      return h.why?.() ?? null;
    };
    const run = (cmd: Command): void => {
      const why = reasonOf(cmd, placeRef.current());
      if (why) { noticeRef.current(why.startsWith("works ") || why.startsWith("can't") ? `${cmd.label} ${why}` : `${cmd.label}: ${why}`); return; }
      const list = handlers.current.get(cmd.id) ?? [];
      const h = list.at(-1)!.current;
      if (h.chord) { setChord(h.chord); return; }
      if (h.together) list.forEach((x) => { if (x.current.together) x.current.run(); }); else h.run();
    };
    const pick = (slot: number): void => {
      const o = pieRef.current;
      setPie(null);
      const cmd = o && slot >= 0 ? commandById.get(o.pie.slots[slot]) : undefined;
      if (cmd) run(cmd);
    };
    pickRef.current = pick;
    const showPie = (pie: Pie, key: KeyName): void => {
      const p = placeRef.current();
      const c = pieCenter(ptr.current.x, ptr.current.y);
      const reasons = pie.slots.map((id) => { const cmd = commandById.get(id); return cmd ? reasonOf(cmd, p) : null; });
      setPie({ pie, ...c, key, at: Date.now(), hot: -1, reasons });
    };
    /** The section opens first; the pie comes once its screen is there and its tools are ready. */
    const showPieIn = (pie: Pie, key: KeyName, where: Place[]): void => {
      let timer = 0, frame = 0, done = false;
      const stop = () => { done = true; clearTimeout(timer); cancelAnimationFrame(frame); if (waitRef.current?.stop === stop) waitRef.current = null; };
      const started = Date.now();
      const check = () => {
        if (done) return;
        if (where.includes(placeRef.current())) {
          // two frames: the section's tools register their keys after they are drawn
          frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { if (done) return; stop(); showPie(pie, key); }); });
          return;
        }
        if (Date.now() - started > 2000) { stop(); return; }
        timer = window.setTimeout(check, 30);
      };
      waitRef.current = { key, stop };
      check();
    };
    const press = (key: KeyName, e: Event): void => {
      if (document.querySelector(".dlg-backdrop")) return;
      const waiting = waitRef.current;
      if (waiting) {
        // the same key held or pressed again while its section opens: nothing more
        if (baseKey(waiting.key) === baseKey(key)) { e.preventDefault(); e.stopPropagation(); return; }
        waiting.stop();
      }
      const open = pieRef.current;
      if (open) {
        // the pie's key again closes it
        if (baseKey(open.key) === baseKey(key)) { e.preventDefault(); e.stopPropagation(); setPie(null); return; }
        setPie(null);
      }
      const p = placeRef.current();
      const hit = commandOfKey(setRef.current, p, key);
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      if (hit.pie) {
        // a section's pie: its section opens (Work parts → Process; Manual nest: a sheet in edit mode)
        const where = sectionPie(hit.pie) ? openForRef.current?.(hit.pie, p) ?? null : null;
        if (where && !where.includes(p)) showPieIn(hit.pie, key, where); else showPie(hit.pie, key);
        return;
      }
      if (hit.cmd) run(hit.cmd);
    };
    /** The pie's key let go: held, the slot pointed at is taken; tapped, the pie stays for a click. */
    const release = (key: KeyName): void => {
      const o = pieRef.current;
      if (!o || baseKey(o.key) !== baseKey(key) || o.at === 0) return;
      if (Date.now() - o.at < HOLD_MS) { setPie({ ...o, at: 0 }); return; }
      if (o.hot < 0) { setPie(null); return; }
      pick(o.hot);
    };
    const onMove = (e: MouseEvent) => {
      ptr.current = { x: e.clientX, y: e.clientY };
      const o = pieRef.current;
      if (!o) return;
      const hot = slotAt(e.clientX - o.x, e.clientY - o.y);
      if (hot !== o.hot) setPie({ ...o, hot });
    };
    // an open pie has the keys first: Esc closes it, 1-6 take a slot, a held key does not repeat
    const onKeyFirst = (e: KeyboardEvent) => {
      // waiting for the second key of a command (Auto cut: A / S): it, or anything else cancels
      const ch = chordRef.current;
      if (ch && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
        e.preventDefault(); e.stopPropagation();
        setChord(null);
        const k = ch.keys.find((x) => x.code === e.code);
        if (k) k.run(); else noticeRef.current(`${ch.title}: cancelled`);
        return;
      }
      if (e.key === "Escape" && waitRef.current) waitRef.current.stop();
      if (!pieRef.current) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setPie(null); return; }
      if (/^Digit[1-6]$/.test(e.code)) { e.preventDefault(); e.stopPropagation(); pick(Number(e.code.slice(5)) - 1); return; }
      if (e.repeat) { e.preventDefault(); e.stopPropagation(); }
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
      if (!key) {
        // an open pie: a click on a slot is the slot's own (PieMenu); anywhere else closes it, and does nothing else
        const o = pieRef.current;
        if (o && !(e.target as HTMLElement | null)?.closest?.(".pie-slot")) {
          e.preventDefault(); e.stopPropagation();
          if (e.button === 0 && o.hot >= 0 && Math.hypot(e.clientX - o.x, e.clientY - o.y) < 200) pick(o.hot); else setPie(null);
        }
        return;
      }
      e.preventDefault();
      press(key, e);
    };
    const onKeyUp = (e: KeyboardEvent) => { if (pieRef.current) { const k = keyOfEvent(e) ?? (/^Key[A-Z]$/.test(e.code) ? e.code : null); if (k) release(k); } };
    const onMouseUp = (e: MouseEvent) => {
      const key = keyOfMouse(e.button);
      if (!key) return;
      e.preventDefault();
      release(key);
    };
    const stop = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) e.preventDefault(); };
    const close = () => { waitRef.current?.stop(); if (pieRef.current) setPie(null); if (chordRef.current) setChord(null); };
    window.addEventListener("keydown", onKeyFirst, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("auxclick", stop, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKeyFirst, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("auxclick", stop, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      waitRef.current?.stop();
    };
  }, []);

  const notice = useCallback((t: string) => noticeRef.current(t), []);
  const value = useMemo(() => ({ set, setSet, register, notice, iconOf, openPin }), [set, setSet, register, notice, iconOf, openPin]);
  const iconById = useCallback((id: string) => { const c = commandById.get(id); return c ? iconOf(id) : null; }, [iconOf]);
  return (
    <ShortcutCtx.Provider value={value}>
      {children}
      {pie && (
        <PieMenu pie={pie.pie} x={pie.x} y={pie.y} hot={pie.hot} reasons={pie.reasons} iconOf={iconById}
          keys={set.keys[pieKeyId(pie.pie)]?.filter(Boolean) ?? [pie.key]} onPick={(i) => pickRef.current(i)} />
      )}
      {chord && (
        <div className="chord" role="status" style={{ left: Math.min(ptr.current.x + 14, window.innerWidth - 340), top: Math.min(ptr.current.y + 14, window.innerHeight - 60) }}>
          <b>{chord.title}</b>{chord.keys.map((k) => <span key={k.code}><span className="pin-key">{k.code.replace(/^Key/, "")}</span> {k.text}</span>)}
          <span><span className="pin-key">Esc</span> cancel</span>
        </div>
      )}
      {pin && commandById.get(pin.id) && (
        <PinMenu cmd={commandById.get(pin.id)!} x={pin.x} y={pin.y} set={set} iconOf={iconOf}
          onChange={(s2, note) => { setSet(s2); if (note) noticeRef.current(note); }} onClose={() => setPin(null)} />
      )}
    </ShortcutCtx.Provider>
  );
}

/** A right click on a strip button: a menu to pin its command into a pie. */
export function usePinMenu(): (e: { preventDefault: () => void; clientX: number; clientY: number }, id: string | undefined) => void {
  const ctx = useContext(ShortcutCtx);
  return useCallback((e, id) => { if (!ctx || !id) return; e.preventDefault(); ctx.openPin(id, e.clientX, e.clientY); }, [ctx]);
}

/** A short note (the toast), for what a command did. */
export function useNotice(): (text: string) => void {
  const ctx = useContext(ShortcutCtx);
  return ctx?.notice ?? (() => {});
}

/** A command's pie icon (outside the provider: none). */
export function useIconOf(): (id: string) => ReactNode {
  const ctx = useContext(ShortcutCtx);
  return ctx?.iconOf ?? (() => null);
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
/** A command's keys (both, the empty ones left out), for its tip card. */
export function useKeysOf(): (id: string | undefined) => string[] {
  const ctx = useContext(ShortcutCtx);
  return useCallback((id) => (id && ctx ? (ctx.set.keys[id] ?? []).filter(Boolean) : []), [ctx]);
}

export function useKeyOf(): (id: string | undefined) => string {
  const ctx = useContext(ShortcutCtx);
  return useCallback((id) => (id && ctx ? ctx.set.keys[id]?.[0] ?? "" : ""), [ctx]);
}

export { commandById };
