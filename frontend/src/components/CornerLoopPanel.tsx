import { useEffect, useMemo, useState, type ReactNode } from "react";
import { diag } from "../job/diag";
import { liveContours, loopBlocker, loopProblem, loopSpecOf, type CutContour } from "../job/cutPath";
import { cornerLoops, loopable, type CornerLoop, type LoopSpec } from "../job/loopCorners";
import { leadCtx, loopOf } from "../job/leadEdit";
import { gapsFor, type Machine } from "../job/machine";
import { partColor, type NestedSheet } from "../job/nest";
import { techRowFor } from "../job/technology";
import type { CutMode } from "./ManualNest";
import { NumInput } from "./NumInput";
import toolCornerLoop from "../shell/jobtools/tool-cornerLoop.png";

// Process -> Corner loop (after Fab's layout): loops put on a processed sheet's parts by hand. SELECT, then
// click the parts on the sheet (again: taken out); the lead-out, radius and lead-in in the drawing (from the
// Technology row's Loop corners, else 3 / 2 / 3 mm); APPLY: a loop at each free sharp corner of the parts'
// outlines and holes where it has room (not the corner the lead is on, not into another part or off the
// sheet); RESET: as Auto cut makes them (its Loop corners on: the Technology row's loops, else none);
// DELETE: no loops. The toggle: the selected parts only, or every copy of them on the sheet. Loops set
// here stay when the sheet is processed again (kept with the changes made by hand).

type PartRef = { path: string; name?: string; no?: number };

/** No Technology row with a loop radius: these (lead-out 3, radius 2, lead-in 3 mm). */
export const LOOP_DEFAULT: LoopSpec = { outMm: 3, rMm: 2, inMm: 3 };

