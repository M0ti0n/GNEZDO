import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "../api/api";
import { desktop } from "../api/desktop";
import { diag } from "../job/diag";
import { checkMachine, foldersOf, gapsFor, type Machine, type Origin } from "../job/machine";
import { countsOf, type NestedSheet } from "../job/nest";
import { wrongStock, wrongStockText } from "../job/stock";
import { changedMarks, cutSettingsSig, liveContours, type CutContour } from "../job/cutPath";
import { outdatedPage, refreshShared } from "../job/freshSettings";
import { checkSheet } from "../job/cutCheck";
import { sheetTimeline } from "../job/simulation";
import { contourKind, pickContour } from "../job/manualCut";
import { prePierceSplit, sheetProgram, type ProgramHalf } from "../job/ncProgram";
import { techColumnsFor, techRowFor } from "../job/technology";
import { downloadText, saveNcFile } from "../job/ncFile";
import { ncNameOf, runPostprocessor } from "../job/postprocessor";
import { ConfirmDialog } from "./ConfirmDialog";
import type { CutMode } from "./ManualNest";
import toolProcessDel from "../shell/jobtools/tool-processDel.png";
import toolPostProcess from "../shell/jobtools/tool-postProcess.png";
import pdProcess from "../shell/jobtools/pd-process.png";
import pdAll from "../shell/jobtools/pd-all.png";
import pdCut from "../shell/jobtools/pd-cut.png";
import pdRemnant from "../shell/jobtools/pd-remnant.png";
import pdSelected from "../shell/jobtools/pd-selected.png";

// Process -> PROCESS DEL and POST PROCESS: their panels on the right, beside all sheets or one sheet
// (the sheet they work on: the one open, or the card selected).

const panelHead = (icon: string, title: string) => (
  <header className="sol-head ac-head"><span className="itool-box ac-icon-sm" aria-hidden="true"><img src={icon} alt="" draggable={false} /></span><h2>{title}</h2></header>
);
const quiet: Omit<CutMode, "panel" | "hint"> = { picking: false, picked: [], onPick: () => { /* nothing to pick */ } };

