import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { JobPart } from "../api/types";
import { PartThumb, sizeLabel } from "../components/PartThumb";
import { MarkPaths, usePartMarks } from "../components/PartMarks";
import { RemnantOverlay } from "../components/RemnantOverlay";
import { partColor, type NestedSheet } from "../job/nest";
import type { Machine, Origin } from "../job/machine";
import { prePierceSplit } from "../job/ncProgram";
import { hmsOf, labelPoint, mmss, parsePages, sheetReport, type SheetReport } from "../job/report";
import { useWheelSideways } from "../components/wheelScroll";

// Nest report (toolbar -> Report -> Nest report), after Fab's layout: A4 pages side by side, a page
// per sheet (more when its part list is long); on the right GENERATE, PRINT and which pages to print.

// the part rows a page has room for (an A4 page, 1123 px high, as the report's styles lay it out): a row 54 px,
// the head 94, the sheet's fields 160, the table's head 36, 12 between them, a little to spare. The first page of a
// sheet has its drawing too: as many rows as fit under it (a long narrow sheet leaves room for more)
const ROW_PX = 54, PAGE_PX = 1123 - 34 - 26, MORE_ROWS = Math.floor((PAGE_PX - 94 - 12 - 36 - 8) / ROW_PX);
// how many lines a part's name takes in the table's info column (about 380 px wide at 12.5 px bold)
const INFO_PX = 380;
let measure: CanvasRenderingContext2D | null | undefined;
function nameLines(text: string): number {
  if (measure === undefined) { try { measure = document.createElement("canvas").getContext("2d"); } catch { measure = null; } }
  if (!measure) return text.length > 62 ? 2 : 1;
  const fam = getComputedStyle(document.documentElement).getPropertyValue("--font").trim() || "sans-serif";
  measure.font = `700 12.5px ${fam}`;
  return Math.max(1, Math.ceil(measure.measureText(text).width / INFO_PX));
}

const firstRows = (sh: NestedSheet) => {
  const s = Math.min(690 / sh.lengthMm, 360 / sh.widthMm);
  const drawing = sh.widthMm * s + 27 + 32 + 2;
  return Math.max(1, Math.floor((PAGE_PX - 94 - 12 - 160 - 12 - drawing - 12 - 36 - 8) / ROW_PX));
};

interface Page {
  key: string;            // sheet index : page of that sheet
  sheet: number;
  first: boolean;
  /** the sheet across the whole page (ADD FULL PAGE SHEET VIEW): after the other pages */
  full?: boolean;
  rows: SheetReport["parts"];
  rowFrom: number;
  signature: string;      // what is printed: changes when the sheet does
}

export interface ReportJob { id: string; title: string; machine: Machine; origin: Origin; solutionNo?: number; editedBy?: string; editedAt?: string;
  /** Work parts -> Stock -> Note of each stock sheet (by its id): in the head of its sheets' pages */
  notes?: Record<string, string> }

