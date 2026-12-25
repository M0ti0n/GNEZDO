import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "./Icons";
import { Combobox } from "./Combobox";
import { NumInput } from "./NumInput";
import { usePickLists } from "./pickLists";
import {
  fitsMachine, mirrorSheet, remnantSheet, rotateSheet, sheetLoops, MACHINE_LIMIT,
  type StockSheet, type Trims,
} from "../job/stock";
import { gapsFor, withGaps, type Machine, type Origin } from "../job/machine";
import { sheetFromDxf } from "../job/dxfSheet";
import { RemnantPickDialog } from "./RemnantPickDialog";
import type { SavedRemnant } from "../api/api";

const SOURCE: Record<string, string> = {
  parts: "From the job part list", default1: "Default 1", default2: "Default 2", default3: "Default 3", default4: "Default 4", remnant: "Remnant", dxf: "From a DXF file", manual: "Added in Manual nest",
};

// Properties of a stock sheet (STOCK panel: [i] or double click on its name), laid out like Part
// properties: the sheet's shape with the machine's 0,0, rotate / mirror under it; size, trims (gap from
// each edge to the parts, by the machine's axes), part gap, cut number and cut diameter on the right.
export function SheetPropertiesDialog({ sheet, index, machine, onSave, onClose, nested = false, adding = false, onDelete, lockMaterial, taken, job }: {
  sheet: StockSheet; index: number; machine: Machine; onSave: (s: StockSheet) => void; onClose: () => void;
  /** ADD FROM REMNANT: the remnants in the job's stock already (not picked twice), and the job's name (its own
   *  reservations do not count against it) */
  taken?: Set<string>; job?: string;
  /** A sheet of a nest (not the stock): only this sheet changes; the parts stay where they are. */
  nested?: boolean;
  /** A nested sheet with parts on it: why its material and thickness cannot change (shown); missing: they can */
  lockMaterial?: string;
  /** A new sheet (Manual nest -> Add sheet): ADD SHEET instead of Save, to the stock and the nest. */
  adding?: boolean;
  /** A nested sheet: Delete sheet takes it out of its solution (its parts go back to the work part
   * list); a string: why it cannot be deleted (locked) */
  onDelete?: (() => void) | string;
}) {
  const origin = machine.origin;
  // the machine's gaps for the sheet's material and thickness (Technology row) are the defaults
  // (RESET, and for a sheet that has none of its own)
  const first = gapsFor(machine, sheet.material, sheet.thicknessMm);
  const [s, setS] = useState<StockSheet>(() => ({ ...sheet, trims: sheet.trims ?? first.trims, partGapMm: sheet.partGapMm ?? first.partGapMm }));
  const now = gapsFor(machine, s.material, s.thicknessMm);
  const defaultTrims = () => ({ ...now.trims });
  const DEFAULT_PART_GAP_MM = now.partGapMm;
  const lists = usePickLists(s.material);
  // another material / thickness: the gaps follow its Technology row (unless changed by hand)
  const set = (patch: Partial<StockSheet>) => setS((x) => ({ ...x, ...withGaps(machine, x, patch) }));
  // Add sheet: ADD FROM REMNANT (one piece, its size to fill in) / ADD FROM DXF (size and shape from the file)
  const file = useRef<HTMLInputElement>(null);
  const [fromNote, setFromNote] = useState<{ bad: boolean; text: string } | null>(null);
  // ADD FROM REMNANT: one of the saved remnants (Remnants), its size, shape, material and pieces
  const [picking, setPicking] = useState(false);
  const fits = (l: number, w: number) => l <= machine.cutLengthMm && w <= machine.cutWidthMm;
  const fromRemnant = () => { setFromNote(null); setPicking(true); };
  const takeRemnant = (r: SavedRemnant) => {
    setPicking(false);
    const g = { ...s, ...withGaps(machine, s, { material: r.material, thicknessMm: r.thicknessMm }) };
    const m = remnantSheet(r, { material: g.material, thicknessMm: g.thicknessMm, trims: g.trims, partGapMm: g.partGapMm, kerfMm: g.kerfMm }, fits);
    setS({ ...m.sheet, id: s.id });
    setFromNote(m.turned ? { bad: false, text: `${r.name}: turned 90° to fit ${machine.name} (${machine.cutLengthMm} × ${machine.cutWidthMm} mm)` } : null);
  };
  const fromDxf = async (f: File) => {
    const r = await sheetFromDxf(f, s);
    if (!r.ok) { setFromNote({ bad: true, text: r.message }); return; }
    setS(r.sheet);
    setFromNote(r.turned ? { bad: false, text: `${f.name}: turned 90° to fit the machine (${MACHINE_LIMIT.join(" × ")} mm)` } : null);
  };
  const setTrim = (k: keyof Trims, v: number) => setS((x) => ({ ...x, trims: { ...(x.trims ?? defaultTrims()), [k]: v } }));
  const trims = s.trims ?? defaultTrims();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;   // a field with a change typed, or an open list, takes its Esc itself
      if (document.querySelector(".rpk-dlg")) return;   // the remnant picker on top closes first
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** RESET: size and shape as added, default trims and gap, no cut diameter. */
  const reset = () => setS((x) => ({
    ...x, lengthMm: x.original?.lengthMm ?? x.lengthMm, widthMm: x.original?.widthMm ?? x.widthMm, outline: x.original?.outline,
    trims: defaultTrims(), partGapMm: DEFAULT_PART_GAP_MM, kerfMm: now.kerfMm,
  }));

  const tooBig = s.lengthMm > 0 && s.widthMm > 0 && !fitsMachine(s.lengthMm, s.widthMm);
  const changed = JSON.stringify(s) !== JSON.stringify({ ...sheet, trims: sheet.trims ?? first.trims, partGapMm: sheet.partGapMm ?? first.partGapMm });
  // a new sheet, or a material / thickness changed: one the Technology tables have
  const badTech = !lockMaterial && (!!adding || s.material !== sheet.material || s.thicknessMm !== sheet.thicknessMm)
    && !!s.material.trim() && !!s.thicknessMm && (!lists.materialOk(s.material) || !lists.thicknessOk(s.thicknessMm));
  const save = () => { onSave(s); onClose(); };

  // on the page itself, not inside the STOCK panel (whose styles would reach it)
  return createPortal(
    <div className="dlg-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dlg proc pp-dlg sp-dlg" role="dialog" aria-modal="true" aria-labelledby="sp-title" onSubmit={(e) => { e.preventDefault(); if (!tooBig && !badTech) save(); }}>
        <header className="dlg-head">
          <span className="dlg-icon sp-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="1" /><path d="M7 5v4M11 5v2M15 5v4M19 5v2" />
            </svg>
          </span>
          <div className="dlg-title">
            <h2 id="sp-title">{adding ? "Add sheet" : "Sheet properties"}</h2>
            <p>{adding ? `A new sheet for manual nesting: it goes into the stock and opens empty in Manual nest${s.source === "remnant" || s.source === "dxf" ? ` · ${SOURCE[s.source]}${s.fileName ? ` (${s.fileName}.dxf)` : s.remnant ? ` ${s.remnant}` : ""}` : ""}` : nested ? `Nested sheet ${index + 1}: changes apply to this sheet only` : `Sheet ${index + 1} · ${SOURCE[s.source] ?? s.source}${s.fileName ? ` (${s.fileName}.dxf)` : s.remnant ? ` ${s.remnant}` : ""}`}</p>
          </div>
          <button type="button" className="icon-btn dlg-close" onClick={onClose} aria-label="Close" title="Close (Esc)"><IconClose size={16} /></button>
        </header>

        <div className="proc-body">
          <figure className="proc-image pp-image">
            <div className="pp-thumb sp-thumb"><SheetPreview sheet={s} origin={origin} trims={trims} /></div>
            <div className="proc-size">{s.lengthMm || "–"} × {s.widthMm || "–"} mm</div>
            <div className={`sp-turn${nested ? " is-off" : ""}`} role="group" aria-label="Turn and mirror the sheet"
              title={nested ? "The parts are placed on this sheet: turn or mirror the stock sheet before nesting" : undefined}>
              <button type="button" className="sp-turn-btn" disabled={nested} onClick={() => setS(rotateSheet(s))}
                title="Turn the sheet 90° clockwise (length and width swap). It can be turned through a position the machine cannot cut; saved only in one it can.">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
                Rotate 90°
              </button>
              <button type="button" className="sp-turn-btn" disabled={nested} onClick={() => setS((x) => mirrorSheet(x, "x"))} title="Mirror left to right">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 3v18" strokeDasharray="2 2" /><path d="M9 6 3 18h6zM15 6l6 12h-6z" /></svg>
                Mirror X
              </button>
              <button type="button" className="sp-turn-btn" disabled={nested} onClick={() => setS((x) => mirrorSheet(x, "y"))} title="Mirror top to bottom">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M3 12h18" strokeDasharray="2 2" /><path d="M6 9 18 3v6zM6 15l12 6v-6z" /></svg>
                Mirror Y
              </button>
            </div>
            {tooBig && <p className="sp-warn" role="alert">{s.lengthMm} × {s.widthMm} mm is outside the machine's cutting area (X {MACHINE_LIMIT[0]} × Y {MACHINE_LIMIT[1]} mm){fitsMachine(s.widthMm, s.lengthMm) ? ": turn it again to save it." : "."}</p>}
            <p className="sp-hint">{nested
              ? "A bit more size or less trim lets a part that is a few mm too big fit (real sheets are often 3002 × 1505). The parts stay where they are; the sheet shows a warning if one no longer fits."
              : "Turn a remnant so its long, straight edges are at the machine's 0,0 (red dot): easier for the operator and for nesting."}</p>
          </figure>

          <div className="proc-form">
            <div className="proc-group">
              <span className="proc-label">Material and thickness{lockMaterial && <span className="sp-lock" title={lockMaterial}> <LockGlyph /> locked</span>}</span>
              <div className={`filter-pair${lockMaterial ? " is-locked" : ""}`} title={lockMaterial}>
                <Combobox value={s.material} onChange={(material) => set({ material })} options={lists.strict ? lists.techMaterials : lists.materials}
                  strict={lists.strict && !lockMaterial} strictNote="not in the Technology tables (Settings → Machines → Technology: material tags)" placeholder="Material" ariaLabel="Material" newHint="a new material" readOnly={!!lockMaterial} />
                <Combobox value={s.thicknessMm ? String(s.thicknessMm) : ""} onChange={(t) => set({ thicknessMm: Number(t.replace(",", ".").replace(/[^\d.]/g, "")) || 0 })}
                  options={lists.strict ? lists.techThicknesses : lists.thicknesses} strict={lists.strict && !lockMaterial} strictNote="no Technology row for this thickness of this material (Settings → Machines → Technology)"
                  placeholder="Thickness" ariaLabel="Thickness in mm" suffix="mm" numeric newHint="a new thickness" readOnly={!!lockMaterial} />
              </div>
              {lockMaterial && <p className="sp-lock-note">{lockMaterial}</p>}
            </div>

            <div className="sp-grid">
              <span className="sp-label">Size</span>
              <label className="sp-field"><span>X</span><NumInput value={s.lengthMm} min={0} aria-label="Size X (mm)" disabled={!!s.outline}
                onCommit={(n) => set({ lengthMm: n })} className={`field${tooBig ? " is-too-big" : ""}`} /></label>
              <label className="sp-field"><span>Y</span><NumInput value={s.widthMm} min={0} aria-label="Size Y (mm)" disabled={!!s.outline}
                onCommit={(n) => set({ widthMm: n })} className={`field${tooBig ? " is-too-big" : ""}`} /></label>

              <span className="sp-label" title="Gap from the sheet edge to the parts, by the machine's axes: X- and Y- are the edges at the machine's 0,0">Trim</span>
              <label className="sp-field"><span>X−</span><NumInput value={trims.xMinus} min={0} aria-label="Trim X- (mm)" onCommit={(n) => setTrim("xMinus", n)} /></label>
              <label className="sp-field"><span>X+</span><NumInput value={trims.xPlus} min={0} aria-label="Trim X+ (mm)" onCommit={(n) => setTrim("xPlus", n)} /></label>
              <span />
              <label className="sp-field"><span>Y−</span><NumInput value={trims.yMinus} min={0} aria-label="Trim Y- (mm)" onCommit={(n) => setTrim("yMinus", n)} /></label>
              <label className="sp-field"><span>Y+</span><NumInput value={trims.yPlus} min={0} aria-label="Trim Y+ (mm)" onCommit={(n) => setTrim("yPlus", n)} /></label>

              <span className="sp-label">Parts gap</span>
              <label className="sp-field"><NumInput value={s.partGapMm ?? DEFAULT_PART_GAP_MM} min={0} aria-label="Parts gap (mm)" onCommit={(n) => set({ partGapMm: n })} /><span className="sp-unit">mm</span></label>
              <span />

              <span className="sp-label" title={nested ? "How many times this layout is cut" : "How many of this sheet there are to cut"}>Cut number</span>
              <label className="sp-field">
                <NumInput value={s.unlimited ? 0 : s.qty} min={1} int aria-label="Cut number" disabled={s.unlimited} placeholder="∞" onCommit={(n) => set({ qty: n })} />
              </label>
              {nested ? <span className="sp-unit">times this layout</span>
                : <label className="chk sp-unlimited"><input type="checkbox" checked={s.unlimited} onChange={(e) => set({ unlimited: e.target.checked })} /> Unlimited</label>}

              <span className="sp-label" title="Diameter of the cutting beam (kerf), for the post-processor">Cut diameter</span>
              <label className="sp-field"><NumInput value={s.kerfMm ?? 0} min={0} aria-label="Cut diameter (mm)" placeholder="–" onCommit={(n) => set({ kerfMm: n || undefined })} /><span className="sp-unit">mm</span></label>
              <span />
            </div>
            {s.outline && <p className="sp-note">{s.source === "remnant" ? "Shaped remnant" : "Shaped sheet from the DXF"}: its size follows the shape (rotate and mirror turn it).</p>}
            {adding && (
              <div className="sp-from">
                <button type="button" className={`btn btn-plain${s.source === "remnant" ? " is-on" : ""}`} onClick={fromRemnant}
                  title="One of the saved remnants (Remnants): its size, shape, material and pieces">ADD FROM REMNANT</button>
                <button type="button" className={`btn btn-plain${s.source === "dxf" ? " is-on" : ""}`} onClick={() => file.current?.click()}
                  title="A sheet or remnant drawn in a DXF, DWG or SVG file: its size and shape">ADD FROM DXF</button>
                <input ref={file} type="file" accept=".dxf,.dwg,.svg" hidden
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void fromDxf(f); }} />
                {fromNote && <p className={fromNote.bad ? "sp-warn" : "sp-hint"} role="status">{fromNote.text}</p>}
                {picking && (
                  <RemnantPickDialog multi={false} pairs={[{ material: s.material, thicknessMm: s.thicknessMm }].filter((p) => p.material.trim() && p.thicknessMm > 0)}
                    taken={taken ?? new Set()} job={job} fits={(r) => !remnantSheet(r, { material: r.material, thicknessMm: r.thicknessMm }, fits).tooBig}
                    onPick={(rs) => { if (rs[0]) takeRemnant(rs[0]); }} onClose={() => setPicking(false)} />
                )}
              </div>
            )}
          </div>
        </div>

        <footer className="dlg-foot">
          <button type="button" className="btn btn-plain" onClick={reset} title={`Size and shape as added; trims, parts gap and cut diameter of ${machine.name}`}>Reset</button>
          {onDelete !== undefined && (
            <button type="button" className="btn btn-replace sp-delete" disabled={typeof onDelete === "string"}
              title={typeof onDelete === "string" ? onDelete : "Take this sheet out of the solution; its parts go back to the work part list"}
              onClick={() => { if (typeof onDelete === "function") { onClose(); onDelete(); } }}>Delete sheet</button>
          )}
          <span className="proc-missing">{badTech ? "Material and thickness: one of the Technology tables." : !adding && tooBig && changed ? "Outside the cutting area: not saved like this." : adding ? (!s.material.trim() || !s.thicknessMm ? "Material and thickness first." : !(s.lengthMm > 0 && s.widthMm > 0) ? "Size first." : tooBig ? "Too big for the machine." : "")
            : changed ? (nested ? "Only this sheet changes." : "Every sheet nested from this stock gets it.") : ""}</span>
          <button type="button" className="btn btn-plain" onClick={onClose}>Cancel</button>
          {adding
            ? <button type="submit" className="btn btn-save" disabled={!s.material.trim() || !s.thicknessMm || !(s.lengthMm > 0 && s.widthMm > 0) || tooBig || badTech}>ADD SHEET</button>
            : <button type="submit" className="btn btn-save" disabled={!changed || tooBig || badTech}>Save</button>}
        </footer>
      </form>
    </div>,
    document.body,
  );
}

