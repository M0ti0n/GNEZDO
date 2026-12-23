import { useEffect, useMemo, useRef, useState } from "react";
import { desktop } from "../api/desktop";
import { auth, moveText } from "../api/auth";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { machineFileName, machineZip, readMachineFile } from "../job/machineFile";
import { NavClose } from "./NavClose";
import { IconClose } from "../components/Icons";
import { ProjectsSettings } from "../components/ProjectsSettings";
import { RulesTabs } from "./RulesPage";
import type { ImportRules } from "../import/rules";
import { loadJobNames, saveJobNames, suggestJobName, type JobNameRule } from "../job/jobName";
import { loadViewPrefs, saveViewPrefs, type ViewPrefs } from "../job/viewPrefs";
import { flush, logDownloadUrl, logSettings, reportProblem, setLogEnabled, type LogSettings as LogSettingsData } from "../job/diag";
import { Combobox } from "../components/Combobox";
import { DatabaseForm } from "../components/DatabaseSetup";
import { data, restartFresh, type DataInfo } from "../api/data";
import { api } from "../api/api";
import { NumInput } from "../components/NumInput";
import { TechnologySettings } from "../components/TechnologySettings";
import { LeadsSettings } from "../components/LeadsSettings";
import { NcOutputSettings } from "../components/NcOutputSettings";
import { MachineFoldersSettings } from "../components/MachineFoldersSettings";
import { ToolsSettings } from "../components/ToolsSettings";
import { AdminSettings } from "../components/AdminSettings";
import { AboutSettings } from "../components/AboutSettings";
import type { NestingRules } from "../job/nestRules";
import { SETTING_PARTS, partSummary, readSettingsFile, settingsFileName, settingsFileText, type SettingsBundle } from "../job/settingsFile";
import { downloadText } from "../job/ncFile";
import type { Me } from "../api/auth";
import { usePickLists } from "../components/pickLists";
import { DEFAULT_STOCK_SETTINGS, MACHINE_LIMIT, fitsMachine, type StockSettings } from "../job/stock";
import { DEFAULT_CUT_ORDER, DEFAULT_RAPID_MM_MIN, LINE_CAPABILITIES, ORIGINS, TECHNOLOGIES, cutOrderOf, machineCan, newMachine, type Machine, type MachineList } from "../job/machine";
import { DEFAULT_KEYS, KEY_ACTIONS, RESERVED_KEYS, keyLabel, loadKeys, saveKeys, type KeyAction, type KeyMap } from "../job/manualKeys";
import { DEFAULT_MANUAL_VIEW, loadManualView, saveManualView, type ManualView } from "../job/manualView";
import { AiPersonalSection } from "../components/AiSettings";
import { ShortcutSettings } from "../shortcuts/ShortcutSettings";
import { clockOnly, dayOnly, fullDate } from "../components/format";

/** Where shared settings are kept: the server (for everyone), or this PC's GNEZDO (desktop). */
const savedShared = () => (desktop.on ? "Saved in GNEZDO on this PC." : "Saved on the server, for everyone.");

export type Section = "stock" | "machine" | "rules" | "tools" | "projects" | "personal" | "data" | "log" | "admin" | "about";
const SECTIONS: { id: Section; label: string; ready: boolean }[] = [
  { id: "stock", label: "Stock and remnants", ready: true },
  { id: "machine", label: "Machines", ready: true },
  { id: "rules", label: "Rules", ready: true },
  { id: "tools", label: "Special tools", ready: true },
  { id: "projects", label: "Projects and parts", ready: true },
  { id: "personal", label: "Personal", ready: true },
  { id: "data", label: "Data", ready: true },
  { id: "log", label: "Diagnostic log", ready: true },
  { id: "admin", label: "Administration", ready: true },
  { id: "about", label: "About", ready: true },
];