export function useCornerLoop({ index, single, sheets, parts, machine, onCut }: {
  index: number;
  /** one sheet open, this tool on (the parts are picked there) */
  single: boolean;
  sheets: NestedSheet[];
  parts: Map<string, PartRef>;
  machine: Machine;
  onCut: (index: number, cut: NonNullable<NestedSheet["cut"]>) => void;
}): { panel: ReactNode; cut: CutMode } {
  const sheet = sheets[index] as NestedSheet | undefined;
  const paths = useMemo(() => new Map([...parts].map(([id, r]) => [id, r.path])), [parts]);
  const live = useMemo(() => (sheet ? liveContours(sheet) : []), [sheet]);
  const row = sheet ? techRowFor(machine.technologies, sheet.material, sheet.thicknessMm)?.row : undefined;
  const fromTech = loopSpecOf(row);
  const [all, setAll] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [draft, setDraft] = useState<LoopSpec>(fromTech ?? LOOP_DEFAULT);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  // another sheet: its own parts, and its Technology row's values
  useEffect(() => { setPicked([]); setMsg(null); setDraft(fromTech ?? LOOP_DEFAULT); }, [index, sheet?.material, sheet?.thicknessMm]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!single) setPicking(false); }, [single]);

  /** a contour that can have loops: an outline or hole, whole, or a piece of one (Break cut, Micro joint);
   *  not a common cut block's, not an inline cut's */
  const canLoop = (c: CutContour) => !c.parts && !c.common && !c.inline && (loopable(c) || (!!c.bc && (c.kind === "outer" || c.kind === "inner")));
  /** a part's contours that can have loops (its own outline and holes, processed) */
  const loopablesOf = (i: number) => live.filter((c) => c.part === i && canLoop(c));
  const processed = (i: number) => live.some((c) => (c.parts ?? [c.part]).includes(i));
  const nameOf = (i: number) => { const p = sheet?.parts[i]; return p ? parts.get(p.partId)?.name ?? p.partId : "?"; };
  const noOf = (i: number) => { const p = sheet?.parts[i]; return p ? parts.get(p.partId)?.no : undefined; };

  const pick = (i: number) => {
    if (!sheet) return;
    if (picked.includes(i)) { setPicked((l) => l.filter((x) => x !== i)); return; }
    if (!processed(i)) { setMsg({ text: `${nameOf(i)} is not processed yet: process the sheet first (Auto cut)`, bad: true }); return; }
    if (!loopablesOf(i).length) { setMsg({ text: `${nameOf(i)} is cut in a common cut block or an inline cut: no corner loops there`, bad: true }); return; }
    setMsg(null);
    setPicked((l) => [...l, i]);
  };

  /** the parts it works on: the picked ones, and with All copies every copy of them on the sheet */
  const targets = (): number[] => {
    if (!sheet) return [];
    if (!all) return picked;
    const ids = new Set(picked.map((i) => sheet.parts[i]?.partId));
    return sheet.parts.flatMap((p, i) => (ids.has(p.partId) ? [i] : []));
  };

  const run = async (op: "apply" | "reset" | "delete") => {
    if (!sheet?.cut || busy) return;
    const ts = new Set(targets());
    if (!ts.size) { setMsg({ text: "Select the parts first: SELECT, then click them on the sheet", bad: true }); return; }
    const kerf = sheet.kerfMm ?? gapsFor(machine, sheet.material, sheet.thicknessMm).kerfMm ?? 0;
    // the values to put on: the drawing's (APPLY), the Auto cut's (RESET: its Loop corners on)
    const spec = op === "apply" ? draft : op === "reset" ? sheet.cut.loops ?? null : null;
    if (op === "apply") {
      const small = loopProblem(draft, kerf);
      if (small) { setMsg({ text: `Not applied: ${small.replace("in the Technology table (Loop corners)", "here")}`, bad: true }); return; }
      if (!(draft.rMm > 0)) { setMsg({ text: "Not applied: the radius must be more than 0", bad: true }); return; }
    }
    setBusy(true);
    try {
      const mirrored = !!sheet.cut.mirrored;
      const blockerOf = spec ? await loopBlocker(sheet, paths, machine, mirrored, kerf) : null;
      const ctx = leadCtx(sheet, paths, machine);
      const liveSet = new Set<CutContour>(live);
      let loops = 0, contours = 0;
      const done = new Set<number>();
      // a contour in pieces (Break cut, Micro joint): its loops worked out once on the whole contour as drawn
      // (started half way along its first side, so no corner is left out as the start), shared by its pieces
      const byPlan = new Map<string, CornerLoop[]>();
      const loopsOf = (c: CutContour): CornerLoop[] => {
        if (!spec || !blockerOf) return [];
        if (!c.bc) return cornerLoops(c, spec, blockerOf(c));
        const id = c.bc.plan.id;
        let got = byPlan.get(id);
        if (!got) {
          const L = loopOf(ctx, c, mirrored);
          got = [];
          if (L && L.lp.length >= 3) {
            const lp = L.lp, m: [number, number] = [(lp[0][0] + lp[1][0]) / 2, (lp[0][1] + lp[1][1]) / 2];
            const whole: CutContour = { part: c.part, kind: c.kind, pts: [m, ...lp.slice(1), lp[0], m], leadIn: [], leadOut: [] };
            got = cornerLoops(whole, spec, blockerOf(whole));
            loops += got.length;
          }
          byPlan.set(id, got);
        }
        return got;
      };
      const next = sheet.cut.contours.map((c) => {
        if (!liveSet.has(c) || !ts.has(c.part) || !canLoop(c)) return c;
        const { loops: _l, loopSpec: _s, ...rest } = c; void _l; void _s;
        const made = loopsOf(c);
        if (!c.bc) loops += made.length;
        contours++; done.add(c.part);
        return {
          ...rest,
          ...(made.length ? { loops: made } : {}),
          ...(op === "apply" ? { loopSpec: draft } : op === "delete" ? { loopSpec: null } : {}),
        } as CutContour;
      });
      if (!contours) { setMsg({ text: "The selected parts have no outline or hole to put loops on", bad: true }); return; }
      onCut(index, { ...sheet.cut, contours: next });
      diag("process", `Corner loop ${op} on sheet ${index + 1}`, { parts: done.size, loops, all });
      const n = `${done.size} ${done.size === 1 ? "part" : "parts"}`;
      setMsg(op === "delete" ? { text: `Loops deleted on ${n}` }
        : op === "reset" ? { text: spec ? `${n} back to Auto cut's loops: ${loops} ${loops === 1 ? "loop" : "loops"}` : `${n} back to Auto cut: no loops (Loop corners was off)` }
        : loops ? { text: `${loops} ${loops === 1 ? "loop" : "loops"} on ${n}` }
        : { text: `No loops on ${n}: no free sharp corner with room for this loop (the corner of the lead has none)`, bad: true });
    } finally { setBusy(false); }
  };

  const noCut = !sheet?.cut || !live.length;
  const can = single && !noCut;

  const panel = (
    <aside className="mn-parts ac li cl" aria-label="Corner loop">
      <header className="sol-head ac-head"><span className="itool-box ac-icon-sm" aria-hidden="true"><img src={toolCornerLoop} alt="" draggable={false} /></span><h2>Corner loop</h2></header>
      <div className="ac-body">
        <div className="li-top">
          <span className="cols-toggle li-scope" role="radiogroup" aria-label="Change">
            <button type="button" role="radio" aria-checked={!all} className={!all ? "is-on" : ""} onClick={() => setAll(false)}
              title="This part: only the selected parts get the change">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" /></svg>
            </button>
            <button type="button" role="radio" aria-checked={all} className={all ? "is-on" : ""} onClick={() => setAll(true)}
              title="All copies: every copy of the selected parts on this sheet gets the same change">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <rect x="1.5" y="1.5" width="5.5" height="5.5" /><rect x="9" y="1.5" width="5.5" height="5.5" />
                <rect x="1.5" y="9" width="5.5" height="5.5" /><rect x="9" y="9" width="5.5" height="5.5" />
              </svg>
            </button>
          </span>
          <span className="li-scope-label">{all ? "All copies" : "This part"}</span>
        </div>
        <div className="li-draw" aria-label="Corner loop values">
          <LoopEditor spec={draft} onChange={setDraft} />
        </div>
        <div className="ac-pickbar">
          <button type="button" className={`btn btn-plain${picking ? " is-on" : ""}`} aria-pressed={picking} disabled={!can} onClick={() => setPicking((v) => !v)}
            title={can ? "On: click a part on the sheet to select it, click it again to take it out" : noCut ? "Process the sheet first (Auto cut)" : "Open a sheet (VIEW / EDIT) to select its parts"}>Select</button>
          <button type="button" className="btn btn-plain ac-clear" disabled={!picked.length} onClick={() => { setPicked([]); setMsg(null); }}>Clear all</button>
        </div>
        <div className="ac-list cl-list pane-scroll">
          <div className="ac-table">
            {picked.map((i) => {
              const no = noOf(i);
              const c = no !== undefined ? partColor(no) : null;
              return (
                <div key={i} className="ac-row">
                  <span className="ac-no" style={c ? { color: c.stroke, borderColor: c.stroke } : undefined}>{no ?? ""}</span>
                  <span className="ac-name cl-name" title={nameOf(i)}>{nameOf(i)}</span>
                </div>
              );
            })}
            {!picked.length && <p className="ac-empty">{!single ? "Open a sheet (VIEW / EDIT) to put loops on its parts." : noCut ? "Process the sheet first (Auto cut)." : picking ? "Click the parts on the sheet." : "Press SELECT, then click the parts on the sheet."}</p>}
          </div>
        </div>
        <div className="ac-pickbar li-bar">
          <button type="button" className="btn btn-plain li-reset" disabled={!picked.length || busy || !can}
            title="Back to the loops Auto cut makes (Loop corners on: the Technology row's; off: none)" onClick={() => void run("reset")}>Reset</button>
          <button type="button" className="btn btn-plain li-apply is-on" disabled={!picked.length || busy || !can}
            title={all ? "A loop at each free sharp corner of the selected parts and every copy of them" : "A loop at each free sharp corner of the selected parts"}
            onClick={() => void run("apply")}>Apply</button>
        </div>
        <div className="ac-pickbar li-bar">
          <button type="button" className="btn btn-plain li-del" disabled={!picked.length || busy || !can} title="No corner loops on the selected parts"
            onClick={() => void run("delete")}>Delete</button>
          <span className="li-spacer" />
        </div>
        <p className="rule-help ac-help">Lengths in mm. A loop goes at each free sharp corner where it has room: not at the corner the lead is on, not into another part or off the sheet. {fromTech ? `${sheet?.material} ${sheet?.thicknessMm} mm: values from the Technology table.` : "No loop in the Technology table for this sheet: 3 / 2 / 3 mm."}</p>
        {msg && <p className={`tech-msg ac-msg${msg.bad ? " is-bad" : ""}`} role="status">{msg.text}</p>}
      </div>
    </aside>
  );

  return {
    panel,
    cut: {
      picking: can && picking, picked: can ? picked : [], noNumbers: true, onPick: pick, panel,
      hint: !single ? "Open a sheet to put corner loops on its parts." : noCut ? "Process the sheet first (Auto cut), then put corner loops on its parts here."
        : picking ? "Click the parts to put loops on (again: taken out), then APPLY." : "SELECT, then click the parts on the sheet.",
    },
  };
}