/** PROCESS DEL: take the remnant, the cut path, or both off the sheet. */
export function useProcessDel({ index, single, sheets, partName, onClear }: {
  index: number;
  /** one sheet open (DELETE SELECTED works there) */
  single: boolean;
  sheets: NestedSheet[];
  partName: (sheet: NestedSheet, i: number) => string | undefined;
  onClear: (index: number, patch: Partial<Pick<NestedSheet, "cut" | "remnant">>) => void;
}): {
  panel: ReactNode; cut: CutMode;
  /** a delete at once (a key or a pie: no question, UNDO brings it back); its note */
  act: (k: "remnant" | "cut" | "all" | "every") => string;
  /** why a delete can't be done now (null: it can) */
  whyNot: (k: "remnant" | "cut" | "all" | "every" | "undo") => string | null;
  /** UNDO DELETE; its note */
  undoLast: () => string;
} {
  const sheet = sheets[index] as NestedSheet | undefined;
  const [ask, setAsk] = useState<null | "remnant" | "cut" | "all" | "every">(null);
  const [msg, setMsg] = useState<string | null>(null);
  /** DELETE SELECTED on: a click on a processed part takes its cut path away */
  const [delSel, setDelSel] = useState(false);
  /** what the deletes took, newest last, for UNDO (one step a press; DELETE ALL PROCESS: every sheet in one) */
  type Took = { index: number; patch: Partial<Pick<NestedSheet, "cut" | "remnant">>; sig?: string; after?: NestedSheet["cut"] };
  const [undo, setUndo] = useState<Took[][]>([]);
  const last = undo[undo.length - 1] ?? null;
  // the sheet as it was (its parts where they were): UNDO puts a cut path back only on that same layout
  const sigOf = (sh: NestedSheet | undefined) => (sh ? sh.parts.map((q) => `${q.partId}:${Math.round(q.x * 100)}:${Math.round(q.y * 100)}:${q.angle}:${q.mirror ? 1 : 0}`).join("|") : "");
  const setLast = (u: Took | Took[] | null) =>
    setUndo((l) => (u ? [...l, (Array.isArray(u) ? u : [u]).map((t) => ({ ...t, sig: sigOf(sheets[t.index]) }))].slice(-50) : l.slice(0, -1)));
  useEffect(() => setMsg(null), [index]);
  useEffect(() => { if (!single) setDelSel(false); }, [single]);

  /** a part's cut path off the sheet (a common cut block's: the whole block) */
  const unprocess = (i: number) => {
    const cut = sheet?.cut;
    if (!sheet || !cut) return;
    const parts = new Set([i]);
    for (const c of cut.contours) if (c.parts?.includes(i)) c.parts.forEach((k) => parts.add(k));
    const goes = (c: { part: number; parts?: number[] }) => (c.parts ?? [c.part]).some((k) => parts.has(k));
    if (!cut.contours.some(goes)) { setMsg(`${partName(sheet, i) ?? `Part ${i + 1}`} is not processed`); return; }
    const contours = cut.contours.filter((c) => !goes(c));
    const keys = { ...cut.keys };
    for (const k of parts) delete keys[k];
    const after = contours.length ? { ...cut, contours, keys } : undefined;
    setLast({ index, patch: { cut }, after });
    onClear(index, { cut: after });
    diag("process", "Process del: part", { sheet: index + 1, parts: [...parts] });
    const names = [...parts].map((k) => partName(sheet, k) ?? `Part ${k + 1}`);
    setMsg(`${names.join(", ")}: not processed any more`);
  };
  const has = { remnant: !!sheet?.remnant, cut: !!sheet?.cut?.contours.length };
  const what = { remnant: "the remnant", cut: "the cut path", all: "the cut path and the remnant" };
  // DELETE ALL PROCESS: the cut path and the remnant of every sheet, in one go
  const withProcess = sheets.map((sh, i) => (sh.cut?.contours.length || sh.remnant ? i : -1)).filter((i) => i >= 0);
  const goEvery = () => {
    const took: Took[] = withProcess.map((i) => ({ index: i, patch: { cut: sheets[i].cut, remnant: sheets[i].remnant } }));
    setLast(took);
    for (const i of withProcess) onClear(i, { cut: undefined, remnant: undefined });
    diag("process", "Process del: all sheets", { sheets: withProcess.map((i) => i + 1) });
    const m = `All sheets: the cut path and the remnant deleted (${took.length} ${took.length === 1 ? "sheet" : "sheets"})`;
    setMsg(m);
    setAsk(null);
    return m;
  };
  const go = (k: "remnant" | "cut" | "all" | "every"): string => {
    if (k === "every") return goEvery();
    setLast({ index, patch: k === "remnant" ? { remnant: sheet?.remnant } : k === "cut" ? { cut: sheet?.cut } : { cut: sheet?.cut, remnant: sheet?.remnant } });
    onClear(index, k === "remnant" ? { remnant: undefined } : k === "cut" ? { cut: undefined } : { cut: undefined, remnant: undefined });
    diag("process", `Process del: ${k}`, { sheet: index + 1 });
    const m = `Sheet ${index + 1}: ${what[k]} deleted`;
    setMsg(m);
    setAsk(null);
    return m;
  };
  // only where the sheet is still as it was and still without what was deleted (processed again,
  // or its parts moved or the sheet gone since: left as it is now)
  const undoLast = (): string => {
    if (!last) return "Nothing to undo";
    let back = 0;
    for (const t of last) {
      const now = sheets[t.index];
      if (!now || sigOf(now) !== t.sig) continue;
      const patch: Partial<Pick<NestedSheet, "cut" | "remnant">> = {};
      if (t.patch.cut && (!now.cut?.contours.length || (t.after && now.cut === t.after))) patch.cut = t.patch.cut;
      if (t.patch.remnant && !now.remnant) patch.remnant = t.patch.remnant;
      if (!Object.keys(patch).length) continue;
      onClear(t.index, patch);
      back++;
    }
    diag("process", "Process del: undone", { sheets: last.map((t) => t.index + 1), back });
    const m = !back ? "Nothing brought back: the sheets changed since (processed again, or their parts moved)"
      : last.length > 1 ? `${back} of ${last.length} sheets: brought back` : `Sheet ${last[0].index + 1}: brought back`;
    setMsg(m);
    setLast(null);
    return m;
  };
  const whyNot = (k: "remnant" | "cut" | "all" | "every" | "undo"): string | null => {
    if (k === "undo") return last ? null : "nothing deleted to bring back";
    if (k === "every") return withProcess.length ? null : "no sheet is processed";
    if (!sheet) return "no sheet";
    if (k === "cut") return has.cut ? null : `sheet ${index + 1} has no cut path`;
    if (k === "remnant") return has.remnant ? null : `sheet ${index + 1} has no remnant`;
    return has.cut || has.remnant ? null : `sheet ${index + 1} is not processed`;
  };
  const panel = (
    <aside className="mn-parts ac" aria-label="Process del">
      {panelHead(toolProcessDel, "Process del")}
      <div className="ac-body">
        <p className="rule-help ac-help">Sheet {index + 1}{sheet ? ` · ${sheet.material} ${sheet.thicknessMm} mm` : ""}: {has.cut ? "cut path" : "no cut path"}, {has.remnant ? "remnant" : "no remnant"}.</p>
        {/* in the order of Fab's icons: the whole process, of every sheet, the cut path, the remnant, of parts clicked */}
        <div className="pp-actions pd-actions">
          <button type="button" className="btn btn-plain pp-btn is-del pd-btn" disabled={!has.cut && !has.remnant} onClick={() => setAsk("all")}
            title="The cut path and the remnant of this sheet">
            <img src={pdProcess} alt="" draggable={false} /><span>Delete process</span></button>
          <button type="button" className="btn btn-plain pp-btn is-del pd-btn" disabled={!withProcess.length}
            title={withProcess.length ? `The cut path and the remnant of every sheet (${withProcess.length} processed)` : "No sheet is processed"}
            onClick={() => setAsk("every")}><img src={pdAll} alt="" draggable={false} /><span>Delete all process</span></button>
          <button type="button" className="btn btn-plain pp-btn is-del pd-btn" disabled={!has.cut} onClick={() => setAsk("cut")}
            title="The cut path of this sheet (the remnant stays)">
            <img src={pdCut} alt="" draggable={false} /><span>Delete cut path</span></button>
          <button type="button" className="btn btn-plain pp-btn is-del pd-btn" disabled={!has.remnant} onClick={() => setAsk("remnant")}
            title="The remnant of this sheet (the cut path stays)">
            <img src={pdRemnant} alt="" draggable={false} /><span>Delete remnant</span></button>
          <button type="button" className={`btn btn-plain pp-btn is-del pd-btn pd-sel${delSel ? " is-on" : ""}`} aria-pressed={delSel} disabled={!single || !has.cut}
            title={!single ? "Open a sheet (VIEW / EDIT) to delete the cut path of parts on it" : "On: click processed parts to take their cut path away (they are not processed any more); click again to turn it off"}
            onClick={() => setDelSel((v) => !v)}><img src={pdSelected} alt="" draggable={false} /><span>Delete selected</span></button>
        </div>
        <p className="rule-help ac-help">Delete process: the cut path and the remnant both. Works on the sheet that is open, or the sheet selected among all sheets. Delete all process: of every sheet at once. Delete selected (on / off): click parts on the open sheet to take their cut path away (a common cut block's whole).</p>
        {msg && <p className="tech-msg ac-msg" role="status">{msg}</p>}
        {last && (
          <button type="button" className="btn btn-plain pp-btn" title={last.length > 1 ? `${last.length} sheets: bring back what was deleted` : `Sheet ${last[0].index + 1}: bring back what was deleted`}
            onClick={() => { undoLast(); }}>Undo delete{undo.length > 1 ? ` (${undo.length})` : ""}</button>
        )}
      </div>
      {ask && (
        <ConfirmDialog title="Delete?" confirmLabel="Delete" onCancel={() => setAsk(null)} onConfirm={() => go(ask)}>
          {ask === "every"
            ? <>All sheets ({withProcess.length} processed): the cut path and the remnant go. UNDO DELETE in this panel brings them back.</>
            : <>Sheet {index + 1}: {what[ask]} goes. UNDO DELETE in this panel brings it back.</>}
        </ConfirmDialog>
      )}
    </aside>
  );
  return {
    panel, act: go, whyNot, undoLast,
    cut: delSel && single
      ? { picking: true, picked: [], onPick: unprocess, panel, hint: "DELETE SELECTED: click processed parts to take their cut path away. UNDO DELETE brings it back." }
      : { ...quiet, panel, hint: "Process del: delete the remnant, the cut path, or both, of this sheet; DELETE SELECTED: of parts you click." },
  };
}

interface Done { sheet: number; file?: string; error?: string; warn?: string; texts?: { file: string; text: string }[] }

/** NC programs to the browser's downloads, one after another (a browser may ask once to allow several files). */
async function downloadNc(texts: { file: string; text: string }[]) {
  for (const [i, t] of texts.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 400));
    downloadText(t.file, t.text);
  }
}
const secondsOf = (sh: NestedSheet, m: Machine, origin: Origin): { seconds?: number } => {
  try { const t = Math.round(sheetTimeline(sh, m, origin).total); return t > 0 && Number.isFinite(t) ? { seconds: t } : {}; } catch { return {}; }
};
/** What POST PROCESS sent to the machine: the sheets written, pieces per part id on each (times its cut number). */
export interface SentReport { machine: string; all: boolean; sheets: { sheet: number; file: string; parts: Record<string, number>; /** how long the machine cuts it once */ seconds?: number }[] }

