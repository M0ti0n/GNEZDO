import { NAME_ATS, type NameAt as NameAtT } from "../import/markings";
import { ALL_SNAPS, SNAP_KINDS, snapsOn } from "../import/draw";
import { desktop } from "../api/desktop";
import { useState } from "react";
import { NumInput } from "../components/NumInput";
import { DEFAULT_RULES, ROTATIONS, SPLINE_TOL_DEFAULT, SPLINE_TOL_MAX, SPLINE_TOL_MIN, splineTolOf, type ImportRules } from "../import/rules";
import { ColourLists } from "./ColourLists";
import { DEFAULT_NESTING_RULES, SEARCH_GROWTH_MAX, SEARCH_GROWTH_MIN, type LastSheetGoal, type NestingRules, CLEANUP_PCT_MIN, CLEANUP_PCT_MAX, type SideBySide } from "../job/nestRules";

/** A nest of `min` minutes split by the cleanup share: "3 min 54 s, cleanup 2 min 6 s". */
function cleanupSplit(min: number, pct: number): string {
  const f = (s: number) => { const m = Math.floor(s / 60), r = Math.round(s % 60); return r ? (m ? `${m} min ${r} s` : `${r} s`) : `${m} min`; };
  const c = Math.round(min * 60 * pct / 100);
  return `${f(min * 60 - c)}, cleanup ${f(c)}`;
}

/** Where shared settings are kept: the server (for everyone), or this PC's GNEZDO (desktop). */
const savedShared = () => (desktop.on ? "Saved in GNEZDO on this PC." : "Saved on the server, for everyone.");

type Tab = "import" | "nesting";

const TABS: { id: Tab; label: string }[] = [
  { id: "import", label: "Import rules" },
  { id: "nesting", label: "Nesting rules" },
];

const TAB_KEY = "gnezdo.rulesTab";

