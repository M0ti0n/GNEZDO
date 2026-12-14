import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { withMaterial, type JobPart, type PartSummary } from "../api/types";
import { PartThumb } from "../components/PartThumb";
import { Combobox } from "../components/Combobox";
import { IconClose, IconLibrary } from "../components/Icons";
import { usePickLists } from "../components/pickLists";
import { NumInput } from "../components/NumInput";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PartPropertiesDialog } from "../components/PartPropertiesDialog";
import { PartHistoryDialog } from "../components/PartHistoryDialog";
import { PARTS_MIME } from "../shell/Drawer";
import { sheetFromDxf } from "../job/dxfSheet";
import { SheetPropertiesDialog } from "../components/SheetPropertiesDialog";
import { RemnantPickDialog } from "../components/RemnantPickDialog";
import type { SavedRemnant } from "../api/api";
import { gapsFor, withGaps, type Machine, type MachineList } from "../job/machine";
import { partColor } from "../job/nest";
import { techMaterials, techThicknesses } from "../job/technology";
import type { ComboOption } from "../components/Combobox";
import { MACHINE_LIMIT, STOCK_SOURCES, fitsMachine, isFullSheet, newSheet, remnantSheet, sheetKey, slotOf, type StockSettings, type StockSheet, type StockSource } from "../job/stock";

interface Props {
  title: string;
  parts: JobPart[] | undefined;                 // undefined = loading
  /** part id -> the solutions (numbers) with it on their sheets: its material and thickness are locked */
  nestedIn?: Record<string, number[]>;
  stock: StockSheet[];
  stockSettings: StockSettings;
  onStock: (stock: StockSheet[]) => void;
  onDropParts: (parts: PartSummary[]) => void;
  onPart: (partId: string, patch: Partial<Pick<JobPart, "qty" | "qtyMax" | "part" | "dbMaterial" | "dbThicknessMm">>) => void;
  /** deleted: the part was deleted from the database (its properties): gone without asking */
  onRemove: (partId: string, deleted?: boolean) => void;
  onOpenParts: () => void;
  onNotice: (text: string) => void;
  /** The machine the job is nested for: gaps of new sheets, 0,0, cutting area. */
  machine: Machine;
  machines: MachineList;
  onMachine: (id: string) => void;
}

/** Nested count against the part's range: short of Qty req, within Qty req..Qty max, or over Qty max. */
function nestState(jp: JobPart): "short" | "ok" | "over" {
  const n = jp.nested ?? 0;
  if (!jp.qty || n < jp.qty) return "short";
  return n > (jp.qtyMax ?? jp.qty) ? "over" : "ok";
}

type Col = "no" | "project" | "name" | "material" | "thickness" | "qty" | "nested" | "qtyMax";
/**
 * A drop-down that can be typed in, changing the value only when an entry is picked or the field is
 * left (Enter too); a value onCommit refuses (false) goes back to the old one.
 */