/** The sheet's shape to scale, the trims as a dashed line inside, the machine's 0,0 as a red dot. */
function SheetPreview({ sheet, origin, trims }: { sheet: StockSheet; origin: Origin; trims: Trims }) {
  const L = sheet.lengthMm || 1, W = sheet.widthMm || 1;
  const loops = useMemo(() => sheetLoops({ lengthMm: L, widthMm: W, outline: sheet.outline }), [L, W, sheet.outline]);
  const d = loops.map((lp) => lp.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + "Z").join("");
  const right = origin.endsWith("right"), bottom = origin.startsWith("bottom");
  // trims by the machine's axes: X- is the edge at the origin in X, Y- the edge at the origin in Y
  const left = right ? trims.xPlus : trims.xMinus, rgt = right ? trims.xMinus : trims.xPlus;
  const top = bottom ? trims.yPlus : trims.yMinus, bot = bottom ? trims.yMinus : trims.yPlus;
  const pad = Math.max(L, W) * 0.04;
  const dot = Math.max(L, W) * 0.018;
  return (
    <svg className="sp-svg" viewBox={`${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}`} preserveAspectRatio="xMidYMid meet" aria-label="Sheet shape">
      <path d={d} fillRule="evenodd" className="sp-plate" />
      {!sheet.outline && L - left - rgt > 0 && W - top - bot > 0 && (
        <rect x={left} y={top} width={L - left - rgt} height={W - top - bot} className="sp-trim" />
      )}
      <circle cx={right ? L : 0} cy={bottom ? W : 0} r={dot} className="sp-origin" />
    </svg>
  );
}

/** A small padlock beside "Material and thickness" when they are locked. */
function LockGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" style={{ verticalAlign: "-2px" }}>
      <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" />
      <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}
