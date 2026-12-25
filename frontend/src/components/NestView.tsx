import { useEffect, useMemo, useRef, useState } from "react";
import { useCommands, useNotice } from "../shortcuts/engine";
import type { JobPart } from "../api/types";
import { IconClose } from "./Icons";
import {
  MIN_REMNANT_STRIP_MM, NEST_MODE_LABEL, bestFoundAt, countsOf, hms, isFinished, partColor, sheetProblems, sheetStats,
  type NestMode, type NestedSheet, type ProcessChoices, type Solution,
} from "../job/nest";
import { commonCutNote, lastSheetsOf } from "../job/nest";
import { LAST_GOAL_LABEL, LAST_GOAL_SHORT, type LastSheetGoal } from "../job/nestRules";
import { gapsFor, type Machine, type Origin } from "../job/machine";
import type { StockSheet } from "../job/stock";
import { ManualNest } from "./ManualNest";
import { useAutoCut } from "./CutView";
import { useRemnant } from "./RemnantPanel";
import { usePostProcess, useProcessDel, type SentReport } from "./ProcessPanels";
import { useLeadInOut } from "./LeadPanel";
import { useCornerLoop } from "./CornerLoopPanel";
import { useSimulation } from "./SimPanel";
import { useManualCut } from "./ManualCutPanel";
import { useMovement } from "./MovementPanel";
import { useBreakCut } from "./BreakPanel";
import { useMicroJoint } from "./MicroJointPanel";
import { useInlineCut } from "./InlineCutPanel";
import { useCommonPierce } from "./CommonPiercePanel";
import { RemnantOverlay } from "./RemnantOverlay";
import { MarkPaths, usePartMarks } from "./PartMarks";
import { DEFAULT_REMNANT_SETTINGS, remnantArea, type RemnantSettings } from "../job/remnant";

export type ProcessTool = "autoCut" | "manualCut" | "movement" | "breakCut" | "microJoint" | "inlineCut" | "commonPierce" | "remnant" | "processDel" | "postProcess" | "leadInOut" | "cornerLoop" | "simulation";
import { liveContours, processedParts } from "../job/cutPath";
import { SheetPropertiesDialog } from "./SheetPropertiesDialog";
import { strategyLabel } from "./CustomNestDialog";
import { SheetPropsIcon } from "./SheetPropsIcon";

// The nest screen of a job (after Fab's layout): the chosen solution's sheets, four to a screen
// (scroll for more), each with [i], VIEW (EDIT once unlocked) and a lock; on the right the
// SOLUTIONS panel (every nesting run of this job, one after another) and the chosen sheet's info.

export interface NestSelection { sol: string | null; sheet: number }

interface Props {
  parts: JobPart[];
  solutions: Solution[];
  selected: NestSelection;
  onSelect: (s: NestSelection) => void;
  onAdd: (mode: NestMode) => void;
  onStop: (solId: string) => void;
  onRemove: (solId: string) => void;
  onToggleLock: (solId: string, sheet: number) => void;
  /** The job's machine (gaps, 0,0) and stock (a sheet's size as added), for a sheet's properties. */
  machine: Machine;
  stock: StockSheet[];
  /** A sheet changed by hand: only that sheet. */
  onEditSheet: (solId: string, sheet: number, patch: Partial<NestedSheet>) => void;
  /** Re-nest this sheet: its parts on it alone. */
  onRenestSheet: (solId: string, sheet: number) => void;
  /** Solutions → a last sheet's Last sheet rule: picked (true: a layout it had with that rule came back),
   *  refresh (nested again with the solution's strategy and that rule), stop; default: Rules → Last sheet */
  lastRule?: { pick: (solId: string, sheet: number, goal: LastSheetGoal) => boolean; refresh: (solId: string, sheet: number, goal: LastSheetGoal) => void; stop: () => void; fallback: LastSheetGoal };
  /** Process set otherwise for a solution (the cut rule, Loop corners, …): kept with the job */
  onProcessChoices?: (solId: string, patch: Partial<ProcessChoices>) => void;
  /** manual nesting opened (true) or left (false): the toolbar follows */
  onManual?: (open: boolean) => void;
  /** the sheet open in Manual nest when this job's screen comes (its tab opened again); null: the sheets */
  initialFull?: number | null;
  /** the sheet open in Manual nest changed: kept per job */
  onFull?: (sheet: number | null) => void;
  /** a new number: leave manual nesting (Automatic nest opened on the toolbar) */
  leaveManual?: number;
  /** a Manual nest tool clicked on the toolbar (a new n each click) */
  manualTool?: { tool: string; n: number };
  /** Delete sheet (Sheet properties of a nested sheet) */
  onDeleteSheet?: (solId: string, index: number) => void;
  /** opens this sheet of the shown solution in Manual nest (a new n each time; sheet -1: done) */
  openManual?: { sheet: number; n: number };
  /** the request above was acted on: it is not done again when this screen shows next time */
  onManualOpened?: () => void;
  /** "solId:index" of the sheet being nested again */
  renesting: string | null;
  /** Process open, with this tool's panel (AUTO CUT / REMNANT) */
  process?: false | ProcessTool;
  /** the job's name (remnant names) */
  jobName?: string;
  /** Settings -> Stock -> Remnants */
  remnantSettings?: RemnantSettings;
  /** Process → Remnant changed one (Smallest edge): saved with Settings → Stock and remnants */
  onRemnantSettings?: (s: RemnantSettings) => void;
  /** the job was never saved (Multi sheet saves it first) */
  needsSave?: boolean;
  /** Solution info -> Export to DXF: the shown solution, every sheet in one file */
  onExportDxf?: () => void;
  /** the job has changes not saved yet */
  jobDirty?: boolean;
  onSaveJob?: () => Promise<boolean>;
  /** POST PROCESS wrote NC programs: recorded as sent to the machine */
  onSent?: (r: SentReport) => Promise<string[] | undefined> | void;
  /** a sheet an operator began to cut: who and since when (it is locked); null: none */
  beingCut?: (solId: string, sheet: number) => string | null;
  /** the same, asked from the server now (POST PROCESS does not write those again) */
  askBeingCut?: () => Promise<Map<number, string>>;
}

