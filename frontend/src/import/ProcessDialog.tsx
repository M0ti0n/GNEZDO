import { useEffect, useMemo, useRef, useState } from "react";
import { IconClose } from "../components/Icons";
import { api } from "../api/api";
import { Combobox, type ComboOption } from "../components/Combobox";
import { usePickLists } from "../components/pickLists";
import { checkGeometry, isNoCommon, pathOf, roleOf, type Drawing } from "./geometry";
import { ROTATIONS, type Rotation } from "./rules";
import { FILLER_TIP } from "./filler";
import { COMMON_CUT_TIP } from "./commonCut";
import { IMPORT_TOOLS } from "./ImportTools";
import { loopPoints } from "./toPart";
import { SurfaceBadges } from "../components/SurfaceIcons";
import { loadDefaultProject } from "../job/defaultProject";

/** What the dialog saves. */
export interface ProcessValues {
  name: string;
  project: string;
  description: string;
  material: string;
  thicknessMm: string;
  rotations: Rotation[];
  mirror: boolean;
  filler: boolean;
  commonCut: boolean;
}

interface Props {
  drawing: Drawing;
  initial: ProcessValues;
  /** Mirror is not allowed for this part (it has tracing and the rule says so). */
  mirrorBlocked: boolean;
  /** the part's surface (a flat pattern from 3D): grain direction, foil / finish on the top side */
  surface?: { grain?: "x" | "y"; foil?: boolean };
  onCancel: () => void;
  onSave: (v: ProcessValues, replace: boolean) => Promise<void>;
}

type Exists = { state: "checking" } | { state: "new" } | { state: "exists"; modifiedAt: string } | { state: "unknown" };

