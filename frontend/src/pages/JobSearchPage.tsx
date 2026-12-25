import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api, type SheetSentRow } from "../api/api";
import {
  DEFAULT_SORT, defaultDir,
  type DateFilter, type JobFilter, type JobPart, type JobStatus, type JobSummary, type PartSummary, type SortKey, type SortOrder,
} from "../api/types";
import { SortArrow, loadSort, saveSort } from "../components/SortControl";
import { SheetSvg } from "../components/NestView";
import { solutionsFromSaved, type NestedSheet } from "../job/nest";
import { remnantsCut, sheetRemnant } from "../job/remnantUse";
import type { StockSheet } from "../job/stock";
import { machineOf, type MachineList } from "../job/machine";
import { fullDate, mm, when } from "../components/format";
import { auth } from "../api/auth";
import { ConfirmDialog } from "../components/ConfirmDialog";

const STATUS: Record<JobStatus, string> = { draft: "Draft", nested: "Nested", released: "Released", cut: "Cut" };
const MODE: Record<DateFilter["mode"], string> = { upTo: "up to", on: "on", from: "from" };

const fmtDay = (ymd: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(`${ymd}T12:00:00`));

/** Short description of each active filter, shown above the results. */
function describe(f: JobFilter, machines?: MachineList): string[] {
  const out: string[] = [];
  if (f.name) out.push(`Name: ${f.name}`);
  if (f.machine) {
    const id = f.machine.split(",").find(Boolean);
    out.push(`Machine: ${machines?.list.find((m) => m.id === id)?.name ?? id}`);
  }
  if (f.material || f.thicknessMm !== undefined)
    out.push(`Material: ${[f.material, f.thicknessMm !== undefined ? mm(f.thicknessMm) : ""].filter(Boolean).join(" ")}`);
  if (f.project) out.push(`Project: ${f.project}`);
  if (f.created) out.push(`Created ${MODE[f.created.mode]} ${fmtDay(f.created.date)}`);
  if (f.modified) out.push(`Modified ${MODE[f.modified.mode]} ${fmtDay(f.modified.date)}`);
  if (f.part) out.push(`Uses part: ${f.part}`);
  return out;
}

/* ---- columns of the result list -------------------------------------------------- */

type ColId = "status" | "machine" | "material" | "thickness" | "parts" | "sheets" | "projects" | "created" | "modified" | "modifiedBy";

interface Col {
  id: ColId;
  label: string;
  sort?: SortKey;
  num?: boolean;
  cell: (j: JobSummary, machines: MachineList) => ReactNode;
}

/**
 * Several values in one cell (materials, thicknesses, projects): small bubbles in at most two rows,
 * the column kept narrow; what doesn't fit is cut off and the whole list is in the tooltip. One
 * value is a bubble too, so every row looks the same.
 */
function Multi({ items, kind }: { items: string[]; kind: "mat" | "thk" | "proj" }) {
  if (!items.length) return <>–</>;
  const all = items.join(", ");
  return (
    <span className={`bubbles bubbles-2 clip-${kind}`} title={all}>
      {items.map((v) => <span key={v} className={`bubble bubble-sm bubble-${kind}`}>{v}</span>)}
    </span>
  );
}