type PartRef = { path: string; areaMm2: number; name: string; no?: number };

const MODE_SHORT: Record<NestMode, string> = { fast: "FAST", thorough: "THOROUGH", custom: "CUSTOM", manual: "MANUAL" };

const transformOf = (p: { x: number; y: number; angle: number; mirror: boolean }) =>
  `translate(${p.x} ${p.y}) rotate(${p.angle})${p.mirror ? " scale(-1 1)" : ""}`;

/** A nested sheet drawn to scale, every part in its own colour; with `cut`, processed parts as their cut and trace lines (Process). */
export function SheetSvg({ sheet, parts, titles, cut = false }: { sheet: NestedSheet; parts: Map<string, PartRef>; titles?: boolean; cut?: boolean }) {
  // a part moved, or with another drawing since, is not processed any more
  const pathOf = (id: string) => parts.get(id)?.path;
  const done = cut ? processedParts(sheet, pathOf) : null;
  const marks = cut ? liveContours(sheet, pathOf).filter((c) => c.kind === "trace" || c.kind === "open") : [];
  // parts not processed: their tracing and open cut lines from their drawings
  const partMk = usePartMarks(sheet.parts.map((p) => p.partId));
  return (
    <svg className="sheet-svg" viewBox={`-4 -4 ${sheet.lengthMm + 8} ${sheet.widthMm + 8}`} preserveAspectRatio="xMidYMid meet">
      {sheet.outline?.length
        ? <path className="sheet-plate" fillRule="evenodd" d={sheet.outline.map((lp) => lp.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + "Z").join("")} />
        : <rect className="sheet-plate" x={0} y={0} width={sheet.lengthMm} height={sheet.widthMm} />}
      {sheet.parts.map((p, i) => {
        const part = parts.get(p.partId);
        if (!part) return null;
        const c = partColor(part.no);
        return (
          <path key={i} className={`sheet-part${done?.has(i) ? " is-cut" : ""}`} d={part.path} transform={transformOf(p)} fillRule="evenodd"
            style={done?.has(i) ? undefined : { fill: c.fill, stroke: c.stroke }}>
            {titles && <title>{part.name}</title>}
          </path>
        );
      })}
      {sheet.parts.map((p, i) => !done?.has(i) && partMk.has(p.partId) ? <g key={`pm${i}`} transform={transformOf(p)}><MarkPaths marks={partMk.get(p.partId)} mirror={p.mirror} /></g> : null)}
      {marks.map((m, k) => <path key={`m${k}`} className={`sheet-mark is-${m.kind}`} d={m.pts.map(([x, y], j) => `${j ? "L" : "M"}${x} ${y}`).join("")} />)}
      {cut && <RemnantOverlay sheet={sheet} names={false} />}
    </svg>
  );
}

export const Lock = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true">
    <path d={open ? "M21 18V11a7.5 7.5 0 0 1 15 0v4" : "M8.5 18V11a7.5 7.5 0 0 1 15 0v7"} fill="none" stroke="currentColor" strokeWidth="4" />
    <rect x="3" y="17" width="26" height="21" rx="3" fill="currentColor" />
    <rect x="14.5" y="23" width="3" height="9" rx="1.5" fill="#fff" />
  </svg>
);

