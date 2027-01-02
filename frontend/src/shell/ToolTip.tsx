// A tool's tip card: its name, its keys and how to use it. It shows after the pointer rests on the button for
// 2 s, stays 3 s after it leaves (moving to another tool then shows that one's at once) and goes at a click.
// On a tablet a long press shows it (the press does not pick the tool). One card at a time, for the whole app.
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { keyText } from "../shortcuts/bindings";

export interface Tip {
  name: string;
  /** how to use it (**bold** for what to press or type) */
  text?: string;
  /** why it can't be used now (grayed out), shown first */
  why?: string;
  /** its keys (Settings → Personal → Shortcuts), as stored ("KeyL", "Mouse4") */
  keys?: string[];
  /** a tool that can have a key: with none set, the card says where to set one */
  bindable?: boolean;
  /** the group's color (Import 2D's Drawing, Dimension, Manipulate) */
  tone?: string;
}

export const SHOW_MS = 2000;
export const LINGER_MS = 3000;
const PRESS_MS = 500;
const PRESS_LINGER_MS = 4000;

type Shown = { tip: Tip; el: HTMLElement };
let shown: Shown | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let showTimer = 0, hideTimer = 0, pressTimer = 0;
let over: HTMLElement | null = null;      // the button the pointer rests on
let quiet: HTMLElement | null = null;     // clicked: no card until the pointer leaves it
let swallow: HTMLElement | null = null;   // a long press showed the card: its click does not pick the tool
let press: { el: HTMLElement; x: number; y: number } | null = null;
let lastTouch = 0;

function show(el: HTMLElement, tip: Tip) {
  clearTimeout(showTimer); clearTimeout(hideTimer);
  if (!el.isConnected) return;
  shown = { tip, el }; emit();
}
export function hideTip() {
  clearTimeout(showTimer); clearTimeout(hideTimer); clearTimeout(pressTimer);
  if (shown) { shown = null; emit(); }
}
const hideLater = (ms: number) => { clearTimeout(hideTimer); hideTimer = window.setTimeout(hideTip, ms); };

// a press anywhere else, a key, scrolling or leaving the window: the card goes
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => { if (shown && !shown.el.contains(e.target as Node)) hideTip(); }, true);
  window.addEventListener("keydown", () => hideTip(), true);
  window.addEventListener("scroll", () => { if (shown) hideTip(); }, true);
  window.addEventListener("blur", () => hideTip());
}

/** The handlers a tool button needs for its card. getTip is asked when the card shows (keys, blocked now). */
export function tipProps(getTip: () => Tip) {
  return {
    onPointerEnter: (e: RPointerEvent<HTMLElement>) => {
      if (e.pointerType === "touch") return;
      const el = e.currentTarget;
      over = el;
      if (quiet === el) return;
      clearTimeout(showTimer);
      // a card already showing (or lingering): the next tool's at once
      if (shown) { show(el, getTip()); return; }
      showTimer = window.setTimeout(() => { if (over === el) show(el, getTip()); }, SHOW_MS);
    },
    onPointerLeave: (e: RPointerEvent<HTMLElement>) => {
      if (e.pointerType === "touch") return;
      const el = e.currentTarget;
      if (over === el) over = null;
      if (quiet === el) quiet = null;
      clearTimeout(showTimer);
      if (shown?.el === el) hideLater(LINGER_MS);
    },
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      const el = e.currentTarget;
      if (e.pointerType !== "touch") { quiet = el; hideTip(); return; }
      lastTouch = Date.now();
      press = { el, x: e.clientX, y: e.clientY };
      clearTimeout(pressTimer);
      pressTimer = window.setTimeout(() => { if (press?.el === el) { swallow = el; show(el, getTip()); } }, PRESS_MS);
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      if (press && e.pointerType === "touch" && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) { clearTimeout(pressTimer); press = null; }
    },
    onPointerUp: (e: RPointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch") return;
      clearTimeout(pressTimer); press = null;
      if (shown?.el === e.currentTarget) hideLater(PRESS_LINGER_MS);
    },
    onPointerCancel: () => { clearTimeout(pressTimer); press = null; },
    onClickCapture: (e: RMouseEvent<HTMLElement>) => {
      if (swallow === e.currentTarget) { swallow = null; e.preventDefault(); e.stopPropagation(); }
    },
  };
}

/** A long press on a tablet shows the card: the browser's right click that comes with it does nothing. */
export const touchPress = () => Date.now() - lastTouch < 1500;

/** The first letter a capital (job tools' hints and Import 2D's reasons are written to follow a colon). */
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** **bold** in a tip's text. */
function rich(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/).map((s, i) => (s.startsWith("**") && s.endsWith("**") ? <b key={i}>{s.slice(2, -2)}</b> : s));
}

/** The one card of the app (put once in the page). */
export function ToolTipLayer() {
  const cur = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => shown, () => null);
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; arrow: number; up: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!cur || !ref.current) { setAt(null); return; }
    const r = cur.el.getBoundingClientRect();
    const box = cur.el.querySelector(".itool-box")?.getBoundingClientRect() ?? r;
    const w = ref.current.offsetWidth, h = ref.current.offsetHeight;
    const mid = box.left + box.width / 2;
    const left = Math.max(8, Math.min(mid - 30, window.innerWidth - w - 8));
    // below the button; above it where there is no room below
    const up = r.bottom + 12 + h > window.innerHeight - 8 && r.top - 12 - h > 8;
    setAt({ left, top: up ? r.top - 12 - h : r.bottom + 12, arrow: Math.max(14, Math.min(mid - left, w - 14)), up });
  }, [cur]);
  // its button gone (the screen changed): no card
  useLayoutEffect(() => { if (cur && !cur.el.isConnected) hideTip(); });
  if (!cur) return null;
  const { tip } = cur;
  const keys = (tip.keys ?? []).filter(Boolean);
  return createPortal(
    <div ref={ref} className={`tipcard${tip.tone ? ` is-${tip.tone}` : ""}${at?.up ? " is-up" : ""}`} role="tooltip"
      style={at ? { left: at.left, top: at.top, ["--ax" as string]: `${at.arrow}px` } : { left: -9999, top: 0, visibility: "hidden" }}>
      <div className="tip-head">
        <span className="tip-name">{tip.name}</span>
        {keys.length > 0 && <span className="tip-keys">{keys.map((k, i) => <span key={k} className="tip-keys-one">{i > 0 && <span className="tip-or">or</span>}<span className="tip-cap">{keyText(k)}</span></span>)}</span>}
      </div>
      {tip.why && <div className="tip-why">{cap(tip.why)}</div>}
      {tip.text && <div className="tip-text">{rich(cap(tip.text))}</div>}
      {tip.bindable && !keys.length && <div className="tip-more">No key yet: Settings → Personal → Shortcuts</div>}
    </div>,
    document.body,
  );
}
