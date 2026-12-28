import { useEffect, useRef, type ReactNode } from "react";

/**
 * Dynamic input with fields (as in AutoCAD): small boxes next to the last point, the active one focused,
 * so values can be typed straight away. Tab goes to the next field (Shift+Tab back), Enter applies,
 * Esc steps back. A field left empty follows the pointer. x, y are pixels in the positioned parent.
 * With the pointer given, the boxes sit on the other side of the point from it (diagonally), so they
 * never cover the line being drawn. `clear`: a circle round x, y (pixels) the boxes keep out of too
 * (a polygon drawn round its center); never over the pointer.
 * `dock` (touch or pen): the boxes sit in the bottom-left corner, out of the way of the next tap (a finger leaves no
 * pointer to keep away from), and are focused only when tapped, so a tablet's keyboard does not pop up at each point.
 */
export function DynFields({ x, y, w, h, away, clear = 0, dock = false, fields, values, active, onValues, onActive, onEnter, onEscape, onKey }: {
  x: number; y: number;
  /** the pointer (pixels in the parent): the boxes keep to the other side of x, y */
  away?: { x: number; y: number };
  clear?: number;
  dock?: boolean;
  /** size of the parent, to keep the boxes inside it */
  w: number; h: number;
  /** `head`: shown instead of the label (a switch); `width`: the box's width (px) */
  fields: { label: string; placeholder?: string; unit?: string; head?: ReactNode; width?: number }[];
  values: string[];
  active: number;
  onValues: (v: string[]) => void;
  onActive: (i: number) => void;
  onEnter: () => void;
  onEscape: () => void;
  /** a key typed in a box (true: taken, not typed): letters that switch something */
  onKey?: (key: string) => boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // the active field focused when shown, when it changes and when the boxes move (a new point)
  // (never while a pop-up is open, or while something else is being typed in: the boxes would take the keys)
  useEffect(() => {
    const el = refs.current[active];
    if (!el || dock || document.querySelector(".dlg-backdrop")) return;
    const at = document.activeElement as HTMLElement | null;
    if (at && at !== document.body && !at.closest(".dyn-in") && (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.tagName === "SELECT" || at.isContentEditable)) return;
    el.focus(); el.select();
  }, [active, Math.round(x), Math.round(y), fields.length]);
  const BW = fields.reduce((t, f) => t + (f.width ?? 104) + 8, 8), BH = 50;
  // diagonally off the point: 18 px, or out of the circle to keep clear of
  const OFF = Math.max(18, clear / Math.SQRT2 + 6);
  // the side away from the pointer (right / below without one), turned round where it does not fit
  const goLeft = !!away && away.x > x + 1, goUp = !!away && away.y > y + 1;
  const place = (lf: boolean, up: boolean) => {
    let left = lf ? x - OFF - BW : x + OFF;
    if (left < 4) left = x + OFF; else if (left + BW > w - 4) left = x - OFF - BW;
    let top = up ? y - OFF - BH : y + OFF;
    if (top < 4) top = y + OFF; else if (top + BH > h - 4) top = y - OFF - BH;
    return { left: Math.max(4, Math.min(left, w - BW - 4)), top: Math.max(4, Math.min(top, h - BH - 4)) };
  };
  // never over the pointer (turned round at the edge it could come there): another corner
  const over = (b: { left: number; top: number }) => !!away && away.x > b.left - 12 && away.x < b.left + BW + 12 && away.y > b.top - 12 && away.y < b.top + BH + 12;
  const tries = [place(goLeft, goUp), place(goLeft, !goUp), place(!goLeft, goUp), place(!goLeft, !goUp)];
  const { left, top } = dock ? { left: 12, top: Math.max(4, h - BH - 56) } : tries.find((b) => !over(b)) ?? tries[0];
  return (
    <div className="dyn-in dyn-fields" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      {fields.map((f, i) => (
        <label key={`${i}:${f.head ? "head" : f.label}`} className={`dyn-field${i === active ? " is-active" : ""}${f.unit ? "" : " no-unit"}`} style={f.width ? { width: f.width } : undefined}>
          <span className="dyn-label">{f.head ?? f.label}</span>
          <span className="dyn-box">
            <input ref={(el) => { refs.current[i] = el; }} value={values[i] ?? ""} placeholder={f.placeholder} spellCheck={false} inputMode="decimal"
              aria-label={f.label} onFocus={() => onActive(i)}
              onChange={(e) => { const v = [...values]; v[i] = e.target.value; onValues(v); }}
              onKeyDown={(e) => {
                if (onKey && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && onKey(e.key)) { e.preventDefault(); e.stopPropagation(); }
                else if (e.key === "Tab") {
                  e.preventDefault();
                  onActive((i + (e.shiftKey ? fields.length - 1 : 1)) % fields.length);
                } else if (e.key === "Enter") { e.preventDefault(); onEnter(); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onEscape(); }
              }} />
            {f.unit && <i>{f.unit}</i>}
          </span>
        </label>
      ))}
    </div>
  );
}