export function NestPage({ onExportDxf, parts, solutions, selected, onSelect, onAdd, onStop, onRemove, onToggleLock, machine, stock, onEditSheet, onRenestSheet, lastRule, onProcessChoices, renesting, onManual, initialFull = null, onFull, leaveManual, manualTool, openManual, onManualOpened, onDeleteSheet, process = false, needsSave = false, jobDirty = false, onSaveJob, onSent, beingCut, askBeingCut, jobName = "job", remnantSettings = DEFAULT_REMNANT_SETTINGS, onRemnantSettings }: Props) {
  const [props, setProps] = useState<number | null>(null);   // nested sheet shown in Sheet properties
  const byId = useMemo(() => new Map<string, PartRef>(parts.map((jp) =>
    [jp.part.id, { path: jp.part.path, areaMm2: jp.part.areaMm2, name: jp.part.name, no: jp.no }])), [parts]);
  const sol = solutions.find((s) => s.id === selected.sol) ?? solutions[solutions.length - 1];
  // a running solution shows its best layout so far
  const sheets = sol?.run?.result?.sheets ?? sol?.run?.best?.sheets ?? [];
  const liveSheets = !!sol && !sol.run?.result && sheets.length > 0;
  const sheetNo = Math.min(selected.sheet, Math.max(0, sheets.length - 1));
  const [full, setFullRaw] = useState<number | null>(initialFull !== null && initialFull < sheets.length ? initialFull : null);
  const setFullState = (i: number | null) => { setFullRaw(i); onFull?.(i); };
  const setFull = (i: number | null) => { if ((i === null) !== (full === null)) onManual?.(i !== null); setFullState(i); };
  // (a Back asked before this job's screen came is not for it)
  const leaveSeen = useRef(leaveManual ?? 0);
  useEffect(() => { if (leaveManual && leaveManual !== leaveSeen.current) { leaveSeen.current = leaveManual; setFullState(null); } }, [leaveManual]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Add sheet / Delete sheet: this sheet opens in Manual nest
  // (once: back from Work parts this screen shows again and must not open Manual nest by itself)
  useEffect(() => {
    if (!openManual?.n || openManual.sheet < 0) return;
    setFull(openManual.sheet);
    onManualOpened?.();
  }, [openManual?.n]);   // eslint-disable-line react-hooks/exhaustive-deps
  const grid = useRef<HTMLDivElement>(null);

  // the chosen sheet scrolls into view (chosen from the SOLUTIONS panel)
  useEffect(() => {
    grid.current?.querySelector<HTMLElement>(`[data-sheet="${sheetNo}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sheetNo, sol?.id]);

  const finished = sol && isFinished(sol.run) && !sol.error;
  const editable = (i: number) => !!finished && !sol!.locked.includes(i);

  // Process: the AUTO CUT panel, beside the sheets or beside the one sheet open (the view stays as it is
  // when Manual nest / Process is chosen on the toolbar; Automatic nest goes back to the sheets)
  // what Process is set to for this solution (kept with the job: the same for whoever processes it)
  const choices = sol?.process;
  const onChoices = (p: Partial<ProcessChoices>) => { if (sol) onProcessChoices?.(sol.id, p); };
  const ac = useAutoCut({ choices, onChoices,
    index: Math.min(full ?? sheetNo, Math.max(0, sheets.length - 1)), single: full !== null, sheets, jobParts: parts, parts: byId,
    machine, origin: sol?.origin ?? machine.origin, needsSave, onSave: onSaveJob ?? (async () => true),
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const rm = useRemnant({
    index: Math.min(full ?? sheetNo, Math.max(0, sheets.length - 1)), single: full !== null, sheets, parts: byId, jobParts: parts, jobName,
    settings: remnantSettings, onSettings: onRemnantSettings, machine, onRemnant: (k, remnant) => sol && onEditSheet(sol.id, k, { remnant }),
    onOpen: () => setFullState(Math.min(sheetNo, Math.max(0, sheets.length - 1))),
  });
  const curIndex = Math.min(full ?? sheetNo, Math.max(0, sheets.length - 1));
  const pdel = useProcessDel({
    index: curIndex, single: full !== null && process === "processDel", sheets, onClear: (k, patch) => sol && onEditSheet(sol.id, k, patch),
    partName: (sh, i) => byId.get(sh.parts[i]?.partId ?? "")?.name,
  });
  // keys and pies: the deletes and Auto cut at once, on the sheet open or selected (Manual nest too)
  const notice = useNotice();
  const noSheet = () => (!sol || !sheets.length ? "no sheets in the shown solution" : null);
  const del = (k: "remnant" | "cut" | "all" | "every") => ({
    run: () => notice(`${pdel.act(k)}. Undo the last delete brings it back`),
    why: () => noSheet() ?? pdel.whyNot(k),
  });
  useCommands({
    "job.delProcess": del("all"), "job.delCut": del("cut"), "job.delRemnant": del("remnant"), "job.delAll": del("every"),
    "job.delUndo": { run: () => notice(pdel.undoLast()), why: () => pdel.whyNot("undo") },
    "job.autoCutQuick": {
      run: () => {},
      why: () => noSheet() ?? (ac.busy ? "it is running" : null),
      chord: { title: "Auto cut", keys: [
        { code: "KeyA", text: "all sheets", run: () => { notice("Auto cut: all sheets…"); void ac.quick("multi").then(notice); } },
        { code: "KeyS", text: `sheet ${curIndex + 1}`, run: () => { notice(`Auto cut: sheet ${curIndex + 1}…`); void ac.quick("sheet").then(notice); } },
      ] },
    },
  });
  const post = usePostProcess({
    index: curIndex, single: full !== null && process === "postProcess", sheets, machine, origin: sol?.origin ?? machine.origin, jobName, needsSave, dirty: jobDirty, onSave: onSaveJob ?? (async () => true), onSent,
    onSheet: (k, patch) => sol && onEditSheet(sol.id, k, patch),
    partName: (sh, i) => byId.get(sh.parts[i]?.partId ?? "")?.name,
    partOf: (id) => parts.find((jp) => jp.part.id === id)?.part, beingCut: askBeingCut,
  });
  const lio = useLeadInOut({
    index: curIndex, single: full !== null, sheets, parts: byId, machine,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const cl = useCornerLoop({
    index: curIndex, single: full !== null && process === "cornerLoop", sheets, parts: byId, machine,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const mc = useManualCut({ choices,
    index: curIndex, single: full !== null && process === "manualCut", sheets, parts: byId, machine, origin: sol?.origin ?? machine.origin, keepKey: sol?.id ?? "",
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const mv = useMovement({
    index: curIndex, single: full !== null && process === "movement", sheets, parts: byId, origin: sol?.origin ?? machine.origin,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const bc = useBreakCut({
    index: curIndex, single: full !== null && process === "breakCut", sheets, parts: byId, machine,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const mj = useMicroJoint({
    index: curIndex, single: full !== null && process === "microJoint", sheets, parts: byId, machine, origin: sol?.origin ?? machine.origin,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const il = useInlineCut({ choices, onChoices,
    index: curIndex, single: full !== null && process === "inlineCut", sheets, parts: byId, machine, origin: sol?.origin ?? machine.origin,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const cpi = useCommonPierce({ choices, onChoices,
    index: curIndex, single: full !== null && process === "commonPierce", sheets, parts: byId, machine, origin: sol?.origin ?? machine.origin,
    onCut: (k, cut) => sol && onEditSheet(sol.id, k, { cut }),
  });
  const sim = useSimulation({ index: curIndex, single: full !== null && process === "simulation", sheets, parts: byId, machine, origin: sol?.origin ?? machine.origin });
  const cutOn = !!process && !!sol && !!finished && sheets.length > 0;
  const tool = process === "remnant" ? rm : process === "processDel" ? pdel : process === "postProcess" ? post : process === "leadInOut" ? lio : process === "cornerLoop" ? cl : process === "simulation" ? sim : process === "manualCut" ? mc : process === "movement" ? mv : process === "breakCut" ? bc : process === "microJoint" ? mj : process === "inlineCut" ? il : process === "commonPierce" ? cpi : ac;
  /** EDIT / VIEW on a sheet card: the one-sheet view (Manual nest's, or Process's) */
  const openSheet = (i: number) => (cutOn ? setFullState(i) : setFull(i));

  const propsDialog = props !== null && sol && sheets[props] && (
    <SheetPropertiesDialog nested index={props} machine={machine}
      sheet={nestedAsStock(sheets[props], stock.find((s) => s.id === sheets[props].sheetId), machine)}
      // material and thickness: only while no part is on the sheet (the parts are of the sheet's)
      lockMaterial={sheets[props].parts.length
        ? `Locked: ${sheets[props].parts.length} ${sheets[props].parts.length === 1 ? "part is" : "parts are"} nested on this sheet, of its material and thickness. Take ${sheets[props].parts.length === 1 ? "it" : "them"} off the sheet (Manual nest) to change them.`
        : undefined}
      onSave={(s) => {
        const sh = sheets[props];
        const other = !sh.parts.length && (s.material.trim() !== sh.material || s.thicknessMm !== sh.thicknessMm);
        onEditSheet(sol.id, props, {
          lengthMm: s.lengthMm, widthMm: s.widthMm, trims: s.trims, partGapMm: s.partGapMm, kerfMm: s.kerfMm, cutNumber: Math.max(1, s.qty || 1),
          // an empty sheet to another material / thickness: its cut path and remnant (of the old one) go
          ...(other ? { material: s.material.trim(), thicknessMm: s.thicknessMm, cut: undefined, remnant: undefined } : {}),
        });
      }}
      onClose={() => setProps(null)}
      onDelete={!finished || !onDeleteSheet ? undefined : sol.locked.includes(props) ? `Sheet ${props + 1} is locked: unlock it to delete it`
        : () => onDeleteSheet(sol.id, props)} />
  );

  // Process, one sheet: its view with the AUTO CUT panel (BACK: the sheets, still in Process)
  if (cutOn && full !== null && sheets[full]) {
    return (
      <div className="nest-page is-manual">
        {/* parts not processed yet can be moved (the processed ones stay where they are) */}
        <ManualNest sol={sol!} index={full} sheets={sheets} jobParts={parts} parts={byId} edit={editable(full)}
          origin={sol!.origin ?? machine.origin} counts={countsOf(sheets)}
          onIndex={(k) => { setFullState(k); onSelect({ sol: sol!.id, sheet: k }); }}
          onClose={() => setFullState(null)}
          locked={sol!.locked.includes(full)} onToggleLock={() => onToggleLock(sol!.id, full)}
          onChange={(k, list) => onEditSheet(sol!.id, k, { parts: list })}
          fixed={processedParts(sheets[full], (id) => byId.get(id)?.path)}
          onInfo={(k) => setProps(k)} cut={tool.cut} />
        {propsDialog}
      </div>
    );
  }

  // EDIT / VIEW: manual nesting of the sheet, in place of the sheets
  if (full !== null && sol && sheets[full] && finished) {
    return (
      <div className="nest-page is-manual">
        <ManualNest sol={sol} index={full} sheets={sheets} jobParts={parts} parts={byId} edit={editable(full)}
          origin={sol.origin ?? machine.origin} counts={countsOf(sheets)} tool={manualTool}
          onIndex={(i) => { setFull(i); onSelect({ sol: sol.id, sheet: i }); }}
          onClose={() => setFull(null)}
          locked={sol.locked.includes(full)} onToggleLock={() => onToggleLock(sol.id, full)}
          onChange={(i, list) => onEditSheet(sol.id, i, { parts: list })}
          onInfo={(i) => setProps(i)} />
        {propsDialog}
      </div>
    );
  }

  return (
    <div className="nest-page">
      <div className="nest-grid" ref={grid} aria-label="Sheets">
        {!sol && (
          <div className="nest-empty">
            <p><b>No solution yet.</b></p>
            <p>Press Fast, Thorough or Custom (Automatic nest), or Add New Solution on the right.</p>
          </div>
        )}
        {sol && !sheets.length && (
          <div className="nest-empty">
            {sol.error || sol.run?.error ? <p className="nest-err">Solution {sol.no}: {sol.error ?? sol.run?.error}</p>
              : isFinished(sol.run) ? <p>Solution {sol.no} has no sheets.</p>
              : <p><b>Solution {sol.no} is running.</b> Its sheets show here as soon as it has a first layout.</p>}
          </div>
        )}
        {sheets.map((sh, i) => (
          <article key={i} data-sheet={i} className={`nest-card${i === sheetNo ? " is-on" : ""}`}
            onClick={() => onSelect({ sol: sol!.id, sheet: i })}>
            <header>
              <span className="nest-card-title">Solution {sol!.no} <span className="slash">/</span> Sheet {i + 1}</span>
              <button type="button" className="sheet-info" title={finished ? "Sheet properties: change this sheet only" : "Sheet info"} aria-label={`Properties of sheet ${i + 1}`}
                onClick={(e) => { e.stopPropagation(); onSelect({ sol: sol!.id, sheet: i }); if (finished) setProps(i); }}><SheetPropsIcon /></button>
              <span className="nest-card-sheet" title="Material, thickness × length × width (mm)">{sh.material} {sh.thicknessMm}x{sh.lengthMm}x{sh.widthMm}</span>
              {liveSheets && <span className="nest-live-tag">best so far</span>}
              {beingCut?.(sol!.id, i) && <span className="nest-cut-tag is-now" title={beingCut(sol!.id, i)!}>CUTTING</span>}
              {(sh.cutNumber ?? 1) > 1 && <span className="nest-cut-tag" title="This layout is cut this many times">×{sh.cutNumber}</span>}
              <span className="nest-card-gap" />
              <button type="button" className="nest-view" onClick={(e) => { e.stopPropagation(); onSelect({ sol: sol!.id, sheet: i }); openSheet(i); }}
                title={editable(i) ? "Full screen, to change the sheet by hand" : "Full screen"}>{editable(i) ? "EDIT" : "VIEW"}</button>
              <button type="button" className={`nest-lock${sol!.locked.includes(i) ? " is-locked" : ""}`}
                disabled={!finished}
                title={beingCut?.(sol!.id, i) ?? (sol!.locked.includes(i) ? "Locked: kept as it is. Click to unlock (then EDIT)" : "Unlocked: can be changed. Click to lock")}
                aria-pressed={sol!.locked.includes(i)}
                onClick={(e) => { e.stopPropagation(); onToggleLock(sol!.id, i); }}>
                <Lock open={!sol!.locked.includes(i)} />
              </button>
            </header>
            {finished && (() => {
              const bad = sheetProblems(sh, byId, sol!.origin ?? machine.origin).outside;
              const busy = renesting === `${sol!.id}:${i}`;
              return bad > 0 || busy ? (
                <div className="nest-card-warn" role="alert" onClick={(e) => e.stopPropagation()}>
                  {busy ? <span>Nesting this sheet again…</span>
                    : <span>{bad} {bad === 1 ? "part reaches" : "parts reach"} past the trims or the edge</span>}
                  <button type="button" className="sol-btn" disabled={busy || sol!.locked.includes(i)} onClick={() => onRenestSheet(sol!.id, i)}
                    title={sol!.locked.includes(i) ? "Unlock the sheet first" : "Nest this sheet's parts again on it alone; the other sheets stay"}>Re-nest this sheet</button>
                </div>
              ) : null;
            })()}
            <div className="nest-card-body"><SheetSvg sheet={sh} parts={byId} titles cut /></div>
          </article>
        ))}
      </div>

      <aside className="nest-side">
        {cutOn ? tool.panel : <SolutionsPanel solutions={solutions} current={sol?.id ?? null} sheetNo={sheetNo} lastRule={lastRule} renesting={renesting}
          onSelect={onSelect} onAdd={onAdd} onStop={onStop} onRemove={onRemove}>
          {sol && sheets.length > 0 && <InfoTabs sol={sol} sheets={sheets} sheetNo={sheetNo} parts={byId} jobParts={parts} onExportDxf={finished ? onExportDxf : undefined} />}
        </SolutionsPanel>}
      </aside>

      {propsDialog}

    </div>
  );
}

function SolutionsPanel({ solutions, current, sheetNo, onSelect, onAdd, onStop, onRemove, children, lastRule, renesting }: {
  children?: React.ReactNode;
  lastRule?: Props["lastRule"]; renesting: string | null;
  solutions: Solution[]; current: string | null; sheetNo: number;
  onSelect: (s: NestSelection) => void; onAdd: (m: NestMode) => void; onStop: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  // a last sheet's Last sheet rule picked, not nested with yet ("solId:index")
  const [pending, setPending] = useState<Record<string, LastSheetGoal>>({});
  // sheet lists opened / closed by the arrow (the solution shown is open until closed)
  const [fold, setFold] = useState<Record<string, boolean>>({});
  const [, tick] = useState(0);
  const running = solutions.some((s) => !isFinished(s.run) && !s.error);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  // the chosen solution, or one that has just started, stays in view
  const list = useRef<HTMLDivElement>(null);
  const liveId = solutions.find((s) => !isFinished(s.run) && !s.error)?.id;
  useEffect(() => {
    const id = liveId ?? current;
    list.current?.querySelector<HTMLElement>(`[data-sol="${id}"]`)?.scrollIntoView({ block: "nearest" });
  }, [liveId, current]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menu]);

  return (
    <section className="sol-panel" aria-label="Solutions">
      <header className="sol-head">
        <h2>Solutions</h2>
        <span className="sol-add-wrap">
          <button type="button" className="stock-add-btn sol-add" onClick={(e) => { e.stopPropagation(); setMenu((m) => !m); }}
            disabled={running} title={running ? "A solution is running; the next one starts after it" : "Nest the job again, another way"}>Add New Solution</button>
          {menu && (
            <span className="sol-menu" role="menu">
              {(["fast", "thorough", "custom"] as NestMode[]).map((m) => (
                <button key={m} type="button" role="menuitem" onClick={() => { setMenu(false); onAdd(m); }}>
                  {NEST_MODE_LABEL[m]}{m === "custom" ? "…" : ""}
                </button>
              ))}
            </span>
          )}
        </span>
      </header>
      <div className="sol-list" ref={list}>
        {!solutions.length && <p className="sol-none">None yet.</p>}
        {solutions.map((s) => {
          const live = !isFinished(s.run) && !s.error;
          const sheets = s.run?.result?.sheets ?? [];
          const best = s.run?.best?.sheets.length || (s.run?.groups ?? []).reduce((a, g) => a + (g.sheets ?? 0), 0);
          const on = s.id === current;
          const failed = s.error ?? s.run?.error;
          const skipped = s.run?.result?.skipped.length ?? 0;
          if (live) {
            // running: name and time, mode and minutes, best sheet count, VIEW and STOP AND KEEP
            return (
              <div key={s.id} data-sol={s.id} className={`sol-live${on ? " is-on" : ""}`}>
                <div className="sol-live-row">
                  <span className="sol-title">Solution {s.no}</span>
                  <span className="sol-progress">{s.run?.state === "queued" ? "Waiting" : "In progress"}<b>{hms((Date.now() - s.startedAt) / 1000)}</b></span>
                </div>
                <div className="sol-live-row">
                  <span className="sol-badge">{MODE_SHORT[s.mode]}</span>
                  {s.mode === "custom" && s.custom && <span className="sol-badge">{s.custom.minutes === null ? "∞" : `${s.custom.minutes} min`}</span>}
                </div>
                <div className="sol-live-best">{best ? `${best} ${best === 1 ? "sheet" : "sheets"}` : "no layout yet"}
                  {best > 0 && bestFoundAt(s.run) !== null && <small title="When the nest found this layout (the run's clock)">found at {hms(bestFoundAt(s.run)!)}</small>}</div>
                <div className="sol-live-row is-end">
                  <button type="button" className="sol-btn" disabled={!s.run?.best?.sheets.length}
                    onClick={() => onSelect({ sol: s.id, sheet: 0 })} title="Show the best layout so far">VIEW</button>
                  <button type="button" className="btn btn-save sol-stop" disabled={!s.run || s.run.stopAsked} onClick={() => onStop(s.id)}
                    title="End it now and keep the best layout found so far">{s.run?.stopAsked ? "STOPPING…" : "STOP AND KEEP"}</button>
                </div>
              </div>
            );
          }
          // finished: name and mode in one box with its arrow, remove beside it, the sheets as a tree below
          const open = fold[s.id] ?? on;
          return (
            <div key={s.id} data-sol={s.id} className="sol">
              <div className="sol-row">
                <div className={`sol-box${on ? " is-on" : ""}`}>
                  <button type="button" className="sol-pick" onClick={() => { onSelect({ sol: s.id, sheet: 0 }); setFold((f) => ({ ...f, [s.id]: true })); }}
                    title={failed ? failed : `${sheets.length} ${sheets.length === 1 ? "sheet" : "sheets"} · ${hms(s.run?.seconds ?? 0)}${bestFoundAt(s.run) !== null ? ` · nest's best found at ${hms(bestFoundAt(s.run)!)}` : ""}${s.run?.state === "stopped" ? " · stopped" : ""}`}>
                    <span className="sol-title">Solution {s.no}</span>
                    <span className={`sol-badge${failed || s.outdated ? " is-error" : ""}`}
                      title={s.outdated ? "Nested for a machine of another technology: nest the job again" : undefined}>
                      {failed ? "FAILED" : s.outdated ? "OUT OF DATE" : MODE_SHORT[s.mode]}{!failed && !s.outdated && s.mode === "custom" ? ` · ${s.custom?.blocks ? "BLOCKS" : "STANDARD"}` : ""}</span>
                  </button>
                  {sheets.length > 0 && (
                    <button type="button" className={`sol-fold${open ? " is-open" : ""}`} aria-expanded={open}
                      title={open ? "Hide its sheets" : "Show its sheets"} aria-label={`${open ? "Hide" : "Show"} the sheets of solution ${s.no}`}
                      onClick={() => setFold((f) => ({ ...f, [s.id]: !open }))}>
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                  )}
                </div>
                <button type="button" className="sol-x" onClick={() => onRemove(s.id)} title={`Remove solution ${s.no}`} aria-label={`Remove solution ${s.no}`}>
                  <IconClose size={16} />
                </button>
              </div>
              {failed && on && <p className="sol-err">{failed}</p>}
              {skipped > 0 && on && <p className="sol-err">{skipped} {skipped === 1 ? "part" : "parts"} not nested: {s.run!.result!.skipped[0].reason}</p>}
              {open && sheets.length > 0 && (
                <ol className="sol-tree">
                  {(() => {
                    const lasts = lastRule ? lastSheetsOf(sheets) : new Set<number>();
                    return sheets.map((sh, i) => {
                      // its material and thickness, on the right of its name
                      // (a long material name gives way: the thickness always shows; all of it on hover)
                      const mt = <span className="sol-mt" title={`${sh.material} ${sh.thicknessMm} mm`}><span className="sol-mat">{sh.material}</span> <span className="sol-th">{sh.thicknessMm} mm</span></span>;
                      if (!lastRule || !lasts.has(i)) return (
                        <li key={i}>
                          <button type="button" className={`sol-sheet${on && i === sheetNo ? " is-on" : ""}`} onClick={() => onSelect({ sol: s.id, sheet: i })}>
                            <span>Sheet {i + 1}</span>{mt}
                          </button>
                        </li>
                      );
                      // the last sheet (of its material and thickness): its Last sheet rule, and refresh
                      const key = `${s.id}:${i}`;
                      const now = sh.lastGoal ?? s.lastSheet ?? lastRule.fallback;
                      const want = pending[key] ?? now;
                      const busy = renesting === key;
                      const locked = s.locked.includes(i);
                      const why = locked ? "Unlock the sheet first" : renesting && !busy ? "Another sheet is being nested again" : "";
                      return (
                        <li key={i} className="is-last">
                          <div className={`sol-last${on && i === sheetNo ? " is-on" : ""}`}>
                            <button type="button" onClick={() => onSelect({ sol: s.id, sheet: i })}><span>Sheet {i + 1}</span>{mt}</button>
                            <select value={want} aria-label={`Last sheet rule of sheet ${i + 1}`} disabled={busy}
                              title={`Last sheet: how this sheet's parts are packed (nested with: ${LAST_GOAL_LABEL[now]}). Pick one, then refresh`}
                              onChange={(e) => {
                                const g = e.target.value as LastSheetGoal;
                                onSelect({ sol: s.id, sheet: i });
                                const back = g !== now && !locked && !renesting && lastRule.pick(s.id, i, g);
                                setPending((m) => { const n = { ...m }; if (back || g === now) delete n[key]; else n[key] = g; return n; });
                              }}>
                              {(["box", "x", "y"] as LastSheetGoal[]).map((g) => <option key={g} value={g}>{LAST_GOAL_SHORT[g]}</option>)}
                            </select>
                          </div>
                          <button type="button" className={`sol-refresh${want !== now && !busy ? " is-due" : ""}${busy ? " is-busy" : ""}`}
                            disabled={!busy && (locked || !!renesting)}
                            title={busy ? "Nesting this sheet again: click to stop (the best layout found so far is kept if every part fits)" : why || `Nest this sheet again: ${(s.mode === "manual" ? "fast" : MODE_SHORT[s.mode]).toLowerCase()} (the solution's strategy), ${LAST_GOAL_LABEL[want]}. The other sheets stay`}
                            aria-label={busy ? `Stop nesting sheet ${i + 1} again` : `Nest sheet ${i + 1} again`}
                            onClick={() => {
                              if (busy) { lastRule.stop(); return; }
                              onSelect({ sol: s.id, sheet: i });
                              // (the rule stays picked while it runs; once nested with it, it is the sheet's own)
                              setPending((m) => ({ ...m, [key]: want }));
                              lastRule.refresh(s.id, i, want);
                            }}>
                            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M19.5 12a7.5 7.5 0 0 1-12.9 5.2" /><path d="M4.5 12a7.5 7.5 0 0 1 12.9-5.2" />
                              <path d="M17.8 2.8v4.4h-4.4" /><path d="M6.2 21.2v-4.4h4.4" />
                            </svg>
                          </button>
                        </li>
                      );
                    });
                  })()}
                </ol>
              )}
            </div>
          );
        })}
      </div>
      {children}
    </section>
  );
}