// The GNEZDO button -> Settings. Stock: the global sheet size and the three default sheet slots.
export function SettingsPage({ stock, onStock, machines, onMachines, shared, isAdmin = true, onClose, rules, onRules, startSection, startNo, onOpenJob, admin , nesting, onNesting, settingsFile }: {
  /** the section shown first (else Stock and remnants); shown again when startNo changes (the user menu -> Administration) */
  startSection?: Section;
  startNo?: number;
  /** Data -> Settings file: this page's shared settings, saving settings on the server, and which are not there yet */
  settingsFile?: SettingsFileProps;
  /** Rules -> Nesting rules */
  nesting: NestingRules;
  onNesting: (r: NestingRules) => void;
  /** Administration: an admin signed in to the server build (missing: no such section) */
  admin?: { me: Me; onMe: (m: Me) => void };
  /** Projects and parts: a job a part is used in, opened */
  onOpenJob?: (id: string, name: string) => void;
  /** Close (bottom of the list): back to Home */
  onClose?: () => void;
  /** Rules: the import rules (Nesting rules keep their own) */
  rules: ImportRules;
  onRules: (r: ImportRules) => void;
  stock: StockSettings; onStock: (s: StockSettings) => void;
  machines: MachineList; onMachines: (m: MachineList) => void;
  /** Machines are kept on the server (false: in this browser, the demo). */
  shared: boolean;
  /** Settings shared by everyone (machines, the log switch) are an admin's (the server build). */
  isAdmin?: boolean;
}) {
  const [mSel, setMSel] = useState(machines.defaultId);
  const machine = machines.list.find((m) => m.id === mSel) ?? machines.list[0];
  const setM = (patch: Partial<Machine>) => onMachines({ ...machines, list: machines.list.map((m) => (m.id === machine.id ? { ...m, ...patch } : m)) });
  const setTrim = (k: keyof Machine["trims"], v: number) => setM({ trims: { ...machine.trims, [k]: v } });
  const addMachine = () => {
    // a copy of the machine shown, without its folders: a new machine's NC files must not go to another
    // machine's folder unnoticed (its own folders are set in Folders)
    const m = newMachine(machines.list.length + 1, { ...machine, id: undefined, name: `Machine ${machines.list.length + 1}`, folders: undefined } as Partial<Machine>);
    const fresh = { ...m, id: `m${Date.now().toString(36)}`, folders: undefined };
    onMachines({ ...machines, list: [...machines.list, fresh] });
    setMSel(fresh.id);
  };
  // saved jobs per machine (the server's count): Delete machine says how many it has; a deleted machine's
  // jobs are offered to a machine added again under its name
  const [jobCounts, setJobCounts] = useState<Record<string, number> | null>(null);
  const loadCounts = () => auth.machineJobs().then((r) => setJobCounts(Object.fromEntries(r.map((x) => [x.machine, x.count])))).catch(() => setJobCounts(null));
  const jobsOf = (id: string) => (jobCounts?.[id] ?? 0) + (id === machines.defaultId ? jobCounts?.[""] ?? 0 : 0);
  const [delAsk, setDelAsk] = useState<{ to: string } | null>(null);
  const removeMachine = () => { if (machines.list.length >= 2) { void loadCounts(); setDelAsk({ to: "" }); } };
  const doRemove = async (to: string) => {
    setDelAsk(null);
    const gone = machine;
    let text = `${gone.name} deleted`;
    try {
      // jobs saved without a machine are the default machine's: deleting it, they become its by id (else they
      // would go to the next default unasked)
      if (gone.id === machines.defaultId && (jobCounts?.[""] ?? 0) > 0) await auth.moveJobs("", gone.id);
      if (to && jobsOf(gone.id) > 0) text += `. Its jobs to ${machines.list.find((m) => m.id === to)?.name ?? to}: ${moveText(await auth.moveJobs(gone.id, to))}`;
    } catch (e) { setMMsg({ text: `Not deleted: its jobs could not be moved: ${(e as Error).message}`, bad: true }); return; }
    const list = machines.list.filter((m) => m.id !== gone.id);
    const deleted = [...(machines.deleted ?? []).filter((d) => d.id !== gone.id), { id: gone.id, name: gone.name, at: new Date().toISOString(), machine: gone }].slice(-20);
    onMachines({ defaultId: machines.defaultId === gone.id ? list[0].id : machines.defaultId, list, deleted });
    setMSel(list[0].id);
    setMMsg({ text });
    void loadCounts();
  };
  // Restore: a deleted machine back as it was, with its id: its jobs (those not moved), folders and programs with it
  const restore = (id: string) => {
    const d = machines.deleted?.find((x) => x.id === id);
    if (!d?.machine || machines.list.some((m) => m.id === id)) return;
    const back = { ...newMachine(machines.list.length + 1), ...d.machine, trims: { ...newMachine(1).trims, ...(d.machine.trims ?? {}) } };
    onMachines({ ...machines, list: [...machines.list, back], deleted: (machines.deleted ?? []).filter((x) => x.id !== id) });
    setMSel(id);
    setMMsg({ text: `${back.name} restored${jobsOf(id) ? ` with ${jobsOf(id)} saved ${jobsOf(id) === 1 ? "job" : "jobs"}` : ""}` });
    void loadCounts();
  };
  const restorable = (machines.deleted ?? []).filter((d) => d.machine);
  // a deleted machine of this one's name whose jobs are still its
  const earlier = (machines.deleted ?? []).find((d) => d.id !== machine.id && d.name.trim().toLowerCase() === machine.name.trim().toLowerCase() && (jobCounts?.[d.id] ?? 0) > 0);
  const connect = async () => {
    if (!earlier) return;
    try {
      const r = await auth.moveJobs(earlier.id, machine.id);
      setMMsg({ text: `Jobs of the deleted ${earlier.name}: ${moveText(r)}`, bad: r.clash.length + r.open.length > 0 });
      if (!r.clash.length && !r.open.length) onMachines({ ...machines, deleted: (machines.deleted ?? []).filter((d) => d.id !== earlier.id) });
      void loadCounts();
    } catch (e) { setMMsg({ text: (e as Error).message, bad: true }); }
  };
  const [section, setSection] = useState<Section>(startSection ?? "stock");
  useEffect(() => { if (section === "machine") void loadCounts(); }, [section]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (startSection) setSection(startSection); }, [startSection, startNo]);
  const sections = SECTIONS.filter((s) => s.id !== "admin" || admin);
  const [mPage, setMPage] = useState<"machine" | "tech" | "leads" | "nc">("machine");
  // a machine's configuration as a file: Export gives a .zip, Import adds it (or replaces one of the same name)
  const mFile = useRef<HTMLInputElement>(null);
  const [mMsg, setMMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [mReplace, setMReplace] = useState<Machine | null>(null);
  const exportMachine = () => {
    const url = URL.createObjectURL(new Blob([machineZip(machine).slice()], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url; a.download = machineFileName(machine); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const addImported = (m: Machine, replace?: Machine) => {
    const list = replace ? machines.list.map((x) => (x.id === replace.id ? { ...m, id: replace.id, folders: x.folders } : x)) : [...machines.list, m];
    onMachines({ ...machines, list });
    setMSel(replace ? replace.id : m.id);
    setMMsg({ text: `${m.name} ${replace ? "replaced" : "added"}${m.technologies?.length ? ` with ${m.technologies.length} technologies` : ""}` });
  };
  const importMachine = async (f: File | undefined) => {
    if (!f) return;
    try {
      const m = await readMachineFile(await f.arrayBuffer());
      const same = machines.list.find((x) => x.name.trim().toLowerCase() === m.name.trim().toLowerCase());
      if (same) setMReplace(m); else addImported(m);
    } catch (e) { setMMsg({ text: `Could not import ${f.name}: ${(e as Error).message}`, bad: true }); }
    finally { if (mFile.current) mFile.current.value = ""; }
  };
  const lists = usePickLists("");
  const materials = useMemo(() => lists.materials, [lists.materials]);
  const set = (patch: Partial<StockSettings>) => onStock({ ...stock, ...patch });
  const setSlot = (i: number, patch: Partial<StockSettings["slots"][number]>) =>
    set({ slots: stock.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) as StockSettings["slots"] });
  const tooBig = (l: number, w: number) => l > 0 && w > 0 && !fitsMachine(l, w);
  const setRem = (patch: Partial<StockSettings["remnant"]>) => set({ remnant: { ...stock.remnant, ...patch } });

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Settings">
        <h1>Settings</h1>
        {sections.map((s) => (
          <button key={s.id} className={`settings-link${section === s.id ? " is-on" : ""}`} disabled={!s.ready}
            onClick={() => setSection(s.id)} title={s.ready ? undefined : "Not built yet"}>
            {s.label}
          </button>
        ))}
        {onClose && <NavClose onClose={onClose} />}
      </nav>

      {section === "personal" && <PersonalSettings machines={machines} />}
      {section === "projects" && <ProjectsSettings onOpenJob={onOpenJob} isAdmin={isAdmin} />}
      {section === "rules" && <RulesTabs rules={rules} onChange={onRules} nesting={nesting} onNesting={onNesting} shared={shared} isAdmin={isAdmin} />}
      {section === "data" && <DataSettings settingsFile={settingsFile} isAdmin={isAdmin} />}
      {section === "tools" && <ToolsSettings isAdmin={isAdmin} />}
      {section === "log" && <LogSettings isAdmin={isAdmin} />}
      {section === "admin" && admin && <AdminSettings me={admin.me} onMe={admin.onMe} machines={machines} />}
      {section === "about" && <AboutSettings />}

      {section === "machine" && (
      <div className="settings-main">
        <header className="settings-head">
          <h2>Machines</h2>
          <p>Every job is nested for one machine: its gaps, its 0,0 corner and the largest sheet come from it. {shared ? (desktop.on ? "" : "The same for everyone.") : "Demo: kept in this browser."}</p>
          {!isAdmin && <p className="admin-only">Only an admin can change the machines.</p>}
        </header>
        <fieldset className="admin-lock" disabled={!isAdmin}>
        <div className="mc-tabs" role="tablist" aria-label="Machines">
          {machines.list.map((m) => (
            <button key={m.id} type="button" role="tab" aria-selected={m.id === machine.id} className={`mc-tab${m.id === machine.id ? " is-on" : ""}`} onClick={() => setMSel(m.id)}>
              {m.name}{m.id === machines.defaultId && <span className="mc-default" title="Default for new jobs">★</span>}
            </button>
          ))}
          <button type="button" className="mc-add" onClick={addMachine} title="A new machine, starting as a copy of this one">+ Add machine</button>
        </div>
        <div className="mc-pages" role="tablist" aria-label="Machine settings">
          <button type="button" role="tab" aria-selected={mPage === "machine"} className={mPage === "machine" ? "is-on" : ""} onClick={() => setMPage("machine")}>Machine</button>
          <button type="button" role="tab" aria-selected={mPage === "tech"} className={mPage === "tech" ? "is-on" : ""} onClick={() => setMPage("tech")}>Technology</button>
          <button type="button" role="tab" aria-selected={mPage === "leads"} className={mPage === "leads" ? "is-on" : ""} onClick={() => setMPage("leads")}>Leads &amp; cutting</button>
          <button type="button" role="tab" aria-selected={mPage === "nc"} className={mPage === "nc" ? "is-on" : ""} onClick={() => setMPage("nc")}>NC output</button>
        </div>
        {mPage === "nc" && <NcOutputSettings key={machine.id} machine={machine} onChange={(pp) => setM({ postprocessor: pp })} />}
        {mPage === "leads" && <LeadsSettings machine={machine} onChange={(r) => setM({ leads: r })} />}
        {mPage === "tech" && <TechnologySettings key={machine.id} techs={machine.technologies ?? []} machineName={machine.name} technology={machine.technology} onChange={(t) => setM({ technologies: t })} />}
        {mPage === "machine" && (<>

        <section className="rule">
          <h3>Machine</h3>
          <div className="mc-row">
            <label className="mc-field"><span>Name</span><input className="field" value={machine.name} onChange={(e) => setM({ name: e.target.value })} /></label>
            <label className="mc-field"><span>Technology</span>
              <select className="field" value={machine.technology} onChange={(e) => setM({ technology: e.target.value as Machine["technology"] })}>
                {TECHNOLOGIES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
          </div>
          <div className="mc-row">
            <button type="button" className="btn btn-plain" disabled={machine.id === machines.defaultId} onClick={() => onMachines({ ...machines, defaultId: machine.id })}>
              {machine.id === machines.defaultId ? "★ Default for new jobs" : "Make default for new jobs"}</button>
            <button type="button" className="btn btn-danger-plain" disabled={machines.list.length < 2} onClick={removeMachine}
              title={machines.list.length < 2 ? "There must be one machine" : undefined}>Delete machine</button>
          </div>
          <div className="mc-row">
            <button type="button" className="btn btn-plain" onClick={exportMachine} title="This machine and its technology tables as a .zip file">Export machine…</button>
            <button type="button" className="btn btn-plain" onClick={() => mFile.current?.click()} title="A machine .zip exported from GNEZDO">Import machine…</button>
            <input ref={mFile} type="file" accept=".zip,.json" hidden onChange={(e) => importMachine(e.target.files?.[0])} />
          </div>
          {mMsg && <p className={`tech-msg${mMsg.bad ? " is-bad" : ""}`} role="status">{mMsg.text}</p>}
          {restorable.length > 0 && isAdmin && (
            <div className="mc-deleted">
              <b>Deleted machines</b>
              <span className="rule-help"> (the same machine back: Restore, not Add machine. It comes back with its number, settings, folders and the jobs still saved for it.)</span>
              <ul>{restorable.slice().reverse().map((d) => (
                <li key={d.id}>{d.name} <span className="rule-help">deleted {dayOnly(d.at)}{jobCounts?.[d.id] ? `, ${jobCounts[d.id]} saved ${jobCounts[d.id] === 1 ? "job" : "jobs"}` : ""}</span>
                  {" "}<button type="button" className="btn btn-plain" onClick={() => restore(d.id)}>Restore</button></li>
              ))}</ul>
            </div>
          )}
          <p className="rule-help mc-id">Internal number: <code>{machine.id}</code> (jobs are saved for this, not for the name: renaming keeps them)</p>
          {earlier && isAdmin && (
            <div className="tech-msg mc-earlier" role="status">
              A machine named {earlier.name} was deleted on {dayOnly(earlier.at)}; {jobCounts?.[earlier.id]} saved {jobCounts?.[earlier.id] === 1 ? "job is" : "jobs are"} still its.
              {" "}<button type="button" className="btn btn-plain" onClick={() => void connect()}>Connect them to this machine</button>
            </div>
          )}
          {delAsk && (
            <ConfirmDialog title={`Delete ${machine.name}?`} confirmLabel="Delete machine" onCancel={() => setDelAsk(null)}
              onConfirm={() => void doRemove(delAsk.to)}>
              {jobCounts === null ? "Its saved jobs could not be counted." : jobsOf(machine.id) === 0 ? "It has no saved jobs." : `It has ${jobsOf(machine.id)} saved ${jobsOf(machine.id) === 1 ? "job" : "jobs"}.`}
              {jobsOf(machine.id) > 0 && (
                <label className="mc-field mc-move"><span>Move its jobs to</span>
                  <select className="field" value={delAsk.to} onChange={(e) => setDelAsk({ to: e.target.value })}>
                    <option value="">Leave them (connect them later: add a machine of the same name, or Administration → Jobs of deleted machines)</option>
                    {machines.list.filter((m) => m.id !== machine.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              )}
              {" "}It is kept under Deleted machines with its settings, technology tables, NC output and folders: Restore brings it back as it was.
            </ConfirmDialog>
          )}
          {mReplace && (() => {
            const same = machines.list.find((x) => x.name.trim().toLowerCase() === mReplace.name.trim().toLowerCase());
            return (
              <ConfirmDialog title={`Replace ${mReplace.name}?`} confirmLabel="Replace" onCancel={() => setMReplace(null)}
                onConfirm={() => { addImported(mReplace, same); setMReplace(null); }}>
                There is already a machine called {mReplace.name}: its settings and technology tables are replaced by the imported ones. To keep both, rename that one first.
              </ConfirmDialog>
            );
          })()}
        </section>

        <MachineFoldersSettings machine={machine} onChange={(f) => setM({ folders: f })} />

        <section className="rule">
          <h3>What it cuts</h3>
          <p className="rule-help">Line properties of a part this machine does. Lines with a property it does not do are skipped for its jobs (common cut cannot be switched on).</p>
          <div className="mc-lines">
            <label className="chk" title="Closed cutting contours: every machine"><input type="checkbox" checked disabled /> Contours</label>
            {LINE_CAPABILITIES.map((c) => (
              <label key={c.id} className="chk" title={c.help}>
                <input type="checkbox" checked={machineCan(machine, c.id)} onChange={(e) => setM({ lines: { ...machine.lines, [c.id]: e.target.checked } })} /> {c.label}
              </label>
            ))}
          </div>
        </section>

        {(() => {
          const co = cutOrderOf(machine);
          const setCo = (patch: Partial<typeof co>) => setM({ cutOrder: { ...co, ...patch } });
          const isDef = JSON.stringify(co) === JSON.stringify(DEFAULT_CUT_ORDER);
          return (
            <section className="rule">
              <h3>Cut order</h3>
              <p className="rule-help">Rules Generate path keeps on this machine, above the order picked under AUTO CUT (direction, shortest travel, small to big). Always: holes first, then the outline; a part inside another part's outline or window before that part (no islands).</p>
              <div className="mc-rules">
                <label className="chk mc-big"><input type="checkbox" checked={co.bigLast} onChange={(e) => setCo({ bigLast: e.target.checked })} /> Significantly bigger parts last (heat expansion): area over
                  <NumInput value={co.bigTimesMedian} min={1} disabled={!co.bigLast} aria-label="Times the median part" onCommit={(n) => setCo({ bigTimesMedian: n })} />× the median part, or over
                  <NumInput value={co.bigSheetPct} min={1} disabled={!co.bigLast} aria-label="Percent of the sheet" onCommit={(n) => setCo({ bigSheetPct: Math.min(100, n) })} />% of the sheet</label>
              </div>
              <p className="rule-help">Last within its bounding box: the order picked under AUTO CUT runs up to the big part's box, cuts the parts in the box (touching it counts) in the same order, then the big part, then carries on.</p>
              {machine.technology === "laser" ? (
                <p className="rule-help">Tracing first, over the whole sheet, in the order of the shortest rapids: set per thickness in the Technology table (Laser · Trace shortest; on from 4 mm up unless a row says otherwise). AUTO CUT then puts every trace line of the sheet before the cutting, not part by part: from 0,0 the nearest line next (each from its nearer end), then shortened further where turning a stretch round saves travel.</p>
              ) : (<>
                <div className="mc-rules">
                  <label className="chk"><input type="checkbox" checked={co.traceShortest} onChange={(e) => setCo({ traceShortest: e.target.checked })} /> Tracing first, over the whole sheet, in the order of the shortest rapids</label>
                </div>
                <p className="rule-help">On: AUTO CUT puts every trace line of the sheet before the cutting, not part by part: from 0,0 the nearest line next (each from its nearer end), then shortened further where turning a stretch round saves travel. Off: the tracing goes with each part, in the parts' order.</p>
              </>)}
              
              <div className="mc-row"><button type="button" className="btn btn-plain" disabled={isDef} onClick={() => setM({ cutOrder: { ...DEFAULT_CUT_ORDER } })}>Back to the defaults</button></div>
            </section>
          );
        })()}

        <section className="rule">
          <h3>Cutting area</h3>
          <p className="rule-help">The largest sheet the machine can cut, length × width. A bigger sheet is refused in the STOCK panel and shown red.</p>
          <div className="size-row">
            <NumInput value={machine.cutLengthMm} min={1} aria-label="Cutting length (mm)" onCommit={(n) => setM({ cutLengthMm: n })} />
            <span>×</span>
            <NumInput value={machine.cutWidthMm} min={1} aria-label="Cutting width (mm)" onCommit={(n) => setM({ cutWidthMm: n })} />
            <span className="size-unit">mm</span>
          </div>
        </section>

        <section className="rule">
          <h3>Rapid speed</h3>
          <p className="rule-help">How fast the head travels between cuts, for the time estimates (Nest report, Cost report, Simulation). The pierce times are in the Technology table (Cutting · Pierce). Empty or 0: {DEFAULT_RAPID_MM_MIN[machine.technology].toLocaleString("en-US")} mm/min{machine.technology === "plasma" ? " (as on the HACO plasma)" : ""}.</p>
          <div className="size-row">
            <NumInput value={machine.rapidMmMin ?? 0} min={0} placeholder={String(DEFAULT_RAPID_MM_MIN[machine.technology])} aria-label="Rapid speed (mm/min)"
              onCommit={(n) => setM({ rapidMmMin: n > 0 ? n : undefined })} />
            <span className="size-unit">mm/min</span>
          </div>
        </section>

        <section className="rule">
          <h3>Head up / down</h3>
          <p className="rule-help">For the time estimates: how long the machine takes at each rapid move to lift the head, move and come
            down again (finding the sheet height). Only the controller decides when it lifts, so give it for each kind of move as your
            machine does it; 0 or empty where the head stays down (or not to count it). A plasma row with its own <i>Torch down / up</i> time
            counts that instead.</p>
          <div className="head-times">
            {([["cut", "Before each contour cut"], ["pre", "Before each pierce of the pre-pierce pass"], ["trace", "Before each marking (trace) stroke"]] as const).map(([k, label]) => (
              <label key={k} className="size-row"><span className="head-label">{label}</span>
                <NumInput value={machine.headS?.[k] ?? 0} min={0} aria-label={`${label} (s)`}
                  onCommit={(n) => setM({ headS: { ...machine.headS, [k]: n > 0 ? n : undefined } })} />
                <span className="size-unit">s</span>
              </label>
            ))}
          </div>
        </section>

        <section className="rule">
          <h3>Hole compensation</h3>
          <p className="rule-help">Holes marked with the <b>Hole</b> tool in Import 2D are cut this size on this machine, in % of the drawn size: the plasma cuts holes smaller than drawn, so e.g. 115 % cuts them 15 % bigger (a Ø20 hole is cut Ø23). The kerf compensation stays as it is. Other holes and the outline are cut as drawn. Empty or 100: as drawn ({"50"} to {"200"} %).</p>
          <div className="size-row">
            <NumInput value={machine.holeCompPct ?? 100} min={50} placeholder="100" aria-label="Hole compensation (%)"
              onCommit={(n) => setM({ holeCompPct: n > 0 && Math.round(n * 10) / 10 !== 100 ? Math.min(200, Math.max(50, Math.round(n * 10) / 10)) : undefined })} />
            <span className="size-unit">%</span>
          </div>
        </section>

        <section className="rule">
          <h3>Sheet origin (0,0)</h3>
          <p className="rule-help">The corner of the sheet where the machine's 0,0 is. Nesting packs the parts towards this corner, so what is left over is one piece at the other end.</p>
          <div className="origin-pick" role="radiogroup" aria-label="Sheet origin">
            <div className="origin-sheet">
              {ORIGINS.map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={machine.origin === o.id} aria-label={o.label}
                  className={`origin-corner is-${o.id}${machine.origin === o.id ? " is-on" : ""}`}
                  onClick={() => setM({ origin: o.id })} title={o.label}>
                  <span>0,0</span>
                </button>
              ))}
              <span className="origin-label">{ORIGINS.find((o) => o.id === machine.origin)?.label}</span>
            </div>
          </div>
          <p className="rule-help">As the sheet is drawn on screen (length left to right).</p>
        </section>

        <section className="rule">
          <h3>Gaps of a new sheet</h3>
          <p className="rule-help">They come from the Technology table, by the sheet's material and thickness: Gaps · Parts, Gaps · Sheet trim (all four edges) and Cutting · Kerf (the cut diameter). Sheet properties can change them per sheet.</p>
          <p className="rule-help"><b>A thickness without a Technology row</b> (or a value left empty there) uses these. Trims are by the machine's axes: X− and Y− are the edges at its 0,0.</p>
          <div className="mc-gaps">
            <label className="sp-field"><span>X−</span><NumInput value={machine.trims.xMinus} min={0} aria-label="Trim X- (mm)" onCommit={(n) => setTrim("xMinus", n)} /></label>
            <label className="sp-field"><span>X+</span><NumInput value={machine.trims.xPlus} min={0} aria-label="Trim X+ (mm)" onCommit={(n) => setTrim("xPlus", n)} /></label>
            <label className="sp-field"><span>Y−</span><NumInput value={machine.trims.yMinus} min={0} aria-label="Trim Y- (mm)" onCommit={(n) => setTrim("yMinus", n)} /></label>
            <label className="sp-field"><span>Y+</span><NumInput value={machine.trims.yPlus} min={0} aria-label="Trim Y+ (mm)" onCommit={(n) => setTrim("yPlus", n)} /></label>
            <label className="sp-field mc-wide"><span className="mc-lbl">Parts gap</span><NumInput value={machine.partGapMm} min={0} aria-label="Parts gap (mm)" onCommit={(n) => setM({ partGapMm: n })} /><span className="sp-unit">mm</span></label>
            <label className="sp-field mc-wide"><span className="mc-lbl">Cut diameter</span><NumInput value={machine.kerfMm} min={0} placeholder="–" aria-label="Cut diameter (mm)" onCommit={(n) => setM({ kerfMm: n })} /><span className="sp-unit">mm</span></label>
          </div>
          <p className="rule-help">Materials and thicknesses it can cut come with the technology tables.</p>
        </section>
        </>)}
        </fieldset>
        <footer className="settings-foot">{shared ? savedShared() : "Saved in this browser."}</footer>
      </div>
      )}
      {section === "stock" && (
      <div className="settings-main">
        <header className="settings-head">
          <h2>Stock and remnants</h2>
          <p>Sheet sizes the STOCK panel of a job adds. Sizes are length × width in millimeters.</p>
          {!isAdmin && <p className="admin-only">Only an admin can change the stock and remnant settings.</p>}
        </header>
        <fieldset className="admin-lock" disabled={!isAdmin}>

        <section className="rule">
          <h3>Global sheet size</h3>
          <p className="rule-help"><b>Add from: Job part list</b> adds a sheet of this size for every material and thickness in the job.</p>
          <div className={`size-row${tooBig(stock.globalLengthMm, stock.globalWidthMm) ? " is-too-big" : ""}`}>
            <NumInput value={stock.globalLengthMm} min={1} aria-label="Global sheet length (mm)" onCommit={(n) => set({ globalLengthMm: n })} />
            <span>×</span>
            <NumInput value={stock.globalWidthMm} min={1} aria-label="Global sheet width (mm)" onCommit={(n) => set({ globalWidthMm: n })} />
            <span className="size-unit">mm</span>
          </div>
        </section>

        <section className="rule">
          <h3>Default sheets</h3>
          <p className="rule-help">The four <b>Default</b> choices of <b>Add from</b>. Material can stay empty: the sheet then takes a material of the job.</p>
          <div className="slot-table" role="table" aria-label="Default sheets">
            <div className="slot-head" role="row"><span /><span>Material</span><span>Size (length × width)</span></div>
            {stock.slots.map((s, i) => (
              <div key={i} className={`slot-row${tooBig(s.lengthMm, s.widthMm) ? " is-too-big" : ""}`} role="row">
                <b>Default {i + 1}</b>
                <Combobox value={s.material} options={materials} placeholder="Any (from the job)" ariaLabel={`Material of default ${i + 1}`}
                  onChange={(v) => setSlot(i, { material: v })} />
                <div className="size-row">
                  <NumInput value={s.lengthMm} min={1} aria-label={`Length of default ${i + 1} (mm)`} onCommit={(n) => setSlot(i, { lengthMm: n })} />
                  <span>×</span>
                  <NumInput value={s.widthMm} min={1} aria-label={`Width of default ${i + 1} (mm)`} onCommit={(n) => setSlot(i, { widthMm: n })} />
                  <span className="size-unit">mm</span>
                </div>
              </div>
            ))}
          </div>
          <p className="rule-help">Red: bigger than the machine can cut ({MACHINE_LIMIT.join(" × ")} mm); in a job it is grayed out in <b>Add from</b> while the job's machine is too small for it.</p>
        </section>

        <section className="rule">
          <h3>Remnants</h3>
          <p className="rule-help">How Process → <b>Remnant</b> works a sheet's remnant out (TRIM, RECTANGULAR, SKELET).</p>
          <div className="mc-row">
            <label className="mc-field" title="Used when the machine's Technology row has no Remnant cut · To parts"><span>Minimum distance to parts (mm)</span>
              <NumInput value={stock.remnant.minDistMm} min={0} aria-label="Minimum distance to parts (mm)" onCommit={(n) => setRem({ minDistMm: n })} /></label>
            <label className="mc-field"><span>Smallest remnant (% of the sheet)</span>
              <NumInput value={stock.remnant.minAreaPct} min={0} aria-label="Smallest remnant (% of the sheet)" onCommit={(n) => setRem({ minAreaPct: Math.min(100, n) })} /></label>
            <label className="mc-field"><span>SKELET: smallest arc followed (mm)</span>
              <NumInput value={stock.remnant.minRadiusMm} min={0} aria-label="Smallest arc radius SKELET follows (mm)" onCommit={(n) => setRem({ minRadiusMm: n })} /></label>
          </div>
          <p className="rule-help">The <b>smallest edge</b> is set in Process → <b>Remnant</b>, under the remnant modes: no remnant edge, and no step of a TRIM outline, shorter than it; a smaller piece is scrap and is not listed. SKELET keeps sharp corners: it follows a part's arc only from this radius up (a smaller rounded corner counts as sharp). TRIM and RECTANGULAR use straight lines only.</p>
          <div className="mc-row">
            <span className="mc-sub" title="Process → Remnant: Cut along X / Cut along Y changes it per sheet">RECTANGULAR: first cut to start with</span>
            <label className="chk"><input type="radio" name="rem-dir" checked={stock.remnant.rectDir === "x"} onChange={() => setRem({ rectDir: "x" })} /> Along X (the whole length, then up to it)</label>
            <label className="chk"><input type="radio" name="rem-dir" checked={stock.remnant.rectDir === "y"} onChange={() => setRem({ rectDir: "y" })} /> Along Y (the whole width, then up to it)</label>
          </div>
        </section>

        <footer className="settings-foot">
          {shared ? savedShared() : "Saved in this browser."}{" "}
          <button className="link" onClick={() => onStock(DEFAULT_STOCK_SETTINGS)}>Reset to defaults</button>
        </footer>
        </fieldset>
      </div>
      )}
    </div>
  );
}

/** Manual nest keys: two per action; click a key and press the new one (Esc: keep, Backspace: none). */
function PersonalSettings({ machines }: { machines: MachineList }) {
  const [names, setNames] = useState<JobNameRule[]>(loadJobNames);
  const [examples, setExamples] = useState<string[]>([]);
  const [view, setViewState] = useState(loadViewPrefs);
  const setView = (patch: Partial<ViewPrefs>) => { const n = { ...view, ...patch }; setViewState(n); saveViewPrefs(n); };
  // kept as typed; the next names worked out a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => {
      saveJobNames(names);
      void Promise.all(names.map((r) => (r.prefix.trim() ? suggestJobName(r.machine).catch(() => "") : Promise.resolve("")))).then(setExamples);
    }, 300);
    return () => clearTimeout(t);
  }, [names]);
  const setName = (i: number, patch: Partial<JobNameRule>) => setNames((l) => l.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const taken = (i: number) => new Set(names.filter((_, k) => k !== i).map((r) => r.machine));
  const free = machines.list.find((m) => !names.some((r) => r.machine === m.id));
  return (
    <div className="settings-main">
      <header className="settings-head">
        <h2>Personal</h2>
        <p>Your own preferences: your shortcuts follow you to any PC; job names, how the cut path is drawn and the manual nest move keys are kept in this browser.</p>
      </header>
      <section className="rule">
        <h3>Job names</h3>
        <p className="rule-help">New job suggests the next number of your own job name: with <b>JOHN</b> and JOHN231, JOHN232, JOHN233 saved last, it suggests <b>JOHN234</b>. It goes on from the latest job that has the two numbers before it saved too, so a lone or old number is not where it continues. Empty: jobs named with a number only (0001, 0002, 0003 …) go on the same way, for each machine on its own: New job suggests 0004 from the jobs saved for that machine, whoever saved them, and the files in its NC and job folders (0004P1.NCP takes 0004); with none of those, “New job”.</p>
        <p className="rule-help">A job name can be for <b>one machine</b>: New job suggests it when that machine is picked, and also counts the files in that machine’s NC and job folders (Settings → Machines → Folders), so JOHN233_1.NCP written there makes the next one JOHN234. A name for <b>all machines</b> is for the machines without one of their own.</p>
        {names.map((r, i) => (
          <div className="mc-row jn-row" key={i}>
            <label className="mc-field"><span>Job name</span>
              <input className="field" value={r.prefix} placeholder="e.g. JOHN" spellCheck={false} onChange={(e) => setName(i, { prefix: e.target.value })} /></label>
            <label className="mc-field"><span>Machine</span>
              <select className="field" value={r.machine} onChange={(e) => setName(i, { machine: e.target.value })}>
                <option value="" disabled={taken(i).has("")}>All machines</option>
                {machines.list.map((m) => <option key={m.id} value={m.id} disabled={taken(i).has(m.id)}>{m.name}</option>)}
              </select></label>
            {r.prefix.trim() && examples[i] && <span className="rule-help">Next suggested: <b>{examples[i]}</b></span>}
            {names.length > 1 && (
              <button type="button" className="icon-btn jn-del" aria-label="Remove this job name" title="Remove this job name"
                onClick={() => setNames((l) => l.filter((_, k) => k !== i))}><IconClose size={14} /></button>
            )}
          </div>
        ))}
        {free && (
          <div className="mc-row">
            <button type="button" className="mc-add" onClick={() => setNames((l) => [...l, { prefix: "", machine: free.id }])}
              title="A job name for one machine">+ Add job name</button>
          </div>
        )}
      </section>
      <section className="rule">
        <h3>Cut path</h3>
        <p className="rule-help">How Process draws the cut path on the sheet.</p>
        <label className="chk"><input type="checkbox" checked={view.rapidArrows} onChange={(e) => setView({ rapidArrows: e.target.checked })} />
          Arrows on the rapid moves (the way the head travels)</label>
        <label className="chk"><input type="checkbox" checked={view.cutArrows} onChange={(e) => setView({ cutArrows: e.target.checked })} />
          Arrows on the cut contours (the cutting direction)</label>
      </section>
      <ShortcutSettings />
      <AiPersonalSection />
      <ShortcutSections />
    </div>
  );
}

