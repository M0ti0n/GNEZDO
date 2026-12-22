import { outdatedPage, refreshShared } from "../job/freshSettings";
import { useEffect, useMemo, useState, type ReactNode, useRef } from "react";
import type { JobPart } from "../api/types";
import { CUT_RULES, handEdited, keepHandEdits, liveContours, loopProblem, loopSpecOf, processSheet, sheetCommonBlocks, type CommonOrder, type CutRule, type CutWhat } from "../job/cutPath";
import { LOOP_MAX_DEG, LOOP_MIN_DEG } from "../job/loopCorners";
import { contoursCross } from "../job/cutCheck";
import { techRowFor } from "../job/technology";
import { diag } from "../job/diag";
import { checkMachine, gapsFor, machineCan, type Machine, type Origin } from "../job/machine";
import { partColor, type NestedSheet, type ProcessChoices } from "../job/nest";
import { wrongStock, wrongStockText } from "../job/stock";
import { ConfirmDialog } from "./ConfirmDialog";
import type { CutMode } from "./ManualNest";
import toolAutoCut from "../shell/jobtools/tool-autoCut.png";

// Process -> Auto cut (after Fab's layout): the sheet with the AUTO CUT panel on the right. Select
// mode: every sheet, the shown sheet, or parts picked one by one (all of them / only their tracing /
// only their holes) in the order clicked; PROCESS works the cut path out. Picked parts are faded with a
// glow; processed parts lose their fill and show their cut and trace lines with the leads.

export type SelectMode = "multi" | "sheet" | "parts" | "trace" | "internal";

const MODES: { id: SelectMode; label: string; hint: string }[] = [
  { id: "multi", label: "Multi sheet", hint: "Every sheet of the solution (asks to save the job first if it was never saved). Parts processed before with Selected parts stay first, in their order; the rest comes after them" },
  { id: "sheet", label: "Selected sheet", hint: "Only the sheet shown. Parts processed before with Selected parts stay first, in their order; the rest comes after them" },
  { id: "parts", label: "Selected parts", hint: "SELECT, then click the parts in the order to cut them" },
  { id: "trace", label: "Trace", hint: "Only the tracing of the picked parts, in the order picked" },
  { id: "internal", label: "Cut internal", hint: "Only the insides of the picked parts (holes, windows, tracing, open cuts), in the order picked: no outlines, nothing else of the sheet. For a part whose outline is the sheet's edge, or a program that adds forgotten holes. Any other mode deletes it" },
];

const RULE_KEY = "gnezdo.cutRule";
/** The order picked under AUTO CUT last (kept in this browser). */
const LOOP_KEY = "gnezdo.cut.loopCorners";
/** Common cut → Grid / Snake picked last (kept in this browser). */
const COMMON_KEY = "gnezdo.cut.commonOrder";

/** Common cut's two ways, drawn small: lines across the block / a path row by row. */
const GRID_ICON = (
  <svg viewBox="0 0 44 30" width="44" height="30" aria-hidden="true">
    <rect x="2" y="2" width="40" height="26" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".35" />
    <path d="M2 15H42M15.3 2V28M28.6 2V28" fill="none" stroke="#c2410c" strokeWidth="2" />
    <path d="M38 12.5l4 2.5-4 2.5M12.8 6l2.5-4 2.5 4" fill="none" stroke="#c2410c" strokeWidth="1.4" />
  </svg>
);
const SNAKE_ICON = (
  <svg viewBox="0 0 44 30" width="44" height="30" aria-hidden="true">
    <path d="M2 2H42V28H2Z M15.3 2V28M28.6 2V28M2 15H42" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".35" />
    <path d="M2 2V15H15.3V2H28.6V15H42" fill="none" stroke="#1c7ed6" strokeWidth="2" />
    <path d="M42 15V28H28.6V15M28.6 28H15.3V15M15.3 28H2V15" fill="none" stroke="#2f9e44" strokeWidth="2" />
    <path d="M39.5 25.5l2.5 3 2.5-3" fill="none" stroke="#2f9e44" strokeWidth="1.4" />
  </svg>
);
export const loadRule = (): CutRule => { try { const r = localStorage.getItem(RULE_KEY); return CUT_RULES.some((x) => x.id === r) ? (r as CutRule) : "bottomTop"; } catch { return "bottomTop"; } };