const kg = (n: number) => n.toFixed(1);

type Tab = "solution" | "nest" | "parts";

/** Below the solutions, in the same tile: the whole solution, the chosen sheet, the parts on it. */
function InfoTabs({ sol, sheets, sheetNo, parts, jobParts, onExportDxf }: {
  sol: Solution; sheets: NestedSheet[]; sheetNo: number; parts: Map<string, PartRef>; jobParts: JobPart[];
  /** missing: the solution is not finished yet */
  onExportDxf?: () => void;
}) {
  const [tab, setTab] = useState<Tab>("solution");
  const sheet = sheets[sheetNo];
  const origin = sol.origin ?? "top-left";
  const tabs: [Tab, string][] = [["solution", "Solution info"], ["nest", "Nest info"], ["parts", "Parts info"]];
  return (
    <div className="info-tabs">
      <div className="info-tab-bar" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="info-head">
        {tab === "solution"
          ? <><b>Solution {sol.no}</b><span>{NEST_MODE_LABEL[sol.mode]}{sol.mode === "custom" ? ` (${strategyLabel(sol.custom)})` : ""} · {sheets.length} {sheets.length === 1 ? "sheet" : "sheets"}{sol.mode === "manual" ? "" : sol.run?.result ? ` · ${hms(sol.run.seconds)}` : " · best so far"}{bestFoundAt(sol.run) !== null ? ` · found at ${hms(bestFoundAt(sol.run)!)}` : ""}</span>
              {sol.mode === "custom" && sol.custom?.commonCut && commonCutNote(sol.run?.result) && <span className={`info-cc${/not used/.test(commonCutNote(sol.run?.result) ?? "") ? " is-off" : ""}`}>{(commonCutNote(sol.run?.result) ?? "").replace(/^common cut/, "Common cut")}</span>}</>
          : <><b>Solution {sol.no} <span className="slash">/</span> Sheet {sheetNo + 1}</b>
              <span>{sheet.material} · {sheet.thicknessMm} mm · {sheet.lengthMm} × {sheet.widthMm} · {sheet.parts.length} parts</span></>}
      </div>
      <div className="info-body">
        {tab === "solution" && <SolutionInfo sheets={sheets} parts={parts} jobParts={jobParts} origin={origin} />}
        {tab === "solution" && (
          <button type="button" className="btn btn-plain info-export" disabled={!onExportDxf} onClick={onExportDxf}
            title={onExportDxf ? `Every sheet of solution ${sol.no} in one DXF file (parts, sheets, 0,0)` : "When the nest has finished"}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4" /><path d="M12 10v7M9 14l3 3 3-3" />
            </svg>Export solution to DXF
          </button>
        )}
        {tab === "nest" && <NestInfo sheet={sheet} parts={parts} origin={origin} />}
        {tab === "parts" && <PartsInfo sheet={sheet} parts={parts} />}
      </div>
    </div>
  );
}