// Settings -> Rules, a tab each: Import rules decide how new drawings are read; Nesting rules how parts are nested.
/** shared: on the server, for everyone (else this browser: the demo); isAdmin: may change them */
export function RulesTabs({ rules, onChange, nesting, onNesting, shared, isAdmin }: {
  rules: ImportRules; onChange: (r: ImportRules) => void; nesting: NestingRules; onNesting: (r: NestingRules) => void; shared: boolean; isAdmin: boolean;
}) {
  const [tab, setTabState] = useState<Tab>(() => { try { return localStorage.getItem(TAB_KEY) === "nesting" ? "nesting" : "import"; } catch { return "import"; } });
  const setTab = (t: Tab) => { setTabState(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* not kept */ } };
  const set = (patch: Partial<ImportRules>) => onChange({ ...rules, ...patch });

  return (
    <div className="settings-main rules-main">
      <header className="settings-head">
        <h2>Rules</h2>
        <div className="rules-tabs" role="tablist" aria-label="Rules">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        {!isAdmin && <p className="admin-only">Only an admin can change the rules.</p>}
      </header>

      <fieldset className="admin-lock" disabled={!isAdmin}>
      {tab === "nesting" ? <NestingRulesPane r={nesting} set={onNesting} shared={shared} /> : <>
        <p className="rules-lead">How new drawings are read. Changes apply to files imported from now on; parts already in the import list keep their lines.</p>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={rules.mirrorWithoutTracing} onChange={(e) => set({ mirrorWithoutTracing: e.target.checked })} />
            <span><b>Allow mirror for parts without tracing</b>
              <small>Mirror is ticked by default on import. Parts with tracing (engraving, markings) are not mirrored, so the engraving is not reversed, unless you tick Mirror for such a part yourself (Import 2D or Process); a part's own Mirror (Part properties) stands, and the Mirror tool in Manual nest mirrors any part. A Part name or TEXT alone doesn't stop mirroring: on a mirrored part it is engraved at the mirrored spot, still reading the right way round (a text like "LEFT" then stands on the mirrored, right-hand part: untick Mirror for such parts). Open cut lines do not stop mirroring either.</small></span>
          </label>
        </section>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={rules.qtyFromName} onChange={(e) => set({ qtyFromName: e.target.checked })} />
            <span><b>Take the number of pieces from the file name</b>
              <small>The last number in the file name is the number of pieces needed, e.g. <code>1625-25-01_P1_3pcs</code> → 3. It is shown
                in Parts and becomes Qty req when the part is added to a job. Off: nothing is taken from the name, and Qty req starts at 0
                in the job, to be set by hand.</small></span>
          </label>
        </section>

        <section className="rule">
          <h3>Default rotations</h3>
          <p className="rule-help">Ticked in the import Properties for every new list. Can be changed per import.</p>
          <div className="rule-row">
            {ROTATIONS.map((r) => (
              <label key={r} className="chk chk-box">
                <input type="checkbox" checked={rules.defaultRotations.includes(r)}
                  onChange={(e) => set({
                    defaultRotations: e.target.checked
                      ? ROTATIONS.filter((x) => x === r || rules.defaultRotations.includes(x))
                      : rules.defaultRotations.filter((x) => x !== r),
                  })} />
                {r}°
              </label>
            ))}
          </div>
        </section>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={rules.defaultFiller} onChange={(e) => set({ defaultFiller: e.target.checked })} />
            <span><b>Filler ticked by default</b>
              <small>Fillers are parts cut often and in bulk, not for one project and quantity. Nesting puts them only into gaps
                left among the other parts, so material is not wasted, but never adds a sheet for them or fills the empty end of the last sheet.
                Can be changed per import and per part.</small></span>
          </label>
        </section>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={!!rules.autoNameMark} onChange={(e) => set({ autoNameMark: e.target.checked })} />
            <span><b>Part name marking on new parts</b>
              <small>When new parts are saved (Process, Process all), each gets its name traced (engraved) on it, as the MARKINGS tool&apos;s
                Part name: in the material, clear of the edges, holes and other tracing, in the place chosen below, the letters as big as the part allows.
                A part where the name fits nowhere, or that has a Part name marking placed by hand, is saved as it is. Parts edited
                from the database are left alone.</small></span>
          </label>
          {(() => {
            const first = rules.nameMarkAt ?? "middle", second = rules.nameMarkAt2 ?? "anywhere", off = !rules.autoNameMark;
            const label = (a: string) => NAME_ATS.find((o) => o.id === a)?.label.toLowerCase() ?? a;
            const picker = (on: string, pick: (a: NameAtT) => void, name: string) => (
              <div className="origin-sheet name-at-part" role="radiogroup" aria-label={name}>
                {NAME_ATS.map((o) => (
                  <button key={o.id} type="button" role="radio" aria-checked={on === o.id} aria-label={o.label} title={o.label} disabled={off}
                    className={`origin-corner is-${o.id}${on === o.id ? " is-on" : ""}`} onClick={() => pick(o.id)}><span>NAME</span></button>
                ))}
              </div>
            );
            return (
              <div className={`name-at-pick${off ? " is-off" : ""}`}>
                <div className="name-at-row">
                  <div><b className="name-at-h">First choice</b>{picker(first, (a) => set({ nameMarkAt: a }), "First choice")}</div>
                  <div><b className="name-at-h">If it doesn&apos;t fit there</b>{picker(second, (a) => set({ nameMarkAt2: a }), "If it does not fit there")}
                    <div className="name-at-more">
                      {(["anywhere", "nowhere"] as const).map((a) => (
                        <button key={a} type="button" disabled={off} className={`btn btn-plain${second === a ? " is-on" : ""}`} aria-pressed={second === a}
                          onClick={() => set({ nameMarkAt2: a })}>{a === "anywhere" ? "Anywhere" : "Nowhere"}</button>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="rule-help">The name goes in the {label(first)} {first === "middle" ? "area" : "quarter"} of the part if it fits there
                  {second === "anywhere" ? ", else as near it as it fits anywhere on the part" : second === "nowhere" ? ", else the part gets no name"
                    : `, else in the ${label(second)} ${second === "middle" ? "area" : "quarter"}, else the part gets no name`} (the part as drawn in Import 2D).</p>
                <label className="rule-field name-big">
                  <span>BIG letters on parts from</span>
                  <span className="rule-num"><input type="number" className="field" min={50} max={10000} step={10} disabled={off}
                    value={rules.nameBigFromMm ?? 500} onChange={(e) => { const n = Number(e.target.value); if (n >= 50) set({ nameBigFromMm: Math.round(n) }); }} /> mm</span>
                </label>
                <p className="rule-help">Measured on the part&apos;s shorter side: from this size the name is BIG (14 mm letters), smaller parts MEDIUM (7 mm), and SMALL
                  (3.5 mm) where nothing bigger fits. Bigger letters go first: BIG at the second choice before MEDIUM at the first.</p>
              </div>
            );
          })()}
        </section>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={rules.commonOnOutline} onChange={(e) => set({ commonOnOutline: e.target.checked })} />
            <span><b>Common cut ticked for new parts</b>
              <small>Common cut is ticked in the import Properties: every straight line of a part&apos;s outline may then be shared with a
                neighbor and cut once (holes and arcs are left out). Lines can be left out per part with the importer&apos;s Common cut tool.
                Common cut is still chosen job by job (Custom nest, the Common cut button or the snapping key in Manual nest). Off by default.</small></span>
          </label>
        </section>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={rules.allLayersAsOne} onChange={(e) => set({ allLayersAsOne: e.target.checked })} />
            <span><b>Treat all layers as one layer</b>
              <small>Layer names are ignored. If a part is drawn on different layers, mark the tracing and open cut lines by hand.</small></span>
          </label>
          {!rules.allLayersAsOne && (
            <div className="rule-sub">
              <label className="rule-field">
                <span>Tracing layers</span>
                <input className="field" value={rules.traceLayers} onChange={(e) => set({ traceLayers: e.target.value })} />
              </label>
              <label className="rule-field">
                <span>Open cut layers</span>
                <input className="field" value={rules.openCutLayers} onChange={(e) => set({ openCutLayers: e.target.value })} />
              </label>
              <p className="rule-help">Words at the start of a word in the layer name, separated by commas, upper or lower case: <code>MARK</code> matches <code>MARK</code>, <code>MARKING_1</code> and <code>LASER-MARK</code>, but not <code>REMARKS</code>; <code>SIGN</code> does not match <code>DESIGN</code>. Layer names win over colors.</p>
            </div>
          )}
        </section>

        <section className="rule">
          <label className="rule-check">
            <input type="checkbox" checked={rules.coloursAsCuts} onChange={(e) => set({ coloursAsCuts: e.target.checked })} />
            <span><b>Treat different colors as different cuts</b>
              <small>Line colors from the drawing decide what the laser does: each list below says which colors mean what.
                Layer names (above) win over colors.</small></span>
          </label>
          {rules.coloursAsCuts && (
            <div className="rule-sub">
              <ColourLists value={rules.colours} onChange={(colours) => set({ colours })} />
            </div>
          )}
        </section>

        <section className="rule">
          <h3>Splines and short lines to polyline</h3>
          <label className="rule-field">
            <span>Tolerance</span>
            <span className="rule-num">
              <NumInput className="field" value={splineTolOf(rules)} min={SPLINE_TOL_MIN} aria-label="Splines to polyline tolerance (mm)"
                onCommit={(n) => set({ splineTolMm: Math.min(SPLINE_TOL_MAX, Math.max(SPLINE_TOL_MIN, Math.round(n * 1000) / 1000)) })} /> mm
            </span>
          </label>
          <p className="rule-help">Geometry check → Splines → <b>To polyline</b> turns splines into lines and arcs that stay at most this far
            from the spline. The 3D Extractor uses it too, for curves of a flat pattern that come as many short lines (round reliefs across bends): they are joined into lines and arcs. Smaller: closer to the curve, more pieces. Larger: fewer, longer pieces. {SPLINE_TOL_MIN} to {SPLINE_TOL_MAX} mm,
            default {SPLINE_TOL_DEFAULT} mm.</p>
        </section>

        <section className="rule">
          <h3>Snapping while drawing</h3>
          <p className="rule-help">What points snap to on the import canvas (drawing tools, dimensions, offset). Perpendicular and tangent work from the last point placed.</p>
          <div className="rule-row">
            {SNAP_KINDS.map((k) => {
              const now = snapsOn(rules.snaps, rules.snapsKnown), on = now.includes(k.id);
              return (
                <label key={k.id} className="chk chk-box" title={k.tip}>
                  <input type="checkbox" checked={on}
                    onChange={(e) => set({ snaps: e.target.checked ? ALL_SNAPS.filter((x) => x === k.id || now.includes(x)) : now.filter((x) => x !== k.id), snapsKnown: ALL_SNAPS })} />
                  {k.label}
                </label>
              );
            })}
          </div>
        </section>

        <section className="rule rule-fixed">
          <h3>Always checked before processing</h3>
          <ul>
            <li>Cutting contours are closed: outside and inside (windows, holes).</li>
            <li>Tracing and open cut lines lie inside the part, not outside it and not inside a window.</li>
          </ul>
        </section>

        <footer className="settings-foot">
          {shared ? savedShared() : "Saved in this browser."}{" "}
          <button className="link" onClick={() => onChange(DEFAULT_RULES)}>Reset to defaults</button>
        </footer>
      </>}
      </fieldset>
    </div>
  );
}

function NestingRulesPane({ r, set, shared }: { r: NestingRules; set: (n: NestingRules) => void; shared: boolean }) {
  return (
    <>
      <p className="rules-lead">How parts are nested. Changes apply from the next use.</p>

      <section className="rule">
        <h3>Manual nest</h3>
        <label className="rule-check">
          <input type="checkbox" checked={r.arrangeToOrigin} onChange={(e) => set({ ...r, arrangeToOrigin: e.target.checked })} />
          <span><b>Arrange moves the parts towards the machine's 0,0</b>
            <small>On: the selected parts are nested into the free space nearest 0,0, also into gaps among other parts, so they may
              move across the sheet. Off: they are packed together where they are, from the corner of the selection nearest 0,0.</small></span>
        </label>
        <label className="rule-field">
          <span>Common cut</span>
          <select className="field" value={r.commonShape} aria-label="Common cut: the shape of the block" onChange={(e) => set({ ...r, commonShape: e.target.value as "keep" | "rows" })}>
            <option value="keep">Keep the shape they are in</option>
            <option value="rows">Long rows</option>
          </select>
        </label>
        <p className="rule-help">The Common cut tool on copies of one part: Keep the shape they are in (default) joins them into a block of
          the same shape as they lie, so a 4 × 3 grid made with Grid stays 4 × 3. Long rows: as long rows as fit (fewest rows to cut).</p>
      </section>

      <section className="rule">
        <h3>Automatic nest</h3>
        <label className="rule-field">
          <span>Last sheet</span>
          <select className="field" value={r.lastSheet} aria-label="Last sheet" onChange={(e) => set({ ...r, lastSheet: e.target.value as LastSheetGoal })}>
            <option value="box">Smallest box at 0,0</option>
            <option value="x">Shortest along X</option>
            <option value="y">Shortest along Y</option>
          </select>
        </label>
        <p className="rule-help">How the parts of the last sheet (or of the only one) are packed once the nest is done. Smallest box at 0,0: into
          the smallest rectangle from the machine's 0,0, so the rest of the sheet stays usable both ways (as Arrange packs). Shortest along
          X: as short as they can be along X, over the sheet's whole width, leaving a strip of the full width. Shortest along Y: the same
          along Y. Thorough gives this the time its nest did not need.</p>
        <label className="rule-field">
          <span>Search step</span>
          <span className="rule-num">
            {/* taken when the field is left (Enter): clamping every keystroke turned "1.33" into 1.23 */}
            <NumInput className="field" value={r.searchGrowth} min={SEARCH_GROWTH_MIN} aria-label="Search step"
              onCommit={(n) => set({ ...r, searchGrowth: Math.min(SEARCH_GROWTH_MAX, Math.max(SEARCH_GROWTH_MIN, Math.round(n * 100) / 100)) })} /> ×
          </span>
        </label>
        <p className="rule-help">The nest searches in rounds, each this many times wider than the last. Smaller: more, shorter rounds, so
          better layouts show up more often and less time is spent in a round that is still unfinished at the end; but the widest rounds
          come later. Larger: the widest rounds sooner, in fewer, longer steps. The last round is always sized to finish in the time
          left. Default 1.5 (PackingSolver's own); on the test job 1.33 gave the same layouts.</p>
        <label className="rule-field">
          <span>Thorough: time</span>
          <select className="field" value={r.thoroughMinutes} aria-label="Thorough: time"
            onChange={(e) => set({ ...r, thoroughMinutes: Number(e.target.value) })}>
            <option value={2}>2 min</option>
            <option value={3}>3 min</option>
            <option value={4}>4 min</option>
          </select>
        </label>
        <label className="rule-field">
          <span>Thorough: cleanup</span>
          <span className="rule-num">
            <input type="range" min={CLEANUP_PCT_MIN} max={CLEANUP_PCT_MAX} step={5} value={r.thoroughCleanupPct} aria-label="Thorough: time for the cleanup"
              onChange={(e) => set({ ...r, thoroughCleanupPct: Number(e.target.value) })} /> {r.thoroughCleanupPct} %
          </span>
        </label>
        <p className="rule-help">How long a Thorough nest runs, and how much of that goes to the cleanup after the nest; the nest gets
          the rest, less the preparation before it (about 15 s on a fast PC, up to a minute on a slow one with a big job).
          {" "}{r.thoroughMinutes} min: nest about {cleanupSplit(r.thoroughMinutes, r.thoroughCleanupPct)}. Defaults 3 min, 45 %. The cleanup's last tries
          are not cut off, so a big job can take up to about a minute longer. On a slow PC a big job's nest may need more than Thorough
          gives it: use Custom with more minutes there.</p>
        <label className="rule-field">
          <span>Custom: cleanup</span>
          <span className="rule-num">
            <input type="range" min={CLEANUP_PCT_MIN} max={CLEANUP_PCT_MAX} step={5} value={r.cleanupPct} aria-label="Custom: time for the cleanup"
              onChange={(e) => set({ ...r, cleanupPct: Number(e.target.value) })} /> {r.cleanupPct} %
          </span>
        </label>
        <p className="rule-help">How much of a Custom nest's minutes goes to the cleanup after the nest (filling gaps, and nesting the
          last sheet again with the emptiest ones so a sheet can go); the nest gets the rest. 6 min: nest about {cleanupSplit(6, r.cleanupPct)}.
          A slower PC needs more for the nest (25-35 %); a fast one whose nest finds its best layout early gets more from the cleanup
          (40-50 %). Default 35 %. The cleanup's last tries are not cut off, so a big job can take up to about a minute longer than set.
          Fast and Thorough keep their own times.</p>
        <label className="rule-field">
          <span>Second nest</span>
          <select className="field" value={r.secondNest} aria-label="Second nest"
            onChange={(e) => set({ ...r, secondNest: e.target.value as SideBySide })}>
            <option value="auto">Auto</option>
            <option value="off">Off</option>
          </select>
        </label>
        <p className="rule-help">Thorough and Custom. Off (default): one main nest; its cleanup gets all the threads (16 threads: 5
          tries at once). Auto: on a PC with 8 or more threads two main nests run side by side, one filling each sheet along its length
          and one across its width, and the better one is kept; the cleanup then has half the threads each (3 tries at once). On the
          1236-part test job both gave 21 sheets and Off left more free on the last one. A PC with fewer than 8 threads runs one nest
          either way.</p>
        <label className="rule-field">
          <span>Cleanup tries side by side</span>
          <select className="field" value={r.cleanupSideBySide} aria-label="Cleanup tries side by side"
            onChange={(e) => set({ ...r, cleanupSideBySide: e.target.value as SideBySide })}>
            <option value="auto">Auto</option>
            <option value="off">Off</option>
          </select>
        </label>
        <p className="rule-help">Thorough and Custom: the cleanup nests the last sheet again with the emptiest ones, trying 2, 3 … 6
          sheets on one less. Auto (default): as many tries side by side as the PC has threads for, one more for every 8 threads
          (under 8: one after another; 8-15: 2; 16-23: 3; 24-31: 4; 32 and more: 5). Off: always one after another, for a server whose
          CPU other programs need too. A try keeps 2-3 threads busy; with too many at once each one gets weaker (a 4-thread laptop
          with 2 at once: 22 sheets, one after another: 21).</p>
        <label className="rule-check">
          <input type="checkbox" checked={r.fastCleanup} onChange={(e) => set({ ...r, fastCleanup: e.target.checked })} />
          <span><b>Fast: thorough cleanup</b> (up to 10 s more)</span>
        </label>
        <p className="rule-help">Fast's cleanup also nests the last sheet again with the emptiest ones, as Thorough does: big parts left
          on the last sheet, which no gap of a fuller sheet takes, can then move. Kept when a sheet goes, or when the last sheet comes
          out clearly emptier (a bigger remnant). Only used when it has a chance; Fast takes about 10 s longer, sometimes a little more. On by default.</p>
      </section>

      <section className="rule">
        <h3>Custom nest: blocks (experimental)</h3>
        <label className="rule-field">
          <span>Block margin</span>
          <span className="rule-num">
            <input className="field" type="number" min={0} max={30} step={1} value={r.blockMarginPct}
              onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) set({ ...r, blockMarginPct: Math.min(30, Math.max(0, n)) }); }} /> %
          </span>
        </label>
        <p className="rule-help">Before nesting, every big part with pockets (an L, a comb, a slanted plate) gets other parts into its bounding
          box, the biggest that fit first, so it nests as a near-rectangle block. The box may grow by this share of its width or height
          when that fits a bigger part and makes the block fuller. 0: the block stays within the part's own box. Only for a Custom nest
          with Blocks chosen; Fast and Thorough make no blocks.</p>
      </section>

      <footer className="settings-foot">
        {shared ? savedShared() : "Saved in this browser."}{" "}
        <button className="link" onClick={() => set(DEFAULT_NESTING_RULES)}>Reset to defaults</button>
      </footer>
    </>
  );
}