const OUT = "#e0352b", IN = "#22a046", RAD = "#1e8db5";

/**
 * The loop drawn big at a corner of the part (up left), its values in boxes beside it: the cut comes down the
 * part's edge and runs on past the corner (lead-out, red), turns round the radius (blue) and comes back in
 * to the corner in line with the next edge (lead-in, green). Not to scale.
 */
export function LoopEditor({ spec, onChange }: { spec: LoopSpec; onChange: (s: LoopSpec) => void }) {
  const C = [138, 100], R = 78;
  const box = (k: keyof LoopSpec, x: number, y: number, color: string, label: string) => (
    <label key={k} className="li-val" style={{ left: `${(x / 300) * 100}%`, top: `${(y / 220) * 100}%`, borderColor: color }} title={label}>
      <NumInput value={spec[k]} min={0} placeholder="0" aria-label={label} className="li-num" onCommit={(n) => onChange({ ...spec, [k]: Math.min(999, n) })} />
      <span>mm</span>
    </label>
  );
  return (
    <div className="li-editor">
      <svg viewBox="0 0 300 220" aria-hidden="true">
        <rect x={14} y={14} width={C[0] - 14} height={C[1] - 14} fill="rgba(27,42,48,.09)" />
        <path d={`M14 ${C[1]}H${C[0]}V14`} stroke="var(--ink, #1b2a30)" strokeWidth={5} fill="none" />
        <path d={`M${C[0]} ${C[1]}V${C[1] + R}`} stroke={OUT} strokeWidth={5} strokeLinecap="round" />
        <path d={`M${C[0]} ${C[1] + R}A${R} ${R} 0 0 0 ${C[0] + R} ${C[1]}`} stroke={RAD} strokeWidth={4.5} fill="none" strokeLinecap="round" />
        <path d={`M${C[0] + R} ${C[1]}H${C[0]}`} stroke={IN} strokeWidth={5} strokeLinecap="round" />
      </svg>
      {box("outMm", C[0] - 42, C[1] + R * 0.55, OUT, "Lead-out (mm): on past the corner, in line with the edge")}
      {box("rMm", C[0] + R + 22, C[1] + R + 8, RAD, "Radius (mm) of the loop")}
      {box("inMm", C[0] + R * 0.62, C[1] - 22, IN, "Lead-in (mm): back in to the corner, in line with the next edge")}
    </div>
  );
}
