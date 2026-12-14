import { useEffect, useState } from "react";
import { IconClose } from "./Icons";
import { api, isNameClash, type PartDetail } from "../api/api";
import type { PartSummary } from "../api/types";
import { ROTATIONS, type Rotation } from "../import/rules";
import { FILLER_TIP } from "../import/filler";
import { COMMON_CUT_TIP } from "../import/commonCut";
import { Combobox } from "./Combobox";
import { fullDate, when } from "./format";
import { PartThumb } from "./PartThumb";
import { usePickLists } from "./pickLists";
import { editPart, exportPart } from "../import/partFile";

interface Props {
  part: PartSummary;
  onClose: () => void;
  /** After a save: the part as it is now. */
  onSaved: (p: PartSummary) => void;
  onDeleted: (id: string) => void;
  /** Opens the part's versions. */
  onVersions: (p: PartSummary) => void;
}

interface Form {
  name: string; project: string; description: string; material: string; thicknessMm: string;
  /** the project's customer chosen here (undefined: as the project has it) */
  customer?: string;
  rotations: Rotation[]; mirror: boolean; filler: boolean; commonCut: boolean;
}

// Properties of a saved part (Parts search -> click a part): change them, see versions, or delete.
// Every save keeps the version before it, so a wrong change can be undone with Restore.
export function PartPropertiesDialog({ part, onClose, onSaved, onDeleted, onVersions }: Props) {
  const [detail, setDetail] = useState<PartDetail | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** the project it moves to has a part of this name: replace it? (closing the window applies nothing) */
  const [clash, setClash] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => {
    if (!exportOpen) return;
    const close = () => setExportOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [exportOpen]);
  const lists = usePickLists(f?.material ?? "");
  const set = (patch: Partial<Form>) => setF((x) => (x ? { ...x, ...patch } : x));

  useEffect(() => {
    api.part(part.id).then((d) => {
      setDetail(d);
      setF({
        name: d.part.name, project: d.part.project, description: d.part.description, material: d.part.material,
        thicknessMm: String(d.part.thicknessMm), rotations: ROTATIONS.filter((r) => d.rotations.includes(r)), mirror: d.mirror, filler: d.filler, commonCut: !!d.commonCut,
      });
    }, (e: Error) => setError(e.message));
  }, [part.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) (confirmDelete ? setConfirmDelete(false) : onClose()); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy, confirmDelete]);

  const p = detail?.part ?? part;
  // the customer is the project's: shown as the chosen project has it, set on it when saved
  const projectCustomer = f ? lists.customerOf(f.project) : undefined;
  const customer = f?.customer ?? projectCustomer ?? "";
  const customerChanged = !!f && f.customer !== undefined && projectCustomer !== undefined && f.customer !== projectCustomer;
  const partChanged = !!(f && detail) && (
    f.name.trim() !== detail.part.name || f.project.trim() !== detail.part.project || f.description.trim() !== detail.part.description ||
    f.material.trim() !== detail.part.material || Number(f.thicknessMm) !== detail.part.thicknessMm || f.mirror !== detail.mirror || f.filler !== detail.filler || f.commonCut !== !!detail.commonCut ||
    f.rotations.join() !== ROTATIONS.filter((r) => detail.rotations.includes(r)).join());
  const changed = partChanged || customerChanged;
  const projectMissing = !!f && lists.projectsLoaded && !lists.projectKnown(f.project);
  // a material or thickness changed must be one of the Technology tables (an old one left as it is stays)
  const reMat = !!(f && detail) && (f.material.trim() !== detail.part.material || Number(f.thicknessMm) !== detail.part.thicknessMm);
  const missing = f ? [!f.name.trim() && "name", !f.material.trim() ? "material" : reMat && !lists.materialOk(f.material) && "a material of the Technology tables",
    !(Number(f.thicknessMm) > 0) ? "thickness" : reMat && !lists.thicknessOk(f.thicknessMm) && "a thickness its Technology table has",
    !f.project.trim() ? "a project (every part is in one)" : projectMissing && "a saved project"].filter(Boolean) : [];

  const save = async (replace = false) => {
    if (!f || !changed || missing.length || (busy && !replace)) return;
    setBusy(true);
    setError(null);
    setClash(null);
    try {
      if (customerChanged) await lists.setCustomer(f.project.trim(), f.customer!);
      const cust = customerChanged ? { customer: f.customer } : {};
      if (partChanged) {
        const d = await api.updatePart(part.id, {
          name: f.name, project: f.project, description: f.description, material: f.material,
          thicknessMm: Number(f.thicknessMm), rotations: f.rotations, mirror: f.mirror, filler: f.filler, commonCut: f.commonCut, replace,
        });
        onSaved({ ...d.part, ...cust });
      } else if (detail) onSaved({ ...detail.part, ...cust });
      onClose();
    } catch (e) {
      if (isNameClash(e) && !replace) setClash(`${f.name.trim()} is already in project ${f.project.trim()}.`);
      else setError((e as Error).message);
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try { await api.deletePart(part.id); onDeleted(part.id); onClose(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="dlg-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="dlg proc pp-dlg" role="dialog" aria-modal="true" aria-labelledby="pp-title"
        onSubmit={(e) => { e.preventDefault(); save(); }}>
        <header className="dlg-head">
          <span className="dlg-icon pp-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="3" width="13" height="18" rx="1.5" /><path d="M7.5 8h6M7.5 12h6M7.5 16h3.5" /><path d="m15 19 5-5-2-2-5 5v2z" />
            </svg>
          </span>
          <div className="dlg-title">
            <h2 id="pp-title">Part properties</h2>
            <p>{p.name}{p.project ? ` · ${p.project}` : ""}</p>
          </div>
          <button type="button" className="icon-btn dlg-close" onClick={onClose} disabled={busy} aria-label="Close" title="Close (Esc)"><IconClose size={16} /></button>
        </header>

        <div className="proc-body">
          <figure className="proc-image pp-image">
            <div className="pp-thumb"><PartThumb part={p} size={260} marks /></div>
            <div className="proc-size">{Math.round(p.w)} × {Math.round(p.h)} mm</div>
            <dl className="pp-facts">
              <dt>Version</dt>
              <dd>{p.revision}{p.revision > 1 && <> · <button type="button" className="link" onClick={() => onVersions(p)}>see versions</button></>}</dd>
              <dt>Saved</dt><dd title={fullDate(p.modifiedAt)}>{when(p.modifiedAt)}</dd>
              <dt>Area</dt><dd>{(p.areaMm2 / 1e6).toLocaleString("en-GB", { maximumFractionDigits: 3 })} m²</dd>
              {detail?.sourceFile && <><dt>File</dt><dd className="pp-file">{detail.sourceFile}</dd></>}
            </dl>
          </figure>

          {!f ? <p className="state">{error ?? "Loading…"}</p> : (
            <div className="proc-form">
              <label className="proc-group">
                <span className="proc-label">Part name</span>
                <input className="field" value={f.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <div className="proc-group">
                <span className="proc-label">Project</span>
                <Combobox className={projectMissing ? "is-required" : undefined} value={f.project} onChange={(project) => set({ project, customer: undefined })}
                  options={lists.projects} placeholder="e.g. N26-0246" ariaLabel="Project" newHint="a new project"
                  onCreate={async (code) => { await lists.createProject(code); set({ project: code, customer: undefined }); }} createLabel="Save new project" />
              </div>
              <div className="filter-pair imp-desc-row">
                <label className="proc-group">
                  <span className="proc-label">Description</span>
                  <input className="field" value={f.description} placeholder="Optional" onChange={(e) => set({ description: e.target.value })} />
                </label>
                <label className="proc-group">
                  <span className="proc-label">Customer</span>
                  <select className="field" value={customer} disabled={projectCustomer === undefined} aria-label="Customer"
                    title={projectCustomer === undefined ? "Choose a saved project first: the customer is the project's" : "The project's customer (every part of the project shows it)"}
                    onChange={(e) => set({ customer: e.target.value })}>
                    <option value="">None</option>
                    {(customer && !lists.customers.some((c) => c.toLowerCase() === customer.toLowerCase()) ? [customer, ...lists.customers] : lists.customers)
                      .map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              </div>
              <div className="proc-group">
                <span className="proc-label">Material and thickness</span>
                <div className="filter-pair">
                  <Combobox value={f.material}
                    // a new material empties the thickness, so both are always chosen together
                    onChange={(material) => set({ material, thicknessMm: material === f.material ? f.thicknessMm : "" })}
                    options={lists.strict ? lists.techMaterials : lists.materials} strict={lists.strict} strictNote="not in the Technology tables (Settings → Machines → Technology: material tags)"
                    placeholder="Material" ariaLabel="Material" newHint="a new material" />
                  <Combobox value={f.thicknessMm} onChange={(t) => set({ thicknessMm: t.replace(",", ".").replace(/[^\d.]/g, "") })}
                    options={lists.strict ? lists.techThicknesses : lists.thicknesses} strict={lists.strict} strictNote="no Technology row for this thickness of this material (Settings → Machines → Technology)"
                    placeholder="Thickness" ariaLabel="Thickness in mm" suffix="mm" numeric newHint="a new thickness" />
                </div>
              </div>
              <div className="proc-group">
                <span className="proc-label">Nesting rules</span>
                <div className="proc-chips" role="group" aria-label="Rotations">
                  {ROTATIONS.map((r) => (
                    <label key={r} className="chk chk-box">
                      <input type="checkbox" checked={f.rotations.includes(r)}
                        onChange={(e) => set({ rotations: e.target.checked ? ROTATIONS.filter((x) => x === r || f.rotations.includes(x)) : f.rotations.filter((x) => x !== r) })} />
                      {r}°
                    </label>
                  ))}
                  <label className="chk chk-box">
                    <input type="checkbox" checked={f.mirror} onChange={(e) => set({ mirror: e.target.checked })} />
                    Mirror
                  </label>
                  <label className="chk chk-box chk-filler" title={FILLER_TIP}>
                    <input type="checkbox" checked={f.filler} onChange={(e) => set({ filler: e.target.checked })} />
                    Filler
                  </label>
                  <label className="chk chk-box chk-common" title={COMMON_CUT_TIP}>
                    <input type="checkbox" checked={f.commonCut} onChange={(e) => set({ commonCut: e.target.checked })} />
                    Common cut
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        {error && f && <p className="proc-error" role="alert">Not saved: {error}</p>}

        <footer className="dlg-foot">
          {clash ? (
            <>
              <span className="pp-confirm">{clash} Replace it with this part? (The one there goes; jobs that use it keep it.)</span>
              <button type="button" className="btn btn-plain" onClick={() => setClash(null)} disabled={busy}>Back</button>
              <button type="button" className="btn btn-replace" onClick={() => void save(true)} disabled={busy}>{busy ? "Replacing…" : "Replace"}</button>
            </>
          ) : confirmDelete ? (
            <>
              <span className="pp-confirm">Delete <b>{p.name}</b>? It disappears from searches; jobs that use it keep it.</span>
              <button type="button" className="btn btn-plain" onClick={() => setConfirmDelete(false)} disabled={busy}>Keep</button>
              <button type="button" className="btn btn-replace" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-danger-plain" onClick={() => setConfirmDelete(true)} disabled={!detail || busy}>Delete part</button>
              <button type="button" className="btn btn-plain" disabled={busy} onClick={() => { onClose(); editPart(part); }}
                title="Open the part on the importer canvas to change it or measure it; Process saves it back">Edit</button>
              <span className="pp-export">
                <button type="button" className="btn btn-plain" disabled={busy} aria-haspopup="menu" aria-expanded={exportOpen}
                  onClick={(e) => { e.stopPropagation(); setExportOpen((o) => !o); }}>Export ▾</button>
                {exportOpen && (
                  <span className="pp-export-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => { setExportOpen(false); void exportPart(part, "dxf"); }}>DXF file</button>
                    <button type="button" role="menuitem" onClick={() => { setExportOpen(false); void exportPart(part, "svg"); }}>SVG file</button>
                  </span>
                )}
              </span>
              <span className="proc-missing">
                {missing.length ? `Enter ${missing.join(", ")} to save.` : changed ? "The version before is kept and can be restored." : ""}
              </span>
              <button type="button" className="btn btn-plain" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="submit" className="btn btn-save" disabled={!changed || missing.length > 0 || busy}>{busy ? "Saving…" : "Save"}</button>
            </>
          )}
        </footer>
      </form>
    </div>
  );
}