type PartRef = { path: string; areaMm2: number; name: string; no?: number };

/** A gear outline with a hole (for the PROCESS button: two gears in mesh). */
function gear(cx: number, cy: number, r: number, teeth: number, phase: number, hole: number): string {
  const pts: string[] = [];
  const tip = r, root = r * 0.74;
  for (let k = 0; k < teeth * 4; k++) {
    const a = phase + (k / (teeth * 4)) * 2 * Math.PI;
    const rr = k % 4 === 0 || k % 4 === 1 ? tip : root;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  const h = `M${cx + hole} ${cy}a${hole} ${hole} 0 1 0 ${-2 * hole} 0a${hole} ${hole} 0 1 0 ${2 * hole} 0Z`;
  return `M${pts.join("L")}Z${h}`;
}
export const GEAR_BIG = gear(14, 18, 12.5, 10, 0, 4);
export const GEAR_SMALL = gear(30.5, 9.5, 8.5, 7, Math.PI / 7, 2.8);

/**
 * The AUTO CUT panel and what it does: shown beside the sheets (several sheets: the shown one is the
 * selected card; parts are picked in the one-sheet view) or beside one sheet. `cut` goes to that sheet's
 * view (ManualNest) for the picking and the look of picked parts.
 */
export function useAutoCut({ choices, onChoices, index, single, sheets, jobParts, parts, machine, origin, onCut, needsSave, onSave }: {
  /** what Process is set to for the solution (kept with the job; not set yet: this browser's last) and a change to it */
  choices?: ProcessChoices;
  onChoices?: (patch: Partial<ProcessChoices>) => void;
  /** the sheet shown or selected */
  index: number;
  /** one sheet shown (parts can be picked) */
  single: boolean;
  sheets: NestedSheet[]; jobParts: JobPart[]; parts: Map<string, PartRef>;
  machine: Machine; origin: Origin;
  /** a sheet's new cut path */
  onCut: (index: number, cut: NestedSheet["cut"]) => void;
  /** the job was never saved: Multi sheet saves it first */
  needsSave: boolean;
  onSave: () => Promise<boolean>;
}): {
  panel: ReactNode; cut: CutMode;
  /** Auto cut with the settings as they are (a key or a pie): every sheet, or the sheet shown or selected; its note.
   *  Parts changed by hand are kept; a job never saved is saved first. */
  quick: (scope: "multi" | "sheet") => Promise<string>;
  busy: boolean;
} {
  const sheet = sheets[index] ?? { parts: [] } as unknown as NestedSheet;
  const [mode, setMode] = useState<SelectMode>("multi");
  // the cut rule and Loop corners: the job's (QA R3-10); a job not processed yet: what this browser used last
  const [ruleHere, setRuleState] = useState<CutRule>(loadRule);
  const ruleJob = choices?.rule;
  const rule: CutRule = ruleJob && CUT_RULES.some((x) => x.id === ruleJob) ? ruleJob : ruleHere;
  const setRule = (r: CutRule) => { setRuleState(r); try { localStorage.setItem(RULE_KEY, r); } catch { /* not kept */ } onChoices?.({ rule: r }); };
  const [skipTrace, setSkipTrace] = useState(false);
  const [loopHere, setLoopState] = useState(() => { try { return localStorage.getItem(LOOP_KEY) === "1"; } catch { return false; } });
  const loopCorners = choices?.loopCorners ?? loopHere;
  const setLoopCorners = (v: boolean) => { setLoopState(v); try { localStorage.setItem(LOOP_KEY, v ? "1" : "0"); } catch { /* not kept */ } onChoices?.({ loopCorners: v }); };
  // Common cut → Grid / Snake: the job's; a job not processed yet: what this browser used last (snake)
  const [commonHere, setCommonState] = useState<CommonOrder>(() => { try { return localStorage.getItem(COMMON_KEY) === "grid" ? "grid" : "snake"; } catch { return "snake"; } });
  const commonOrder: CommonOrder = choices?.commonOrder ?? commonHere;
  const setCommonOrder = (v: CommonOrder) => { setCommonState(v); try { localStorage.setItem(COMMON_KEY, v); } catch { /* not kept */ } onChoices?.({ commonOrder: v }); };
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [noTrace, setNoTrace] = useState<Set<number>>(new Set());
  const [msg, setMsgState] = useState<{ text: string; bad?: boolean } | null>(null);
  const setMsg = setMsgState;
  const [busy, setBusy] = useState(false);
  const [askSave, setAskSave] = useState(false);
  const [askHand, setAskHand] = useState<{ n: number; saved: boolean } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  /** the row chosen in the list (part index), moved by Up / Down */
  const [rowSel, setRowSel] = useState<number | null>(null);
  const byPart = useMemo(() => new Map(jobParts.map((jp) => [jp.part.id, jp])), [jobParts]);
  const paths = useMemo(() => new Map([...parts].map(([id, r]) => [id, r.path])), [parts]);
  const picks = mode === "parts" || mode === "trace" || mode === "internal";
  // Common cut: the blocks on the sheets Process works on now (none: Grid / Snake grayed out)
  const [blocks, setBlocks] = useState<{ blocks: number; parts: number; grids: number } | null>(null);
  useEffect(() => {
    let live = true;
    const list = mode === "multi" ? sheets : sheets[index] ? [sheets[index]] : [];
    void Promise.all(list.map((sh) => sheetCommonBlocks(sh, paths, machine).catch(() => ({ blocks: 0, parts: 0, grids: 0 }))))
      .then((rs) => {
        if (!live) return;
        const n = rs.reduce((a, r) => ({ blocks: a.blocks + r.blocks, parts: a.parts + r.parts, grids: a.grids + r.grids }), { blocks: 0, parts: 0, grids: 0 });
        // the same as shown: no new render (a parent giving new sheets each render would loop: React #185)
        setBlocks((b) => (b && b.blocks === n.blocks && b.parts === n.parts && b.grids === n.grids ? b : n));
      });
    return () => { live = false; };
  }, [mode, index, sheets, paths, machine]);
  // another sheet or mode: a fresh pick
  useEffect(() => { setPicked([]); setPicking(false); setNoTrace(new Set()); }, [index, mode]);
  useEffect(() => { if (!picks || !single) setPicking(false); }, [picks, single]);

  const nameOf = (i: number) => { const p = sheet.parts[i]; return p ? byPart.get(p.partId)?.part.name ?? parts.get(p.partId)?.name ?? p.partId : "?"; };
  const pick = (i: number) => setPicked((l) => (l.includes(i) ? l.filter((x) => x !== i) : [...l, i]));
  const move = (from: number, to: number) => setPicked((l) => {
    if (to < 0 || to >= l.length || from === to) return l;
    const n = l.slice();
    const [x] = n.splice(from, 1);
    n.splice(to, 0, x);
    return n;
  });

  const told = useRef("");
  const modeNow = mode;
  const run = async (saved = false, hand?: "keep" | "redo", only?: "multi" | "sheet") => {
    // a quick run (a key) works on its own scope, whatever the panel is set to
    const mode: SelectMode = only ?? modeNow;
    const picks = mode === "parts" || mode === "trace" || mode === "internal";
    const setMsg = (m: { text: string; bad?: boolean } | null) => { told.current = m?.text ?? ""; setMsgState(m); };
    if (busy) return;
    if (mode === "multi" && needsSave && !saved) { setAskSave(true); return; }
    // the whole sheet again: parts changed by hand (joints, breaks, leads, inline cuts) kept, or made again?
    const whole = mode === "multi" || mode === "sheet";
    if (whole && !hand) {
      const n = (mode === "multi" ? sheets : [sheets[index]]).reduce((t, sh) => t + (sh?.cut ? liveContours(sh).filter(handEdited).length : 0), 0);
      if (n) { setAskHand({ n, saved }); return; }
    }
    if (picks && !picked.length) { setMsg({ text: "Pick the parts first: SELECT, then click them in the order to cut them", bad: true }); return; }
    if (mode === "trace" && !machineCan(machine, "trace")) { setMsg({ text: `${machine.name} does not trace (Settings → Machines → What it cuts)`, bad: true }); return; }
    // parts of another material or thickness than their sheet (changed after nesting): not processed
    for (const i of mode === "multi" ? sheets.map((_, k) => k) : [index]) {
      const sh = sheets[i];
      const wrong = wrongStock(sh, (id) => byPart.get(id)?.part);
      if (wrong.length) {
        setMsg({ text: `Not processed. ${wrongStockText(i + 1, sh, wrong.map((k) => byPart.get(sh.parts[k].partId)!.part))}`, bad: true });
        return;
      }
    }
    setBusy(true);
    setMsg(null);
    try {
      const what: CutWhat = mode === "trace" ? "trace" : mode === "internal" ? "internal" : "all";
      const list = mode === "multi" ? sheets.map((_, i) => i) : [index];
      let contours = 0, metres = 0, fitted = 0, tight = 0, keptFirst = 0, inside = 0, loops = 0, noLoopRow = "";
      // a page older than the server (GNEZDO updated since it was opened) would make the cut path with old code
      const old = await outdatedPage();
      if (old) { setMsg({ text: `Not processed. ${old}`, bad: true }); return; }
      // the machine as it is on the server now (an admin may have changed it on another computer)
      const mRead = (await refreshShared())?.list.find((x) => x.id === machine.id) ?? machine;
      // its values as they can be used (a machine file may have put text or nothing in them: QA R3-17)
      const mNow = checkMachine(mRead);
      if (typeof mNow === "string") { setMsg({ text: `Not processed: ${mNow} (Settings → Machines)`, bad: true }); return; }
      const crossed = new Set<string>();
      for (const i of list) {
        const sh = sheets[i];
        for (const p of sh.parts) { const path = paths.get(p.partId); if (path && contoursCross(path)) crossed.add(p.partId); }
        const { leadFit, keptFirst: kf, insideAdded: ia, ...cut } = await processSheet({
          sheet: sh, paths, machine: mNow, origin, rule, what,
          parts: picks ? picked : null, ordered: picks,
          traceOf: (k) => (picks ? !noTrace.has(k) : !skipTrace),
          loopCorners: what !== "trace" && loopCorners,
          commonOrder,
        });
        if (loopCorners && what !== "trace") {
          if (cut.loops) loops += cut.contours.reduce((a, c) => a + (c.loops?.length ?? 0), 0);
          else {
            const spec = loopSpecOf(techRowFor(mNow.technologies, sh.material, sh.thicknessMm)?.row);
            const small = loopProblem(spec, sh.kerfMm ?? gapsFor(mNow, sh.material, sh.thicknessMm).kerfMm ?? 0);
            noLoopRow = small ? `${small} (${sh.material} ${sh.thicknessMm} mm)` : `no loop radius in the Technology table (${sh.material} ${sh.thicknessMm} mm)`;
          }
        }
        fitted += leadFit?.fitted ?? 0; tight += leadFit?.tight ?? 0; keptFirst += kf ?? 0; inside += ia ?? 0;
        // (kept: made with the same settings only; settings changed since, Post process asks for them again)
        onCut(i, hand === "keep" ? keepHandEdits(sh, cut) : cut);
        const live = liveContours({ ...sh, cut });
        contours += live.length;
        metres += live.reduce((s, c) => s + c.pts.reduce((a, p, k) => (k ? a + Math.hypot(p[0] - c.pts[k - 1][0], p[1] - c.pts[k - 1][1]) : 0), 0), 0) / 1000;
      }
      // what it was processed with, kept with the job (the next one processing it gets the same)
      if (choices?.rule !== rule || choices?.loopCorners !== loopCorners || choices?.commonOrder !== commonOrder) onChoices?.({ rule, loopCorners, commonOrder });
      diag("process", `Auto cut: ${mode}, ${rule}`, { sheets: list.length, contours, loopCorners });
      // leads that did not fit between the parts as the Technology table has them
      const fit = [
        fitted ? `${fitted} ${fitted === 1 ? "lead" : "leads"} moved or shortened to stay clear of other parts and the sheet edge` : "",
        tight ? `${tight} ${tight === 1 ? "lead has" : "leads have"} no room: check ${tight === 1 ? "it" : "them"} (Lead in / out), or nest with a bigger part gap` : "",
      ].filter(Boolean).join("; ");
      const kept = keptFirst ? `. ${keptFirst} ${keptFirst === 1 ? "part" : "parts"} processed before with Selected parts kept first, in that order; the rest after ${keptFirst === 1 ? "it" : "them"} (Process del clears them to start over)` : "";
      const ins = inside ? `. ${inside} ${inside === 1 ? "part lying" : "parts lying"} in a hole of the selected parts processed with them, cut before ${inside === 1 ? "the part it lies" : "the parts they lie"} in` : "";
      const loopText = !loopCorners || what === "trace" ? ""
        : noLoopRow ? `. No loop corners: ${noLoopRow}`
        : `. ${loops} loop ${loops === 1 ? "corner" : "corners"}`;
      const crossNames = [...crossed].map((id) => byPart.get(id)?.part.name ?? id);
      const cross = crossNames.length ? `. ${crossNames.slice(0, 3).join(", ")}${crossNames.length > 3 ? ` and ${crossNames.length - 3} more` : ""}: contours of the drawing cross each other, the cut is wrong there (Post process refuses it): fix the drawing (Import 2D) and replace the part` : "";
      setMsg({ text: `${list.length > 1 ? `${list.length} sheets` : `Sheet ${index + 1}`}: ${contours} contours, ${metres.toFixed(1)} m of cut${kept}${ins}${fit ? `. ${fit}` : ""}${loopText}${cross}`, bad: tight > 0 || !!noLoopRow || !!cross });
      if (picks) { setPicked([]); setPicking(false); }
    } catch (e) {
      setMsg({ text: `Not processed: ${(e as Error).message}`, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const quick = async (scope: "multi" | "sheet"): Promise<string> => {
    if (busy) return "Auto cut is running";
    if (scope === "multi" && needsSave && !(await onSave())) return "Auto cut: the job is not saved (Save it first)";
    told.current = "";
    await run(true, "keep", scope);
    return told.current ? `Auto cut, ${scope === "multi" ? "all sheets" : "the sheet"}: ${told.current}` : "Auto cut done";
  };

  const canTrace = machineCan(machine, "trace");
  const loopRow = sheet?.material ? loopSpecOf(techRowFor(machine.technologies, sheet.material, sheet.thicknessMm)?.row) : null;
  const loopSmall = loopRow && sheet?.material ? loopProblem(loopRow, sheet.kerfMm ?? gapsFor(machine, sheet.material, sheet.thicknessMm).kerfMm ?? 0) : null;
  // Selected parts and Cut internal: per part, its tracing too or not
  const withTrace = mode === "parts" || mode === "internal";
  const partNo = (i: number) => { const p = sheet.parts[i]; return p ? byPart.get(p.partId)?.no : undefined; };
  const panel = (
    <aside className="mn-parts ac" aria-label="Auto cut">
      <header className="sol-head ac-head"><span className="itool-box ac-icon-sm" aria-hidden="true"><img src={toolAutoCut} alt="" draggable={false} /></span><h2>Auto cut</h2></header>
      <div className="ac-body">
        <div className="ac-top">
          <div className="ac-main">
            <label className="ac-field"><span>Select mode</span>
              <select className="field" value={mode} title={MODES.find((m) => m.id === mode)?.hint}
                onChange={(e) => { setMode(e.target.value as SelectMode); setMsg(null); }}>
                {MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-primary ac-process" disabled={busy} onClick={() => void run()}>
              <svg viewBox="0 0 40 32" width="30" height="24" aria-hidden="true">
                <path d={GEAR_BIG} fill="currentColor" fillRule="evenodd" />
                <path d={GEAR_SMALL} fill="currentColor" fillRule="evenodd" />
              </svg>
              {busy ? "Working…" : "Process"}
            </button>
          </div>
        </div>
        {mode !== "trace" && (
          <label className="chk ac-loops" title={`At each sharp corner (the part's angle ${LOOP_MIN_DEG}°–${LOOP_MAX_DEG}°) the cut goes on past the corner, loops round in the scrap and comes back in along the next edge, so the corner stays sharp. The lead-out, radius and lead-in are the Technology table's (Loop corners${loopRow ? `: ${loopRow.outMm} / R ${loopRow.rMm} / ${loopRow.inMm} mm` : ": not set for this sheet"}). Only where the loop stays clear of the part, the other parts (the kerf between) and the sheet's edge`}>
            <input type="checkbox" checked={loopCorners} onChange={(e) => setLoopCorners(e.target.checked)} /> Loop corners
            {loopCorners && !loopRow && <span className="ac-loops-warn"> (no loop radius in the Technology table)</span>}
            {loopCorners && loopSmall && <span className="ac-loops-warn" title={loopSmall}> (loop smaller than the kerf)</span>}
          </label>
        )}
        {!picks && (<>
          <label className="ac-field"><span>Path generation rule</span>
            <select className="field" value={rule} title={CUT_RULES.find((r) => r.id === rule)?.hint} onChange={(e) => setRule(e.target.value as CutRule)}>
              {CUT_RULES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
          <label className="chk" title={canTrace ? undefined : `${machine.name} does not trace`}>
            <input type="checkbox" checked={skipTrace || !canTrace} disabled={!canTrace} onChange={(e) => setSkipTrace(e.target.checked)} /> Skip trace lines</label>
          {(() => {
            const on = !!blocks?.blocks;
            const text = !blocks ? "…" : !on ? "none on this sheet" : `${blocks.blocks} ${blocks.blocks === 1 ? "block" : "blocks"} · ${blocks.parts} parts`;
            return (
              <div className={`ac-cc${on ? "" : " is-off"}`} aria-label="Common cut">
                <div className="ac-cc-h"><span>Common cut</span><span className="ac-cc-n">{text}</span></div>
                <div className="seg ac-cc-seg" role="radiogroup" aria-label="How common cut blocks are cut">
                  <button type="button" role="radio" aria-checked={commonOrder === "grid"} className={commonOrder === "grid" ? "is-on" : ""} disabled={!on} onClick={() => setCommonOrder("grid")}
                    title="Holes, then straight lines across the whole block, the outline last. Fastest (thick plate)">{GRID_ICON}<span>GRID</span></button>
                  <button type="button" role="radio" aria-checked={commonOrder === "snake"} className={commonOrder === "snake" ? "is-on" : ""} disabled={!on} onClick={() => setCommonOrder("snake")}
                    title="Row by row: the row's holes, then one path through the row that frees the parts one by one; the next row back the other way. Slower, more accurate (thin sheet, small parts)">{SNAKE_ICON}<span>SNAKE</span></button>
                </div>
                <p className="rule-help">{!on ? "No parts joined by common cut here: nothing to choose."
                  : commonOrder === "snake"
                    ? <><b>Snake:</b> row by row: the row&apos;s holes, then one path through the row that frees the parts one by one; the next row back the other way (triangles, hexagons and other straight-edged parts: the near side first, then the lines inside the row, the line shared with the next row last; nothing is cut loose before its parts, and each path starts in a kerf already cut where it can). The rows follow the Path generation rule: Bottom to top, rows from the bottom; Left to right, columns from the left (the others alike); Shortest distance and Smallest to biggest: along the block's longer side, from where the head is. Cut on the kerf as nested (no compensation by the control).{blocks && blocks.grids < blocks.blocks ? ` Only parts with straight sides: ${blocks.blocks - blocks.grids} of ${blocks.blocks} ${blocks.blocks === 1 ? "block is" : "blocks are"} cut as a grid.` : ""}</>
                    : <><b>Grid:</b> holes, then straight lines across the whole block, the outline last. Fastest (thick plate).</>}</p>
              </div>
            );
          })()}
          <p className="rule-help ac-help">Always: tracing, holes, then the outline; parts in another part&apos;s hole first.{" "}
            {machine.cutOrder?.bigLast === false ? "" : "Big parts last (Machine → Cut order). "}Then {CUT_RULES.find((r) => r.id === rule)?.label.toLowerCase()}.
            {" "}The cut rule, Loop corners and Common cut are kept with the job: whoever processes it next gets the same.</p>
        </>)}
        {picks && (<>
          <div className="ac-pickbar">
            <button type="button" className={`btn btn-plain${picking ? " is-on" : ""}`} aria-pressed={picking} disabled={!single} onClick={() => setPicking((v) => !v)}
              title={single ? "On: click a part on the sheet to pick it, click it again to take it out" : "Open a sheet (VIEW / EDIT) to pick its parts"}>Select</button>
            <button type="button" className="btn btn-plain ac-clear" disabled={!picked.length} onClick={() => { setPicked([]); setNoTrace(new Set()); setRowSel(null); }}>Clear all</button>
          </div>
          <div className="ac-list pane-scroll">
            <div className="ac-table">
              <div className={`ac-headrow${withTrace ? " has-trace" : ""}`}><span /><span>Part</span>{withTrace && <span>Trace</span>}</div>
              {picked.map((i, k) => {
                const no = partNo(i);
                const c = no !== undefined ? partColor(no) : null;
                return (
                  <div key={k} className={`ac-row${withTrace ? " has-trace" : ""}`}>
                    {/* the place in the cut order: stays where it is when the parts are dragged */}
                    <span className="ac-no" style={c ? { color: c.stroke, borderColor: c.stroke } : undefined}>{k + 1}</span>
                    <span className={`ac-name${rowSel === i ? " is-sel" : ""}${dragFrom === k ? " is-drag" : ""}`} draggable title={nameOf(i)}
                      onClick={() => setRowSel(i)}
                      onDragStart={(e) => { setDragFrom(k); setRowSel(i); e.dataTransfer.effectAllowed = "move"; }}
                      onDragOver={(e) => { e.preventDefault(); if (dragFrom !== null && dragFrom !== k) { move(dragFrom, k); setDragFrom(k); } }}
                      onDragEnd={() => setDragFrom(null)}>{nameOf(i)}</span>
                    {withTrace && (
                      <input type="checkbox" className="ac-trace" checked={canTrace && !noTrace.has(i)} disabled={!canTrace} aria-label={`Trace ${nameOf(i)}`}
                        title={canTrace ? "Cut its tracing too" : `${machine.name} does not trace`}
                        onChange={() => setNoTrace((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                    )}
                  </div>
                );
              })}
              {!picked.length && <p className="ac-empty">{!single ? `Open a sheet (VIEW / EDIT) to pick its parts. Sheet ${index + 1} is selected.` : picking ? "Click the parts on the sheet in the order to cut them." : "Press SELECT, then click the parts on the sheet."}</p>}
            </div>
          </div>
          <div className="ac-pickbar">
            <button type="button" className="btn btn-plain" disabled={rowSel === null || picked.indexOf(rowSel) <= 0}
              onClick={() => rowSel !== null && move(picked.indexOf(rowSel), picked.indexOf(rowSel) - 1)} title="The part chosen in the list one place earlier">▲ Up</button>
            <button type="button" className="btn btn-plain" disabled={rowSel === null || picked.indexOf(rowSel) < 0 || picked.indexOf(rowSel) === picked.length - 1}
              onClick={() => rowSel !== null && move(picked.indexOf(rowSel), picked.indexOf(rowSel) + 1)} title="The part chosen in the list one place later">▼ Down</button>
          </div>
        </>)}
        {msg && <p className={`tech-msg ac-msg${msg.bad ? " is-bad" : ""}`} role="status">{msg.text}</p>}
      </div>
    </aside>
  );


  const dialog = <>
    {askSave && (
      <ConfirmDialog title="Save the job first?" confirmLabel="Save and process" onCancel={() => setAskSave(false)}
        onConfirm={() => { setAskSave(false); void onSave().then((ok) => { if (ok) void run(true); }); }}>
        Multi sheet processes every sheet of the solution: the job is saved first, so the cut paths are kept with it.
      </ConfirmDialog>
    )}
    {askHand && (
      <ConfirmDialog title="Keep the changes made by hand?" confirmLabel="Keep them" altLabel="Make all again"
        onCancel={() => setAskHand(null)}
        onAlt={() => { const a = askHand; setAskHand(null); void run(a.saved, "redo"); }}
        onConfirm={() => { const a = askHand; setAskHand(null); void run(a.saved, "keep"); }}>
        {askHand.n} {askHand.n === 1 ? "contour was" : "contours were"} changed by hand after Auto cut (micro joints, breaks, leads, inline cuts, corner loops).
        {" "}Keep them: those parts stay as they are, in the order of the rule; the rest is processed again. Make all again: every part as Auto cut makes it, the changes go.
      </ConfirmDialog>
    )}
  </>;
  return {
    quick, busy,
    panel: <>{panel}{dialog}</>,
    cut: {
      picking, picked, onPick: pick, panel: <>{panel}{dialog}</>,
      hint: picking ? "Click parts in the order to cut them (click again: out). Drag them in the list to change the order."
        : picks ? "Press SELECT on the right, then click the parts." : "Pick the select mode and the rule on the right, then PROCESS.",
    },
  };
}