const COLUMNS: Col[] = [
  // order: machine, the dates, what is in it, the status last
  // a job saved without a machine uses the default one
  // a deleted machine's job: that machine's name (marked), not the default's
  { id: "machine", label: "Machine", cell: (j, m) => (j.machine && m && !m.list.some((x) => x.id === j.machine)
    ? `${m.deleted?.find((d) => d.id === j.machine)?.name ?? "a machine"} (deleted)` : machineOf(m, j.machine || undefined).name) },
  { id: "created", label: "Created", sort: "created", cell: (j) => <span title={fullDate(j.createdAt)}>{when(j.createdAt)}</span> },
  { id: "modified", label: "Modified", sort: "modified", cell: (j) => <span title={fullDate(j.modifiedAt)}>{when(j.modifiedAt)}</span> },
  { id: "modifiedBy", label: "Modified by", cell: (j) => j.modifiedBy },
  {
    id: "material", label: "Material", sort: "material",
    cell: (j) => <Multi items={j.materials} kind="mat" />,
  },
  {
    id: "thickness", label: "Thickness", sort: "thickness", num: true,
    cell: (j) => <Multi items={j.thicknesses.map((t) => mm(t))} kind="thk" />,
  },
  { id: "parts", label: "Parts", num: true, cell: (j) => j.partCount },
  { id: "sheets", label: "Sheets", num: true, cell: (j) => j.sheetCount || "–" },
  { id: "projects", label: "Projects", sort: "project", cell: (j) => <Multi items={j.projects} kind="proj" /> },
  { id: "status", label: "Status", cell: (j) => <span className={`status status-${j.status}`}>{STATUS[j.status]}</span> },
];

const DEFAULT_COLS: ColId[] = ["status", "machine", "material", "thickness", "parts", "projects", "modified"];
const COLS_KEY = "gnezdo.jobColumns";

function loadCols(): ColId[] {
  try {
    const v = JSON.parse(localStorage.getItem(COLS_KEY) ?? "null");
    if (Array.isArray(v)) return v.filter((c): c is ColId => COLUMNS.some((k) => k.id === c));
  } catch { /* no storage */ }
  return DEFAULT_COLS;
}

/* ---- page -------------------------------------------------------------------------- */

// Job search on the main screen: result list on the left, preview of the selected job
// on the right. Enter or double-click opens the job in its own tab.
/** A sheet's parts sent to a job: each part and how many pieces the sheet holds (times its cut number). */
export interface SheetParts { from: string; items: { part: PartSummary; qty: number }[] }

/** The last search's results while GNEZDO is open (the screen is left and opened again). */
let kept: { filter: JobFilter; run: number; sortKey: string; jobs: JobSummary[]; selectedId: string | null; scroll: number } | null = null;

