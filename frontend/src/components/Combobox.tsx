import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface ComboOption {
  value: string;
  label?: string;   // shown instead of value, e.g. "5 mm"
  hint?: string;    // small gray text on the right, e.g. project name
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  options: ComboOption[];
  placeholder?: string;
  ariaLabel: string;
  suffix?: string;           // unit inside the field, e.g. "mm"
  numeric?: boolean;
  className?: string;
  readOnly?: boolean;
  /** Text for a typed value that is not in the list (it is still accepted). */
  newHint?: string;
  /** Offer to save a typed value that is not in the list, e.g. "Save new project". */
  onCreate?: (value: string) => Promise<void>;
  createLabel?: string;
  /** Only the listed values: leaving the field takes the list's spelling of what was typed, or puts the
   *  value back as it was (`strictNote`: what to say about a value not in the list). */
  strict?: boolean;
  strictNote?: string;
}

// Drop-down list that can also be typed in: typing narrows the choices, the arrow
// shows them all, a value that is not in the list is accepted as a new one (strict: not; only the list's).
export function Combobox({ value, onChange, options, placeholder, ariaLabel, suffix, numeric, className, readOnly, newHint = "new", onCreate, createLabel = "Save new", strict = false, strictNote = "not in the list" }: Props) {
  /** strict: the value when the field was entered, put back when something not in the list is left there */
  const before = useRef(value);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);       // filter only after typing, not when just opened
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId();
  /** where the open list goes: on top of everything (in a pop-up window too, which would cut it off or scroll),
   *  under the field, or above it where there is more room there */
  const [at, setAt] = useState<React.CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!open) { setAt(null); return; }
    const place = () => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
      const up = below < 160 && above > below;
      setAt({
        position: "fixed", left: r.left, width: r.width, right: "auto", zIndex: 2500,
        ...(up ? { top: "auto", bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(96, Math.min(240, above)) }
          : { top: r.bottom + 4, bottom: "auto", maxHeight: Math.max(96, Math.min(240, below)) }),
      });
    };
    place();
    const moved = (e: Event) => { if (e.target !== list.current) place(); };
    window.addEventListener("resize", place);
    document.addEventListener("scroll", moved, true);
    return () => { window.removeEventListener("resize", place); document.removeEventListener("scroll", moved, true); };
  }, [open]);

  const shown = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!typed || !q) return options;
    return options.filter((o) => `${o.value} ${o.label ?? ""} ${o.hint ?? ""}`.toLowerCase().includes(q));
  }, [options, value, typed]);
  const exact = options.some((o) => o.value.toLowerCase() === value.trim().toLowerCase());
  const canCreate = !!onCreate && value.trim() !== "" && !exact;
  const create = async () => {
    if (!onCreate || creating) return;
    setCreating(true);
    setCreateError(null);
    try { await onCreate(value.trim()); setOpen(false); setTyped(false); }
    catch (e) { setCreateError((e as Error).message); }
    finally { setCreating(false); }
  };

  // highlighted row: the current value, or nothing yet (the first arrow press goes to the first row)
  // (a typed value that can be saved as new: its Save row, so Enter saves it rather than picking a look-alike)
  useEffect(() => { setActive(typed && canCreate ? shown.length : typed && shown.length ? 0 : shown.findIndex((o) => o.value === value)); }, [shown, value, open, typed, canCreate]);
  useEffect(() => {
    // the highlighted row in view: the list scrolls, nothing around it (scrollIntoView would also scroll a
    // pop-up window's contents and push its title out of sight)
    const ul = list.current, li = ul?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    if (!open || !ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  }, [active, open, at]);

  const pick = (o: ComboOption) => { onChange(o.value); setOpen(false); setTyped(false); };

  const onKey = (e: React.KeyboardEvent) => {
    if (readOnly) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      setActive((a) => Math.min(Math.max(a + (e.key === "ArrowDown" ? 1 : -1), 0), Math.max(shown.length - (canCreate ? 0 : 1), 0)));
    } else if (e.key === "Enter" && !open && canCreate) {
      e.preventDefault();
      create();
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (shown[active]) pick(shown[active]); else if (canCreate && active === shown.length) create(); else setOpen(false);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();   // close the list, not the dialog around it
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={wrap} className={`combo${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}>
      <input ref={input} className="field combo-input" value={value} placeholder={placeholder} aria-label={ariaLabel}
        role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list" readOnly={readOnly}
        inputMode={numeric ? "decimal" : undefined} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setTyped(true); setOpen(true); }}
        onClick={() => !readOnly && setOpen(true)}
        onFocus={() => { before.current = value; }}
        onBlur={() => {
          setOpen(false); setTyped(false);
          if (!strict || readOnly) return;
          const v = value.trim();
          if (!v) return;
          const same = (o: ComboOption) => (numeric ? Math.abs(Number(o.value) - Number(v.replace(",", "."))) < 1e-6 : o.value.toLowerCase() === v.toLowerCase());
          const hit = options.find(same);
          if (hit) { if (hit.value !== value) onChange(hit.value); }
          else onChange(options.some((o) => o.value === before.current) ? before.current : "");
        }}
        onKeyDown={onKey} />
      {suffix && <span className="combo-suffix">{suffix}</span>}
      <button type="button" className="combo-arrow" tabIndex={-1} aria-label={`Show ${ariaLabel.toLowerCase()} list`} disabled={readOnly}
        onMouseDown={(e) => { e.preventDefault(); setTyped(false); setOpen((o) => !o); input.current?.focus(); }}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && at && createPortal(
        <ul ref={list} id={id} className="combo-list" role="listbox" style={at} onMouseDown={(e) => e.preventDefault()}>
          {shown.map((o, i) => (
            <li key={o.value} data-i={i} role="option" aria-selected={o.value === value}
              className={`${i === active ? "is-active" : ""}${o.value === value ? " is-chosen" : ""}`}
              onMouseEnter={() => setActive(i)} onClick={() => pick(o)}>
              <span>{o.label ?? o.value}</span>
              {o.hint && <small>{o.hint}</small>}
            </li>
          ))}
          {canCreate && (
            <li data-i={shown.length} role="option" aria-selected={false}
              className={`combo-create${active === shown.length ? " is-active" : ""}`}
              onMouseEnter={() => setActive(shown.length)} onClick={create}>
              <span>{creating ? "Saving…" : <>+ {createLabel} “{value.trim()}”</>}</span>
              {createError && <small className="combo-error">{createError}</small>}
            </li>
          )}
          {shown.length === 0 && !canCreate && (
            <li className="combo-empty">{value.trim() && !exact ? (strict ? <>“{value.trim()}”: {strictNote}</> : <>“{value.trim()}” is not in the list: it will be {newHint}</>) : "Nothing to choose yet"}</li>
          )}
        </ul>, document.body)}
    </div>
  );
}
