import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, remnantUsedUp, type SavedRemnant } from "../api/api";
import { Combobox } from "../components/Combobox";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { NumInput } from "../components/NumInput";
import { usePickLists } from "../components/pickLists";
import { matchRemnant, type RemnantFilter } from "../shell/RemnantsPanel";
import { dayOnly } from "../components/format";

// The remnant store (left rail -> Remnants): the saved remnants as cards in a grid, with EDIT and
// DELETE (after Fab's layout). Saved in Process -> Remnant -> SAVE.

export function RemnantPicture({ r }: { r: SavedRemnant }) {
  const w = Math.max(1, r.widthMm), h = Math.max(1, r.heightMm), pad = Math.max(w, h) * 0.04;
  const loop = (l: number[][]) => l.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + "Z";
  return (
    <svg className="rb-pic" viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={[r.outline, ...(r.holes ?? [])].map(loop).join("")} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Edit a saved remnant, or name a new one (Import remnant). */
export function RemnantDialog({ title = "Edit remnant", r, names, fresh = false, onSave, onCancel }: {
  title?: string; r: SavedRemnant; names: Set<string>;
  /** a new remnant (Import): no saved remnant may have its name, not even the one it came with */
  fresh?: boolean;
  onSave: (r: SavedRemnant) => void; onCancel: () => void;
}) {
  const [x, setX] = useState(r);
  // material and thickness from the lists (the Technology tables', else the parts'); a new remnant, or one
  // whose material or thickness is changed, takes one the Technology tables have, as a stock sheet does
  const lists = usePickLists(x.material);
  // a new remnant starts with its part's material and thickness (Save as remnant: the Import 2D
  // properties') only where the Technology tables have them; else empty, to pick from the lists
  useEffect(() => {
    if (!fresh || !lists.strict) return;
    const m = lists.canonMaterial(x.material);
    setX((v) => ({ ...v, material: m ?? "", thicknessMm: m && lists.thicknessOk(v.thicknessMm) ? v.thicknessMm : 0 }));
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const clash = (fresh || x.name.trim() !== r.name) && names.has(x.name.trim());
  const badTech = (fresh || x.material !== r.material || x.thicknessMm !== r.thicknessMm)
    && !!x.material.trim() && x.thicknessMm > 0 && (!lists.materialOk(x.material) || !lists.thicknessOk(x.thicknessMm));
  const ok = x.name.trim() !== "" && !clash && x.material.trim() !== "" && x.thicknessMm > 0 && !badTech;
  return (
    <div className="dlg-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="dlg rb-dlg" role="dialog" aria-modal="true" aria-labelledby="rb-title">
        <header className="dlg-head"><div className="dlg-title"><h2 id="rb-title">{title}</h2></div></header>
        <form className="rb-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ ...x, name: x.name.trim(), material: x.material.trim() }); }}>
          <label className="mc-field"><span>Name</span><input className="field" value={x.name} autoFocus onChange={(e) => setX({ ...x, name: e.target.value })} /></label>
          {clash && <p className="tech-msg is-bad">A remnant of this name is saved already.</p>}
          <div className="mc-row">
            <div className="mc-field"><span>Material</span>
              <Combobox value={x.material} onChange={(material) => setX((v) => ({ ...v, material }))} options={lists.strict ? lists.techMaterials : lists.materials}
                strict={lists.strict} strictNote="not in the Technology tables (Settings → Machines → Technology: material tags)" placeholder="Material" ariaLabel="Material" newHint="a new material" /></div>
            <div className="mc-field"><span>Thickness</span>
              <Combobox value={x.thicknessMm ? String(x.thicknessMm) : ""} onChange={(t) => setX((v) => ({ ...v, thicknessMm: Number(t.replace(",", ".").replace(/[^\d.]/g, "")) || 0 }))}
                options={lists.strict ? lists.techThicknesses : lists.thicknesses} strict={lists.strict} strictNote="no Technology row for this thickness of this material (Settings → Machines → Technology)"
                placeholder="Thickness" ariaLabel="Thickness in mm" suffix="mm" numeric newHint="a new thickness" /></div>
            <label className="mc-field"><span>Pieces</span><NumInput value={x.qty ?? 1} min={1} aria-label="Pieces" onCommit={(n) => setX({ ...x, qty: Math.max(1, Math.round(n)) })} /></label>
          </div>
          {badTech && <p className="tech-msg is-bad">No Technology row for {x.material} {x.thicknessMm} mm: pick a material and thickness from the lists.</p>}
          <label className="mc-field"><span>Note</span>
            <textarea className="field rb-note" rows={3} value={x.note ?? ""} placeholder="Protective foil on top, badly scratched …" onChange={(e) => setX({ ...x, note: e.target.value })} /></label>
          <p className="rule-help">{x.widthMm} × {x.heightMm} mm, {(x.areaMm2 / 1e6).toFixed(2)} m² · {x.file ? `imported from ${x.file}` : `from ${x.job}, sheet ${x.sheet}`}{x.projects?.length ? ` · ${x.projects.join(", ")}` : ""}</p>
          <footer className="dlg-foot">
            <span className="proc-missing" />
            <button type="button" className="btn btn-plain" onClick={onCancel}>Cancel</button>
            <button type="submit" className="btn btn-save" disabled={!ok}>Save</button>
          </footer>
        </form>
      </div>
    </div>
  );
}

const day = (iso?: string) => (iso ? dayOnly(iso) : "");

/** The remnants read last (while GNEZDO is open). */
let keptRemnants: SavedRemnant[] | null = null;

/** A job open in a tab: a remnant can be added to its stock (`remnants`: the ones in it already). */
export interface OpenJob { id: string; title: string; remnants: string[] }

/** ADD TO (Remnant search panel, under the picked remnant's details): the jobs open in tabs, to add the
 *  remnant to the stock of (one in it already: grayed out). */
export function AddToMenu({ r, jobs, onAdd }: { r: SavedRemnant; jobs: OpenJob[]; onAdd: (jobId: string) => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const out = (e: MouseEvent) => { if (!(e.target as Element).closest?.(".rb-add-menu, .rb-add")) close(); };
    window.addEventListener("mousedown", out);
    window.addEventListener("keydown", esc);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("mousedown", out); window.removeEventListener("keydown", esc); window.removeEventListener("resize", close); document.removeEventListener("scroll", close, true); };
  }, [at]);
  const open = () => {
    const b = btn.current?.getBoundingClientRect();
    if (!b) return;
    // under the button; above it where the list would go past the window's bottom
    const tall = Math.min(window.innerHeight * 0.5, 10 + 36 * jobs.length);
    const left = Math.max(8, Math.min(b.left, window.innerWidth - 328));
    setAt((a) => (a ? null : b.bottom + 4 + tall > window.innerHeight ? { left, bottom: window.innerHeight - b.top + 4 } : { left, top: b.bottom + 4 }));
  };
  return (
    <>
      <button ref={btn} type="button" className="btn btn-plain rb-add" disabled={!jobs.length} aria-expanded={!!at} aria-haspopup="menu"
        title={jobs.length ? `Add ${r.name} to the stock of a job open in a tab` : "Open the job to add it to first (in a tab)"}
        onClick={(e) => { e.stopPropagation(); open(); }}>Add to ▾</button>
      {at && createPortal(
        <ul className="rb-add-menu" role="menu" style={at} onMouseDown={(e) => e.stopPropagation()}>
          {jobs.map((j) => {
            const has = j.remnants.includes(r.name);
            return (
              <li key={j.id}>
                <button type="button" role="menuitem" disabled={has} title={has ? `${r.name} is in this job's stock already` : `Add ${r.name} to this job's stock`}
                  onClick={() => { setAt(null); onAdd(j.id); }}>{j.title}{has && <span className="rb-add-has">in stock</span>}</button>
              </li>
            );
          })}
        </ul>,
        document.body,
      )}
    </>
  );
}

export function RemnantsPage({ filter, run, onShowFilters, selected, onSelect, onFresh }: {
  filter: RemnantFilter | null; run: number; onShowFilters: () => void;
  /** the remnant picked (its details show in the Remnant search panel) */
  selected: string | null; onSelect: (r: SavedRemnant | null) => void;
  /** the picked remnant as loaded again (changed, or null: gone) */
  onFresh: (r: SavedRemnant | null) => void;
}) {
  // back on this screen: the remnants read last show at once while they are read again
  const [all, setAll] = useState<SavedRemnant[] | null>(keptRemnants);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<SavedRemnant | null>(null);
  const [del, setDel] = useState<SavedRemnant | null>(null);
  const load = () => api.remnants().then((l) => { keptRemnants = l; setAll(l); setError(null); }, (e: Error) => setError(e.message));
  useEffect(() => { void load(); }, [run]);
  // the picked remnant as it is now (changed or deleted)
  useEffect(() => { if (all && selected) onFresh(all.find((r) => r.name === selected) ?? null); }, [all]);   // eslint-disable-line react-hooks/exhaustive-deps
  // a remnant used up (every piece cut) is kept for its record, not shown
  const shown = useMemo(() => (all ?? []).filter((r) => !remnantUsedUp(r) && matchRemnant(r, filter ?? {}))
    .sort((a, b) => a.material.localeCompare(b.material) || a.thicknessMm - b.thicknessMm || b.areaMm2 - a.areaMm2), [all, filter]);
  const names = useMemo(() => new Set((all ?? []).map((r) => r.name)), [all]);

  const save = async (r: SavedRemnant, old: SavedRemnant) => {
    try {
      await api.saveRemnants([r]);
      if (r.name !== old.name) await api.deleteRemnants([old.name]);
      setEdit(null);
      await load();
    } catch (e) { setError((e as Error).message); }
  };
  const remove = async (r: SavedRemnant) => {
    try { await api.deleteRemnants([r.name]); setDel(null); await load(); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="search-page rb-page">
      <header className="search-head page-strip">
        <h1>Remnants</h1>
        <span className="job-sum">{all ? `${shown.length} of ${all.length}` : error ? "" : "Loading…"}</span>
        {!filter && <button className="link" onClick={onShowFilters}>Filters</button>}
      </header>
      {error && <p className="state state-error">Could not load the remnants: {error}.</p>}
      {all && !all.length && <p className="state">No remnants saved yet. Save them in a job: Process → Remnant → SAVE.</p>}
      {all && all.length > 0 && !shown.length && <p className="state">No remnants match these filters.</p>}
      {/* tiles of one size: 4 across, two whole rows and a bit of the third in view (the grid's height) */}
      <div className="rb-wrap">
      <div className="rb-grid rb-tiles pane-scroll">
        {shown.map((r) => (
          <article key={r.name} className={`rb-card${selected === r.name ? " is-sel" : ""}`} onClick={() => onSelect(r)} title={`Saved ${day(r.savedAt)}${r.savedBy ? ` by ${r.savedBy}` : ""}${r.modifiedAt ? ` · changed ${day(r.modifiedAt)}` : ""}`}>
            <header className="rb-head">
              <b className="rb-name" title={r.name}>{r.name}</b>
              <button type="button" className="btn btn-plain rb-edit" onClick={(e) => { e.stopPropagation(); setEdit(r); }}>Edit</button>
              <button type="button" className="btn btn-plain rb-del" onClick={(e) => { e.stopPropagation(); setDel(r); }}>Delete</button>
            </header>
            <div className="rb-frame"><RemnantPicture r={r} />{(r.qty ?? 1) > 1 && <span className="rb-qty">×{r.qty}</span>}</div>
            <div className="rb-size">{r.widthMm}×{r.heightMm}</div>
            {!!r.inJobs?.length && <div className="rb-injob" title="Reserved: in the stock of these jobs, not cut yet">In {r.inJobs.map((j) => j.name).join(", ")}</div>}
            <footer className="rb-foot"><span>{r.material}</span>{r.note && <span className="rb-has-note" title={r.note}>✎</span>}<span>{r.thicknessMm} mm</span></footer>
          </article>
        ))}
      </div>
      </div>
      {edit && <RemnantDialog r={edit} names={names} onCancel={() => setEdit(null)} onSave={(r) => void save(r, edit)} />}
      {del && (
        <ConfirmDialog title="Delete remnant?" confirmLabel="Delete" onCancel={() => setDel(null)} onConfirm={() => void remove(del)}>
          {del.name} ({del.widthMm} × {del.heightMm} mm, {del.material} {del.thicknessMm} mm) goes out of the remnant store.
        </ConfirmDialog>
      )}
    </div>
  );
}