export function JobSearchPage({ filter, run, onOpenJob, onShowFilters, openJobs = [], onSendSheet, machines, canDelete = false, openIds = [] }: {
  /** Delete job (the desktop; on the server an admin) */
  canDelete?: boolean;
  /** the saved jobs open in tabs: not deleted */
  openIds?: string[];
  /** the machines (names for the Machine column) */
  machines: MachineList;
  filter: JobFilter | null;          // null = no search yet
  run: number;                       // changes on every Search press
  onOpenJob: (job: JobSummary) => void;
  onShowFilters: () => void;
  /** jobs open in tabs: a selected sheet's parts can be sent to one of them */
  openJobs?: { id: string; title: string }[];
  onSendSheet?: (jobId: string, title: string, sheet: SheetParts) => void;
}) {
  // back on this screen: the same search shows its results, the selection and where the list was
  const same = !!kept && kept.filter === filter && kept.run === run;
  const [jobs, setJobs] = useState<JobSummary[] | null>(same ? kept!.jobs : null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(same ? kept!.selectedId : null);
  const [sort, setSort] = useState<SortOrder>(() => loadSort("jobs", DEFAULT_SORT));
  const [cols, setCols] = useState<ColId[]>(loadCols);
  const listRef = useRef<HTMLDivElement>(null);

  const sortBy = (key: SortKey) => {
    const next: SortOrder = sort.key === key ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: defaultDir(key) };
    setSort(next);
    saveSort("jobs", next);
  };
  const toggleCol = (id: ColId) => {
    const next = cols.includes(id) ? cols.filter((c) => c !== id) : COLUMNS.map((c) => c.id).filter((c) => c === id || cols.includes(c));
    setCols(next);
    try { localStorage.setItem(COLS_KEY, JSON.stringify(next)); } catch { /* no storage */ }
  };
  const shownCols = COLUMNS.filter((c) => cols.includes(c.id));

  useEffect(() => {
    if (!filter) return;
    let alive = true;
    // the same search again (back on the screen): the list stays while it is read again (statuses change)
    if (!(kept && kept.filter === filter && kept.run === run && kept.sortKey === `${sort.key}:${sort.dir}`)) setJobs(null);
    setError(null);
    api.searchJobs(filter, sort).then(
      (j) => {
        if (!alive) return;
        setJobs(j);
        // keep the selection if the job is still in the list, else select the first one
        setSelectedId((cur) => (cur && j.some((x) => x.id === cur) ? cur : j[0]?.id ?? null));
      },
      (e: Error) => alive && setError(e.message),
    );
    return () => { alive = false; };
  }, [filter, run, sort]);

  const selected = useMemo(() => jobs?.find((j) => j.id === selectedId) ?? null, [jobs, selectedId]);
  useEffect(() => {
    if (filter && jobs) kept = { filter, run, sortKey: `${sort.key}:${sort.dir}`, jobs, selectedId, scroll: kept?.filter === filter && kept.run === run ? kept.scroll : 0 };
  }, [filter, run, sort, jobs, selectedId]);
  // the list's scroll: kept when leaving, put back when coming back
  useEffect(() => {
    const el = listRef.current;
    if (el && kept && kept.filter === filter && kept.run === run && kept.scroll) el.scrollTop = kept.scroll;
    return () => { if (kept && el) kept.scroll = el.scrollTop; };
  }, [jobs !== null]);   // eslint-disable-line react-hooks/exhaustive-deps

  // keep the selected row visible when moving with the keyboard
  useEffect(() => {
    listRef.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!jobs?.length) return;
    const i = jobs.findIndex((j) => j.id === selectedId);
    if (e.key === "ArrowDown") { e.preventDefault(); setSelectedId(jobs[Math.min(jobs.length - 1, i + 1)].id); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSelectedId(jobs[Math.max(0, i - 1)].id); }
    else if (e.key === "Enter" && selected) { e.preventDefault(); onOpenJob(selected); }
  };

  if (!filter) {
    return (
      <div className="search-page job-browser-page">
        <header className="page-strip"><h1>Job search</h1></header>
        <div className="search-empty">
          <p className="state">Set filters in the Job search panel on the left and press Search.</p>
          <button className="btn btn-primary" onClick={onShowFilters}>Show job filters</button>
        </div>
      </div>
    );
  }

  const chips = describe(filter, machines);

  return (
    <div className="search-page job-browser-page">
      <header className="search-head page-strip">
        <h1>Job search</h1>
        <span className="job-sum">
          {error ? "" : jobs ? `${jobs.length} ${jobs.length === 1 ? "job" : "jobs"}` : "Searching…"}
        </span>
        <div className="chips">
          {chips.length ? chips.map((c) => <span key={c} className="chip">{c}</span>) : <span className="chip chip-all">All jobs</span>}
        </div>
      </header>

      <div className="job-browser">
        {/* ---- search list ---- */}
        <section className="pane list-pane" aria-label="Search results">
          <div className="pane-head">
            <h2>Results</h2>
            <ColumnMenu cols={cols} onToggle={toggleCol} />
          </div>
          {error && <p className="state state-error">Could not search jobs: {error}.</p>}
          {jobs && jobs.length === 0 && <p className="state">No jobs match these filters.</p>}
          {jobs && jobs.length > 0 && (
            <div className="pane-scroll" ref={listRef} tabIndex={0} onKeyDown={onKey}
              aria-label="Job list: arrow keys select, Enter opens">
              <table className="grid job-list">
                <thead>
                  <tr>
                    <SortTh k="name" sort={sort} onSort={sortBy}>Job</SortTh>
                    {shownCols.map((c) => c.sort
                      ? <SortTh key={c.id} k={c.sort} sort={sort} onSort={sortBy} num={c.num}>{c.label}</SortTh>
                      : <th key={c.id} className={c.num ? "num" : undefined}>{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id} className={`row-link${j.id === selectedId ? " is-selected" : ""}`}
                      aria-selected={j.id === selectedId}
                      onClick={() => setSelectedId(j.id)} onDoubleClick={() => onOpenJob(j)}>
                      <td className="cell-name nowrap">{j.name}</td>
                      {shownCols.map((c) => <td key={c.id} className={`${c.num ? "num " : ""}nowrap cell-${c.id}`}>{c.cell(j, machines)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ---- selected job preview ---- */}
        <section className="pane preview-pane" aria-label="Selected job">
          {selected ? <JobPreview job={selected} onOpen={() => onOpenJob(selected)}
            onStatus={(status) => setJobs((list) => list && list.map((x) => (x.id === selected.id ? { ...x, status } : x)))}
            targets={openJobs.filter((j) => j.id !== selected.id)} onSend={onSendSheet}
            canDelete={canDelete} openHere={openIds.includes(selected.id)}
            onDeleted={() => { setJobs((list) => list && list.filter((x) => x.id !== selected.id)); setSelectedId(null); }} />
            : <p className="state">{jobs?.length ? "Select a job to see it here." : ""}</p>}
        </section>
      </div>
    </div>
  );
}

/* ---- preview ----------------------------------------------------------------------- */

// sheets in the preview: 2 x 2 grid, or one sheet per row (bigger); remembered in this browser
const GRID_KEY = "gnezdo.jobPreview.cols";
function loadGrid(): 1 | 2 {
  try { return localStorage.getItem(GRID_KEY) === "1" ? 1 : 2; } catch { return 2; }
}

function ColsToggle({ cols, onChange }: { cols: 1 | 2; onChange: (c: 1 | 2) => void }) {
  return (
    <span className="cols-toggle" role="radiogroup" aria-label="Sheets shown">
      <button type="button" role="radio" aria-checked={cols === 2} className={cols === 2 ? "is-on" : ""}
        title="Sheets in a 2 × 2 grid" onClick={() => onChange(2)}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <rect x="1.5" y="1.5" width="5.5" height="5.5" /><rect x="9" y="1.5" width="5.5" height="5.5" />
          <rect x="1.5" y="9" width="5.5" height="5.5" /><rect x="9" y="9" width="5.5" height="5.5" />
        </svg>
      </button>
      <button type="button" role="radio" aria-checked={cols === 1} className={cols === 1 ? "is-on" : ""}
        title="One sheet at a time" onClick={() => onChange(1)}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" /></svg>
      </button>
    </span>
  );
}

function JobPreview({ job, onOpen, targets, onSend, onStatus, canDelete = false, openHere = false, onDeleted }: {
  job: JobSummary; onOpen: () => void;
  /** Delete job: the button (the desktop; on the server an admin), not while the job is open in a tab here */
  canDelete?: boolean; openHere?: boolean; onDeleted?: () => void;
  /** marked as cut (or not): the job's new status */
  onStatus?: (status: JobStatus) => void;
  targets: { id: string; title: string }[];
  onSend?: (jobId: string, title: string, sheet: SheetParts) => void;
}) {
  // a sheet picked (click a tile): its parts can be sent to an open job
  const [picked, setPicked] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [parts, setParts] = useState<JobPart[] | null>(null);
  const [sheets, setSheets] = useState<NestedSheet[] | null>(null);   // the saved nest's shown solution
  const [stock, setStock] = useState<StockSheet[]>([]);               // its stock (remnants taken as sheets)
  const [mats, setMats] = useState<Set<string>>(new Set());       // pink buttons switched on
  const [thks, setThks] = useState<Set<number>>(new Set());       // purple buttons switched on
  const [cols, setColsState] = useState<1 | 2>(loadGrid);
  const setCols = (c: 1 | 2) => { setColsState(c); try { localStorage.setItem(GRID_KEY, String(c)); } catch { /* not kept */ } };

  useEffect(() => { setPicked(null); setMenu(false); setCutError(null); }, [job.id]);
  // the operator marks the job as cut (other apps see it through the status API)
  const [cutBusy, setCutBusy] = useState(false);
  const [cutError, setCutError] = useState<string | null>(null);
  // the sheets sent to the machine (POST PROCESS) and which are cut
  const [sent, setSent] = useState<SheetSentRow[]>([]);
  const loadSent = () => api.jobSent(job.id).then(setSent, () => setSent([]));
  useEffect(() => { setSent([]); void loadSent(); }, [job.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const sentOf = (i: number) => sent.find((x) => x.sheet === i + 1);
  // remnants taken as sheets: a piece used when its sheet is marked as cut, given back with Not cut
  const remnantSheets = (idx: number[]) => idx.flatMap((i) => {
    const sh = sheets?.[i], r = sh ? sheetRemnant(sh, stock) : null;
    return sh && r ? [{ sheet: i + 1, remnant: r, pieces: sh.cutNumber ?? 1 }] : [];
  });
  const takeRemnants = async (idx: number[], cut: boolean) => {
    try { await remnantsCut({ id: job.id, name: job.name }, remnantSheets(idx), cut); }
    catch (e) { setCutError(`Marked, but the remnant could not be updated: ${(e as Error).message}`); }
  };
  const markCut = async (cut: boolean) => {
    setCutBusy(true);
    setCutError(null);
    try {
      onStatus?.((await api.setJobCut(job.id, cut)).status);
      const rows = await api.jobSent(job.id).catch(() => [] as SheetSentRow[]);
      setSent(rows);
      // the whole job is cut (or none of it): every sheet's remnant
      await takeRemnants((sheets ?? []).map((_, i) => i), cut);
    }
    catch (e) { setCutError((e as Error).message); }
    finally { setCutBusy(false); }
  };
  const markSheet = async (i: number, cut: boolean) => {
    setCutBusy(true);
    setCutError(null);
    try { onStatus?.((await api.setSheetCut(job.id, i + 1, cut)).status); await loadSent(); await takeRemnants([i], cut); }
    catch (e) { setCutError((e as Error).message); }
    finally { setCutBusy(false); }
  };
  const pickedSent = picked !== null ? sentOf(picked) : undefined;
  const notStarted = async (i: number) => {
    setCutBusy(true); setCutError(null);
    try { await api.clearSheetStart(job.id, i + 1); await loadSent(); } catch (e) { setCutError((e as Error).message); } finally { setCutBusy(false); }
  };
  useEffect(() => {
    let alive = true;
    setParts(null);
    setMats(new Set());
    setThks(new Set());
    setSheets(null);
    setStock([]);
    api.jobParts(job.id).then((p) => alive && setParts(p), () => alive && setParts([]));
    api.job(job.id).then((d) => {
      if (!alive) return;
      const sols = solutionsFromSaved(d?.nest ?? null);
      const sol = sols?.list.find((x) => x.id === sols.sel.sol) ?? sols?.list.at(-1);
      setSheets(sol?.run?.result?.sheets ?? []);
      setStock(Array.isArray(d?.stock) ? (d.stock as StockSheet[]) : []);
    }, () => alive && setSheets([]));
    return () => { alive = false; };
  }, [job.id]);

  const materials = useMemo(() => [...new Set((parts ?? []).map((p) => p.part.material))].sort(), [parts]);
  const thicknesses = useMemo(() => [...new Set((parts ?? []).map((p) => p.part.thicknessMm))].sort((a, b) => a - b), [parts]);
  const shown = (parts ?? []).filter((p) =>
    (mats.size === 0 || mats.has(p.part.material)) && (thks.size === 0 || thks.has(p.part.thicknessMm)));

  const byId = useMemo(() => new Map((parts ?? []).map((jp) =>
    [jp.part.id, { path: jp.part.path, areaMm2: jp.part.areaMm2, name: jp.part.name, no: jp.no }])), [parts]);
  // the material / thickness buttons pick the sheets too
  const shownSheets = (sheets ?? []).map((sh, i) => ({ sh, i })).filter(({ sh }) =>
    (mats.size === 0 || mats.has(sh.material)) && (thks.size === 0 || thks.has(sh.thicknessMm)));

  const flip = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  // the picked sheet's parts: pieces on the sheet times how many times it is cut
  const sheetParts = (i: number): SheetParts | null => {
    const sh = sheets?.[i];
    if (!sh || !parts) return null;
    const count = new Map<string, number>();
    for (const p of sh.parts) count.set(p.partId, (count.get(p.partId) ?? 0) + (sh.cutNumber ?? 1));
    const items = [...count].flatMap(([id, qty]) => { const jp = parts.find((x) => x.part.id === id); return jp ? [{ part: jp.part, qty }] : []; });
    return { from: `sheet ${i + 1} of ${job.name}`, items };
  };
  const pickedParts = picked !== null ? sheetParts(picked) : null;
  const pieces = pickedParts?.items.reduce((n, x) => n + x.qty, 0) ?? 0;
  // Delete job: asked first (no backup each time: Settings → Data → Automatic backup)
  const [delAsk, setDelAsk] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);
  // ⋯: the less used actions (Download NC: the job's programs as sent, from the NC folder or its archive)
  const [more, setMore] = useState(false);
  const [ncBusy, setNcBusy] = useState(false);
  const [ncError, setNcError] = useState<string | null>(null);
  useEffect(() => { setDelAsk(false); setDelError(null); setMore(false); setNcError(null); }, [job.id]);
  const downloadNc = async () => {
    setMore(false); setNcBusy(true); setNcError(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/nc`);
      if (!res.ok) {
        let msg = `${res.status} ${res.statusText}`;
        try { msg = (await res.json()).message ?? msg; } catch { /* not JSON */ }
        throw new Error(msg);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = `${job.name} NC.zip`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setNcError(`No download: ${(e as Error).message}`); }
    finally { setNcBusy(false); }
  };
  const doDelete = async () => {
    setDelAsk(false); setDelBusy(true); setDelError(null);
    try {
      const r = await auth.deleteJobs([job.id]);
      if (r.deleted.length) onDeleted?.();
      else setDelError(r.open.length ? `Not deleted: ${job.name} is open${r.open[0].by ? ` (${r.open[0].by})` : ""}; close it first` : "Not deleted: the job is gone already");
    } catch (e) { setDelError(`Not deleted: ${(e as Error).message}`); }
    finally { setDelBusy(false); }
  };

  return (
    <>
      <div className="pane-head preview-head">
        <h2 title={job.name}>{job.name}</h2>
        <span className={`status status-${job.status}`}>{STATUS[job.status]}</span>
        {job.sheetCount > 0 && <ColsToggle cols={cols} onChange={setCols} />}
        {/* the buttons keep their one line: in a narrow pane they move to a row of their own */}
        <div className="preview-actions">
        <span className="preview-left">
          {api.hasServer && (
            <span className="send-sheet preview-more">
              <button type="button" className="btn btn-plain" aria-label="More" aria-haspopup="menu" aria-expanded={more} title="More"
                disabled={ncBusy} onClick={() => setMore((m) => !m)}>{ncBusy ? "…" : "⋯"}</button>
              {more && (
                <ul className="send-sheet-menu" role="menu">
                  <li><button type="button" role="menuitem" disabled={!sent.length} onClick={() => void downloadNc()}
                    title={sent.length ? "The job's NC programs as sent to the machine (from its NC folder, or the archive), in one .zip" : "Not post processed: no NC programs"}>Download NC</button></li>
                </ul>
              )}
            </span>
          )}
          {canDelete && (
            <button type="button" className="btn btn-danger-plain preview-del" disabled={delBusy || openHere} onClick={() => setDelAsk(true)}
              title={openHere ? "Open in a tab: close it first to delete the job" : "Delete the job"}>
              {delBusy ? "Deleting…" : "Delete job"}</button>
          )}
        </span>
        {ncError && <span className="proc-missing" role="alert">{ncError}</span>}
        {delError && <span className="proc-missing" role="alert">{delError}</span>}
        {delAsk && (
          <ConfirmDialog title={`Delete ${job.name}?`} confirmLabel="Delete" onCancel={() => setDelAsk(false)} onConfirm={() => void doDelete()}>
            It can only come back from a database backup (Settings → Data). Its NC programs and job file in the
            machine&apos;s folders stay (delete those there if its number should be used again).
          </ConfirmDialog>
        )}
        {onSend && pickedParts && (
          <span className="send-sheet">
            <button type="button" className="btn btn-plain" disabled={!targets.length} aria-expanded={menu}
              title={targets.length ? `Add the parts of sheet ${picked! + 1} (${pieces} pieces) to an open job` : "Open the job to add them to first (in a tab)"}
              onClick={() => setMenu((m) => !m)}>Send to ▾</button>
            {menu && (
              <ul className="send-sheet-menu" role="menu">
                {targets.map((t) => (
                  <li key={t.id}><button type="button" role="menuitem" onClick={() => { setMenu(false); onSend(t.id, t.title, pickedParts); }}>{t.title}</button></li>
                ))}
              </ul>
            )}
          </span>
        )}
        {cutError && <span className="proc-missing" role="alert">{cutError}</span>}
        {picked !== null && (pickedSent?.cutAt
          ? <button type="button" className="btn btn-plain" disabled={cutBusy} onClick={() => void markSheet(picked, false)}
              title={`Sheet ${picked + 1} was marked as cut${pickedSent.cutBy ? ` by ${pickedSent.cutBy}` : ""}: take it back`}>Sheet {picked + 1} not cut</button>
          : <button type="button" className="btn btn-plain" disabled={cutBusy || !pickedSent} onClick={() => void markSheet(picked, true)}
              title={pickedSent ? `The operator has cut sheet ${picked + 1}: other apps (status API) see its parts as cut` : `Sheet ${picked + 1} was not sent to a machine: post process it first`}>Mark sheet {picked + 1} as cut</button>)}
        {picked !== null && pickedSent?.startedAt && !pickedSent.cutAt && (
          <button type="button" className="btn btn-plain" disabled={cutBusy} onClick={() => void notStarted(picked)}
            title={`${pickedSent.startedBy} began to cut sheet ${picked + 1} at ${fullDate(pickedSent.startedAt)}, so it cannot be changed. Not so: let it be changed again`}>Sheet {picked + 1} not being cut</button>)}
        {job.status === "cut"
          ? <button type="button" className="btn btn-plain" disabled={cutBusy} onClick={() => void markCut(false)}
              title="Not cut after all: every sheet back to not cut">Not cut</button>
          : <button type="button" className="btn btn-plain" disabled={cutBusy || job.sheetCount === 0} onClick={() => void markCut(true)}
              title={job.sheetCount ? "The operator has cut the whole job: every sheet marked as cut (other apps see it through the status API)" : "Nest the job first"}>Mark all as cut</button>}
        <button className="btn btn-primary" onClick={onOpen}>Open job</button>
        </div>
      </div>

      {/* sheets */}
      <div className="sheets-area">
        {job.sheetCount > 0 && (sheets === null || !parts) && <p className="sheets-empty">Loading the nest…</p>}
        {job.sheetCount > 0 && sheets && parts && sheets.length > 0 && (
          <ul className={`sheet-tiles${cols === 1 ? " is-single" : ""}`} aria-label={`${sheets.length} sheets`}>
            {shownSheets.map(({ sh, i }) => (
              <li key={i} className={`sheet-tile has-nest${picked === i ? " is-picked" : ""}${sentOf(i)?.cutAt || (!sentOf(i) && job.status === "cut") ? " is-cut" : ""}`} aria-selected={picked === i}
                title={`Sheet ${i + 1}: ${sh.material} ${mm(sh.thicknessMm)}, ${sh.lengthMm} × ${sh.widthMm}. Click to pick it (its parts can then be sent to an open job)`}
                onClick={() => { setPicked((p) => (p === i ? null : i)); setMenu(false); }}>
                <SheetSvg sheet={sh} parts={byId} titles />
                <span className="sheet-no">Sheet {i + 1}{(sh.cutNumber ?? 1) > 1 ? ` ×${sh.cutNumber}` : ""}
                  {sentOf(i)
                    ? <em className={`sheet-state${sentOf(i)!.cutAt ? " is-cut" : sentOf(i)!.startedAt ? " is-now" : ""}`}>{sentOf(i)!.cutAt ? "Cut" : sentOf(i)!.startedAt ? "Cutting" : "Sent"}</em>
                    : job.status === "cut" && <em className="sheet-state is-cut" title="The job is marked as cut (this sheet's NC program was not recorded: not post processed here)">Cut</em>}</span>
              </li>
            ))}
            {shownSheets.length === 0 && <li className="sheets-empty">No sheet of this material / thickness</li>}
          </ul>
        )}
        {(job.sheetCount === 0 || (sheets && sheets.length === 0)) && <p className="sheets-empty">Not nested yet</p>}
      </div>

      {/* materials and thicknesses used in the job */}
      <div className="mt-buttons" role="group" aria-label="Show parts by material and thickness">
        <span className="mt-group">
          {materials.map((m) => (
            <button key={m} type="button" className={`mt-btn mt-mat${mats.has(m) ? " is-on" : ""}`}
              aria-pressed={mats.has(m)} onClick={() => setMats((s) => flip(s, m))}>{m}</button>
          ))}
        </span>
        <span className="mt-group">
          {thicknesses.map((t) => (
            <button key={t} type="button" className={`mt-btn mt-thk${thks.has(t) ? " is-on" : ""}`}
              aria-pressed={thks.has(t)} onClick={() => setThks((s) => flip(s, t))}>{mm(t)}</button>
          ))}
        </span>
      </div>

      {/* part list */}
      <div className="pane-scroll part-list-area">
        {!parts && <p className="state">Loading parts…</p>}
        {parts && parts.length === 0 && <p className="state">This job has no parts yet.</p>}
        {parts && parts.length > 0 && (
          <table className="grid preview-parts">
            <thead>
              <tr>
                <th>Project / part</th><th>Material</th><th className="num">Thickness</th><th className="num">Qty</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ part, qty }) => (
                <tr key={part.id}>
                  <td className="pp-name" title={`${part.project} / ${part.name}`}>
                    <span className="pp-project">{part.project}</span>
                    <span className="pp-sep">/</span>
                    {part.name}
                  </td>
                  <td className="nowrap">{part.material}</td>
                  <td className="num nowrap">{mm(part.thicknessMm)}</td>
                  <td className="num">{qty}×</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{shown.length} of {parts.length} part types</td>
                <td className="num">{shown.reduce((n, p) => n + p.qty, 0)}×</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </>
  );
}

/* ---- small pieces ------------------------------------------------------------------ */

function ColumnMenu({ cols, onToggle }: { cols: ColId[]; onToggle: (id: ColId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="col-menu" ref={ref}>
      <button type="button" className="btn btn-quiet" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2h3v10H2zM5.5 2h3v10h-3zM9 2h3v10H9z" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
        Columns
      </button>
      {open && (
        <div className="menu col-menu-list" role="group" aria-label="Shown columns">
          <label className="menu-check is-fixed"><input type="checkbox" checked disabled /> Job</label>
          {COLUMNS.map((c) => (
            <label key={c.id} className="menu-check">
              <input type="checkbox" checked={cols.includes(c.id)} onChange={() => onToggle(c.id)} /> {c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Column header that sorts the results; click again to reverse. */
function SortTh({ k, sort, onSort, num, children }: {
  k: SortKey; sort: SortOrder; onSort: (k: SortKey) => void; num?: boolean; children: string;
}) {
  const on = sort.key === k;
  return (
    <th className={num ? "num" : undefined} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className={`th-sort${on ? " is-on" : ""}`} onClick={() => onSort(k)}
        title={`Sort by ${children.toLowerCase()}`}>
        {children}
        <span className="th-arrow">{on ? <SortArrow dir={sort.dir} /> : null}</span>
      </button>
    </th>
  );
}