function DraftCombo({ value, options, onCommit, ...rest }: {
  value: string; options: { value: string; label?: string }[]; onCommit: (v: string) => boolean;
  ariaLabel: string; numeric?: boolean; suffix?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (v: string) => { onCommit(v); setDraft(null); };   // refused: back to the old value
  return (
    <span className="combo-wrap" onBlur={() => draft !== null && commit(draft)}
      onKeyDown={(e) => { if (e.key === "Enter" && draft !== null) { e.preventDefault(); commit(draft); } if (e.key === "Escape") setDraft(null); }}>
      <Combobox {...rest} value={draft ?? value} options={options} newHint="in this job"
        onChange={(v) => (options.some((o) => o.value === v) ? commit(v) : setDraft(v))} />
    </span>
  );
}

/** A part saved in the database again: its new values, but the job's own material / thickness stay. */
function keepJobMaterial(parts: JobPart[] | undefined, now: PartSummary, locked = false) {
  const jp = parts?.find((x) => x.part.id === now.id);
  if (!jp) return { part: now };
  // nested: the job keeps what is on the sheets; the database's new values show as "in the database"
  if (locked) return { part: { ...now, material: jp.part.material, thicknessMm: jp.part.thicknessMm }, dbMaterial: now.material, dbThicknessMm: now.thicknessMm };
  if (jp.dbMaterial === undefined && jp.dbThicknessMm === undefined) return { part: now };
  const ownM = jp.dbMaterial !== undefined && jp.part.material !== jp.dbMaterial;
  const ownT = jp.dbThicknessMm !== undefined && jp.part.thicknessMm !== jp.dbThicknessMm;
  return {
    part: { ...now, material: ownM ? jp.part.material : now.material, thicknessMm: ownT ? jp.part.thicknessMm : now.thicknessMm },
    dbMaterial: now.material, dbThicknessMm: now.thicknessMm,
  };
}

const COLS: { id: Col; label: string; num?: boolean; title?: string }[] = [
  { id: "no", label: "ID", num: true },
  { id: "project", label: "Project" },
  { id: "name", label: "Part name" },
  { id: "material", label: "Material" },
  { id: "thickness", label: "Thickness" },
  { id: "qty", label: "Qty req", num: true, title: "Requested: setting it also sets Qty max" },
  { id: "nested", label: "Qty nested", num: true, title: "On the nest now: green from Qty req up to Qty max, red below or above" },
  { id: "qtyMax", label: "Qty max", num: true, title: "Nesting may add copies up to this into space that would be scrap" },
];

const value = (jp: JobPart, c: Col): string | number => {
  switch (c) {
    case "no": return jp.no ?? 0;
    case "project": return jp.part.project;
    case "name": return jp.part.name;
    case "material": return jp.part.material;
    case "thickness": return jp.part.thicknessMm;
    case "qty": return jp.qty;
    case "nested": return jp.nested ?? 0;
    case "qtyMax": return jp.qtyMax ?? jp.qty;
  }
};

/** The materials and thicknesses to pick from in a job: the job machine's Technology table (its
 *  material tags, and the thicknesses it has for a material), with the database's added; a table
 *  that names no materials gives the database's only. */
function useMachineLists(machine: Machine, picks: { materials: ComboOption[]; thicknesses: ComboOption[] }) {
  return useMemo(() => {
    const sets = [machine.technologies];
    const tagged = techMaterials(sets);
    const mm = (t: number): ComboOption => ({ value: String(t), label: `${t} mm` });
    const byKey = new Map<string, string>();
    for (const m of [...tagged, ...picks.materials.map((o) => o.value)]) { const k = m.trim().toLowerCase(); if (k && !byKey.has(k)) byKey.set(k, m.trim()); }
    const materials = [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const dbThick = picks.thicknesses.map((o) => Number(o.value)).filter((t) => t > 0);
    /** the thicknesses for a material: the table's for it (all the table's when it has none for it), and the database's */
    const thicknesses = (material: string): ComboOption[] => {
      let t = tagged.length ? techThicknesses(sets, material) : [];
      if (!t.length) t = techThicknesses(sets, "");
      return [...new Set([...t, ...dbThick])].sort((a, b) => a - b).map(mm);
    };
    return { materials, materialOptions: materials.map((v): ComboOption => ({ value: v })), thicknesses };
  }, [machine, picks.materials, picks.thicknesses]);
}

// Work parts screen of a job: the job part list (left) and the stock sheets (right).
export function JobPage({ title, parts, nestedIn, stock, stockSettings, onStock, onDropParts, onPart, onRemove, onOpenParts, onNotice, machine, machines, onMachine }: Props) {
  const [over, setOver] = useState(false);

  // the part's pop-up (double-click its name), and its versions
  const [editing, setEditing] = useState<PartSummary | null>(null);
  // the part preview under the stock: the row under the mouse, else the row being edited, else the last one
  const [peek, setPeek] = useState<{ hover: string | null; focus: string | null; last: string | null }>({ hover: null, focus: null, last: null });
  const picks = usePickLists("");   // materials and thicknesses for the part list
  const choose = useMachineLists(machine, picks);   // … with the job machine's Technology table
  const [history, setHistory] = useState<PartSummary | null>(null);
  const [sort, setSort] = useState<{ col: Col; dir: 1 | -1 }>({ col: "no", dir: 1 });

  const rows = useMemo(() => {
    const list = [...(parts ?? [])];
    list.sort((a, b) => {
      const x = value(a, sort.col), y = value(b, sort.col);
      const r = typeof x === "number" && typeof y === "number" ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
      return (r || (a.no ?? 0) - (b.no ?? 0)) * sort.dir;
    });
    return list;
  }, [parts, sort]);

  const total = (parts ?? []).reduce((s, jp) => s + jp.qty, 0);
  const nestedTotal = (parts ?? []).reduce((s, jp) => s + (jp.nested ?? 0), 0);
  // the job is done when every part is nested at least Qty req and at most Qty max times
  const allNested = (parts ?? []).length > 0 && (parts ?? []).every((jp) => nestState(jp) === "ok");

  // Moving around the list as in a spreadsheet: arrows move from cell to cell (in a number field
  // left / right move once the caret is at its edge or all of it is selected), Enter moves down
  // (Shift+Enter up), Home / End to the row's first / last cell, Ctrl+Home / Ctrl+End to the corners.
  const onGridKey = (e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    const target = e.target as HTMLElement;
    const td = target.closest<HTMLTableCellElement>("td[data-c]");
    if (!td || e.altKey || e.metaKey) return;
    const tr = td.parentElement as HTMLTableRowElement;
    const body = e.currentTarget;
    const nR = body.rows.length, nC = tr.cells.length;
    let r = tr.sectionRowIndex, c = td.cellIndex;
    const input = target instanceof HTMLInputElement ? target : null;
    const all = !!input && input.selectionStart === 0 && input.selectionEnd === input.value.length;
    const atStart = !input || all || (input.selectionStart === 0 && input.selectionEnd === 0);
    const atEnd = !input || all || input.selectionStart === input.value.length;
    switch (e.key) {
      case "ArrowUp": r--; break;
      case "ArrowDown": r++; break;
      case "ArrowLeft": if (!atStart) return; c--; break;
      case "ArrowRight": if (!atEnd) return; c++; break;
      case "Enter": r += e.shiftKey ? -1 : 1; break;
      case "Home": if (input && !all && !e.ctrlKey) return; c = 0; if (e.ctrlKey) r = 0; break;
      case "End": if (input && !all && !e.ctrlKey) return; c = nC - 1; if (e.ctrlKey) r = nR - 1; break;
      case "Escape": if (input) setTimeout(() => input.focus(), 0); return;
      default: return;
    }
    r = Math.max(0, Math.min(nR - 1, r));
    c = Math.max(0, Math.min(nC - 1, c));
    e.preventDefault();
    const cell = body.rows[r].cells[c];
    const el = cell.querySelector<HTMLElement>("input, button") ?? cell;
    el.focus({ preventScroll: true });
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const accepts = (e: React.DragEvent) => e.dataTransfer.types.includes(PARTS_MIME);


  // The stock shows whole sheets only: as many as fit above the part preview (at least 220 px high), which takes
  // what is left over, so no empty strip stays under the last sheet that fits.
  const sideRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const side = sideRef.current;
    if (!side || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const st = side.querySelector<HTMLElement>(".stock"), list = st?.querySelector<HTMLElement>(".stock-list");
      const card = list?.querySelector<HTMLElement>(".sheet-card");
      if (!st) return;
      // no sheets yet: the stock all the room but the preview's 220 px (not half of it each)
      if (!list || !card) { st.style.flex = `0 0 ${Math.max(0, Math.round(side.clientHeight - (parseFloat(getComputedStyle(side).rowGap) || 0) - 220))}px`; return; }
      const ls = getComputedStyle(list), gap = parseFloat(ls.rowGap) || 0;
      const pad = (parseFloat(ls.paddingTop) || 0) + (parseFloat(ls.paddingBottom) || 0);
      const head = st.getBoundingClientRect().height - list.getBoundingClientRect().height;
      const room = side.clientHeight - (parseFloat(getComputedStyle(side).rowGap) || 0) - 220 - head - pad;
      const each = card.getBoundingClientRect().height + gap;
      const n = Math.max(1, Math.floor((room + gap) / each));
      st.style.flex = `0 0 ${Math.round(head + pad + n * each - gap)}px`;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(side);
    fit();
    return () => ro.disconnect();
  }, [stock.length]);

  return (
    <div className="work">
      <section
        className={`work-list${over ? " is-drop-target" : ""}`}
        aria-label="Job part list"
        onDragEnter={(e) => { if (accepts(e)) { e.preventDefault(); setOver(true); } }}
        onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
        onDrop={(e) => {
          setOver(false);
          const raw = e.dataTransfer.getData(PARTS_MIME);
          if (!raw) return;
          e.preventDefault();
          onDropParts(JSON.parse(raw) as PartSummary[]);
        }}
      >
        <header className="work-head">
          <h2>Job part list</h2>
          <span className="work-sum">{title}{parts && parts.length > 0 && ` · ${parts.length} ${parts.length === 1 ? "part" : "parts"}`}</span>
          <label className="work-machine" title="The machine this job is nested for">
            <span>Machine</span>
            <select className="field" value={machine.id} onChange={(e) => onMachine(e.target.value)} aria-label="Machine">
              {machines.list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          {parts && parts.length > 0 && (
            <span className={`work-pcs ${allNested ? "is-done" : "is-short"}`}
              title="Pieces nested / pieces required (green when every part is between its Qty req and Qty max)">{nestedTotal} / {total} PCS</span>
          )}
        </header>

        {parts === undefined && <p className="state">Loading parts…</p>}
        {parts && parts.length === 0 && (
          <div className="drop-empty">
            <IconLibrary size={40} />
            <p><b>Drag parts here</b> from Imported parts on the left.</p>
            <button className="btn btn-primary" onClick={onOpenParts}>Show imported parts</button>
          </div>
        )}
        {parts && parts.length > 0 && (
          <div className="work-scroll">
            <table className="grid work-grid">
              <colgroup>
                {/* material and thickness narrow and side by side; the room goes to project and part name */}
                <col style={{ width: 68 }} /><col style={{ width: "16%" }} /><col />
                <col style={{ width: 172 }} /><col style={{ width: 136 }} />
                <col style={{ width: 84 }} /><col style={{ width: 92 }} /><col style={{ width: 84 }} /><col style={{ width: 42 }} />
              </colgroup>
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.id} className={c.num ? "num" : undefined} title={c.title}
                      aria-sort={sort.col === c.id ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                      <button type="button" className={`th-sort${sort.col === c.id ? " is-on" : ""}`}
                        onClick={() => setSort((s) => ({ col: c.id, dir: s.col === c.id ? (-s.dir as 1 | -1) : 1 }))}>
                        {c.label}{sort.col === c.id && <span aria-hidden="true">{sort.dir === 1 ? " ▲" : " ▼"}</span>}
                      </button>
                    </th>
                  ))}
                  <th aria-label="Remove" />
                </tr>
              </thead>
              <tbody onKeyDown={onGridKey}>
                {rows.map((jp) => {
                  const nested = jp.nested ?? 0;
                  const max = jp.qtyMax ?? jp.qty;
                  return (
                    <tr key={jp.part.id} onMouseEnter={() => setPeek((p) => ({ ...p, hover: jp.part.id, last: jp.part.id }))}
                      onMouseLeave={() => setPeek((p) => ({ ...p, hover: null }))}
                      onFocus={() => setPeek((p) => ({ ...p, focus: jp.part.id, last: jp.part.id }))}
                      onBlur={() => setPeek((p) => ({ ...p, focus: null }))}>
                      <td data-c={0} tabIndex={-1} className="num cell-no" title="ID; the colour shows this part on the nested sheets">
                        <span className="part-swatch" style={{ background: partColor(jp.no).fill, borderColor: partColor(jp.no).stroke }} />{jp.no}</td>
                      <td data-c={1} tabIndex={-1}>{jp.part.project}</td>
                      <td data-c={2} tabIndex={-1} className="cell-name" title={`${jp.part.name}: double-click for its properties`}
                        onDoubleClick={() => setEditing(jp.part)}>{jp.part.name}</td>
                      {(() => {
                        // material / thickness in this job only: the part in the database keeps its own
                        const ownM = jp.dbMaterial !== undefined && jp.part.material !== jp.dbMaterial;
                        const ownT = jp.dbThicknessMm !== undefined && jp.part.thicknessMm !== jp.dbThicknessMm;
                        const set = (patch: { material?: string; thicknessMm?: number }) => {
                          const now = withMaterial(jp, patch);
                          onPart(jp.part.id, { part: now.part, dbMaterial: now.dbMaterial, dbThicknessMm: now.dbThicknessMm });
                        };
                        // on the sheets of a solution: changing it would leave those sheets wrong
                        const sols = nestedIn?.[jp.part.id] ?? [];
                        if (sols.length) {
                          const why = `Nested in solution ${sols.map((n) => `#${n}`).join(", ")}: to change the material or thickness, `
                            + `take ${jp.part.name} off those sheets or remove ${sols.length === 1 ? "that solution" : "those solutions"} first.`;
                          return (<>
                            <td data-c={3} tabIndex={-1} className={`cell-mat is-locked${ownM ? " is-job-only" : ""}`} title={why}>
                              <span className="cell-mat-row"><LockMark />{jp.part.material}</span></td>
                            <td data-c={4} tabIndex={-1} className={`cell-mat is-locked${ownT ? " is-job-only" : ""}`} title={why}>
                              <span className="cell-mat-row"><LockMark />{mmText(jp.part.thicknessMm)}</span></td>
                          </>);
                        }
                        return (<>
                          <td data-c={3} className={`cell-mat${ownM ? " is-job-only" : ""}`}
                            title={ownM ? `In this job only. In the database: ${jp.dbMaterial}` : "Material in this job (the part in the database is not changed)"}>
                            <span className="cell-mat-row">
                              <DraftCombo value={jp.part.material} options={choose.materialOptions} ariaLabel={`Material of ${jp.part.name} in this job`}
                                onCommit={(v) => { const m = v.trim(); if (!m) return false; if (m !== jp.part.material) set({ material: m }); return true; }} />
                              {ownM && <button type="button" className="cell-reset" title={`Back to the database's: ${jp.dbMaterial}`}
                                aria-label={`Material of ${jp.part.name} back to ${jp.dbMaterial}`} onClick={() => set({ material: jp.dbMaterial })}>↺</button>}
                            </span>
                          </td>
                          <td data-c={4} className={`cell-mat${ownT ? " is-job-only" : ""}`}
                            title={ownT ? `In this job only. In the database: ${jp.dbThicknessMm} mm` : "Thickness in this job (the part in the database is not changed)"}>
                            <span className="cell-mat-row">
                              <DraftCombo value={String(jp.part.thicknessMm)} options={choose.thicknesses(jp.part.material)} numeric suffix="mm"
                                ariaLabel={`Thickness of ${jp.part.name} in this job`}
                                onCommit={(v) => { const t = Number(v.replace(",", ".").replace(/[^\d.]/g, "")); if (!(t > 0 && t <= 1000)) return false; if (t !== jp.part.thicknessMm) set({ thicknessMm: t }); return true; }} />
                              {ownT && <button type="button" className="cell-reset" title={`Back to the database's: ${jp.dbThicknessMm} mm`}
                                aria-label={`Thickness of ${jp.part.name} back to ${jp.dbThicknessMm} mm`} onClick={() => set({ thicknessMm: jp.dbThicknessMm })}>↺</button>}
                            </span>
                          </td>
                        </>);
                      })()}
                      <td data-c={5} className="num">
                        <NumInput className={`field qty${jp.qty ? "" : " is-required"}`} int min={0} value={jp.qty} placeholder="set"
                          title={jp.qty ? undefined : "Set the number of pieces needed"} aria-label={`Requested quantity of ${jp.part.name}`}
                          onCommit={(q) => onPart(jp.part.id, { qty: q, qtyMax: q })} />
                      </td>
                      <td data-c={6} tabIndex={-1} className={`num cell-nested ${nestState(jp) === "ok" ? "is-done" : "is-short"}`}
                        title={!jp.qty ? "Qty req is not set"
                          : nested < jp.qty ? `${jp.qty - nested} more to nest`
                          : nested > max ? `${nested - max} more than Qty max`
                          : "Between Qty req and Qty max"}>{nested}</td>
                      <td data-c={7} className="num">
                        <NumInput className="field qty" int min={jp.qty} value={max} aria-label={`Maximum quantity of ${jp.part.name}`}
                          title="At least the requested number" onCommit={(m) => onPart(jp.part.id, { qtyMax: m })} />
                      </td>
                      <td data-c={8}>
                        <button className="icon-btn" onClick={() => onRemove(jp.part.id)} aria-label={`Remove ${jp.part.name}`} title="Remove from job">
                          <IconClose size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {over && <div className="drop-veil" aria-hidden="true"><span>Drop to add to {title}</span></div>}
      </section>

      {editing && (
        <PartPropertiesDialog part={editing} onClose={() => setEditing(null)}
          onSaved={(now) => onPart(now.id, keepJobMaterial(parts, now, (nestedIn?.[now.id]?.length ?? 0) > 0))}
          onDeleted={(id) => onRemove(id, true)}
          onVersions={(p) => { setEditing(null); setHistory(p); }} />
      )}
      {history && (
        <PartHistoryDialog part={history} onClose={() => setHistory(null)}
          onRestored={(now) => { onPart(now.id, keepJobMaterial(parts, now)); setHistory(now); }} />
      )}

      <div className="work-side" ref={sideRef}>
        <StockPanel job={title} parts={parts ?? []} stock={stock} settings={stockSettings} onStock={onStock} onNotice={onNotice} machine={machine} />
        {/* the part of the row the mouse is over, or whose values are being edited (else the last one shown) */}
        <aside className="part-peek" aria-label="Part preview">
          {(() => {
            // the first of them still in the list (a row removed under the mouse gets no mouse-leave)
            const jp = [peek.hover, peek.focus, peek.last].map((id) => id && (parts ?? []).find((x) => x.part.id === id)).find(Boolean) || undefined;
            return jp ? <>
              <PartThumb part={jp.part} size={200} marks margin={0.02} />
              <span className="part-peek-size">{Math.round(jp.part.w * 10) / 10} × {Math.round(jp.part.h * 10) / 10} mm</span>
            </> : null;
          })()}
        </aside>
      </div>
    </div>
  );
}

const optionLabel = (id: StockSource, label: string, st: StockSettings) => {
  if (id === "parts") return `${label} (${st.globalLengthMm} × ${st.globalWidthMm})`;
  const sl = slotOf(st, id);
  if (!sl) return label;
  return `${label}: ${[sl.material.trim(), `${sl.lengthMm} × ${sl.widthMm}`].filter(Boolean).join(" ")}`;
};

function StockPanel({ parts, stock, settings, onStock, onNotice, machine, job }: {
  /** the job's name: remnants reserved by it count as its own */
  job?: string;
  parts: JobPart[]; stock: StockSheet[]; settings: StockSettings; onStock: (s: StockSheet[]) => void; onNotice: (t: string) => void; machine: Machine;
}) {
  // a new sheet starts with the job's machine's gaps for its material and thickness (Technology row)
  const gaps = (p: { material: string; thicknessMm: number }) => ({ ...gapsFor(machine, p.material, p.thicknessMm), ...p });
  const [props, setProps] = useState<number | null>(null);   // sheet shown in Sheet properties
  const [from, setFrom] = useState<StockSource>("parts");
  // the size each choice adds, and whether the job's machine can cut it (as it lies): too big, grayed out
  const sizeOf = (id: StockSource): [number, number] | null => {
    if (id === "parts") return [settings.globalLengthMm, settings.globalWidthMm];
    const sl = slotOf(settings, id);
    return sl ? [sl.lengthMm, sl.widthMm] : null;
  };
  const tooBigFor = (id: StockSource) => { const z = sizeOf(id); return !!z && (z[0] > machine.cutLengthMm || z[1] > machine.cutWidthMm); };
  const file = useRef<HTMLInputElement>(null);
  const [tooBig, setTooBig] = useState<{ file: string; l: number; w: number } | null>(null);
  const lists = usePickLists("");
  const choose = useMachineLists(machine, lists);
  const materials = useMemo(() => [...new Set([...parts.map((p) => p.part.material), ...choose.materials])]
    .filter(Boolean).sort((a, b) => a.localeCompare(b)), [parts, choose.materials]);

  // material / thickness pairs of the part list, and the first one with no sheet yet
  const jobPairs = useMemo(() => {
    const m = new Map<string, { material: string; thicknessMm: number }>();
    for (const jp of parts) m.set(sheetKey(jp.part.material, jp.part.thicknessMm), { material: jp.part.material, thicknessMm: jp.part.thicknessMm });
    return [...m.values()];
  }, [parts]);
  // a remnant or a DXF shape does not count: the job part list still adds a whole sheet next to it
  const covered = new Set(stock.filter(isFullSheet).map((s) => sheetKey(s.material, s.thicknessMm)));
  const [picking, setPicking] = useState(false);   // Add from Remnant: the remnant store to pick from
  const fits = (l: number, w: number) => l <= machine.cutLengthMm && w <= machine.cutWidthMm;
  const remnantFits = (r: SavedRemnant) => !remnantSheet(r, { material: r.material, thicknessMm: r.thicknessMm }, fits).tooBig;
  const addRemnants = (rs: SavedRemnant[]) => {
    setPicking(false);
    const made = rs.map((r) => remnantSheet(r, gaps({ material: r.material, thicknessMm: r.thicknessMm }), fits));
    const turned = rs.filter((_, i) => made[i].turned).map((r) => r.name);
    if (turned.length) onNotice(`${turned.join(", ")}: turned 90° to fit ${machine.name} (${machine.cutLengthMm} × ${machine.cutWidthMm} mm)`);
    onStock([...stock, ...made.map((m) => m.sheet)]);
  };
  const nextPair = () => jobPairs.find((p) => !covered.has(sheetKey(p.material, p.thicknessMm))) ?? jobPairs[0] ?? { material: "", thicknessMm: 0 };

  const add = () => {
    if (tooBigFor(from)) { onNotice(`${sizeOf(from)!.join(" × ")} mm is bigger than ${machine.name} can cut (${machine.cutLengthMm} × ${machine.cutWidthMm} mm): change it in Settings → Stock, or pick another`); return; }
    if (from === "parts") {
      const missing = jobPairs.filter((p) => !covered.has(sheetKey(p.material, p.thicknessMm)));
      if (!jobPairs.length) { onNotice("The job part list is empty: add parts first"); return; }
      if (!missing.length) { onNotice("Every material and thickness of the part list has a sheet already"); return; }
      // one sheet per material and thickness of the list, at the global sheet size (Settings -> Stock)
      const l = settings.globalLengthMm, w = settings.globalWidthMm;
      onStock([...stock, ...missing.map((p) => newSheet({ ...gaps(p), source: "parts", lengthMm: l, widthMm: w, qty: 1, unlimited: true }))]);
      return;
    }
    if (from === "dxf") { file.current?.click(); return; }
    if (from === "remnant") { setPicking(true); return; }
    // a default slot: its size and material; the thickness from the part list (first one of that
    // material with no sheet yet), or empty to fill in
    const slot = slotOf(settings, from);
    if (!slot) return;
    let pair = nextPair();
    if (slot.material.trim()) {
      const same = jobPairs.filter((p) => p.material.trim().toLowerCase() === slot.material.trim().toLowerCase());
      const t = (same.find((p) => !covered.has(sheetKey(p.material, p.thicknessMm))) ?? same[0])?.thicknessMm ?? 0;
      pair = { material: slot.material.trim(), thicknessMm: t };
    }
    onStock([...stock, newSheet({ ...gaps(pair), source: from, lengthMm: slot.lengthMm, widthMm: slot.widthMm, qty: 1, unlimited: true })]);
  };

  const fromDxf = async (f: File) => {
    const r = await sheetFromDxf(f, newSheet({ ...gaps(nextPair()), source: "dxf", lengthMm: 0, widthMm: 0, qty: 1, unlimited: false }));
    if (!r.ok) { if (r.tooBig) setTooBig({ file: f.name, ...r.tooBig }); else onNotice(r.message); return; }
    if (r.turned) onNotice(`${f.name}: turned 90° to fit the machine (${MACHINE_LIMIT.join(" × ")} mm)`);
    onStock([...stock, r.sheet]);
  };

  // another material / thickness: the gaps follow its Technology row (unless changed by hand)
  const set = (id: string, patch: Partial<StockSheet>) => onStock(stock.map((s) => (s.id === id ? { ...s, ...withGaps(machine, s, patch) } : s)));


  return (
    <aside className="stock" aria-label="Stock">
      <h2>Stock</h2>
      <div className="stock-add">
        <select className="field" value={from} aria-label="Add from" title="Add from"
          onChange={(e) => setFrom(e.target.value as StockSource)}>
          {STOCK_SOURCES.map((s) => (
            <option key={s.id} value={s.id} disabled={tooBigFor(s.id)}
              title={tooBigFor(s.id) ? `Bigger than ${machine.name} can cut (${machine.cutLengthMm} × ${machine.cutWidthMm} mm)` : undefined}>
              {optionLabel(s.id, s.label, settings)}{tooBigFor(s.id) ? " — too big for the machine" : ""}
            </option>
          ))}
        </select>
        <button type="button" className="btn stock-add-btn" onClick={add}>Add</button>
        <input ref={file} type="file" accept=".dxf,.dwg,.svg" hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void fromDxf(f); }} />
      </div>

      {stock.length === 0 && <p className="stock-empty">No sheets yet. <b>Job part list</b> adds a sheet for every material and thickness of the parts.</p>}

      <div className="stock-list">
        {stock.map((s, i) => (
          <div key={s.id} className="sheet-card">
            <div className="sheet-row">
              <span className="sheet-name" onDoubleClick={() => setProps(i)} title={s.fileName ? `From ${s.fileName}.dxf` : s.source === "remnant" ? `Remnant${s.remnant ? ` ${s.remnant}` : ""}` : undefined}>
                Sheet {i + 1}
                <button type="button" className="sheet-info" onClick={() => setProps(i)} aria-label={`Properties of sheet ${i + 1}`} title="Sheet properties">i</button>
              </span>
              <select className="field sheet-mat" value={s.material} aria-label={`Material of sheet ${i + 1}`}
                onChange={(e) => set(s.id, { material: e.target.value })}>
                {!materials.includes(s.material) && <option value={s.material}>{s.material || "–"}</option>}
                {materials.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <button type="button" className="sheet-del" onClick={() => onStock(stock.filter((x) => x.id !== s.id))}
                aria-label={`Remove sheet ${i + 1}`} title="Remove sheet"><IconClose size={15} /></button>
            </div>
            <div className={`sheet-row sheet-dims${s.lengthMm && s.widthMm && !fitsMachine(s.lengthMm, s.widthMm) ? " is-too-big" : ""}`}
              title={s.lengthMm && s.widthMm && !fitsMachine(s.lengthMm, s.widthMm) ? `Bigger than the machine can cut (${MACHINE_LIMIT.join(" × ")} mm)`
                : s.outline ? "Shaped sheet from a DXF: its size follows the shape (Sheet properties turns it)" : undefined}>
              <NumInput className="field sheet-t" value={s.thicknessMm} placeholder="t" aria-label={`Thickness of sheet ${i + 1} (mm)`}
                title="Thickness [mm]" onCommit={(n) => set(s.id, { thicknessMm: n })} />
              <span className="sheet-x">×</span>
              <NumInput value={s.lengthMm} placeholder="length" aria-label={`Length of sheet ${i + 1} (mm)`} disabled={!!s.outline}
                title="Length [mm]" onCommit={(n) => set(s.id, { lengthMm: n })} />
              <span className="sheet-x">×</span>
              <NumInput value={s.widthMm} placeholder="width" aria-label={`Width of sheet ${i + 1} (mm)`} disabled={!!s.outline}
                title="Width [mm]" onCommit={(n) => set(s.id, { widthMm: n })} />
            </div>
            <div className="sheet-row sheet-qty">
              <label>Qty:
                <NumInput int min={1} value={s.qty} disabled={s.unlimited} aria-label={`Quantity of sheet ${i + 1}`}
                  onCommit={(n) => set(s.id, { qty: n })} />
              </label>
              <label className="chk sheet-unl">
                <input type="checkbox" checked={s.unlimited} onChange={(e) => set(s.id, { unlimited: e.target.checked })} />
                Unlimited
              </label>
              <label className="sheet-prio" title="Automatic nest: which sheets of this material and thickness to use up first: 1 first, then 2 …; empty: after those">Priority:
                <input key={`${s.id}:${s.priority ?? ""}`} className="field" inputMode="numeric" defaultValue={s.priority ?? ""} aria-label={`Priority of sheet ${i + 1}`}
                  onBlur={(e) => { const n = parseInt(e.target.value, 10); const p = n >= 1 ? Math.min(99, n) : undefined; if (p !== s.priority) set(s.id, { priority: p }); else e.target.value = String(s.priority ?? ""); }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
              </label>
            </div>
            <label className="sheet-row sheet-note">Note:
              <input key={`${s.id}:note:${s.note ?? ""}`} className="field" defaultValue={s.note ?? ""} maxLength={300} aria-label={`Note to the operator for sheet ${i + 1}`}
                title="A note to the operator about this sheet (on the nest report)"
                onBlur={(e) => { const t = e.target.value.trim(); if (t !== (s.note ?? "")) set(s.id, { note: t || undefined }); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            </label>
          </div>
        ))}
      </div>
      {tooBig && (
        <ConfirmDialog title="Sheet too big for the machine" confirmLabel="OK" notice
          onConfirm={() => setTooBig(null)} onCancel={() => setTooBig(null)}>
          The sheet in <b>{tooBig.file}</b> is {tooBig.l} × {tooBig.w} mm. The machine cuts sheets up to{" "}
          {MACHINE_LIMIT.join(" × ")} mm, so it was not added.
        </ConfirmDialog>
      )}
      {props !== null && stock[props] && (
        <SheetPropertiesDialog sheet={stock[props]} index={props} machine={machine}
          onSave={(now) => onStock(stock.map((x) => (x.id === now.id ? now : x)))} onClose={() => setProps(null)} />
      )}
      {picking && (
        <RemnantPickDialog pairs={jobPairs} taken={new Set(stock.flatMap((x) => (x.remnant ? [x.remnant] : [])))} job={job} fits={remnantFits}
          onPick={addRemnants} onClose={() => setPicking(false)} />
      )}
    </aside>
  );
}

const mmText = (t: number) => `${t} mm`;

/** Material / thickness locked: the part is on nested sheets. */
function LockMark() {
  return (
    <svg className="cell-lock" viewBox="0 0 12 14" width="10" height="12" aria-hidden="true">
      <path d="M3 6V4.2a3 3 0 0 1 6 0V6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="1" y="6" width="10" height="7.5" rx="1.5" fill="currentColor" />
    </svg>
  );
}