const fmtKg = (n: number) => (n >= 100 ? n.toFixed(0) : n.toFixed(1));
const stamp = (d: Date) => `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}  ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const PRINTED_KEY = (job: string) => `gnezdo.nestReportPrinted.${job}`;
const FULL_KEY = (job: string) => `gnezdo.nestReportFull.${job}`;
/** The job's name with the sheet's number: TESTJOB_2 (as the operator finds the program); [A-B]: the sheet is two
 *  programs, TESTJOB_2A then TESTJOB_2B (pre-pierce with parts processed first: ncProgram.prePierceSplit) */
const jobSheet = (title: string, sheet: number, two = false) => `${title}_${sheet + 1}${two ? " [A-B]" : ""}`;
/** A full page sheet view of a sheet longer in X than in Y (its size, not the parts on it) is printed on a
 *  landscape page, the sheet as it lies; on screen that page is shown turned 90° clockwise, upright like the
 *  others (the machine's 0,0 at the top left). Y longer (or square): a portrait page. */
const across = (sh: NestedSheet) => sh.lengthMm > sh.widthMm;

function loadPrinted(job: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(PRINTED_KEY(job)) ?? "{}"); } catch { return {}; }
}
function savePrinted(job: string, v: Record<string, string>) {
  try { localStorage.setItem(PRINTED_KEY(job), JSON.stringify(v)); } catch { /* not kept */ }
}

export function NestReportPage({ job, sheets, jobParts }: { job: ReportJob; sheets: NestedSheet[]; jobParts: JobPart[] }) {
  // what the pages show: taken when GENERATE is pressed (and when the report opens)
  const [snap, setSnap] = useState(() => ({ sheets, jobParts, at: new Date() }));
  const live = JSON.stringify(sheets.map((s) => [s.parts, s.material, s.thicknessMm, s.lengthMm, s.widthMm, s.cutNumber]));
  const shown = JSON.stringify(snap.sheets.map((s) => [s.parts, s.material, s.thicknessMm, s.lengthMm, s.widthMm, s.cutNumber]));
  const outdated = live !== shown;
  const reports = useMemo(() => snap.sheets.map((s) => sheetReport(s, snap.jobParts, job.machine, job.origin)), [snap, job.machine, job.origin]);
  // ADD FULL PAGE SHEET VIEW: the sheets that get a page of their own drawing (kept for the job)
  const [full, setFull] = useState<Set<number>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(FULL_KEY(job.id)) ?? "[]") as number[]); } catch { return new Set(); }
  });
  const toggleFull = (i: number) => setFull((f) => {
    const n = new Set(f);
    if (n.has(i)) n.delete(i); else n.add(i);
    try { localStorage.setItem(FULL_KEY(job.id), JSON.stringify([...n])); } catch { /* kept for now */ }
    return n;
  });
  const pages = useMemo<Page[]>(() => {
    const out: Page[] = [];
    snap.sheets.forEach((sh, i) => {
      const rows = reports[i].parts;
      // the note in the head too: a page whose note changed is a change to print
      const sig = JSON.stringify([sh.parts, sh.material, sh.thicknessMm, sh.lengthMm, sh.widthMm, sh.cutNumber, sh.trims, job.notes?.[sh.sheetId] ?? ""]);
      // pages filled row by row: a name that wraps adds a line (15 px) to its row, measured in the report's font
      const cost = (r: (typeof rows)[number]) => {
        const name = r.jp ? `${r.jp.part.project ? r.jp.part.project + " / " : ""}${r.jp.part.name}` : r.partId;
        return 1 + (nameLines(name) - 1) * 0.29;
      };
      let k = 0, n = 0;
      while (k < rows.length || n === 0) {
        const room = n === 0 ? firstRows(sh) : MORE_ROWS;
        let used = 0, end = k;
        while (end < rows.length && used + cost(rows[end]) <= room + 1e-9) used += cost(rows[end++]);
        if (end === k && k < rows.length) end = k + 1;   // a row always goes somewhere
        out.push(n === 0 ? { key: `${i}:0`, sheet: i, first: true, rows: rows.slice(k, end), rowFrom: k, signature: sig }
          : { key: `${i}:${n}`, sheet: i, first: false, rows: rows.slice(k, end), rowFrom: k, signature: `${sig}#${k}` });
        k = end; n++;
      }
    });
    // the full page sheet views asked for, at the end
    snap.sheets.forEach((sh, i) => {
      if (!full.has(i)) return;
      const sig = JSON.stringify([sh.parts, sh.material, sh.thicknessMm, sh.lengthMm, sh.widthMm, sh.cutNumber, sh.trims]);
      out.push({ key: `${i}:full`, sheet: i, first: false, full: true, rows: [], rowFrom: 0, signature: `${sig}#full` });
    });
    return out;
  }, [snap, reports, full, job.notes]);

  const [mode, setMode] = useState<"all" | "changes" | "pages">("all");
  const [pageText, setPageText] = useState("");
  const [printed, setPrinted] = useState(() => loadPrinted(job.id));
  const changed = pages.map((p, i) => ({ p, no: i + 1 })).filter(({ p }) => printed[p.key] !== p.signature).map((x) => x.no);
  const chosen = mode === "all" ? pages.map((_, i) => i + 1) : mode === "changes" ? changed : parsePages(pageText, pages.length);
  // a print: its pages, all one way round (the printer's own settings turn every page of a print the same way:
  // the landscape pages, full page views of sheets longer in X, go as a print of their own after the rest)
  const [printing, setPrinting] = useState<{ pages: number[]; landscape: boolean } | null>(null);
  const queue = useRef<{ pages: number[]; landscape: boolean }[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const wideNo = (no: number) => { const p = pages[no - 1]; return !!p?.full && across(snap.sheets[p.sheet]); };

  useEffect(() => {
    if (!printing) return;
    const done = () => {
      const next = { ...printed };
      for (const no of printing.pages) next[pages[no - 1].key] = pages[no - 1].signature;
      setPrinted(next); savePrinted(job.id, next);
      // the next print (the landscape pages), after this one's dialog is gone
      const then = queue.current.shift() ?? null;
      setPrinting(null);
      if (then) setTimeout(() => setPrinting(then), 300);
      else setNote(null);
    };
    window.addEventListener("afterprint", done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", done); };
  }, [printing]); // eslint-disable-line react-hooks/exhaustive-deps

  const print = () => {
    if (!chosen.length) { setNote(mode === "changes" ? "No page changed since it was last printed" : "No pages to print: type them like 3,4,8 or 2-5"); return; }
    const up = chosen.filter((no) => !wideNo(no)), across_ = chosen.filter((no) => wideNo(no));
    const jobs = [{ pages: up, landscape: false }, { pages: across_, landscape: true }].filter((j) => j.pages.length);
    setNote(jobs.length > 1 ? `Two prints: first the ${up.length === 1 ? "page" : `${up.length} pages`} upright, then the ${across_.length === 1 ? "full page sheet view" : `${across_.length} full page sheet views`} on landscape pages` : null);
    queue.current = jobs.slice(1);
    setPrinting(jobs[0]);
  };

  const pageEls = (list: number[]) => list.map((no) => {
    const p = pages[no - 1];
    return <ReportPage key={p.key} page={p} no={no} total={pages.length} job={job} sheet={snap.sheets[p.sheet]} rep={reports[p.sheet]} at={snap.at} />;
  });

  // previews scaled to the height there is
  const area = useRef<HTMLDivElement>(null);
  // the pages in a row: the mouse wheel scrolls them sideways
  useWheelSideways(area);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    // the height there is less the check box above each page (26 + 8), the padding and the outline
    const ro = new ResizeObserver(() => setScale(Math.max(0.3, Math.min(1, (el.clientHeight - 52) / 1123))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="report">
      <div className="report-pages pane-scroll" ref={area}>
        {!snap.sheets.length && <p className="report-empty">Nothing nested yet: nest the job, then GENERATE.</p>}
        {pages.map((p, i) => {
          const wide = p.full && across(snap.sheets[p.sheet]);
          return (
            <div key={p.key} className="report-col">
              {/* above a page with the sheet drawing: its full page view, added at the end */}
              <label className={`chk report-full${p.first ? "" : " is-none"}`} title="A page more, at the end: the sheet across the whole page (a sheet longer in X than in Y: printed on a landscape page, shown turned here)">
                {p.first && <><input type="checkbox" checked={full.has(p.sheet)} onChange={() => toggleFull(p.sheet)} /> Add full page sheet view</>}
              </label>
              <div className={`report-thumb${chosen.includes(i + 1) ? " is-chosen" : ""}`} style={{ width: 794 * scale, height: 1123 * scale }}>
                {/* a landscape page (1123 × 794) turned 90° clockwise into the portrait place */}
                <div style={{ transform: wide ? `translate(${794 * scale}px, 0) rotate(90deg) scale(${scale})` : `scale(${scale})`, transformOrigin: "0 0" }}>{pageEls([i + 1])}</div>
              </div>
            </div>
          );
        })}
      </div>
      <aside className="report-panel">
        <h2>Nest report</h2>
        <div className="report-actions">
          <button type="button" className="btn btn-plain" onClick={() => { setSnap({ sheets, jobParts, at: new Date() }); setNote(null); }}>Generate</button>
          <button type="button" className="btn btn-primary" disabled={!pages.length} onClick={print}>Print</button>
        </div>
        {outdated && <p className="report-warn">The nest changed since this report was made: Generate again.</p>}
        <div className="report-opts" role="radiogroup" aria-label="Pages to print">
          <label className="chk"><input type="radio" name="nrp" checked={mode === "all"} onChange={() => setMode("all")} /> Print all <small>{pages.length} pages</small></label>
          <label className="chk"><input type="radio" name="nrp" checked={mode === "changes"} onChange={() => setMode("changes")} /> Print only changes <small>{changed.length ? `pages ${changed.join(", ")}` : "none"}</small></label>
          <label className="chk"><input type="radio" name="nrp" checked={mode === "pages"} onChange={() => setMode("pages")} /> Print pages:</label>
          <input className="field report-pages-in" value={pageText} placeholder="3,4,8 or 2-5" onFocus={() => setMode("pages")} onChange={(e) => setPageText(e.target.value)} />
        </div>
        {note && <p className="report-warn">{note}</p>}
        <p className="report-help">{pages.length} {pages.length === 1 ? "page" : "pages"}: one per sheet, more when a sheet has many parts, and the full page sheet views ticked above the pages (at the end). Times are estimated from the machine's Technology table until the cut path is generated.</p>
      </aside>
      {printing && createPortal(<div className="print-root">
        {/* the whole print one way round: the printer is told so (a page size of the print, not of one page) */}
        <style>{`@media print { @page { size: A4 ${printing.landscape ? "landscape" : "portrait"}; margin: 0; } }`}</style>
        {pageEls(printing.pages)}
      </div>, document.body)}
    </div>
  );
}

function ReportPage({ page, no, total, job, sheet, rep, at }: {
  page: Page; no: number; total: number; job: ReportJob; sheet: NestedSheet; rep: SheetReport; at: Date;
}) {
  const st = rep.stats;
  const t = sheet.trims;
  const qty = sheet.parts.length;
  if (page.full) return <FullSheetPage no={no} total={total} job={job} sheet={sheet} sheetNo={page.sheet} rep={rep} />;
  const head = (
    <header className="rp-head">
      <div className="rp-hcell"><span>Machine</span><b>{job.machine.name}</b></div>
      <div className="rp-hcell rp-job"><span>Job</span><b>{jobSheet(job.title, page.sheet, prePierceSplit(sheet, job.machine) > 0)}</b></div>
      <div className="rp-hcell rp-page"><span>Page</span><b>{no} / {total}</b></div>
      <div className="rp-hcell"><span>Date and hour</span><b>{stamp(at)}</b></div>
      {/* under the job: the cutting number, then the stock sheet's note to the operator */}
      <div className="rp-hcell rp-split">
        <div className="rp-sub rp-cutno"><span>Cutting Nr.</span><b>{sheet.cutNumber ?? 1}</b></div>
        <div className="rp-sub rp-note"><span>Note</span><b>{job.notes?.[sheet.sheetId] ?? ""}</b></div>
      </div>
      <div className="rp-hcell"><span>Last edited by</span><b>{job.editedBy || "—"}</b></div>
    </header>
  );
  return (
    <section className="rp" aria-label={`Page ${no}`}>
      {head}
      {page.first ? (<>
        <div className="rp-grid">
          <F k="Job file name" v={job.title} /><F k="Sheet No" v={`${page.sheet + 1}`} /><F k="Qty parts" v={`${qty}`} />
          <F k="Material" v={sheet.material} /><F k="Sheet size" v={`${sheet.lengthMm} × ${sheet.widthMm}`} /><F k="Solution" v={job.solutionNo ? `Solution ${job.solutionNo}` : "—"} />
          <F k="Thickness" v={`${sheet.thicknessMm} mm`} /><F k="Cut area" v={`${Math.round(st.cutX)} × ${Math.round(st.cutY)}`} />
          <F k="Trims" v={t ? `X− ${t.xMinus}  X+ ${t.xPlus}  Y− ${t.yMinus}  Y+ ${t.yPlus}` : "—"} />
          <F k="Time rapid" v={hmsOf(rep.rapidS)} est /><F k="Time cutting" v={hmsOf(rep.cutS)} est /><F k="Time total" v={hmsOf(rep.totalS)} est strong />
          <F k="Sheet (kg)" v={fmtKg(st.sheetKg)} /><F k="Parts (kg)" v={fmtKg(st.partsKg)} /><F k="Scrap (kg)" v={fmtKg(st.scrapKg)} />
          <F k="Remnant (kg)" v={fmtKg(st.remnantKg)} /><F k="Remnant (%)" v={st.remnantPct.toFixed(0)} /><F k="Unused (%)" v={st.unusedPct.toFixed(0)} />
        </div>
        <SheetDrawing sheet={sheet} rep={rep} />
      </>) : null /* a page more of the same sheet: its head (job_sheet, page) and the parts only */}
      <table className="rp-table">
        <thead><tr><th>ID</th><th>Part info</th><th className="num">Qty</th><th className="num">Weight<br /><small>kg</small></th><th className="num">Cut time<br /><small>m:s</small></th><th>Part</th></tr></thead>
        <tbody>
          {page.rows.map((r) => {
            const c = partColor(r.jp?.no);
            return (
              <tr key={r.partId}>
                <td className="rp-id"><i style={{ background: c.fill, borderColor: c.stroke }} />{r.jp?.no ?? ""}</td>
                <td className="rp-info">
                  <b>{r.jp ? `${r.jp.part.project ? r.jp.part.project + " / " : ""}${r.jp.part.name}` : r.partId}</b>
                  <span>{r.jp ? sizeLabel(r.jp.part) : ""}{r.jp?.part.description ? ` · ${r.jp.part.description}` : ""}{r.jp?.part.customer ? ` · ${r.jp.part.customer}` : ""}</span>
                </td>
                <td className="num"><b>{r.qty}</b></td>
                <td className="num">{r.kg.toFixed(2)}</td>
                <td className="num">{mmss(r.cutS)}</td>
                <td className="rp-thumb">{r.jp && <PartThumb part={r.jp.part} size={40} marks />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* a row each part, no empty rows, no footer; only a missing Technology row is said */}
      {!rep.row && <p className="rp-note">No Technology row for {sheet.material} {sheet.thicknessMm} mm on {job.machine.name}: no times</p>}
    </section>
  );
}

/** ADD FULL PAGE SHEET VIEW: a small head (machine, job_sheet) and the sheet across the rest of the page,
 *  landscape for a sheet longer in X than in Y. */
function FullSheetPage({ no, total, job, sheet, sheetNo, rep }: { no: number; total: number; job: ReportJob; sheet: NestedSheet; sheetNo: number; rep: SheetReport }) {
  const wide = across(sheet);
  return (
    <section className={`rp rp-full${wide ? " is-landscape" : ""}`} aria-label={`Page ${no}`}>
      <header className="rp-head rp-head-mini">
        <div className="rp-hcell"><span>Machine</span><b>{job.machine.name}</b></div>
        <div className="rp-hcell rp-job"><span>Job</span><b>{jobSheet(job.title, sheetNo, prePierceSplit(sheet, job.machine) > 0)}</b></div>
      </header>
      <div className="rp-full-sheet">
        <SheetDrawing sheet={sheet} rep={rep} W={wide ? 1000 : 660} H={wide ? 590 : 900} />
      </div>
      <footer className="rp-foot">
        <span>GNEZDO · {job.title} · sheet {sheetNo + 1} · {sheet.material} {sheet.thicknessMm} mm · {sheet.lengthMm} × {sheet.widthMm}</span>
        <span>Page {no} / {total}</span>
      </footer>
    </section>
  );
}

function F({ k, v, est, strong }: { k: string; v: string; est?: boolean; strong?: boolean }) {
  return <div className={`rp-f${strong ? " is-strong" : ""}`}><span>{k}{est && v !== "—" ? <i> est.</i> : null}</span><b>{v}</b></div>;
}

/** The sheet to scale with its parts numbered (small ones by a line from the margin, one copy of each), and rulers. */
function SheetDrawing({ sheet, rep, W = 690, H = 360 }: { sheet: NestedSheet; rep: SheetReport; W?: number; H?: number }) {
  // W × H: the drawing area in page px (the rulers outside it)
  const s = Math.min(W / sheet.lengthMm, H / sheet.widthMm);
  const w = sheet.lengthMm * s, h = sheet.widthMm * s;
  const byId = new Map(rep.parts.map((p) => [p.partId, p.jp]));
  // the parts' tracing and open cut lines
  const lines = usePartMarks(sheet.parts.map((p) => p.partId));
  const marks = sheet.parts.map((p) => {
    const jp = byId.get(p.partId);
    if (!jp) return null;
    // the number on the part's material (not in a hole, not over a neighbor in an L's corner)
    const lp = labelPoint(jp.part.path);
    const a = (p.angle * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    const lx = p.mirror ? -lp.x : lp.x;
    const cx = (lx * c - lp.y * sn + p.x) * s, cy = (lx * sn + lp.y * c + p.y) * s;
    // room enough at that point, or a part big enough that the number stays on it (thin frames, rings)
    const big = lp.room * s >= 11 || (jp.part.w * s >= 34 && jp.part.h * s >= 26 && lp.room * s >= 3);
    return { jp, p, cx, cy, big };
  }).filter((m): m is NonNullable<typeof m> => !!m);
  // small parts: numbered above the sheet, a line down to the part (at most 40). One copy each (the one nearest
  // the top: the shortest line): the other copies are found by their shape, so a sheet of small parts keeps readable
  const one = new Map<string, (typeof marks)[number]>();
  for (const m of marks) if (!m.big && (!one.has(m.p.partId) || m.cy < one.get(m.p.partId)!.cy)) one.set(m.p.partId, m);
  const small = [...one.values()].sort((a, b) => a.cx - b.cx).slice(0, 40);
  let lastX = -99;
  const callouts = small.map((m) => { const x = Math.max(m.cx, lastX + 21); lastX = x; return { ...m, lx: Math.min(w, x) }; });
  const step = [50, 100, 200, 250, 500, 1000].find((d) => d * s >= 36) ?? 1000;
  const ticks = (len: number) => Array.from({ length: Math.floor(len / step) + 1 }, (_, i) => i * step);
  const PAD = 32, TOP = small.length ? 27 : 4;
  return (
    <svg className="rp-sheet" width={w + PAD + 6} height={h + TOP + PAD + 2} viewBox={`${-PAD} ${-TOP} ${w + PAD + 6} ${h + TOP + PAD + 2}`}>
      {sheet.outline?.length
        ? <path className="rp-plate" fillRule="evenodd" d={sheet.outline.map((lp) => lp.map(([x, y], i) => `${i ? "L" : "M"}${x * s} ${y * s}`).join("") + "Z").join("")} />
        : <rect className="rp-plate" x={0} y={0} width={w} height={h} />}
      <g transform={`scale(${s})`}>
        {/* Process → Remnant: the pieces hatched with their names, the cuts */}
        <RemnantOverlay sheet={sheet} s={s} />
        {sheet.parts.map((p, i) => {
          const jp = byId.get(p.partId);
          if (!jp) return null;
          const c = partColor(jp.no);
          return (
            <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.angle})${p.mirror ? " scale(-1 1)" : ""}`}>
              <path d={jp.part.path} fillRule="evenodd" style={{ fill: c.fill, stroke: c.stroke }} strokeWidth={0.8 / s} />
              <MarkPaths marks={lines.get(p.partId)} width={1 / s} mirror={p.mirror} />
            </g>
          );
        })}
      </g>
      {marks.filter((m) => m.big).map((m, i) => <text key={i} className="rp-no" x={m.cx} y={m.cy + 5.5}>{m.jp.no}</text>)}
      {callouts.map((m, i) => (
        <g key={`c${i}`}>
          <line className="rp-lead" x1={m.lx} y1={-6} x2={m.cx} y2={m.cy} />
          <text className="rp-no rp-no-out" x={m.lx} y={-11}>{m.jp.no}</text>
        </g>
      ))}
      {/* rulers: along the bottom and the left side */}
      <g className="rp-ruler">
        <line x1={0} y1={h + 5} x2={w} y2={h + 5} />
        {ticks(sheet.lengthMm).map((d) => <g key={`x${d}`}><line x1={d * s} y1={h + 2} x2={d * s} y2={h + 9} /><text x={d * s} y={h + 18}>{d}</text></g>)}
        <line x1={-5} y1={0} x2={-5} y2={h} />
        {ticks(sheet.widthMm).map((d) => <g key={`y${d}`}><line x1={-9} y1={h - d * s} x2={-2} y2={h - d * s} /><text x={-12} y={h - d * s + 3} style={{ textAnchor: "end" }}>{d}</text></g>)}
      </g>
    </svg>
  );
}