/** POST PROCESS: the NC program of one sheet, or of every sheet (one file each: JOBNAME_#). */
export function usePostProcess({ index, single = false, sheets, machine, origin, jobName, needsSave, dirty = false, onSave, onSheet, partName, partOf, onSent, beingCut }: {
  index: number; sheets: NestedSheet[]; machine: Machine; origin: Origin; jobName: string;
  /** the NC programs written (or downloaded): recorded with the saved job as sent to the machine (status API) */
  /** recorded as sent; the old programs moved aside ("Plasma: 6P1.NCP") */
  onSent?: (r: SentReport) => Promise<string[] | undefined> | void;
  /** the sheets an operator began to cut (asked from the server now), sheet number: who and since when; not written again */
  beingCut?: () => Promise<Map<number, string>>;
  /** one sheet open (RESTART HELP: its contours are clicked) */
  single?: boolean;
  /** never saved: asked first (the files are named after the job) */
  needsSave: boolean;
  /** saved before, changed since: saved again before the files are written, without asking */
  dirty?: boolean;
  onSave: () => Promise<boolean>;
  /** a change to a sheet (its pre-pierce) */
  onSheet?: (index: number, patch: Partial<NestedSheet>) => void;
  partName: (sheet: NestedSheet, i: number) => string | undefined;
  /** a job part's name, material and thickness: a sheet with parts of another material or thickness is not post processed */
  partOf?: (partId: string) => { name: string; material: string; thicknessMm: number; path?: string } | undefined;
}): { panel: ReactNode; cut: CutMode } {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ ok: boolean; text: string; list: Done[]; moved?: string[] } | null>(null);
  const [ask, setAsk] = useState<null | { kind: "save"; all: boolean } | { kind: "over"; name: string }>(null);
  const pp = machine.postprocessor;
  const ext = pp?.extension || ".nc";
  const nameOf = (i: number) => ncNameOf(pp, jobName, i + 1);
  // a sheet with pre-pierce and parts processed first by hand: two programs, A (those parts) then B (the rest),
  // the sheet's name with A / B after it (JOB_2 -> JOB_2A, JOB_2B; the nest report says JOB_2 [A-B])
  const programsOf = (i: number, m: Machine = machine): { name: string; half?: ProgramHalf }[] => {
    const sh = sheets[i], n = sh ? prePierceSplit(sh, m) : 0;
    if (!n) return [{ name: nameOf(i) }];
    const a = `${nameOf(i)}A`, b = `${nameOf(i)}B`;
    return [
      { name: a, half: { which: "A", n, note: `Sheet ${i + 1}, 1 of 2, then ${b}` } },
      { name: b, half: { which: "B", n, note: `Sheet ${i + 1}, 2 of 2, same 0,0 as ${a}` } },
    ];
  };
  // RESTART HELP (on / off; Settings → Machines → NC output): a contour clicked on the open sheet -> where the program restarts it
  const [counting, setCounting] = useState(false);
  const [count, setCount] = useState<{ c: CutContour; lines: string[]; bad?: boolean } | null>(null);
  useEffect(() => { setCount(null); }, [index, sheets]);
  const liveSet = useMemo(() => new Set<CutContour>(sheets[index] ? liveContours(sheets[index]) : []), [sheets, index]);
  const countAt = (x: number, y: number, scale: number) => {
    const sh = sheets[index];
    if (!sh?.cut || !pp) return;
    const k = pickContour(sh.cut, liveSet, [x, y], Math.max(1, 12 / scale));
    if (k < 0) { setCount(null); return; }
    const c = sh.cut.contours[k];
    const live = liveContours(sh);
    const at = live.indexOf(c);
    // two programs (pre-pierce, parts first): the one this contour is in
    const progs = programsOf(index), inProg = progs.find((q) => !q.half || (q.half.which === "A" ? at < q.half.n : at >= q.half.n)) ?? progs[0];
    const prog = sheetProgram(sh, machine, origin, inProg.name, (i) => partName(sh, i), inProg.half);
    if ("error" in prog) { setCount({ c, lines: [prog.error], bad: true }); return; }
    const r = runPostprocessor(pp.source, prog);
    if (!r.ok) { setCount({ c, lines: [r.error], bad: true }); return; }
    if (!r.counters) { setCount({ c, lines: [`${pp.name} does not tell where it restarts a contour (GNEZDO's LVD and HACO postprocessors do from this version on: a machine set up before needs its postprocessor loaded again, Settings → Machines → NC output → Replace)`], bad: true }); return; }
    const ni = prog.contours.findIndex((q) => q.cutNo === at);
    const cnt = ni >= 0 ? r.counters[ni] : null;
    if (!cnt) { setCount({ c, lines: ["This contour has no restart point"], bad: true }); return; }
    const what = `${contourKind(c)}${c.inline ? " (inline cut stretch)" : ""} of ${c.parts ? "a common cut block" : partName(sh, c.part) ?? `part ${c.part + 1}`}${inProg.half ? ` · program ${inProg.name}${ext}` : ""}`;
    if (cnt.part === undefined) {
      // a program without counters: the block where the contour starts
      const lines = [what];
      if (cnt.block !== undefined) lines.push(`Block N${cnt.block}   (the rapid to its pierce point)`);
      if (cnt.at) lines.push(`Pierce point X${+cnt.at.x.toFixed(3)} Y${+cnt.at.y.toFixed(3)} from 0,0`);
      lines.push("The program has no restart counters: restart at this block only with the control's own block restart (the moves are incremental, it has to find the position).");
      setCount({ c, lines });
      return;
    }
    const lines = [what, `#530 = ${cnt.part}   (part counter)`, `#529 = ${cnt.contour}   (contour counter)`];
    if ((cnt.contour ?? 1) > 1) lines.push(`From the start of this part's program: #530 = ${cnt.part}, #529 = 1`);
    // the part's other placements (its marking, or its contours cut elsewhere in the order)
    const others = new Set<number>();
    prog.contours.forEach((q, i) => { const o = r.counters![i]; if (o?.part !== undefined && o.part !== cnt.part && q.cutNo !== undefined && !c.parts && !c.inline && live[q.cutNo]?.part === c.part && !live[q.cutNo]?.parts && !live[q.cutNo]?.inline) others.add(o.part); });
    if (others.size) lines.push(`The part is also at #530 = ${[...others].sort((a, b) => a - b).join(", ")} (its marking or other contours)`);
    setCount({ c, lines });
  };
  const filesOf = (i: number, m: Machine = machine) => programsOf(i, m).map((q) => `${q.name}${ext}`);
  const fileOf = (i: number) => filesOf(i).join(", ");
  const folder = foldersOf(machine);
  // pre-pierce of the selected sheet: its Technology row's, or set for this sheet (laser tables have it)
  const sheet = sheets[index];
  const prePierceShown = techColumnsFor(machine.technology).some((g) => g.cols.some((c) => c.key === "prePierce"));
  const row = sheet ? techRowFor(machine.technologies, sheet.material, sheet.thicknessMm)?.row : undefined;
  const tablePierce = !!row?.prePierce;
  const pierceOn = sheet?.prePierce ?? tablePierce;

  const run = async (all: boolean, checked = false, saved = false) => {
    if (busy) return;
    if (!pp) { setDone({ ok: false, text: `${machine.name} has no postprocessor (Settings → Machines → NC output)`, list: [] }); return; }
    if (needsSave && !saved) { setAsk({ kind: "save", all }); return; }
    // saved before: its changes saved again first, so the job and its NC files go together
    if (!needsSave && dirty && !saved) {
      setBusy("Saving the job");
      const ok = await onSave();
      setBusy(null);
      if (!ok) { setDone({ ok: false, text: "Not post processed: the job could not be saved", list: [] }); return; }
      saved = true;
    }
    // one sheet: ask before replacing its file (every sheet: replaced without asking)
    if (!all && !checked && folder.nc.trim() && api.hasServer) {
      let over: string | undefined;
      for (const f of filesOf(index)) if (await api.ncExists(machine.id, f).catch(() => false)) { over = f; break; }
      if (over) { setAsk({ kind: "over", name: over }); return; }
    }
    const list = all ? sheets.map((_, i) => i) : [index];
    const out: Done[] = [];
    setDone(null);
    // a page older than the server (GNEZDO updated since it was opened): not with the old code
    const old = await outdatedPage();
    if (old) { setDone({ ok: false, text: `Not post processed. ${old}`, list: [] }); return; }
    // the machine as it is on the server now (an admin may have changed it on another computer since this
    // page read it): its Technology row and postprocessor are the ones written
    const mRead = (await refreshShared())?.list.find((x) => x.id === machine.id) ?? machine;
    // its values as they can be used (a machine file may have put text or nothing in them: QA R3-17)
    const mNow = checkMachine(mRead);
    if (typeof mNow === "string") { setDone({ ok: false, text: `Not post processed: ${mNow} (Settings → Machines)`, list: [] }); return; }
    const held = await beingCut?.().catch(() => undefined);
    const ppNow = mNow.postprocessor?.source ? mNow.postprocessor : pp;
    for (const i of list) {
      setBusy(`Sheet ${i + 1} of ${sheets.length}`);
      await new Promise((r) => setTimeout(r, 30));   // let the spinner show
      const sh = sheets[i];
      const by = held?.get(i + 1);
      if (by) { out.push({ sheet: i + 1, error: `not written again: ${by}` }); continue; }
      // parts changed to another material or thickness after nesting: the sheet's Technology row is not theirs
      const wrong = partOf ? wrongStock(sh, partOf) : [];
      if (wrong.length) { out.push({ sheet: i + 1, error: wrongStockText(i + 1, sh, wrong.map((k) => partOf!(sh.parts[k].partId)!)) }); continue; }
      // the cut path is still the sheet's: every part processed as it is now, no pierce in a part
      // the tracing and open cut lines as they are now in the database (another browser may have changed them)
      const remarked = await changedMarks(sh);
      const kerfMm = sh.kerfMm ?? gapsFor(mNow, sh.material, sh.thicknessMm).kerfMm;
      const check = checkSheet(sh, (id) => partOf?.(id)?.path, (k) => partName(sh, k) ?? `part ${k + 1}`, remarked,
        { settingsNow: cutSettingsSig(mNow, sh), kerfMm, row: techRowFor(mNow.technologies, sh.material, sh.thicknessMm)?.row ?? null, machine: mNow });
      if (check.errors.length) { out.push({ sheet: i + 1, error: `not post processed: ${check.errors.join("; ")}` }); continue; }
      // one program, or two (pre-pierce with parts processed first: A, then B): all written, or none
      const texts: { file: string; text: string }[] = [];
      let failed: string | undefined;
      for (const q of programsOf(i, mNow)) {
        const prog = sheetProgram(sh, mNow, origin, q.name, (k) => partName(sh, k), q.half);
        if ("error" in prog) { failed = prog.error; break; }
        const r = runPostprocessor(ppNow!.source, prog);
        if (!r.ok) { failed = r.error; break; }
        texts.push({ file: `${q.name}${ext}`, text: r.text });
      }
      if (failed) { out.push({ sheet: i + 1, error: failed }); continue; }
      const notes = [...check.warns, ...(texts.length > 1 ? ["two programs (pre-pierce, parts processed first): run A, then B with the same 0,0"] : [])];
      const warn = notes.length ? notes.join("; ") : undefined;
      try {
        const files: string[] = [];
        for (const f of texts) files.push(await saveNcFile(machine, f.file, f.text));
        out.push({ sheet: i + 1, file: files.join(", "), texts, ...(warn ? { warn } : {}) });
      } catch (e) { out.push({ sheet: i + 1, error: (e as Error).message }); }
    }
    setBusy(null);
    const good = out.filter((d) => d.file).length;
    const sentP = onSent && good ? onSent({
      machine: machine.id, all,
      sheets: out.filter((d) => d.file).map((d) => ({ sheet: d.sheet, file: filesOf(d.sheet - 1, mNow).join(", "), parts: countsOf([sheets[d.sheet - 1]]), ...secondsOf(sheets[d.sheet - 1], mNow, origin) })),
    }) : undefined;
    // the programs this job's sheets had before (another machine, or a sheet no longer there): moved aside
    const moved = (await Promise.resolve(sentP).catch(() => undefined)) ?? undefined;
    diag("process", `Post process: ${good} of ${out.length}`, { job: jobName, errors: out.filter((d) => d.error).map((d) => `${d.sheet}: ${d.error}`) });
    setDone({ ok: good === out.length, text: good === out.length ? `POST PROCESS successful: ${good} NC ${good === 1 ? "file" : "files"}${out.some((d) => d.warn) ? " (check the notes below)" : ""}` : `${good} of ${out.length} written`, list: out, ...(moved?.length ? { moved } : {}) });
  };

  // server: the programs written to the NC folder can also be downloaded (to carry on a USB stick);
  // the desktop writes them on this PC already, and a machine with no folder downloads them anyway
  const canDownload = !desktop.on && api.hasServer && !!folder.nc.trim();

  const panel = (
    <aside className="mn-parts ac" aria-label="Post process">
      {panelHead(toolPostProcess, "Post process")}
      <div className="ac-body">
        {prePierceShown && sheet && (
          <div className="pp-pierce">
            <label className="chk">
              <input type="checkbox" checked={pierceOn} disabled={!row || !onSheet}
                onChange={(e) => onSheet?.(index, { prePierce: e.target.checked === tablePierce ? undefined : e.target.checked })} />
              Pre-pierce <span className="pp-pierce-of">sheet {index + 1}</span>
            </label>
            <span className="rule-help">{!row ? "No Technology row for this sheet" : sheet.prePierce === undefined ? `As the Technology table: ${tablePierce ? "on" : "off"}` : `Changed for this sheet · table: ${tablePierce ? "on" : "off"}`}</span>
          </div>
        )}
        <div className="pp-actions">
          <button type="button" className="btn btn-primary pp-btn" disabled={!!busy || !sheets.length} onClick={() => void run(false)}
            title={`Sheet ${index + 1}: ${fileOf(index)} (asks before replacing it)`}><SheetsIcon n={1} />Post process selected sheet</button>
          <button type="button" className="btn btn-primary pp-btn" disabled={!!busy || !sheets.length} onClick={() => void run(true)}
            title="Every sheet, one file each (files of the same name are replaced)"><SheetsIcon n={3} />Post process all sheets</button>
        </div>
        {pp?.restartHelp && (
          <div className="pp-count">
            <button type="button" className={`btn btn-plain pp-btn${counting ? " is-on" : ""}`} aria-pressed={counting} disabled={!single}
              title={single ? "On: click a contour on the sheet: where the program restarts it (LVD: the counters #530 the part, #529 the contour in it; HACO: the block N and the pierce point)" : "Open a sheet first"}
              onClick={() => { setCounting(!counting); setCount(null); }}>Restart help</button>
            {counting && !count && <p className="rule-help">Click a contour on the sheet.</p>}
            {count && (
              <div className={`pp-done pp-counters${count.bad ? " is-bad" : ""}`} role="status">
                {count.lines.map((l, i) => (i === 0 ? <b key={i}>{l}</b> : <div key={i} className={/^#5/.test(l) ? "pp-cnt" : "pp-cnt-note"}>{l}</div>))}
              </div>
            )}
          </div>
        )}
        <dl className="pp-info">
          <dt>Postprocessor</dt><dd>{pp ? pp.name : <em>none (Settings → Machines → NC output)</em>}</dd>
          <dt>Files</dt><dd>{sheets.length <= 1 ? fileOf(0) : sheets.length === 2 ? `${fileOf(0)}, ${fileOf(1)}` : `${fileOf(0)} … ${fileOf(sheets.length - 1)}`}</dd>
          <dt>To</dt><dd>{folder.nc.trim() ? folder.nc : folder.ncDownload ? "downloaded in the browser" : <em>no NC folder (Settings → Machines → Folders)</em>}</dd>
        </dl>
        {busy && <p className="tech-msg ac-msg" role="status"><span className="pp-spin" aria-hidden="true" /> Post processing… {busy}</p>}
        {done && (
          <div className={`pp-done${done.ok ? "" : " is-bad"}`} role="status">
            <b>{done.text}</b>
            <ul>{done.list.map((d) => <li key={d.sheet} className={d.error ? "is-bad" : d.warn ? "is-warn" : ""}>Sheet {d.sheet}: {d.error ?? d.file}
              {canDownload && d.texts && <> <button type="button" className="pp-dl" title={`Download ${d.texts.map((t) => t.file).join(", ")} (e.g. for a USB stick)`}
                onClick={() => void downloadNc(d.texts!)}>Download</button></>}
              {d.warn && <><br /><span className="pp-warn">Check: {d.warn}</span></>}</li>)}</ul>
            {done.moved && <p className="pp-moved">Old programs of this job moved to the &quot;replaced&quot; subfolder: {done.moved.join(", ")}</p>}
            {canDownload && done.list.filter((d) => d.texts).length > 1 && (
              <button type="button" className="btn btn-plain pp-btn pp-dl-all" title="Every NC file written, to the browser's downloads (e.g. for a USB stick); the browser may ask once to allow several files"
                onClick={() => void downloadNc(done.list.flatMap((d) => d.texts ?? []))}>Download all NC files</button>
            )}
          </div>
        )}
        <p className="rule-help ac-help">Selected sheet: the sheet open, or the one selected among all sheets. A sheet needs its cut path (Auto cut); its remnant&apos;s cuts come last. With pre-pierce on and parts processed first (Selected parts), a sheet is two programs: A with those parts (pierced, marked and cut first), then B with the rest; run both with the same 0,0.</p>
      </div>
      {busy && createPortal(<div className="pp-overlay" role="progressbar" aria-label="Post processing"><span className="pp-spin is-big" /><b>Post processing…</b><span>{busy}</span></div>, document.body)}
      {ask?.kind === "save" && (
        <ConfirmDialog title="Save the job first?" confirmLabel="Save and post process" onCancel={() => setAsk(null)}
          onConfirm={() => { const all = ask.all; setAsk(null); void onSave().then((ok) => { if (ok) void run(all, false, true); }); }}>
          The NC files are named after the job, so it is saved first.
        </ConfirmDialog>
      )}
      {ask?.kind === "over" && (
        <ConfirmDialog title="Replace the NC file?" confirmLabel="Replace" onCancel={() => setAsk(null)}
          onConfirm={() => { setAsk(null); void run(false, true, true); }}>
          {ask.name} is in the NC folder already. Replace it?
        </ConfirmDialog>
      )}
    </aside>
  );
  const counter = counting && single && !!pp?.restartHelp;
  return {
    panel,
    cut: {
      ...quiet, panel,
      ...(counter ? { onPoint: countAt, cursor: "pointer" } : {}),
      ...(counter && count ? { glow: { all: new Set([count.c]) } } : {}),
      hint: counter ? "RESTART HELP: click a contour: where the program restarts it (LVD: #530 and #529)." : "Post process: the NC programs of the sheet or of all sheets.",
    },
  };
}

/** The post process buttons' icon: one sheet lying flat, or a stack of them (all sheets). */
function SheetsIcon({ n }: { n: 1 | 3 }) {
  // the design's icon: a grey plate lying flat in a white tile; all sheets: three plates, each one further
  // back (7 right, 3 up), a white gap around the one in front of it
  const plate = (x: number, y: number) => `M${x + 7.5} ${y}h18l-7.5 16.5h-18z`;
  const plates: [number, number][] = n === 1 ? [[13.5, 9.5]] : [[19, 6.5], [12, 9.5], [5, 12.5]];
  return (
    <svg className="pp-btn-icon" width="38" height="26" viewBox="0 0 50 34" aria-hidden="true">
      <rect x="1" y="1" width="48" height="32" rx="5" fill="#fff" stroke="#1f2a2c" strokeWidth="1.6" />
      {plates.map(([x, y], k) => (
        <g key={k}>
          {k > 0 && <path d={plate(x, y)} fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />}
          <path d={plate(x, y)} fill="#c3c6c6" stroke="#111" strokeWidth="1.3" strokeLinejoin="miter" />
        </g>
      ))}
    </svg>
  );
}