/** Personal → Manual nest move and turn keys, and the JOB PARTS list. */
function ShortcutSections() {
  const [keys, setKeysState] = useState<KeyMap>(loadKeys);
  const [wait, setWait] = useState<{ a: KeyAction; k: 0 | 1 } | null>(null);
  const [taken, setTaken] = useState<string | null>(null);
  const setKeys = (k: KeyMap) => { setKeysState(k); saveKeys(k); };
  const [view, setViewState] = useState<ManualView>(loadManualView);
  const setView = (v: ManualView) => { setViewState(v); saveManualView(v); };
  const capture = (e: React.KeyboardEvent) => {
    if (!wait) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") { setWait(null); return; }
    const code = e.key === "Backspace" ? "" : e.code;
    // Ctrl and the keys of the other shortcuts stay theirs
    if (RESERVED_KEYS.has(code)) { setTaken(`${keyLabel(code)} is taken by another shortcut (Ctrl snapping, Ctrl+A / C / V / Y / Z, Delete, Esc): pick another key`); return; }
    setTaken(null);
    const next = { ...keys } as KeyMap;
    // a key does one thing: taken from another action first
    if (code) for (const a of KEY_ACTIONS) next[a.id] = next[a.id].map((c) => (c === code ? "" : c)) as [string, string];
    const pair = [...next[wait.a]] as [string, string];
    pair[wait.k] = code;
    next[wait.a] = pair;
    setKeys(next);
    setWait(null);
  };
  return (<>
      <section className="rule">
        <h3>Manual nest: move and turn keys</h3>
        <p className="rule-help">Keys that move and turn the selected parts in manual nesting: a press moves 1 mm or turns 1°, held down 10 steps a second.
          A move stops at the sheet edge (the trims); parts may be moved over each other. Ctrl + a move key slides the parts up to the next part
          or the edge (keeping the gaps).</p>
        <div className="keys-table" role="table" aria-label="Manual nest keys">
          <div className="keys-head" role="row"><span>Action</span><span>Key</span><span>Second key</span></div>
          {KEY_ACTIONS.map((a) => (
            <div key={a.id} className="keys-row" role="row">
              <span>{a.label}</span>
              {([0, 1] as const).map((k) => {
                const on = wait?.a === a.id && wait.k === k;
                return (
                  <button key={k} type="button" className={`key-cap${on ? " is-wait" : ""}${keys[a.id][k] ? "" : " is-empty"}`}
                    onClick={() => setWait(on ? null : { a: a.id, k })} onKeyDown={capture} onBlur={() => on && setWait(null)}
                    aria-label={`${a.label}: ${k ? "second key" : "key"} ${keyLabel(keys[a.id][k])}. Click and press a key to change`}>
                    {on ? "Press a key…" : keyLabel(keys[a.id][k])}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {taken && <p className="tech-msg is-bad" role="status">{taken}</p>}
        <p className="rule-help"><b>Snapping:</b> Ctrl held when a dragged part is let go puts it the part gap from the part under it (or the nearest).
          The <b>Common cut snapping</b> key held while dragging snaps a marked common cut line onto another part&apos;s, a kerf apart (parts with the Common cut rule).</p>
        <p className="rule-help">Delete removes the selected parts, Ctrl+A selects all, Ctrl+C / Ctrl+V copy and paste them (the copy follows the pointer
          until a click puts it down; not over a part's required or max number), Ctrl+Z / Ctrl+Y undo and redo, Esc clears the selection.
          Numpad keys work with Num Lock on or off.</p>
      </section>
      <section className="rule">
        <h3>Manual nest: job parts list and sheet</h3>
        <div className="rule-row" role="radiogroup" aria-label="Job parts list">
          <label className="chk"><input type="radio" name="mn-cols" checked={view.tileColumns === 2} onChange={() => setView({ ...view, tileColumns: 2 })} /> Two columns (names cut, the whole name on hover)</label>
          <label className="chk"><input type="radio" name="mn-cols" checked={view.tileColumns === 1} onChange={() => setView({ ...view, tileColumns: 1 })} /> One column of wider tiles (whole names)</label>
        </div>
        <label className="chk"><input type="checkbox" checked={view.sheetGrid} onChange={(e) => setView({ ...view, sheetGrid: e.target.checked })} />
          Grid on the sheet (faint lines in the full-screen sheet, 2 to 200 mm apart as you zoom)</label>
        <div className="rule-row">
          <button type="button" className="btn btn-plain" onClick={() => { setKeys(DEFAULT_KEYS); setView(DEFAULT_MANUAL_VIEW); }}>Shortcuts and list: reset to defaults</button>
        </div>
      </section>
    </>);
}

// Settings -> Diagnostic log: what the server and the browsers did, kept on the server to find out
// afterwards what went wrong. On for everyone by default; off here for everyone on this server.
function LogSettings({ isAdmin }: { isAdmin: boolean }) {
  const [s, setS] = useState<LogSettingsData | null | undefined>(undefined);   // undefined: loading, null: no server log
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [text, setText] = useState("");
  const [days, setDays] = useState(3);
  useEffect(() => { void logSettings().then(setS); }, []);
  const toggle = async (on: boolean) => {
    setBusy(true); setMsg(null);
    try { await setLogEnabled(on); setS(await logSettings()); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true); setMsg(null);
    try {
      await reportProblem(text.trim(), { page: window.location.pathname, screen: `${window.innerWidth}x${window.innerHeight}` });
      setText("");
      setMsg({ ok: true, text: `Reported at ${clockOnly(new Date())}. Download the log below and send it with a few words.` });
      setS(await logSettings());
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <div className="settings-main">
      <header className="settings-head">
        <h2>Diagnostic log</h2>
        <p>GNEZDO writes down what happens on the server and in every browser using it: nests started and how they ended, saves,
          tools used, and every error, with who and when. If something goes wrong, report it here, then download the log and send it,
          so it can be looked at without describing every step. Job, part and user names are in it; drawings and outlines are not.
          It stays on the server, {s?.keepDays ?? 30} days at most.</p>
      </header>
      {s === undefined && <section className="rule"><p className="rule-help">Loading…</p></section>}
      {s === null && <section className="rule"><p className="rule-help">There is no server log here (these demo pages run without GNEZDO's server).</p></section>}
      {s && (
        <>
          <section className="rule">
            <h3>Keep a diagnostic log</h3>
            <label className="chk">
              <input type="checkbox" checked={s.enabled} disabled={busy || !isAdmin} onChange={(e) => void toggle(e.target.checked)} />
              {" "}On (for everyone on this server; switched off, nothing more is written)
            </label>
            {!isAdmin && <p className="admin-only">Only an admin can switch the log on or off.</p>}
            <p className="rule-help">{s.files ? `${s.files} ${s.files === 1 ? "day" : "days"} kept, ${s.sizeMb < 0.1 ? "under 0.1" : s.sizeMb} MB, since ${s.oldest}` : "Nothing written yet"} · folder {s.dir}</p>
          </section>
          <section className="rule">
            <h3>Report a problem</h3>
            <p className="rule-help">Say in a few words what went wrong: it goes into the log as a marked entry at this moment, with what this browser did just before.</p>
            <textarea className="field log-report" rows={3} value={text} placeholder="e.g. Fast nest stuck at 80 %, job 26-0412" disabled={!s.enabled || busy}
              onChange={(e) => setText(e.target.value)} aria-label="What went wrong" />
            <div className="rule-row">
              <button type="button" className="btn btn-save" disabled={!s.enabled || busy || !text.trim()} onClick={() => void send()}>Report</button>
              {!s.enabled && <span className="rule-help">The log is off: switch it on to report.</span>}
            </div>
          </section>
          <section className="rule">
            <h3>Download log</h3>
            <div className="rule-row">
              <select className="field log-days" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Days">
                {[1, 3, 7, 30].map((d) => <option key={d} value={d}>{d === 1 ? "Today" : `Last ${d} days`}</option>)}
              </select>
              <a className="btn btn-plain log-dl" href={logDownloadUrl(days)} download onClick={() => { void flush(); }}>Download (zip)</a>
            </div>
          </section>
          {msg && <p className={`log-msg${msg.ok ? "" : " is-bad"}`} role="status">{msg.text}</p>}
        </>
      )}
    </div>
  );
}

// Settings -> Data: where GNEZDO keeps parts, jobs and settings. The desktop: a database file in the
// user's app-data folder (open it, back it up). The server: its SQL Server database (an admin may
// point GNEZDO at another one, used after a restart).
interface BackupRules { everyWeeks: number; keep: number }
const BACKUP_DEFAULT: BackupRules = { everyWeeks: 1, keep: 4 };

/** Settings → Data → Automatic backup: every few weeks, the last few kept (the server makes them: AutoBackup). */
function AutoBackupSection({ isAdmin, desktop }: { isAdmin: boolean; desktop: boolean }) {
  const [rules, setRules] = useState<BackupRules>(BACKUP_DEFAULT);
  const [info, setInfo] = useState<{ available: boolean; folder: string | null; last: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.setting<Partial<BackupRules>>("backup").then((r) => setRules({ ...BACKUP_DEFAULT, ...(r ?? {}) })).catch(() => undefined);
    void data.autoBackup().then(setInfo).catch(() => setInfo(null));
  }, []);
  const save = (r: BackupRules) => {
    const v = { everyWeeks: Math.min(52, Math.max(0, Math.round(r.everyWeeks) || 0)), keep: Math.min(100, Math.max(1, Math.round(r.keep) || 1)) };
    setRules(v);
    setError(null);
    void api.saveSetting("backup", v).catch((e) => setError(`Not saved: ${(e as Error).message}`));
  };
  if (info && !info.available) {
    return (
      <section className="rule">
        <h3>Automatic backup</h3>
        <p className="rule-help">GNEZDO backs up PostgreSQL and SQLite databases by itself; back up SQL Server with its own tools (a maintenance plan).</p>
      </section>
    );
  }
  const off = !isAdmin;
  return (
    <section className="rule">
      <h3>Automatic backup</h3>
      <p className="rule-help">A copy of the whole database, made by GNEZDO itself{info?.folder ? ` in ${info.folder}` : ""}. Only these automatic backups are deleted, the
        oldest first, when there are more than you keep; backups made with Back up now are never deleted. {desktop ? "GNEZDO makes it the first time it runs once one is due." : "The server checks every hour and makes it when one is due."}
        {" "}{info ? (info.last ? `Last: ${fullDate(info.last)}.` : "None made yet.") : ""}</p>
      <div className="rule-row">
        <label>Every <span className="rule-num"><input type="number" className="field" min={0} max={52} step={1} disabled={off} value={rules.everyWeeks}
          onChange={(e) => setRules({ ...rules, everyWeeks: Number(e.target.value) })} onBlur={() => save(rules)} /></span> {rules.everyWeeks === 1 ? "week" : "weeks"}</label>
        <label>Keep the last <span className="rule-num"><input type="number" className="field" min={1} max={100} step={1} disabled={off} value={rules.keep}
          onChange={(e) => setRules({ ...rules, keep: Number(e.target.value) })} onBlur={() => save(rules)} /></span></label>
      </div>
      <p className="rule-help">{rules.everyWeeks > 0 ? "" : "0 weeks: no automatic backup. "}Deleting a job makes no backup of its own: it can only come back from one of these, or from Back up now.</p>
      {off && <p className="admin-only">Only an admin can change it.</p>}
      {error && <p className="tech-msg is-bad" role="alert">{error}</p>}
    </section>
  );
}

function DataSettings({ settingsFile, isAdmin }: { settingsFile?: SettingsFileProps; isAdmin: boolean }) {
  const [d, setD] = useState<DataInfo | null | undefined>(undefined);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const [fresh, setFresh] = useState<null | { word: string; busy: boolean; error?: string }>(null);
  useEffect(() => { void data.info().then(setD).catch(() => setD(null)); }, []);
  const startFresh = async () => {
    if (!fresh || fresh.busy || fresh.word.trim() !== "DELETE") return;
    setFresh({ ...fresh, busy: true, error: undefined });
    try { await data.startFresh(fresh.word); restartFresh(); }
    catch (e) { setFresh({ ...fresh, busy: false, error: (e as Error).message }); }
  };
  const open = async () => {
    setMsg(null);
    try { await data.openFolder(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  return (
    <div className="settings-main">
      <header className="settings-head">
        <h2>Data</h2>
        <p>Where GNEZDO keeps parts, jobs, stock, machines and settings.</p>
      </header>
      {d === undefined && <section className="rule"><p className="rule-help">Loading…</p></section>}
      {d === null && <section className="rule"><p className="rule-help">Could not ask GNEZDO's server.</p></section>}
      {d?.kind === "demo" && <section className="rule"><p className="rule-help">The demo: sample data in this browser tab only; nothing is saved.</p></section>}
      {d?.kind === "file" && (
        <>
          <section className="rule">
            <h3>Data folder</h3>
            <p className="data-path">{d.folder}</p>
            <p className="rule-help">In your own app-data folder, not in the GNEZDO program folder: updating or deleting GNEZDO does not touch it.
              The database is data{d.file.includes("\\") ? "\\" : "/"}gnezdo.db ({d.sizeMb < 0.1 ? "under 0.1" : d.sizeMb} MB); the diagnostic log is in logs.</p>
            <div className="rule-row"><button type="button" className="btn btn-plain" onClick={() => void open()}>Open folder</button></div>
          </section>
          <section className="rule">
            <h3>Back up</h3>
            <p className="rule-help">A complete copy of the database as one file (gnezdo-backup-date-time.db), saved like any download.
              Keep it somewhere safe, e.g. on another drive. To go back to it: close GNEZDO and put it in place of data{d.file.includes("\\") ? "\\" : "/"}gnezdo.db, renamed to gnezdo.db.</p>
            <div className="rule-row"><a className="btn btn-save" href={data.backupUrl} download>Back up now</a></div>
          </section>
          <section className="rule">
            <h3>Start fresh</h3>
            <p className="rule-help">Like a new install: deletes all parts, jobs, projects, remnants, machines, added special tools and settings, and resets what the screens
              remember (view options, open panels). A copy of the database is saved first in the backups folder (the one Automatic backup above shows).
              There is no need to delete the data folder by hand.</p>
            <div className="rule-row"><button type="button" className="btn btn-danger-plain" onClick={() => setFresh({ word: "", busy: false })}>Start fresh…</button></div>
          </section>
          {fresh && (
            <ConfirmDialog title="Delete all data and start fresh?" confirmLabel={fresh.busy ? "Deleting…" : "Delete everything"}
              confirmDisabled={fresh.busy || fresh.word.trim() !== "DELETE"}
              onCancel={() => { if (!fresh.busy) setFresh(null); }} onConfirm={() => void startFresh()}>
              All parts, jobs, projects, remnants, machines, added special tools and settings are deleted, and open tabs close. A backup copy is kept in
              the backups folder. Machines then need importing again (Settings → Machines → Import machine).
              <span className="fresh-type">Type <b>DELETE</b> to confirm:
                <input className="fresh-word" ref={(el) => { if (el && !fresh.word && !fresh.busy) window.setTimeout(() => el.focus(), 0); }} value={fresh.word} disabled={fresh.busy} autoComplete="off" spellCheck={false} aria-label="Type DELETE to confirm"
                  onChange={(e) => setFresh({ ...fresh, word: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") void startFresh(); }} /></span>
              {fresh.error && <span className="fresh-error" role="alert">{fresh.error}</span>}
            </ConfirmDialog>
          )}
        </>
      )}
      {d?.kind === "sqlite" && <section className="rule"><h3>Database file</h3><p className="data-path">{d.file}</p></section>}
      {d?.kind === "postgres" && (
        <section className="rule">
          <h3>PostgreSQL database</h3>
          <dl className="data-db">
            <dt>Server</dt><dd>{d.server}</dd>
            <dt>Database</dt><dd>{d.database}</dd>
            <dt>Sign-in</dt><dd>{d.login}</dd>
          </dl>
          <p className="admin-only">Set in config.json on the server (ConnectionStrings → Gnezdo), used after GNEZDO is started again.</p>
        </section>
      )}
      {d?.kind === "sqlserver" && (
        <section className="rule">
          <h3>SQL Server database</h3>
          <dl className="data-db">
            <dt>Server</dt><dd>{d.server}</dd>
            <dt>Database</dt><dd>{d.database}</dd>
            <dt>Sign-in</dt><dd>{d.login}</dd>
          </dl>
          {d.canChange && !changing && <div className="rule-row"><button type="button" className="btn btn-plain" onClick={() => { setChanging(true); setMsg(null); }}>Change…</button></div>}
          {!d.canChange && <p className="admin-only">Only an admin can change the database.</p>}
          {changing && (
            <div className="data-change">
              <DatabaseForm start={{ server: d.server, database: d.database }} saveLabel="Save"
                onSaved={(m) => { setChanging(false); setMsg({ ok: true, text: m }); }} />
              <button type="button" className="btn btn-plain" onClick={() => setChanging(false)}>Cancel</button>
            </div>
          )}
        </section>
      )}
      {d && d.kind !== "demo" && <AutoBackupSection isAdmin={isAdmin} desktop={d.kind === "file"} />}
      {settingsFile && d !== undefined && <SettingsFileSection f={settingsFile} isAdmin={isAdmin} />}
      {msg && <p className={`log-msg${msg.ok ? "" : " is-bad"}`} role="status">{msg.text}</p>}
    </div>
  );
}

interface SettingsFileProps {
  now: () => Promise<SettingsBundle>;
  put: (b: SettingsBundle) => Promise<void>;
  /** shared settings not on the server yet (each browser keeps its own) */
  unshared: string[];
  userName?: string;
}

/** Settings → Data → Settings file: export / import the shared settings; share this browser's copy. */
function SettingsFileSection({ f, isAdmin }: { f: SettingsFileProps; isAdmin: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<null | { name: string; bundle: SettingsBundle; exportedAt?: string; exportedBy?: string }>(null);
  const pick = useRef<HTMLInputElement>(null);
  const run = async (what: () => Promise<string>) => {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await what() }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const exportNow = () => void run(async () => {
    const name = settingsFileName();
    downloadText(name, settingsFileText(await f.now(), f.userName), "application/json");
    return `Saved as ${name}, like any download.`;
  });
  const read = async (file: File) => {
    setMsg(null);
    try { setAsking({ name: file.name, ...readSettingsFile(await file.text()) }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  const importNow = () => {
    if (!asking) return;
    const b = asking.bundle;
    setAsking(null);
    void run(async () => { await f.put(b); return `Imported: ${partSummary(b).join(", ")}.`; });
  };
  const share = () => void run(async () => {
    const all = await f.now();
    const b: SettingsBundle = {};
    for (const k of f.unshared) (b as Record<string, unknown>)[k] = all[k as keyof SettingsBundle];
    await f.put(b);
    return "This browser's settings are now on the server, for everyone.";
  });
  const unsharedLabels = SETTING_PARTS.filter((p) => f.unshared.includes(p.key)).map((p) => p.label.toLowerCase());
  return (
    <section className="rule">
      <h3>Settings file</h3>
      <p className="rule-help">The shared settings as one readable file (gnezdo-settings-date.json): machines, stock and remnants, import and nesting rules, and added special tools.
        Keep it with the backups, or use it to set up a new installation. Personal settings are not in it. A database backup has these settings too.</p>
      {isAdmin ? (
        <div className="rule-row">
          <button type="button" className="btn btn-plain" disabled={busy} onClick={exportNow}>Export settings</button>
          <button type="button" className="btn btn-plain" disabled={busy} onClick={() => pick.current?.click()}>Import settings…</button>
          <input ref={pick} type="file" accept=".json,application/json" hidden
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void read(file); }} />
        </div>
      ) : <p className="admin-only">Only an admin can export and import the settings.</p>}
      {isAdmin && unsharedLabels.length > 0 && (
        <div className="sf-unshared">
          <p className="rule-help"><b>Not on the server yet:</b> {unsharedLabels.join(", ")}. Each browser still uses its own copy (they were kept in the browsers before).
            On the computer whose settings you want, share this browser's, or import a settings file.</p>
          <div className="rule-row"><button type="button" className="btn btn-save" disabled={busy} onClick={share}>Share this browser's settings</button></div>
        </div>
      )}
      {msg && <p className={`log-msg${msg.ok ? "" : " is-bad"}`} role="status">{msg.text}</p>}
      {asking && (
        <ConfirmDialog title="Import these settings?" confirmLabel="Import" onCancel={() => setAsking(null)} onConfirm={importNow}>
          {asking.name}{asking.exportedAt ? `, exported ${fullDate(asking.exportedAt)}` : ""}{asking.exportedBy ? ` by ${asking.exportedBy}` : ""}.
          {" "}These replace the shared settings, for everyone: {partSummary(asking.bundle).join(", ")}. Whatever the file does not have stays as it is.
        </ConfirmDialog>
      )}
    </section>
  );
}