// Pop-up of the Process tool: the part as it will be saved, its name, project,
// description, material and nesting rules. The frame is green for a new part and
// red when a part with the same project and name is already in the database.
export function ProcessDialog({ drawing, initial, mirrorBlocked, surface, onCancel, onSave }: Props) {
  const [v, setV] = useState<ProcessValues>({ ...initial });
  const [editing, setEditing] = useState({ name: false, project: false, description: false });
  const [exists, setExists] = useState<Exists>({ state: "checking" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<ProcessValues>) => setV((x) => ({ ...x, ...patch }));

  const lists = usePickLists(v.material);
  const defaultProject = loadDefaultProject();

  // Is this part (project + name) already in the database? Checked again as they are edited.
  useEffect(() => {
    if (!v.name.trim()) { setExists({ state: "unknown" }); return; }
    setExists({ state: "checking" });
    let alive = true;
    const t = setTimeout(() => {
      api.existingParts([{ name: v.name, project: v.project }]).then(
        (hits) => alive && setExists(hits.length ? { state: "exists", modifiedAt: hits[0].modifiedAt } : { state: "new" }),
        () => alive && setExists({ state: "unknown" }),
      );
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [v.name, v.project]);

  // Escape cancels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, saving]);

  // X × Y of the part (outside contour), whole millimeters: "899 × 785 mm"
  const size = useMemo(() => {
    const r = checkGeometry(drawing.entities);
    const b = r.contours.find((c) => c.outer)?.box ?? r.box;
    return `${Math.round(b.maxX - b.minX)} × ${Math.round(b.maxY - b.minY)} mm`;
  }, [drawing]);

  const projectMissing = lists.projectsLoaded && !lists.projectKnown(v.project);
  // a project not saved yet: its box open, with Save new project in its list (Enter saves it)
  useEffect(() => { if (projectMissing && v.project.trim()) setEditing((x) => (x.project ? x : { ...x, project: true })); }, [projectMissing, v.project]);
  const missing = [!v.name.trim() && "name", !v.material.trim() ? "material" : !lists.materialOk(v.material) && "a material of the Technology tables",
    !(Number(v.thicknessMm) > 0) ? "thickness" : !lists.thicknessOk(v.thicknessMm) && "a thickness its Technology table has",
    // every part is in a project: an empty box offers the default project (Settings -> Projects and parts)
    !v.project.trim() ? (defaultProject ? "" : "a project") : projectMissing && `project ${v.project.trim()} saved first (Save new project in its list, or Enter in the box)`].filter(Boolean);
  const noProject = !v.project.trim();
  const canSave = missing.length === 0 && !noProject && !saving && exists.state !== "checking";

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try { await onSave(v, exists.state === "exists"); }
    catch (e) { setError((e as Error).message); setSaving(false); }
  };

  return (
    <div className="dlg-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onCancel(); }}>
      <form className="dlg proc" role="dialog" aria-modal="true" aria-labelledby="proc-title"
        onSubmit={(e) => { e.preventDefault(); save(); }}>
        <header className="dlg-head">
          <span className="dlg-icon" aria-hidden="true">{IMPORT_TOOLS.find((t) => t.id === "process")?.icon}</span>
          <div className="dlg-title">
            <h2 id="proc-title">Process part</h2>
            <p>{drawing.fileName}</p>
          </div>
          <button type="button" className="icon-btn dlg-close" onClick={onCancel} disabled={saving} aria-label="Close" title="Close (Esc)"><IconClose size={16} /></button>
        </header>

        <div className="proc-body">
          <figure className={`proc-image is-${exists.state}`}>
            <div className="proc-frame"><Preview drawing={drawing} /></div>
            <div className="proc-size-row">
              <div className="proc-size" title="Width × height of the part">{size}</div>
              <SurfaceBadges grain={surface?.grain} foil={surface?.foil} />
            </div>
            <figcaption>
              <span className="proc-status">
                {exists.state === "checking" && "Checking the database…"}
                {exists.state === "new" && "New part"}
                {exists.state === "exists" && "Already in the database"}
                {exists.state === "unknown" && (v.name.trim() ? "Could not check the database" : "Enter a part name")}
              </span>
              {exists.state === "exists" && <small>Same project and name. Saving replaces the part in the database.</small>}
              {exists.state === "new" && <small>No part with this project and name yet.</small>}
            </figcaption>
          </figure>

          <div className="proc-form">
            <LockedField label="Part name" hint="From the file name, without extension" value={v.name}
              editing={editing.name} onEdit={() => setEditing((x) => ({ ...x, name: true }))}
              onChange={(name) => set({ name })} />
            <LockedField label="Project" hint="e.g. N26-0246" value={v.project} options={lists.projects}
              onCreate={async (code) => { await lists.createProject(code); set({ project: code }); }}
              editing={editing.project} onEdit={() => setEditing((x) => ({ ...x, project: true }))}
              onChange={(project) => set({ project })} />
            <LockedField label="Description" hint="Optional" value={v.description}
              editing={editing.description} onEdit={() => setEditing((x) => ({ ...x, description: true }))}
              onChange={(description) => set({ description })} />

            <div className="proc-group">
              <span className="proc-label">Material and thickness</span>
              <div className="filter-pair">
                <Combobox value={v.material}
                  // a new material empties the thickness, so both are always chosen together
                  onChange={(material) => set({ material, thicknessMm: material === v.material ? v.thicknessMm : "" })}
                  options={lists.strict ? lists.techMaterials : lists.materials} strict={lists.strict} strictNote="not in the Technology tables (Settings → Machines → Technology: material tags)"
                  placeholder="Material" ariaLabel="Material" newHint="a new material" />
                <Combobox value={v.thicknessMm} onChange={(t) => set({ thicknessMm: t.replace(",", ".").replace(/[^\d.]/g, "") })}
                  options={lists.strict ? lists.techThicknesses : lists.thicknesses} strict={lists.strict} strictNote="no Technology row for this thickness of this material (Settings → Machines → Technology)"
                  placeholder="Thickness" ariaLabel="Thickness in mm" suffix="mm" numeric newHint="a new thickness" />
              </div>
            </div>

            <div className="proc-group">
              <span className="proc-label">Nesting rules</span>
              <div className="proc-chips" role="group" aria-label="Rotations">
                {ROTATIONS.map((r) => (
                  <label key={r} className="chk chk-box">
                    <input type="checkbox" checked={v.rotations.includes(r)}
                      onChange={(e) => set({
                        rotations: e.target.checked ? ROTATIONS.filter((x) => x === r || v.rotations.includes(x)) : v.rotations.filter((x) => x !== r),
                      })} />
                    {r}°
                  </label>
                ))}
                <label className={`chk chk-box${mirrorBlocked && !v.mirror ? " is-blocked" : ""}`}
                  title={mirrorBlocked ? "Parts with tracing are not mirrored by default, so the engraving is not reversed (a Part name or TEXT alone does not count) (Settings → Rules → Import rules). Tick Mirror to let this part be mirrored all the same" : "A Part name or TEXT is engraved reading the right way round on a mirrored part; a text like \"LEFT\" then stands on the mirrored, right-hand part: untick Mirror for such parts"}>
                  <input type="checkbox" checked={v.mirror} onChange={(e) => set({ mirror: e.target.checked })} />
                  Mirror
                </label>
                <label className="chk chk-box chk-filler" title={FILLER_TIP}>
                  <input type="checkbox" checked={v.filler} onChange={(e) => set({ filler: e.target.checked })} />
                  Filler
                </label>
                <label className="chk chk-box chk-common" title={COMMON_CUT_TIP}>
                  <input type="checkbox" checked={!!v.commonCut} onChange={(e) => set({ commonCut: e.target.checked })} />
                  Common cut
                </label>
              </div>
              {mirrorBlocked && <small className="proc-note">{v.mirror ? "Mirror ticked although the part has tracing: its engraving may be reversed." : "No mirror: the part has tracing (tick Mirror to allow it)."}</small>}
            </div>
          </div>
        </div>

        {error && <p className="proc-error" role="alert">Not saved: {error}</p>}

        <footer className="dlg-foot">
          <span className="proc-missing">{missing.length > 0 ? `Enter ${missing.join(", ")} to save.`
            : noProject && defaultProject ? <>No project set: every part is saved in one. <button type="button" className="link" onClick={() => set({ project: defaultProject })}>Use the default project {defaultProject}</button></> : null}</span>
          <button type="button" className="btn btn-plain" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="submit" className={`btn ${exists.state === "exists" ? "btn-replace" : "btn-save"}`} disabled={!canSave}>
            {saving ? "Saving…" : exists.state === "exists" ? "Replace" : "Save"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function LockedField({ label, hint, value, editing, onEdit, onChange, options, onCreate }: {
  label: string; hint: string; value: string; editing: boolean; onEdit: () => void; onChange: (v: string) => void;
  /** With options the field becomes a drop-down list while editing. */
  options?: ComboOption[];
  onCreate?: (value: string) => Promise<void>;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (editing) (ref.current ?? wrap.current?.querySelector("input"))?.focus(); }, [editing]);
  return (
    <label className={`proc-group proc-locked${editing ? " is-editing" : ""}`}>
      <span className="proc-label">{label}</span>
      <span className={`proc-input-wrap${editing && options ? " has-combo" : ""}`} ref={wrap}>
        {editing && options ? (
          <Combobox value={value} onChange={onChange} options={options} placeholder={hint} ariaLabel={label} newHint={`a new ${label.toLowerCase()}`}
            onCreate={onCreate} createLabel={`Save new ${label.toLowerCase()}`} />
        ) : <input ref={ref} className="field" value={value} placeholder={hint} readOnly={!editing}
          onChange={(e) => onChange(e.target.value)} onDoubleClick={onEdit}
          title={editing ? undefined : `${hint}. Click the pencil to change.`} />}
        <button type="button" className="proc-edit" onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`} aria-pressed={editing}
          title={`Edit ${label.toLowerCase()}`}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" />
          </svg>
        </button>
      </span>
    </label>
  );
}

/** The part with its processed colors: cutting green, tracing purple, open cut dark blue. */
export function Preview({ drawing }: { drawing: Drawing }) {
  // Material is filled: closed cutting contours, even-odd so windows and holes stay open.
  const { box, fill } = useMemo(() => {
    const report = checkGeometry(drawing.entities);
    const byId = new Map(drawing.entities.map((e) => [e.id, e]));
    const fill = report.contours.filter((c) => c.closed)
      .map((c) => loopPoints(c, byId).map((p, i) => `${i ? "L" : "M"}${+p.x.toFixed(3)} ${+p.y.toFixed(3)}`).join("") + "Z")
      .join(" ");
    return { box: report.box, fill };
  }, [drawing]);
  const w = box.maxX - box.minX, h = box.maxY - box.minY, pad = Math.max(w, h) * 0.06 + 1;
  return (
    <svg className="is-processed proc-svg" viewBox={`${box.minX - pad} ${-box.maxY - pad} ${w + 2 * pad} ${h + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet" aria-label={`Part ${drawing.fileName}`}>
      <g transform="scale(1 -1)">
        {fill && <path className="proc-fill" d={fill} fillRule="evenodd" />}
        {drawing.entities.map((e) => (
          <path key={e.id} d={pathOf(e)} vectorEffect="non-scaling-stroke" className={`ent role-${roleOf(e)}${e.slow ? " is-slow" : ""}${isNoCommon(e) ? " is-nocommon" : ""}`} />
        ))}
      </g>
    </svg>
  );
}