const pct = (n: number) => `${n.toFixed(1)} %`;

function SolutionInfo({ sheets, parts, jobParts, origin }: {
  sheets: NestedSheet[]; parts: Map<string, PartRef>; jobParts: JobPart[]; origin: Origin;
}) {
  const data = useMemo(() => {
    // per material and thickness: sheets by size, weights, efficiency
    const groups = new Map<string, { label: string; sizes: Map<string, number>; sheets: number; sheetKg: number; partsKg: number;
      remnantKg: number; usedKg: number; cutM: number; pierces: number; pieces: number }>();
    for (const sh of sheets) {
      const st = sheetStats(sh, parts, origin, remnantArea(sh));
      const key = `${sh.material}|${sh.thicknessMm}`;
      const g = groups.get(key) ?? { label: `${sh.material} ${sh.thicknessMm} mm`, sizes: new Map(), sheets: 0, sheetKg: 0, partsKg: 0, remnantKg: 0, usedKg: 0, cutM: 0, pierces: 0, pieces: 0 };
      const size = `${sh.lengthMm} × ${sh.widthMm}`;
      g.sizes.set(size, (g.sizes.get(size) ?? 0) + (sh.cutNumber ?? 1));
      // a layout cut n times counts n times
      const n = sh.cutNumber ?? 1;
      g.sheets += n; g.sheetKg += n * st.sheetKg; g.partsKg += n * st.partsKg; g.remnantKg += n * st.remnantKg;
      g.usedKg += n * (st.sheetKg - st.remnantKg); g.cutM += n * st.cutM; g.pierces += n * st.pierces; g.pieces += n * st.pieces;
      groups.set(key, g);
    }
    const list = [...groups.values()];
    const sum = (f: (g: typeof list[number]) => number) => list.reduce((a, g) => a + f(g), 0);
    const nested = sheets.reduce((a, sh) => a + sh.parts.length, 0);
    const required = jobParts.reduce((a, jp) => a + jp.qty, 0);
    return { list, nested, required, sheetKg: sum((g) => g.sheetKg), partsKg: sum((g) => g.partsKg), remnantKg: sum((g) => g.remnantKg),
      usedKg: sum((g) => g.usedKg), cutM: sum((g) => g.cutM), pierces: sum((g) => g.pierces) };
  }, [sheets, parts, jobParts, origin]);
  const eff = (partsKg: number, usedKg: number) => (usedKg > 0 ? (100 * partsKg) / usedKg : 0);
  return (
    <>
      <table className="info-table">
        <thead><tr><th>Material</th><th className="num">Sheets</th><th className="num" title="Nesting efficiency: weight of the parts / weight of the sheets used (the remnants not counted)">Eff.</th><th className="num" title="Weight of the sheets">Sheet kg</th><th className="num" title="Weight of the parts">Part kg</th></tr></thead>
        <tbody>
          {data.list.map((g) => (
            <tr key={g.label}>
              <td><b>{g.label}</b>{[...g.sizes].map(([size, n]) => <div key={size} className="info-sub">{n} × {size}</div>)}</td>
              <td className="num">{g.sheets}</td>
              <td className="num">{pct(eff(g.partsKg, g.usedKg))}</td>
              <td className="num">{kg(g.sheetKg)}</td>
              <td className="num">{kg(g.partsKg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function NestInfo({ sheet, parts, origin }: { sheet: NestedSheet; parts: Map<string, PartRef>; origin: Origin }) {
  const st = useMemo(() => sheetStats(sheet, parts, origin, remnantArea(sheet)), [sheet, parts, origin]);
  const used = st.sheetKg - st.remnantKg;
  const rows: [string, string, string?][] = [
    ["Efficiency (%)", (used > 0 ? (100 * st.partsKg) / used : 0).toFixed(1), `Weight of the parts / weight of the sheet without the remnant${st.remnantProcessed ? "" : " (the strips beside the cut area)"}`],
    ["Cut Area XY (mm)", `${Math.round(st.cutX)} x ${Math.round(st.cutY)}`, "From the origin corner to the farthest part"],
    ["Sheet (kg)", kg(st.sheetKg)],
    ["Part weight (kg)", kg(st.partsKg)],
    ["Scrap (kg)", kg(st.scrapKg), "Inside the cut area, between the parts"],
    ["Remnant (kg)", kg(st.remnantKg), st.remnantProcessed ? "Process → Remnant: its pieces (not the discarded ones)" : `Outside the cut area: the strip past it along X and the strip beside it along Y, each at least ${MIN_REMNANT_STRIP_MM} mm wide (Process → Remnant not done)`],
    ["Remnant (%)", st.remnantPct.toFixed(0)],
    ["Unused (kg)", kg(st.unusedKg), st.remnantProcessed ? "Outside the cut area and the remnant" : `Strips beside the cut area narrower than ${MIN_REMNANT_STRIP_MM} mm`],
    ["Unused (%)", st.unusedPct.toFixed(0)],
    ["Cutting Number", String(sheet.cutNumber ?? 1), "How many times this layout is cut (Sheet properties of the sheet)"],
    ["Time Rapid", "—", "Needs the technology tables"],
    ["Time Cutting", "—", "Needs the technology tables"],
    ["Time Total", "—", "Needs the technology tables"],
  ];
  return (
    <dl className="sheet-stats-list">
      {rows.map(([k, v, hint]) => (
        <div key={k} title={hint}><dt>{k}</dt><dd className={v === "—" ? "is-na" : ""}>{v}</dd></div>
      ))}
    </dl>
  );
}

function PartsInfo({ sheet, parts }: { sheet: NestedSheet; parts: Map<string, PartRef> }) {
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of sheet.parts) m.set(p.partId, (m.get(p.partId) ?? 0) + 1);
    return [...m].map(([id, n]) => ({ id, n, part: parts.get(id) })).sort((a, b) => (a.part?.no ?? 0) - (b.part?.no ?? 0));
  }, [sheet, parts]);
  return (
    <table className="info-table">
      <thead><tr><th>ID</th><th>Part</th><th className="num">Qty</th></tr></thead>
      <tbody>
        {counts.map(({ id, n, part }) => (
          <tr key={id}>
            <td className="info-id"><span className="part-swatch" style={{ background: partColor(part?.no).fill, borderColor: partColor(part?.no).stroke }} />{part?.no ?? ""}</td>
            <td className="info-name" title={part?.name}>{part?.name ?? id}</td>
            <td className="num"><b>{n}</b></td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><td /><td>Total</td><td className="num"><b>{sheet.parts.length}</b></td></tr></tfoot>
    </table>
  );
}

/** A nested sheet in the shape Sheet properties edits; RESET goes back to its stock sheet as added. */
function nestedAsStock(sh: NestedSheet, from: StockSheet | undefined, m: Machine): StockSheet {
  return {
    id: sh.sheetId, source: from?.source ?? "parts", material: sh.material, thicknessMm: sh.thicknessMm,
    lengthMm: sh.lengthMm, widthMm: sh.widthMm, qty: sh.cutNumber ?? 1, unlimited: false,
    trims: sh.trims ?? from?.trims ?? gapsFor(m, sh.material, sh.thicknessMm).trims, partGapMm: sh.partGapMm ?? from?.partGapMm ?? gapsFor(m, sh.material, sh.thicknessMm).partGapMm,
    kerfMm: sh.kerfMm ?? from?.kerfMm, outline: sh.outline, fileName: from?.fileName,
    original: { lengthMm: from?.lengthMm ?? sh.lengthMm, widthMm: from?.widthMm ?? sh.widthMm, outline: from?.outline ?? sh.outline },
  };
}
