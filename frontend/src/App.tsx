import { desktop, startDesktop } from "./api/desktop";
import { drafts, newDraftId, type DraftContent, type DraftRow } from "./api/drafts";
import { leaving } from "./api/data";
import { RestoreDialog } from "./components/RestoreDialog";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api, demoMode } from "./api/api";
import type { JobFilter, JobPart, JobSummary, PartSummary } from "./api/types";
import { ImportPage } from "./pages/ImportPage";
import { ExtractEmpty, UnfoldPage } from "./pages/UnfoldPage";
import { FittingsPage, type FitPartState } from "./pages/FittingsPage";
import { snapsOn } from "./import/draw";
import { newFitSession, type FitSession, type FittingPart } from "./tools/fitSession";
import { readExtract, type X3Part } from "./import/step/extract";
import { flatDrawing, isStepName, unfoldPart } from "./import/step/stepPart";
import { sampleDrawings } from "./import/sampleDrawing";
import { itemProps, loadProperties, mirrorFor, mirrorTraced, newItem, ownOf, readItem, saveProperties, statusOf, type BatchProperties, type ImportItem } from "./import/batch";
import { draggingFiles } from "./import/dropped";
import { UNIT_MM } from "./import/dxf";
import { scalePart } from "./import/scale";
import { ProcessDialog, type ProcessValues } from "./import/ProcessDialog";
import { CloseUnsavedDialog } from "./import/CloseUnsavedDialog";
import { SketchNameDialog } from "./import/SketchNameDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { IncomingPartsDialog, SendPartsDialog } from "./components/SendPartsDialogs";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { partGeometry, withNameMark } from "./import/toPart";
import type { IncomingOffer, OfferAnswer, SavePart, SheetSentRow } from "./api/api";
import { forgetPartMarks, remapCut, shiftSheet } from "./job/cutPath";
import { loadDefaultProject } from "./job/defaultProject";
import { applyRules, loadRules, normalizeRules, saveRules, type ImportRules, type Rotation } from "./import/rules";
import { LAST_GOAL_LABEL, loadNestingRules, normalizeNestingRules, saveNestingRules, type LastSheetGoal, type NestingRules } from "./job/nestRules";
import type { SettingsBundle } from "./job/settingsFile";
import { setSharedRefresher } from "./job/freshSettings";
import { replaceToolsSetting, toolsSetting } from "./tools/toolStore";
import { quantityFromName } from "./import/geometry";
import { NestReportPage } from "./pages/NestReportPage";
import { CostReportPage } from "./pages/CostReportPage";
import { loadCostPrices, normalizeCostPrices, saveCostPrices, type CostPrices } from "./job/costPrices";
import { HomePage, type HomeAction } from "./pages/HomePage";
import { JobPage } from "./pages/JobPage";
import { JobSearchPage, type SheetParts } from "./pages/JobSearchPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { RemnantDialog, RemnantsPage } from "./pages/RemnantsPage";
import { remnantFromEntities } from "./job/remnantImport";
import { manualUndo } from "./state/manualUndo";
import type { RemnantFilter } from "./shell/RemnantsPanel";
import type { SavedRemnant } from "./api/api";
import { Drawer, type DrawerMode, type RailSection } from "./shell/Drawer";
import { TabBar } from "./shell/TabBar";
import { ToolStrip, toolsFor } from "./shell/ToolStrip";
import { JobToolbar, type SectionId } from "./shell/JobToolbar";
import { buildRequest, commonCutNote, continuedSheets, countsOf, isFinished, missingParts, nestApi, nestProblem, nestsOfJob, solutionsFromSaved, type NestMode, type NestRun, type NestedSheet, type PlacedPart, type Solution } from "./job/nest";
import { CustomNestDialog, type CustomNestSettings } from "./components/CustomNestDialog";
import { NestPage, type ProcessTool, type NestSelection } from "./components/NestView";
import { EDIT_PART_EVENT, drawingOfPart } from "./import/partFile";
import { gapsFor, loadLocalMachines, machineCan, machineOf, normalizeMachines, saveLocalMachines, type MachineList, type Origin } from "./job/machine";
import { NewJobDialog, SaveAsDialog } from "./components/NewJobDialog";
import { suggestJobName } from "./job/jobName";
import { setMachineLimit } from "./job/stock";
import { exportSolutionDxf } from "./job/exportNest";
import { loadStockSettings, newSheet, normalizeStock, remnantSheet, saveStockSettings, sheetsFromParts, type StockSettings, type StockSheet } from "./job/stock";
import { SheetPropertiesDialog } from "./components/SheetPropertiesDialog";
import { diag, flush, startDiag } from "./job/diag";
import { auth, SIGN_IN_NEEDED, type AuthState, type Me } from "./api/auth";
import { SignInPage } from "./components/SignInPage";
import { DatabaseSetupPage } from "./components/DatabaseSetup";
import { PasswordDialog } from "./components/UsersDialog";
import { SettingsPage, type Section as SettingsSection } from "./pages/SettingsPage";
import { HistoryStore, undoKey, type UndoState } from "./state/history";
import type { Drawing } from "./import/geometry";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { VIEW_TITLE, drawingTab, initialShell, jobTab, shellReducer, type PageKind, type Tab, type ViewKind } from "./state/tabs";
import { clockOnly, fullDate } from "./components/format";
import { commandIcon } from "./shortcuts/icons";
import { COMMANDS, commandById as cmdById, type Place } from "./shortcuts/commands";
import { ShortcutProvider, useCommands, type CommandHandler } from "./shortcuts/engine";
import type { Pie } from "./shortcuts/bindings";
import { ToolTipLayer } from "./shell/ToolTip";

const NEW_PART = "New part";   // the tab of the empty canvas (Import 2D)
const USER_NAME = "Fab"; // where there is no sign-in (the demo; the desktop build)

/** What saving a job keeps, as text: the same text means nothing to save. */
const snapOf = (parts: JobPart[], stock: StockSheet[], sols: Solution[], machine: string) =>
  JSON.stringify({ p: parts.map((jp) => [jp.part.id, jp.qty, jp.qtyMax, jp.no, jp.part.material, jp.part.thicknessMm]), stock, n: nestsOfJob(sols, null)?.solutions ?? [], machine });

/** A refusal from the server's job locks (423): who has the job open, since when. */
type LockError = Error & { status?: number; data?: { user?: string; since?: string } };
/** "26-0412 Brackets is open on another computer by Fab (since 14:02)" */
const lockedText = (name: string, d?: { user?: string; since?: string }) => {
  const at = d?.since ? new Date(d.since) : null;
  const when = !at || isNaN(+at) ? ""
    : at.toDateString() === new Date().toDateString() ? clockOnly(at)
    : `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(at)}, ${clockOnly(at)}`;
  return `${name} is open on another computer by ${d?.user || "someone"}${when ? ` (since ${when})` : ""}`;
};

/** a command's icon in the pies (its strip button's) */
const pieIcon = (id: string) => { const c = cmdById.get(id); return c ? commandIcon(c) : null; };

export function App() {
  const [state, dispatch] = useReducer(shellReducer, initialShell);
  const [drawer, setDrawer] = useState<DrawerMode | null>(null);
  const [jobParts, setJobParts] = useState<Record<string, JobPart[] | undefined>>({});
  const [jobStock, setJobStock] = useState<Record<string, StockSheet[]>>({});
  // the nest going on or the last one, per job tab
  // every nesting run of a job tab ("solutions"), the one shown, and which screen the tab shows
  const [jobSol, setJobSol] = useState<Record<string, { list: Solution[]; sel: NestSelection } | undefined>>({});
  const [jobScreen, setJobScreen] = useState<Record<string, "parts" | "nest" | "nestReport" | "costReport" | undefined>>({});
  // who saved a job last and when (from the server list, then from our saves): the Nest report's header
  const [jobEdited, setJobEdited] = useState<Record<string, { by: string; at: string }>>({});
  const [customFor, setCustomFor] = useState<{ jobId: string; fresh: boolean } | null>(null);
  const [stockSettings, setStockSettingsState] = useState<StockSettings>(loadStockSettings);
  // machines: shared on the server (the browser keeps a copy, and is all there is in the demo)
  const [machines, setMachinesState] = useState<MachineList>(loadLocalMachines);
  const machinesRef = useRef(machines);
  machinesRef.current = machines;
  const setMachines = (m: MachineList) => {
    setMachinesState(m);
    saveLocalMachines(m);
    api.saveSetting("machines", m).catch((e) => savedConflict("Machines", e));
  };
  /** A shared setting not saved: someone saved it since this page read it (409): read again, and said. */
  const savedConflict = (label: string, e: unknown) => {
    const err = e as Error & { status?: number };
    if (err.status === 409) {
      void refreshSharedNow(true);
      setToast(`${label} not saved: ${err.message} They are loaded again as they are now: make your change again`);
    } else setToast(`${label} not saved on the server: ${err.message}`);
  };
  // the shared settings read again where the server has a newer version (job/freshSettings.ts); the
  // machines as they are now. `all`: every one (after a refused save)
  const refreshSharedNow = async (all = false): Promise<MachineList | null> => {
    if (demoMode) return null;
    const now = await api.settingVersions();
    const stale = (k: string) => all || (now[k] !== undefined && now[k] !== "none" && now[k] !== api.settingVersion(k));
    let fresh: MachineList | null = null;
    const changed: string[] = [];
    if (stale("machines")) {
      const m = normalizeMachines(await api.setting<MachineList>("machines"));
      if (m) { setMachinesState(m); saveLocalMachines(m); fresh = m; changed.push("machines"); }
    }
    const read = async <T,>(key: string, label: string, norm: (v: unknown) => T | null, apply: (v: T) => void) => {
      if (!stale(key)) return;
      const v = norm(await api.setting<unknown>(key));
      if (v) { apply(v); changed.push(label); setUnshared((u) => u.filter((x) => x !== key)); }
    };
    await read("stock", "stock", normalizeStock, (v) => { setStockSettingsState(v); saveStockSettings(v); });
    await read("importRules", "import rules", normalizeRules, (v) => { setRulesState(v); saveRules(v); });
    await read("nestingRules", "nesting rules", normalizeNestingRules, (v) => { setNestingRulesState(v); saveNestingRules(v); });
    await read("costPrices", "cost prices", normalizeCostPrices, (v) => { setCostPricesState(v); saveCostPrices(v); });
    if (changed.length && !all) diag("settings", `Read again (changed on the server): ${changed.join(", ")}`);
    return fresh ?? machinesRef.current;
  };
  // signed out (the server answered 401): no more checks every minute until signed in again (each was a red
  // "401" line in the browser console)
  const signedOut = useRef(false);
  useEffect(() => {
    if (demoMode) return;
    setSharedRefresher(() => refreshSharedNow());
    const tick = () => {
      if (document.visibilityState !== "visible" || signedOut.current) return;
      void refreshSharedNow().catch((e: Error & { status?: number }) => { if (e.status === 401) signedOut.current = true; });
    };
    const t = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    return () => { window.clearInterval(t); window.removeEventListener("focus", tick); setSharedRefresher(null); };
  });
  useEffect(() => {
    api.setting<MachineList>("machines").then((v) => {
      const m = normalizeMachines(v);
      if (m) { setMachinesState(m); saveLocalMachines(m); }
      else if (!demoMode) void api.saveSetting("machines", machines).catch(() => {});  // first time: this browser's list
    }).catch(() => { /* server without settings: the browser's list */ });
    // the other shared settings: the server's; none there yet (they were kept in each browser before), this
    // browser's own, until an admin shares one browser's (Settings → Data) or imports a settings file
    if (demoMode) return;
    const pull = <T,>(key: string, norm: (v: unknown) => T | null, apply: (v: T) => void) =>
      api.setting<unknown>(key).then((v) => {
        const n = norm(v);
        if (n) apply(n); else setUnshared((u) => [...new Set([...u, key])]);
      }).catch(() => { /* server without settings: this browser's copy */ });
    void pull("stock", normalizeStock, (v) => { setStockSettingsState(v); saveStockSettings(v); });
    void pull("importRules", normalizeRules, (v) => { setRulesState(v); saveRules(v); });
    void pull("nestingRules", normalizeNestingRules, (v) => { setNestingRulesState(v); saveNestingRules(v); });
    void pull("costPrices", normalizeCostPrices, (v) => { setCostPricesState(v); saveCostPrices(v); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the machine each job tab is nested for
  const [jobMachine, setJobMachine] = useState<Record<string, string>>({});
  // each job tab as it was opened or last saved, to tell unsaved changes on closing
  const [savedSnap, setSavedSnap] = useState<Record<string, string>>({});
  const machineFor = (jobId: string | undefined) => machineOf(machines, jobId ? jobMachine[jobId] : undefined);
  const [newJobOpen, setNewJobOpen] = useState<string | null>(null);   // the name offered
  // Stock, import and nesting rules: shared on the server like the machines; only an admin changes them
  // (Settings is locked for the others). A remnant mode changed in Process by someone else holds on this page only.
  const shareSetting = <T,>(key: string, label: string, v: T, keep: (v: T) => void) => {
    if (!isAdmin) return;
    keep(v);
    api.saveSetting(key, v).then(() => setUnshared((u) => u.filter((k) => k !== key)))
      .catch((e) => savedConflict(label, e));
  };
  /** Shared settings not on the server yet (each browser uses its own copy): Settings → Data shares them. */
  const [unshared, setUnshared] = useState<string[]>([]);
  /** This page's shared settings (Export settings, Share this browser's). */
  const settingsNow = async (): Promise<SettingsBundle> => ({ machines, stock: stockSettings, importRules: rules, nestingRules, costPrices, specialTools: await toolsSetting() });
  /** Saves settings on the server (Import settings, Share this browser's), then uses them here. */
  const putSettings = async (b: SettingsBundle) => {
    if (!demoMode) {
      for (const key of ["machines", "stock", "importRules", "nestingRules", "costPrices"] as const) if (b[key] !== undefined) await api.saveSetting(key, b[key]);
    }
    if (b.specialTools) await replaceToolsSetting(b.specialTools);
    if (b.machines) { setMachinesState(b.machines); saveLocalMachines(b.machines); }
    if (b.stock) { setStockSettingsState(b.stock); saveStockSettings(b.stock); }
    if (b.importRules) { setRulesState(b.importRules); saveRules(b.importRules); }
    if (b.nestingRules) { setNestingRulesState(b.nestingRules); saveNestingRules(b.nestingRules); }
    if (b.costPrices) { setCostPricesState(b.costPrices); saveCostPrices(b.costPrices); }
    setUnshared((u) => u.filter((k) => b[k as keyof SettingsBundle] === undefined));
  };
  const setStockSettings = (s: StockSettings) => { setStockSettingsState(s); shareSetting("stock", "Stock settings", s, saveStockSettings); };
  // Import list: files read from DXF, opened in tabs for checking; kept here so marks survive switching tabs.
  const [imports, setImports] = useState<ImportItem[]>([]);
  const [rules, setRulesState] = useState<ImportRules>(loadRules);
  const setRules = (r: ImportRules) => { setRulesState(r); shareSetting("importRules", "Import rules", r, saveRules); };
  const [nestingRules, setNestingRulesState] = useState<NestingRules>(loadNestingRules);
  const setNestingRules = (r: NestingRules) => { setNestingRulesState(r); shareSetting("nestingRules", "Nesting rules", r, saveNestingRules); };
  // Cost report prices: shared too; only an admin changes the shared ones (the others for one report)
  const [costPrices, setCostPricesState] = useState<CostPrices>(loadCostPrices);
  const setCostPrices = (p: CostPrices) => { setCostPricesState(p); shareSetting("costPrices", "Cost prices", p, saveCostPrices); };
  // Properties for all parts carry over between imports and visits (kept in this browser).
  const [importProps, setImportPropsState] = useState<BatchProperties>(() => loadProperties(loadRules()));
  const setImportProps = (u: BatchProperties | ((p: BatchProperties) => BatchProperties)) =>
    setImportPropsState((p) => { const next = typeof u === "function" ? u(p) : u; saveProperties(next); return next; });
  // Properties section of the Import panel: expanded or collapsed (kept in this browser).
  const [propsOpen, setPropsOpenState] = useState(() => { try { return localStorage.getItem("gnezdo.propsOpen") !== "0"; } catch { return true; } });
  const setPropsOpen = (open: boolean) => {
    setPropsOpenState(open);
    try { localStorage.setItem("gnezdo.propsOpen", open ? "1" : "0"); } catch { /* session only */ }
  };
  /** Values saved in the Process pop-up become the Properties for the next parts. */
  const carryOver = (v: BatchProperties) =>
    setImportProps({ project: v.project, description: v.description, material: v.material, thicknessMm: v.thicknessMm, rotations: [...v.rotations], mirror: v.mirror, filler: v.filler, commonCut: !!v.commonCut });
  const patchItem = (id: string, patch: Partial<ImportItem>) =>
    setImports((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const [toast, setToastState] = useState<string | null>(null);
  // every message shown is in the diagnostic log too: it is what the user saw
  const setToast = (m: string | null) => { if (m) diag("toast", m); setToastState(m); };
  // -- sign-in (server build) ------------------------------------------------------------------
  const [authState, setAuthState] = useState<AuthState | null>(demoMode ? { required: false, user: null } : null);
  const [me, setMe] = useState<Me | null>(null);
  const [accountDlg, setAccountDlg] = useState<"password" | null>(null);
  /** Settings opened at a section (the user menu -> Administration); n: again, when it is open already */
  const [settingsAt, setSettingsAt] = useState<{ section: SettingsSection; n: number } | null>(null);
  useEffect(() => { void auth.state().then((s) => { setAuthState(s); setMe(s.user); }); }, []);
  // desktop build: the PC's user is the name on saves and in the log
  const [deskUser, setDeskUser] = useState<string | null>(null);
  useEffect(() => { void startDesktop().then((u) => { if (u) setDeskUser(u); }); }, []);
  // a call answered "sign in first" (signed out elsewhere, removed, password changed): the sign-in page
  useEffect(() => {
    const on = () => { setMe(null); void auth.state().then((s) => { setAuthState(s); setMe(s.user); }); };
    window.addEventListener(SIGN_IN_NEEDED, on);
    return () => window.removeEventListener(SIGN_IN_NEEDED, on);
  }, []);
  // signed in during this page's life: a sign-in that ends later shows over the open work (nothing is lost)
  const signedInAs = useRef<string | null>(null);
  if (me) signedInAs.current = me.name;
  const userName = me?.name ?? signedInAs.current ?? deskUser ?? USER_NAME;
  const isAdmin = !authState?.required || !!me?.isAdmin;
  // said once to an admin: which settings each browser still keeps on its own
  const toldUnshared = useRef(false);
  useEffect(() => {
    if (!unshared.length || !authState) return;
    // without sign-in (the desktop: one computer) this browser's copy simply becomes the stored one
    if (!authState.required) {
      const keys = unshared;
      void settingsNow().then((all) => {
        const b: SettingsBundle = {};
        for (const k of keys) (b as Record<string, unknown>)[k] = all[k as keyof SettingsBundle];
        return putSettings(b);
      }).catch(() => { /* asked again on the next start */ });
      return;
    }
    if (!isAdmin || toldUnshared.current) return;
    toldUnshared.current = true;
    setToast("Stock, rules or cost prices are not shared on the server yet: each browser uses its own. Settings → Data shares this browser's, or imports a settings file");
  }, [unshared, isAdmin, authState]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { startDiag(userName); }, [userName]);
  const newJobCount = useRef(0);
  // Last job search: results show in the Job search view on the main screen.
  const [jobSearch, setJobSearch] = useState<{ filter: JobFilter | null; run: number }>({ filter: null, run: 0 });

  const runJobSearch = (filter: JobFilter) => {
    setJobSearch((s) => ({ filter, run: s.run + 1 }));
    dispatch({ type: "view", view: "jobSearch" });
  };

  // last remnant search: the Remnants view shows it
  const [remnantSearch, setRemnantSearch] = useState<{ filter: RemnantFilter | null; run: number }>({ filter: null, run: 0 });
  const [remnantSel, setRemnantSel] = useState<SavedRemnant | null>(null);
  const [remnantPick, setRemnantPick] = useState<string | null>(null);
  const runRemnantSearch = (filter: RemnantFilter) => {
    setRemnantSearch((s) => ({ filter, run: s.run + 1 }));
    dispatch({ type: "view", view: "remnants" });
  };

  const showView = (view: ViewKind) => dispatch({ type: "view", view });
  const activeTab = state.tabs.find((t) => t.id === state.activeId) ?? null;
  // what the main area shows: the active document tab, else the current view
  const active: { kind: PageKind; title: string; jobId?: string; drawingId?: string } =
    activeTab ?? { kind: state.view, title: VIEW_TITLE[state.view] };
  const open = (tab: Tab) => { diag("tab", `Opened ${tab.kind}: ${tab.title}`); dispatch({ type: "open", tab }); };

  // Load the part list when a job tab is opened for the first time.
  useEffect(() => {
    const id = active.jobId;
    if (active.kind !== "job" || !id || id in jobParts) return;
    setJobParts((m) => ({ ...m, [id]: undefined }));
    if (id.startsWith("new-")) setJobParts((m) => ({ ...m, [id]: [] }));
    else {
      // a saved job brings its stock sheets, machine and solutions back (an older server: parts only)
      Promise.all([api.jobParts(id), api.job(id).catch(() => null)]).then(([p, d]) => {
        const parts = p.map((jp, i) => ({ ...jp, no: jp.no || i + 1, qtyMax: Math.max(jp.qty, jp.qtyMax ?? jp.qty) }));
        const stock = d && Array.isArray(d.stock) ? d.stock as StockSheet[] : [];
        const sols = d ? solutionsFromSaved(d.nest) : null;
        let machine = d?.machine || undefined;
        const savedFor = machine;
        if (machine && !machines.list.some((x) => x.id === machine)) {
          // its machine was deleted: asked which machine it is for now (not the default unasked: a laser job
          // on a plasma would take its technology, gaps and postprocessor without anyone noticing)
          const gone = machine;
          setGoneQueue((q) => [...q.filter((x) => x.jobId !== id), { jobId: id, name: machines.deleted?.find((x) => x.id === gone)?.name ?? "", pick: "" }]);
          machine = undefined;
        }
        setJobParts((m) => ({ ...m, [id]: parts }));
        setJobStock((m) => ({ ...m, [id]: stock }));
        if (machine) setJobMachine((m) => ({ ...m, [id]: machine! }));
        if (sols) setJobSol((m) => ({ ...m, [id]: sols }));
        // a job whose machine is gone keeps that machine in its snapshot: the one chosen for it is a change to save
        setSavedSnap((m) => ({ ...m, [id]: snapOf(parts, stock, sols?.list ?? [], machine ? machineOf(machines, machine).id : savedFor ?? machineOf(machines, undefined).id) }));
        if (d?.modifiedAt) savedAt.current[id] = d.modifiedAt;
      }).catch((e) => setToast(`Could not open the job: ${(e as Error).message}`));
    }
  }, [active, jobParts]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), Math.max(2600, toast.length * 55));   // long ones stay to be read
    return () => clearTimeout(t);
  }, [toast]);

  // New job: a pop-up asks for its name and machine first
  const openTitles = useRef<string[]>([]);
  const newJobPlain = useRef("New job");
  openTitles.current = state.tabs.map((t) => t.title);
  const newJob = useCallback(() => {
    const n = newJobCount.current + 1;
    const plain = n === 1 ? "New job" : `New job ${n}`;
    // Settings -> Personal: the next number of the person's own job names; without one, the next number
    // of the machine's jobs named with a number only (0001, 0002 ...)
    newJobPlain.current = plain;
    void suggestJobName(machinesRef.current.defaultId, openTitles.current, machinesRef.current.defaultId).then((name) => setNewJobOpen(name || plain));
  }, []);
  const createJob = (name: string, machineId: string) => {
    newJobCount.current += 1;
    const id = `new-${newJobCount.current}`;
    setJobMachine((m) => ({ ...m, [id]: machineId }));
    setNewJobOpen(null);
    dispatch({ type: "open", tab: jobTab(id, name) });
  };


  // EDIT on a saved part (Part properties, right click in the part list): the part opens on the
  // importer canvas with its own properties; Process saves it back (replacing it, the old version kept).
  useEffect(() => {
    const onEdit = async (ev: Event) => {
      const part = (ev as CustomEvent<PartSummary>).detail;
      try {
        const [drawing, detail, geo] = await Promise.all([drawingOfPart(part), api.part(part.id), api.partGeometry(part.id).catch(() => null)]);
        const item: ImportItem = {
          id: `imp-db-${part.id}-${Date.now().toString(36)}`, fileName: `${part.name}.dxf`, name: part.name, qty: null,
          state: "ready", drawing, checked: true, processed: false,
          // its grain and foil are kept when it is saved again
          ...(geo?.marks ? { own: { ...geo.marks } } : {}),
          source: {
            partId: part.id, name: part.name, project: part.project, description: part.description, material: part.material,
            thicknessMm: String(part.thicknessMm), rotations: detail.rotations as Rotation[], mirror: detail.mirror, filler: detail.filler, commonCut: detail.commonCut,
          },
        };
        setImports((list) => [...list, item]);
        setDrawer("import");
        dispatch({ type: "open", tab: drawingTab(item.id, item.name) });
      } catch (e) {
        setToast(`Could not open ${part.name}: ${(e as Error).message}`);
      }
    };
    window.addEventListener(EDIT_PART_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_PART_EVENT, onEdit);
  }, []);

  const openItem = (item: ImportItem) => {
    if (item.state !== "ready") return;
    patchItem(item.id, { checked: true });   // looking at a part counts as checking it
    open(drawingTab(item.id, item.name));
  };

  // NEW PART: one empty canvas to draw a part on (one at a time): saved (PROCESS) it leaves, named
  // (Save to list) it waits in the import list; until then the Import 2D button comes back to it
  const newPart = () => {
    const ex = imports.find((i) => i.sketch);
    setDrawer("import");
    if (ex) { open(drawingTab(ex.id, NEW_PART)); return; }
    const id = `imp-new-${Date.now().toString(36)}`;
    const item: ImportItem = {
      id, fileName: `${NEW_PART}.dxf`, name: "", qty: null, state: "ready",
      drawing: { id, fileName: NEW_PART, entities: [] }, checked: true, processed: false, sketch: true, drawnHere: true,
    };
    setImports((l) => [...l, item]);
    open(drawingTab(id, NEW_PART));
    diag("import", "New part: an empty canvas");
  };
  /** Save to list: the New part, named, goes into the import list (its tab takes the name). */
  const [naming, setNaming] = useState<{ id: string; close?: boolean } | null>(null);   // the sketch's item
  const nameSketch = (id: string, name: string, close = false) => {
    const n = name.trim();
    patchItem(id, { sketch: false, name: n, fileName: `${n}.dxf`, qty: quantityFromName(n), drawing: { ...imports.find((i) => i.id === id)!.drawing!, fileName: n } });
    dispatch({ type: "rename", id: `drawing:${id}`, title: n });
    setNaming(null);
    if (close) { history.forget(id); dispatch({ type: "close", id: `drawing:${id}` }); }
    setToast(`${n} is in the import list, waiting to be processed`);
  };

  // Files go in only where they are dropped on a list (Import 2D, 3D Extractor) or another drop area. Dropped
  // anywhere else they are caught (else the browser opens the file itself: the page turns into the DXF's
  // text or, on a job, leaves the page) and the list they belong on opens, with a note.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!draggingFiles(e.dataTransfer)) return;
      if (!e.defaultPrevented) e.dataTransfer!.dropEffect = "none";   // (a drop area sets its own)
      e.preventDefault();   // the browser does not open it
    };
    const drop = (e: DragEvent) => {
      if (!draggingFiles(e.dataTransfer)) return;
      const handled = e.defaultPrevented;   // a drop area (the import list, the stock's DXF) took it
      e.preventDefault();
      if (handled) return;
      const names = [...(e.dataTransfer?.files ?? [])].map((f) => f.name);
      const step = names.length > 0 && names.every((n) => isStepName(n));
      setDrawer(step ? "extract" : "import");
      setToast(step ? "Drop STEP files on the 3D Extractor list" : "Drop DXF, DWG or SVG files (or a folder) on the Import 2D list; STEP files on the 3D Extractor list");
      diag("import", `${names.length} ${names.length === 1 ? "file" : "files"} dropped outside a list: not taken`);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, []);

  const addFiles = async (files: File[], openFirst: boolean) => {
    // a file in the list already (the same name, size and date) is not added again
    const have = new Set(imports.map((i) => i.fileKey).filter(Boolean));
    const again = files.filter((f) => have.has(`${f.name}|${f.size}|${f.lastModified}`));
    if (again.length) {
      setToast(again.length === 1 ? `${again[0].name} is in the list already` : `${again.length} files are in the list already: not added again`);
      files = files.filter((f) => !again.includes(f));
      if (!files.length) return;
    }
    const fresh = files.map((f) => ({ file: f, item: newItem(f) }));
    setImports((list) => [...list, ...fresh.map((x) => x.item)]);
    const read = await Promise.all(fresh.map((x) => readItem(x.item, x.file, rules)));
    setImports((list) => list.map((i) => read.find((r) => r.id === i.id) ?? i));
    if (openFirst && read[0]?.state === "ready") openItem(read[0]);
    const failed = read.filter((r) => r.state === "failed").length;
    if (failed) setToast(`${failed} ${failed === 1 ? "file" : "files"} could not be read`);
  };

  // 3D EXTRACTOR: parts read from STEP files; their flat patterns are sent to Import 2D (nothing saved here)
  const [extracts, setExtracts] = useState<X3Part[]>([]);
  const [x3Reading, setX3Reading] = useState(0);
  const addSteps = async (files: File[]) => {
    setDrawer("extract");
    setX3Reading((n) => n + files.length);
    const errors: string[] = [];
    let added: X3Part[] = [];
    for (const f of files) {
      try {
        const r = await readExtract(f, importProps.material);
        if (r.error) errors.push(r.error);
        added = [...added, ...r.parts];
        setExtracts((l) => [...l, ...r.parts]);
      } catch (e) {
        errors.push(`${f.name}: ${(e as Error).message}`);
      } finally {
        setX3Reading((n) => n - 1);
      }
    }
    if (errors.length) setToast(errors.length === 1 ? errors[0] : `${errors.length} STEP files could not be read`);
    // one part: opened straight away
    if (files.length === 1 && added.length === 1) open(drawingTab(added[0].id, added[0].name));
    diag("extract", `${files.length} STEP ${files.length === 1 ? "file" : "files"}: ${added.length} parts`);
  };
  const patchPart = (id: string, patch: Partial<X3Part>) => setExtracts((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  /** Flat patterns into Import 2D, with their quantities; sent again: the item there is replaced. */
  const sendToImport = (ids: string[]) => {
    const parts = extracts.filter((x) => ids.includes(x.id) && x.step.info.ok);
    if (!parts.length) return;
    const items: ImportItem[] = parts.map((x) => {
      const u = unfoldPart(x.step.text, x.step.settings, x.step.body);
      const prev = x.sentTo ? imports.find((i) => i.id === x.sentTo && !i.processed) : undefined;
      const id = prev?.id ?? `imp-3d-${Date.now().toString(36)}-${x.id}`;
      const name = x.name.replace(/[\\/:*?"<>|]/g, "_");
      return {
        id, fileName: `${name}.step`, name, qty: x.qty || quantityFromName(name),
        state: "ready", drawing: flatDrawing(id, name, u, x.step.settings), checked: false, processed: false,
        from3d: x.id, own: { ...ownOf(x.step), ...(x.material ? { material: x.material } : {}) },
      };
    });
    for (const it of items) history.forget(it.id);
    setImports((list) => [...list.filter((i) => !items.some((n) => n.id === i.id)), ...items]);
    setExtracts((l) => l.map((x) => { const it = items.find((i) => i.from3d === x.id); return it ? { ...x, sentTo: it.id } : x; }));
    setToast(`${items.length === 1 ? `${items[0].name} sent` : `${items.length} flat patterns sent`} to Import 2D`);
  };
  /** A part's name (and quantity) for Import 2D; one waiting there already is renamed too. */
  const renamePart = (id: string, name: string, qty?: number, material?: string) => {
    const x = extracts.find((p) => p.id === id);
    if (!x) return;
    const q = qty ?? x.qty, m = material ?? x.material ?? "";
    patchPart(id, { name, qty: q, material: m || undefined });
    dispatch({ type: "rename", id: `drawing:${id}`, title: name });
    const it = x.sentTo ? imports.find((i) => i.id === x.sentTo && !i.processed) : undefined;
    if (it) {
      const own = { ...(it.own ?? {}) };
      if (m) own.material = m; else delete own.material;
      patchItem(it.id, { name, fileName: `${name}.step`, qty: q, own });
      dispatch({ type: "rename", id: `drawing:${it.id}`, title: name });
    }
  };
  const removeParts = (ids: string[]) => {
    ids.forEach((id) => dispatch({ type: "close", id: `drawing:${id}` }));
    setExtracts((l) => l.filter((x) => !ids.includes(x.id)));
  };
  /** Part by part: one part to Import 2D, off the 3D Extractor's list; the next part (else the one before) opens. */
  const sendOne = (id: string) => {
    const me = extracts.find((x) => x.id === id);
    if (!me || !me.step.info.ok) return;
    // the list's order: by kind, then by name; the next of the same kind, else the one before, else any part
    const same = extracts.filter((x) => x.kind === me.kind).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const k = same.indexOf(me);
    const next = same[k + 1] ?? same[k - 1] ?? extracts.find((x) => x.id !== id && x.kind !== "hardware");
    sendToImport([id]);
    removeParts([id]);
    if (next) open(drawingTab(next.id, next.name));
  };
  const extractPanel = {
    parts: extracts, reading: x3Reading,
    onFiles: (f: File[]) => { void addSteps(f); },
    onOpen: (id: string) => { const x = extracts.find((p) => p.id === id); if (x) open(drawingTab(x.id, x.name)); },
    onRemove: removeParts,
    onRename: (id: string, name: string) => renamePart(id, name),
    onSend: sendToImport,
    openId: null as string | null,
  };

  // SPECIAL TOOLS: parts made from values by the plug-in tools; their parts go into the import list
  const [fit, setFit] = useState<FitSession>(() => newFitSession());
  const [fitSaved, setFitSaved] = useState<Set<string>>(() => new Set());   // parts (sigs) saved to the database
  const fitState = (sig: string): FitPartState => (imports.some((i) => i.fitting === sig) ? "listed" : fitSaved.has(sig) ? "saved" : "new");
  /** A special tool's parts into the import list (`count` sets) with their own material and thickness ("": the
   *  Import 2D properties'); one waiting there already is replaced. Their item ids. */
  const addFittings = (list: { part: FittingPart; sig: string }[], count: number, own0: { material: string; thicknessMm: string }): string[] => {
    const stamp = Date.now().toString(36);
    // a thickness typed half (".", "0", "-"): none (the Import 2D properties' one)
    const tn = Number(own0.thicknessMm);
    const own = { material: own0.material, thicknessMm: Number.isFinite(tn) && tn > 0 ? String(tn) : "" };
    const items: ImportItem[] = list.map(({ part, sig }, k) => {
      const prev = imports.find((i) => i.fitting === sig && !i.processed);
      const id = prev?.id ?? `imp-fit-${stamp}-${k}`;
      return {
        id, fileName: `${part.name}.dxf`, name: part.name, qty: part.qty * count, state: "ready",
        drawing: { id, fileName: part.name, entities: part.entities }, checked: true, processed: false, fitting: sig,
        ...(own.material || own.thicknessMm ? { own: { ...(own.material ? { material: own.material } : {}), ...(own.thicknessMm ? { thicknessMm: own.thicknessMm } : {}) } } : {}),
      };
    });
    for (const it of items) history.forget(it.id);
    setImports((l) => [...l.filter((i) => !items.some((n) => n.id === i.id)), ...items]);
    setToast(`${items.length === 1 ? items[0].name : `${items.length} parts`} sent to Import 2D`);
    diag("fittings", `${list.length} ${list.length === 1 ? "part" : "parts"} into the import list: ${items.map((i) => `${i.name} x${i.qty}`).join(", ")}`);
    return items.map((i) => i.id);
  };

  // Remnants -> ADD TO: a saved remnant into the stock of a job open in a tab, as Stock -> Add from Remnant
  // does there (the job machine's gaps for its material and thickness; turned 90° when only so it fits)
  const remnantToJob = (jobId: string, r: SavedRemnant) => {
    const title = state.tabs.find((t) => t.kind === "job" && t.jobId === jobId)?.title ?? "the job";
    const m = machineFor(jobId);
    if ((jobStock[jobId] ?? []).some((x) => x.remnant === r.name)) { setToast(`${r.name} is in the stock of ${title} already`); return; }
    const fits = (l: number, w: number) => l <= m.cutLengthMm && w <= m.cutWidthMm;
    const made = remnantSheet(r, { ...gapsFor(m, r.material, r.thicknessMm), material: r.material, thicknessMm: r.thicknessMm }, fits);
    if (made.tooBig) { setToast(`${r.name} (${r.widthMm} × ${r.heightMm} mm) is bigger than ${m.name} can cut (${m.cutLengthMm} × ${m.cutWidthMm} mm): not added`); return; }
    setJobStock((mm) => ({ ...mm, [jobId]: [...(mm[jobId] ?? []), made.sheet] }));
    setToast(`${r.name} added to the stock of ${title}${made.turned ? `, turned 90° to fit ${m.name}` : ""}`);
  };

  // Import 2D -> Geometry check -> Save as remnant: the drawing into the saved remnants (the remnant dialog first)
  const [remDraft, setRemDraft] = useState<{ r: SavedRemnant; names: Set<string> } | null>(null);
  const saveAsRemnant = async (item: ImportItem) => {
    if (!item.drawing) return;
    const props = itemProps(item, importProps);
    const base = (item.sketch ? "SKETCH" : item.name).replace(/[^\w.-]+/g, "_");
    try {
      const g = remnantFromEntities(item.drawing.entities, item.sketch ? NEW_PART : item.name);
      const names = new Set((await api.remnants().catch(() => [] as SavedRemnant[])).map((r) => r.name));
      let name = `REM_${base}`;
      for (let k = 2; names.has(name); k++) name = `REM_${base}_${k}`;
      setRemDraft({ names, r: { name, material: props.material ?? "", thicknessMm: Number(props.thicknessMm) || 1, job: "", sheet: 0, qty: 1, file: item.fileName, ...g } });
    } catch (e) { setToast((e as Error).message); }
  };

  /** Parts leave the import list: their tabs close and their Undo history ends. */
  const closeTabs = (ids: string[]) => ids.forEach((id) => { history.forget(id); dispatch({ type: "close", id: `drawing:${id}` }); });

  const [saving, setSaving] = useState(false);
  /** Process all with the project box empty: save them under the default project? */
  const [askDefault, setAskDefault] = useState<{ project: string; n: number } | null>(null);
  const [processing, setProcessing] = useState<string | null>(null);   // part shown in the Process pop-up

  /** Saved parts leave the import list and their tabs close. */
  const dropSaved = (ids: string[]) => {
    const sigs = imports.filter((i) => ids.includes(i.id) && i.fitting).map((i) => i.fitting!);
    if (sigs.length) setFitSaved((s) => new Set([...s, ...sigs]));
    closeTabs(ids);
    setImports((list) => list.filter((i) => !ids.includes(i.id)));
  };

  const toSave = (i: ImportItem, v: ProcessValues, replace: boolean): SavePart => {
    // Settings -> Import rules -> Part name marking: a new part gets its name traced where it fits (it may still be
    // mirrored: a mirrored part gets its name flipped back, see nameSpans)
    const named = rules.autoNameMark && !i.source ? withNameMark(i.drawing!, v.name.trim(), rules.nameMarkAt ?? "middle", { second: rules.nameMarkAt2 ?? "anywhere", bigFromMm: rules.nameBigFromMm ?? 500 }) : { drawing: i.drawing!, placed: false };
    return {
    name: v.name.trim(), project: v.project.trim(), description: v.description.trim(),
    material: v.material.trim(), thicknessMm: Number(v.thicknessMm),
    rotations: [...v.rotations], mirror: v.mirror, filler: v.filler, commonCut: !!v.commonCut,
    ...partGeometry(named.drawing, i.own),
    sourceFile: i.fileName, replace,
    // a flat pattern from 3D brings the assembly's quantity
    qty: i.from3d || i.fitting ? i.qty ?? 0 : rules.qtyFromName ? i.qty ?? 0 : 0,
    };
  };

  const importPanel = {
    // the New part (a sketch) is not in the list until it is named
    items: imports.filter((i) => !i.sketch),
    properties: importProps,
    rules,
    onProperties: setImportProps,
    onFiles: addFiles,
    onNewPart: () => newPart(),
    onCheckLines: () => {
      setImports((list) => list.map((i) => (i.state === "ready" ? { ...i, checked: true } : i)));
      const next = imports.map((i) => statusOf({ ...i, checked: i.state === "ready" }));
      const bad = next.filter((s) => s.verdict === "attention").length;
      setToast(bad ? `${bad} ${bad === 1 ? "part needs" : "parts need"} attention: double-click the red ones to check them` : "All parts have closed contours");
    },
    busy: saving,
    // Saves the green parts with the Properties; parts already in the database are not
    // replaced but marked, to be processed one by one.
    onProcessAll: async (project?: string) => {
      const green = imports.filter((i) => !i.sketch && statusOf(i).verdict === "ok" && i.drawing);
      if (!green.length) return;
      // every part is in a project: an empty project box offers the default project (Settings -> Projects and parts)
      const props = project ? { ...importProps, project } : importProps;
      const noProject = green.filter((i) => !i.source && !props.project.trim()).length;
      if (noProject) {
        const def = loadDefaultProject();
        if (def) setAskDefault({ project: def, n: noProject });
        else setToast("Set the project in Properties first (or a default project in Settings → Projects and parts)");
        return;
      }
      setSaving(true);
      try {
        const res = await api.saveParts(green.map((i) => {
          // a part opened from the database (EDIT) is saved back over itself, with its own values
          if (i.source) return toSave(i, { ...i.source, rotations: [...i.source.rotations] }, true);
          const own = itemProps(i, props);   // a STEP part: its own thickness, foil and grain
          return toSave(i, { ...own, name: i.name, mirror: mirrorFor(i, own, rules) }, false);
        }), "Import list");
        forgetPartMarks();   // drawings saved over: their marks are read again
        const saved = green.filter((_, k) => res[k]?.status !== "exists").map((i) => i.id);
        const dup = green.filter((_, k) => res[k]?.status === "exists").map((i) => i.id);
        dropSaved(saved);
        setImports((list) => list.map((i) => (dup.includes(i.id) ? { ...i, duplicate: true } : i)));
        const already = `${dup.length} ${dup.length === 1 ? "part is" : "parts are"} already in the database: open ${dup.length === 1 ? "it" : "them"} to replace`;
        setToast(saved.length === 0 ? already
          : `Saved ${saved.length} ${saved.length === 1 ? "part" : "parts"} to the database` + (dup.length ? ` · ${already}` : ""));
      } catch (e) {
        setToast(`Not saved: ${(e as Error).message}`);
      } finally {
        setSaving(false);
      }
    },
    onOpen: (id: string) => { const it = imports.find((i) => i.id === id); if (it) openItem(it); },
    // removing parts with unsaved changes asks first
    onRemove: (id: string) => askRemove([id]),
    onClear: () => askRemove(imports.filter((i) => !i.sketch).map((i) => i.id)),
    onSamples: () => setImports((list) => [...list, ...sampleDrawings
      .filter((d) => !list.some((i) => i.id === d.id))
      .map((d): ImportItem => ({
        id: d.id, fileName: `${d.fileName}.dxf`, name: d.fileName, qty: quantityFromName(d.fileName),
        state: "ready", drawing: { ...d, entities: d.entities.some((e) => e.role) ? d.entities : applyRules(d.entities, rules) },
        checked: false, processed: false,
      }))]),
    onUnits: (id: string) => {
      const it = imports.find((i) => i.id === id);
      const k = it?.declaredUnits ? UNIT_MM[it.declaredUnits] : undefined;
      if (!it?.drawing || !k) return;
      const s = scalePart(it.drawing.entities, k, it.drawing.points);
      editDrawing(id, it.drawing, { ...it.drawing, entities: s.entities, ...(s.points ? { points: s.points } : {}) }, `Read as ${it.declaredUnits}`);
      patchItem(id, { unitsApplied: true, checked: false });
      setToast(`${it.name}: read as ${it.declaredUnits} (× ${k})`);
    },
    openId: activeTab?.kind === "drawing" ? activeTab.drawingId ?? null : null,
    propsOpen,
    onPropsOpen: setPropsOpen,
  };
  const shownItem = active.kind === "drawing" ? imports.find((i) => i.id === active.drawingId) : undefined;
  const shownPart = active.kind === "drawing" && !shownItem ? extracts.find((x) => x.id === active.drawingId) : undefined;

  // Undo / Redo (green bar, Ctrl+Z / Ctrl+Y): one history per import drawing, kept while the part is in the list.
  const history = useRef(new HistoryStore<Drawing>()).current;
  const [, setHistoryTick] = useState(0);
  const [undone, setUndone] = useState<{ text: string } | null>(null);
  const editDrawing = (id: string, before: Drawing, next: Drawing, label: string) => {
    history.record(id, before, label);
    setHistoryTick((n) => n + 1);
    patchItem(id, { drawing: next, processed: false, applied: undefined });
  };
  const step = (kind: "undo" | "redo") => {
    if (!shownItem?.drawing || processing) return;
    const s = kind === "undo" ? history.undo(shownItem.id, shownItem.drawing) : history.redo(shownItem.id, shownItem.drawing);
    if (!s) return;
    setHistoryTick((n) => n + 1);
    patchItem(shownItem.id, { drawing: s.state, processed: false, applied: undefined });
    setUndone({ text: `${kind === "undo" ? "Undone" : "Redone"}: ${s.label}` });
  };
  // Manual nest open: the bar's Undo / Redo work on its own history (the sheet's placements)
  const [, setManualTick] = useState(0);
  useEffect(() => manualUndo.subscribe(() => setManualTick((n) => n + 1)), []);
  const mu = !shownItem?.drawing && active.kind === "job" ? manualUndo.get() : null;
  const undoState: UndoState = mu
    ? { undoLabel: mu.canUndo() ? "the last change on the sheet" : null, redoLabel: mu.canRedo() ? "the change on the sheet" : null, onUndo: mu.undo, onRedo: mu.redo }
    : {
      undoLabel: shownItem?.drawing && !processing ? history.undoLabel(shownItem.id) : null,
      redoLabel: shownItem?.drawing && !processing ? history.redoLabel(shownItem.id) : null,
      onUndo: () => step("undo"),
      onRedo: () => step("redo"),
    };
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = undoKey(e);
      if (!k || document.querySelector(".dlg")) return;
      e.preventDefault();
      stepRef.current(k);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const processingItem = processing ? imports.find((i) => i.id === processing) : undefined;

  // Closing the tab of an edited, unsaved part asks first. Without saving, the part goes back
  // to how it was imported and its Undo history ends; an unchanged part just closes.
  const [closing, setClosing] = useState<string | null>(null);   // import item id
  const closingItem = closing ? imports.find((i) => i.id === closing) : undefined;
  const requestClose = (tabId: string, force = false) => {
    const t = state.tabs.find((x) => x.id === tabId);
    const itemId = t?.kind === "drawing" ? t.drawingId : undefined;
    if (itemId && history.changed(itemId)) {
      dispatch({ type: "activate", id: tabId });
      setClosing(itemId);
      return;
    }
    if (itemId) history.forget(itemId);
    // an empty New part just goes
    if (itemId && imports.some((i) => i.id === itemId && i.sketch)) setImports((l) => l.filter((i) => i.id !== itemId));
    const jid = t?.kind === "job" ? t.jobId : undefined;
    if (jid && !force && jobDirty(jid)) {
      dispatch({ type: "activate", id: tabId });
      setClosingJob({ jobId: jid, title: t!.title });
      return;
    }
    // a closed job tab forgets what it held: opened again, it shows the job as saved; its running
    // nest stops (nothing would show or keep its result)
    if (jid) {
      dropDraft(jid);   // closed without saving: its recovery copy goes too
      // anyone may open it now (unless another tab here is the same job)
      const sid = savedIdOf(jid);
      if (sid && !state.tabs.some((x) => x.id !== tabId && x.kind === "job" && x.jobId && savedIdOf(x.jobId) === sid)) api.closeJobLock(sid);
      for (const x of solsOf(jid).list) if (x.run && !isFinished(x.run) && !x.error) void nestApi.stop(x.run.id).catch(() => {});
      const drop = <T,>(m: Record<string, T>) => { const n = { ...m }; delete n[jid]; return n; };
      setJobParts(drop); setJobStock(drop); setJobSol(drop); setJobScreen(drop); setJobServerId(drop); setJobMachine(drop); setSavedSnap(drop);
    }
    dispatch({ type: "close", id: tabId });
  };
  const closeWithoutSaving = (itemId: string) => {
    // the New part, thrown away
    if (imports.some((i) => i.id === itemId && i.sketch)) {
      history.forget(itemId);
      setHistoryTick((n) => n + 1);
      setClosing(null);
      dispatch({ type: "close", id: `drawing:${itemId}` });
      setImports((l) => l.filter((i) => i.id !== itemId));
      return;
    }
    const original = history.original(itemId);
    if (original) patchItem(itemId, { drawing: original, processed: false, applied: undefined });
    history.forget(itemId);
    setHistoryTick((n) => n + 1);
    setClosing(null);
    dispatch({ type: "close", id: `drawing:${itemId}` });
  };

  // Remove from the import list (× or Clear list); parts with unsaved changes are asked about.
  const [removing, setRemoving] = useState<string[] | null>(null);
  const removeNow = (ids: string[]) => { closeTabs(ids); setImports((list) => list.filter((i) => !ids.includes(i.id))); };
  const askRemove = (ids: string[]) => (ids.some((id) => history.changed(id)) ? setRemoving(ids) : removeNow(ids));
  const removingChanged = removing ? imports.filter((i) => removing.includes(i.id) && history.changed(i.id)) : [];

  // A saved job is open in one page at a time (the server's job locks): opening one that is open on
  // another computer, in another browser or in another GNEZDO tab is refused, saying who has it.
  /** The saved job a job tab is (null: a new job, not saved yet). */
  const savedIdOf = (jid: string) => jobServerId[jid] ?? (jid.startsWith("new-") ? null : jid);
  const openSaved = async (id: string, name: string, edited?: { by: string; at: string }) => {
    const here = state.tabs.find((t) => t.kind === "job" && t.jobId && savedIdOf(t.jobId) === id);
    if (here) { dispatch({ type: "activate", id: here.id }); return; }
    try { await api.openJobLock(id); }
    catch (e) {
      const err = e as LockError;
      if (err.status === 423) { setToast(`${lockedText(name, err.data)}: close it there first`); diag("tab", `Job ${name} not opened: open elsewhere`, { job: id, by: err.data?.user }); return; }
      // an older server (no locks) or a missing job: opened as before (the job's own load says what is wrong)
    }
    if (edited) setJobEdited((m) => ({ ...m, [id]: edited }));
    open(jobTab(id, name));
  };
  const openJob = (j: Pick<JobSummary, "id" | "name"> & Partial<Pick<JobSummary, "modifiedBy" | "modifiedAt">>) => {
    void openSaved(j.id, j.name, j.modifiedBy !== undefined && j.modifiedAt ? { by: j.modifiedBy, at: j.modifiedAt } : undefined);
  };

  // Job search: a sheet's parts and pieces added to an open job (to fill leftover plates of other jobs):
  // parts already in the job get the pieces on top of what they need, new ones come in with that many
  const addSheetParts = (jobId: string, title: string, sheet: SheetParts) => {
    const pieces = sheet.items.reduce((n, x) => n + x.qty, 0);
    setJobParts((m) => {
      const list = m[jobId] ?? [];
      let next = list.reduce((n, jp) => Math.max(n, jp.no ?? 0), 0);
      const more = new Map(sheet.items.map((x) => [x.part.id, x.qty]));
      const updated = list.map((jp) => (more.has(jp.part.id) ? { ...jp, qty: jp.qty + more.get(jp.part.id)!, qtyMax: Math.max(jp.qtyMax ?? 0, jp.qty) + more.get(jp.part.id)! } : jp));
      const fresh = sheet.items.filter((x) => !list.some((jp) => jp.part.id === x.part.id))
        .map((x) => ({ part: x.part, qty: x.qty, qtyMax: x.qty, no: ++next, nested: 0 }));
      return { ...m, [jobId]: [...updated, ...fresh] };
    });
    setToast(`Added ${sheet.items.length} ${sheet.items.length === 1 ? "part" : "parts"} (${pieces} ${pieces === 1 ? "piece" : "pieces"}) from ${sheet.from} to ${title}`);
  };

  const addParts = (jobId: string, title: string, parts: PartSummary[]) => {
    const current = jobParts[jobId] ?? [];
    const fresh = parts.filter((p) => !current.some((c) => c.part.id === p.id));
    setJobParts((m) => {
      const list = m[jobId] ?? [];
      // ID numbers go on from the highest one, so a part keeps its number for the life of the job
      const next = list.reduce((n, jp) => Math.max(n, jp.no ?? 0), 0);
      return { ...m, [jobId]: [...list, ...fresh.map((p, i) => {
        // the required number: the part's quantity from its file name when the import rule says so,
        // otherwise 0, to be set by hand
        const q = rules.qtyFromName ? p.qty : 0;
        return { part: p, qty: q, qtyMax: q, no: next + i + 1, nested: 0 };
      })] };
    });
    const skipped = parts.length - fresh.length;
    setToast(
      fresh.length === 0
        ? `Already in ${title}`
        : `Added ${fresh.length} ${fresh.length === 1 ? "part" : "parts"} to ${title}` +
          (skipped ? ` (${skipped} already there)` : ""),
    );
  };

  // The side rail's sections (all but Parts) open their own screen with their list; on their screen
  // already, the button closes the list (the screen stays)
  const sectionOf = (): RailSection | null => {
    if (active.kind === "jobSearch") return "jobs";
    if (active.kind === "remnants") return "remnants";
    if (active.kind === "special") return "special";
    if (active.kind === "extract") return "extract";
    if (active.kind === "drawing") return active.drawingId?.startsWith("x3-") ? "extract" : "import";
    return null;
  };
  // Special tools: no panel (it has its own on the right; what it sends goes to the Import 2D list, opened
  // from its rail button); it opened Import 2D's list on the left, unasked
  const PANEL: Record<RailSection, DrawerMode | null> = { import: "import", extract: "extract", special: null, jobs: "jobs", remnants: "remnants" };
  // An open side panel follows the tab or screen shown: Import 2D's for a 2D part, the 3D extractor's for
  // a 3D part, Parts for a job, Jobs / Remnants for their lists; a screen without a panel of its own
  // (Home, Settings, …) closes it. A closed panel stays closed.
  const screenKey = activeTab ? `tab:${activeTab.id}` : `view:${state.view}`;
  const lastScreen = useRef(screenKey);
  useEffect(() => {
    if (lastScreen.current === screenKey) return;
    lastScreen.current = screenKey;
    const sec = sectionOf();
    const want: DrawerMode | null = active.kind === "job" ? "parts" : sec ? PANEL[sec] : null;
    setDrawer((d) => (d === null ? d : want));
  }, [screenKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const onRail = (m: RailSection) => {
    const here = sectionOf() === m;
    if (here && drawer === PANEL[m]) { setDrawer(null); return; }
    setDrawer(PANEL[m]);
    if (here) return;
    if (m === "import") newPart();
    else if (m === "extract") {
      // the part open last, else the empty screen
      const t = [...state.tabs].reverse().find((x) => x.kind === "drawing" && x.drawingId?.startsWith("x3-"));
      if (t) dispatch({ type: "activate", id: t.id }); else showView("extract");
    } else showView(m === "jobs" ? "jobSearch" : m);
  };

  const onHome = (a: HomeAction) => {
    switch (a.kind) {
      case "parts": return setDrawer("parts");   // "All parts", a part
      case "jobSearch": setDrawer("jobs"); return runJobSearch({}); // "All jobs"
      case "openJob": return openJob(a.job);
    }
  };

  const onTool = (toolId: string) => {
    switch (toolId) {
      case "import": return onRail("import");
      case "newJob": return newJob();
      case "jobSearch": setDrawer("jobs"); return showView("jobSearch");
      case "parts": case "addParts": return setDrawer("parts");
    }
  };

  const job = activeTab?.kind === "job" && activeTab.jobId ? { id: activeTab.jobId, title: activeTab.title } : null;

  // Nesting: every run is a solution of the job tab. Start one, ask the server how it goes once a
  // second, show it in the SOLUTIONS panel; Qty nested follows the solution shown.
  const solsOf = (jobId: string) => jobSol[jobId] ?? { list: [], sel: { sol: null, sheet: 0 } };
  const setSols = (jobId: string, f: (s: { list: Solution[]; sel: NestSelection }) => { list: Solution[]; sel: NestSelection }) =>
    setJobSol((m) => ({ ...m, [jobId]: f(m[jobId] ?? { list: [], sel: { sol: null, sheet: 0 } }) }));
  const patchSol = (jobId: string, id: string, f: (s: Solution) => Solution) =>
    setSols(jobId, (st) => ({ ...st, list: st.list.map((x) => (x.id === id ? f(x) : x)) }));
  /** A run continuing a solution: its sheets merged into that solution's sheets. */
  const mergeRun = (run: NestRun, base: NestedSheet[] | undefined): NestRun => {
    if (!base) return run;
    const best = run.best ? { sheets: continuedSheets(base, run.best.sheets) } : run.best;
    const result = run.result ? (() => {
      const sheets = continuedSheets(base, run.result.sheets);
      const nested: Record<string, number> = {};
      for (const sh of sheets) for (const p of sh.parts) nested[p.partId] = (nested[p.partId] ?? 0) + 1;
      return { ...run.result, sheets, nested };
    })() : run.result;
    return { ...run, best, result };
  };
  const pollNest = async (jobId: string, solId: string, runId: string) => {
    for (let fails = 0; ;) {
      await new Promise((r) => setTimeout(r, 1000));
      let run: NestRun;
      try { run = await nestApi.get(runId); fails = 0; } catch (e) {
        // the server does not know the nest (404): it was restarted while the nest ran, the nest is gone
        // (QA R3-19: the page said "404 Not Found" after 10 tries)
        const gone = (e as { status?: number }).status === 404;
        // a moment without the server (busy, restarting) is not a failed nest: give up after 10 tries
        if (!gone && ++fails < 10) continue;
        const text = gone ? "The server was restarted while this nest ran, and the nest is gone: start it again" : (e as Error).message;
        patchSol(jobId, solId, (x) => ({ ...x, error: text }));
        diag("error", `Nest ${runId}: no answer from the server (${(e as Error).message})`, { job: jobId });
        return;
      }
      // a layout the engine's own check found wrong (parts on top of each other, off the sheet): never
      // offered as a solution, it would go on to Process and Post process
      const invalid = isFinished(run) && run.state !== "error" && run.result?.valid === false
        ? `The layout is not valid (${run.result.errors?.[0] ?? "parts overlap"}${(run.result.errors?.length ?? 0) > 1 ? ` and ${run.result.errors!.length - 1} more` : ""}): not used. Check the part gap and sheet trims, then nest again`
        : null;
      patchSol(jobId, solId, (x) => {
        if (!x.base) return invalid ? { ...x, run, error: invalid } : { ...x, run };
        if (!isFinished(run)) return { ...x, run: mergeRun(run, x.base) };
        // continuing a solution: done, the new layout replaces it; failed, it stays as it was
        if (run.result?.sheets && run.state !== "error" && !invalid) return { ...x, run: mergeRun(run, x.base), prev: undefined, base: undefined };
        setToast(`Solution ${x.no} not continued: ${invalid ?? run.error ?? run.result?.errors?.[0] ?? "the nest failed"}`);
        return { ...x, run: x.prev ?? null, prev: undefined, base: undefined };
      });
      if (isFinished(run)) {
        diag(run.state === "error" ? "error" : "nest", `Nest ${run.id} ${run.state} in ${Math.round(run.seconds)} s: ${run.result?.sheets.length ?? 0} sheets${run.result && !run.result.valid ? ", NOT VALID" : ""}`,
          { job: jobId, error: run.error, errors: run.result?.errors?.slice(0, 5), skipped: run.result?.skipped?.length, bestAt: run.result?.bestAt });
        // a finished solution with sheets is shown (an invalid one is not)
        if (invalid) setToast(invalid);
        else if (run.result?.sheets.length) setSols(jobId, (st) => ({ ...st, sel: { sol: solId, sheet: 0 } }));
        const cc = commonCutNote(run.result);
        if (cc) { setToast(cc.charAt(0).toUpperCase() + cc.slice(1)); diag("nest", `Nest ${run.id}: ${cc}`, { job: jobId }); }
        return;
      }
    }
  };
  // Fast / Thorough / Custom: with a finished solution selected, the nest continues it (what is on
  // its sheets stays, the parts still missing are added); without one, or with fresh (Add new
  // solution), a new solution from blank
  const startNest = async (jobId: string, mode: NestMode, custom?: CustomNestSettings, fresh = false) => {
    if (custom?.commonCut && !machineCan(machineFor(jobId), "commonCut")) custom = { ...custom, commonCut: false };
    const st = solsOf(jobId);
    if (st.list.some((x) => !x.error && !isFinished(x.run))) { setToast("A solution is running; start the next one when it is done"); return; }
    const base = fresh ? undefined : st.list.find((x) => x.id === st.sel.sol && !x.error && !x.outdated && isFinished(x.run) && x.run?.result?.sheets.length);
    if (base) { void continueNest(jobId, base, mode, custom); return; }
    // no stock yet: the sheets come from the part list, as Add from: Parts would add them
    let stock = jobStock[jobId] ?? [];
    if (!stock.length && jobParts[jobId]?.some((jp) => jp.qty > 0)) {
      const m = machineFor(jobId);
      stock = sheetsFromParts(jobParts[jobId] ?? [], [], stockSettings, (p) => gapsFor(m, p.material, p.thicknessMm));
      if (stock.length) {
        setJobStock((mm) => ({ ...mm, [jobId]: stock }));
        setToast(`No stock: ${stock.length === 1 ? "a sheet" : `${stock.length} sheets`} of ${stockSettings.globalLengthMm} × ${stockSettings.globalWidthMm} mm added from the part list (unlimited)`);
      }
    }
    const problem = nestProblem(jobParts[jobId], stock);
    if (problem) { setToast(problem); return; }
    const id = `sol${Date.now().toString(36)}`;
    const no = Math.max(0, ...st.list.map((x) => x.no)) + 1;
    // the sheets shown stay until the new solution has some
    setSols(jobId, (s0) => {
      const shown = s0.list.find((x) => x.id === s0.sel.sol)?.run?.result?.sheets.length;
      return { list: [...s0.list, { id, no, mode, custom, run: null, startedAt: Date.now(), locked: [], origin: machineFor(jobId).origin, machine: machineFor(jobId).id, lastSheet: loadNestingRules().lastSheet }], sel: shown ? s0.sel : { sol: id, sheet: 0 } };
    });
    setJobScreen((m) => ({ ...m, [jobId]: "nest" }));
    try {
      const req = await buildRequest(jobParts[jobId] ?? [], stock, mode, custom, machineFor(jobId).origin);
      const run = await nestApi.start(req);
      diag("nest", `Nest ${run.id} started: ${mode}${custom ? ` ${custom.minutes ?? "until stopped"} min ${custom.blocks ? "blocks" : "standard"}${custom.commonCut ? " common cut" : ""}` : ""}, new solution ${no}`,
        { job: jobId, partTypes: req.parts.length, pieces: req.parts.reduce((n, p) => n + p.qty, 0), stockSheets: req.sheets.length });
      patchSol(jobId, id, (x) => ({ ...x, run }));
      void pollNest(jobId, id, run.id);
    } catch (e) {
      diag("error", `Nest not started (${mode}): ${(e as Error).message}`, { job: jobId });
      patchSol(jobId, id, (x) => ({ ...x, error: (e as Error).message }));
    }
  };
  const continueNest = async (jobId: string, base: Solution, mode: NestMode, custom?: CustomNestSettings) => {
    const sheets = base.run!.result!.sheets;
    const parts = jobParts[jobId] ?? [];
    const missing = missingParts(parts, sheets);
    if (!missing.length) { setToast(`Solution ${base.no}: all parts are nested. For a new layout use Add new solution`); return; }
    const pathOf = new Map<string, string>(parts.map((jp) => [jp.part.id, jp.part.path]));
    // its sheets that may take more parts: not locked, cut once
    const fixed = sheets.flatMap((sh, index) => base.locked.includes(index) || !!cuttingOf(jobId, base.id, index) || (sh.cutNumber ?? 1) !== 1 ? [] : [{
      index, id: sh.sheetId, material: sh.material, thicknessMm: sh.thicknessMm, lengthMm: sh.lengthMm, widthMm: sh.widthMm,
      outline: sh.outline, trims: sh.trims, partGapMm: sh.partGapMm, kerfMm: sh.kerfMm,
      parts: sh.parts.flatMap((p) => { const path = pathOf.get(p.partId); return path ? [{ path, x: p.x, y: p.y, angle: p.angle, mirror: p.mirror }] : []; }),
    }]);
    const stock = jobStock[jobId] ?? [];
    const problem = nestProblem(missing, stock);
    if (problem && !fixed.some((f) => missing.some((jp) => jp.part.material.trim().toLowerCase() === f.material.trim().toLowerCase() && Math.abs(jp.part.thicknessMm - f.thicknessMm) < 1e-6))) {
      setToast(problem);
      return;
    }
    patchSol(jobId, base.id, (x) => ({ ...x, prev: x.run ?? undefined, base: sheets, run: null, mode, custom, startedAt: Date.now(), lastSheet: loadNestingRules().lastSheet }));
    setJobScreen((m) => ({ ...m, [jobId]: "nest" }));
    try {
      const req = await buildRequest(missing, stock, mode, custom, base.origin ?? machineFor(jobId).origin);
      req.fixedSheets = fixed;
      const run = await nestApi.start(req);
      diag("nest", `Nest ${run.id} started: ${mode}, continuing solution ${base.no} (${fixed.length} of its ${sheets.length} sheets open to more parts)`,
        { job: jobId, missingTypes: missing.length, pieces: missing.reduce((n, jp) => n + jp.qty, 0) });
      patchSol(jobId, base.id, (x) => ({ ...x, run }));
      void pollNest(jobId, base.id, run.id);
    } catch (e) {
      setToast(`Solution ${base.no} not continued: ${(e as Error).message}`);
      patchSol(jobId, base.id, (x) => ({ ...x, run: x.prev ?? null, prev: undefined, base: undefined }));
    }
  };
  const stopNest = async (jobId: string, solId: string) => {
    const runId = solsOf(jobId).list.find((x) => x.id === solId)?.run?.id;
    if (!runId) return;
    patchSol(jobId, solId, (x) => (x.run ? { ...x, run: { ...x.run, stopAsked: true } } : x));
    diag("nest", `Nest ${runId} stop asked`, { job: jobId });
    try { await nestApi.stop(runId); } catch (e) { setToast((e as Error).message); }
  };
  // Saving a job (Work parts SAVE / SAVE AS; until those buttons exist, Ctrl+S): parts with their
  // quantities, the stock sheets and every finished solution. A new job gets its database id on the first save.
  const [jobServerId, setJobServerId] = useState<Record<string, string>>({});
  // the same, at once (POST PROCESS saves the job and records what it sent in one go)
  const serverIds = useRef<Record<string, string>>({});
  /** per job tab: when the job was last saved as this tab knows it (opened or saved here) */
  const savedAt = useRef<Record<string, string>>({});
  /** a save refused because someone else saved the job since: asked whether to save over it */
  const [saveConflict, setSaveConflict] = useState<{ jobId: string; title: string; text: string } | null>(null);
  /** a save refused because another job of that name is saved for the machine: a free name, or overwrite it */
  // the saved job of that name open in another tab here (not overwritten under it)
  const takenOpenHere = (t: { jobId: string; existingId: string }) =>
    state.tabs.some((x) => x.kind === "job" && x.jobId && x.jobId !== t.jobId && savedIdOf(x.jobId) === t.existingId);
  const [nameTaken, setNameTaken] = useState<{ jobId: string; asNew: boolean; existingId: string; existingName: string; name: string; overwrite: boolean } | null>(null);
  const [closingJob, setClosingJob] = useState<{ jobId: string; title: string } | null>(null);
  const [removingSol, setRemovingSol] = useState<{ jobId: string; id: string } | null>(null);
  // Work parts -> remove a part that is on nested sheets: asked first (not nested: removed at once)
  const [removingPart, setRemovingPart] = useState<{ jobId: string; partId: string; name: string; sols: number[]; pieces: number } | null>(null);
  /** Unsaved changes: the job differs from how it was opened or last saved (a new job: once it has parts). */
  const jobDirty = (jobId: string) => {
    const parts = jobParts[jobId];
    if (!parts) return false;
    const now = snapOf(parts, jobStock[jobId] ?? [], solsOf(jobId).list, machineFor(jobId).id);
    const saved = savedSnap[jobId];
    return saved === undefined ? parts.length > 0 || (jobStock[jobId] ?? []).length > 0 : saved !== now;
  };
  // SAVE writes over the job (a new one is created on its first save); SAVE AS makes a new job under
  // another name, and the tab goes on as that new job.
  // over: save over that saved job (another of the same name, Overwrite ticked); rename: the tab takes the title
  const saveJob = async (jobId: string, title: string, asNew = false, force = false, opt: { over?: string; rename?: boolean } = {}) => {
    const parts = jobParts[jobId];
    if (!parts) { setToast("The job is still loading"); return false; }
    const known = jobServerId[jobId] ?? (jobId.startsWith("new-") ? null : jobId);
    const serverId = opt.over ?? (asNew ? null : known);
    const st = solsOf(jobId);
    try {
      const r = await api.saveJob(serverId, { name: title, parts, stock: jobStock[jobId] ?? [], nest: nestsOfJob(st.list, st.sel.sol), modifiedBy: userName, machine: machineFor(jobId).id,
        ...(serverId && savedAt.current[jobId] ? { baseModifiedAt: savedAt.current[jobId] } : {}), ...(force ? { force: true } : {}) });
      savedAt.current[jobId] = r.modifiedAt;
      // SAVE AS: the tab is the new job (open here: the server gave it to this page); the one it was is let go
      if ((asNew || opt.over) && known && known !== r.id && !state.tabs.some((x) => x.kind === "job" && x.jobId && x.jobId !== jobId && savedIdOf(x.jobId) === known)) api.closeJobLock(known);
      if (!serverId || opt.over) setJobServerId((m) => ({ ...m, [jobId]: r.id }));
      serverIds.current[jobId] = r.id;
      setJobEdited((m) => ({ ...m, [jobId]: { by: userName, at: new Date().toISOString() } }));
      if (asNew || opt.rename) dispatch({ type: "rename", id: `job:${jobId}`, title });
      setSavedSnap((m) => ({ ...m, [jobId]: snapOf(parts, jobStock[jobId] ?? [], st.list, machineFor(jobId).id) }));
      // saved: its recovery copy goes now (not on the next tick: closed before it, it was offered back)
      if (!asNew) dropDraft(jobId);
      diag("save", `Job ${title} saved${asNew ? " as new" : ""}`, { job: jobId, serverId: r.id, parts: parts.length, sheets: r.sheetCount, solutions: st.list.length });
      setToast(`${asNew ? `Saved as ${title}` : "Job saved"}${r.sheetCount ? ` with ${r.sheetCount} ${r.sheetCount === 1 ? "sheet" : "sheets"}` : ""}${r.jobFileError ? `; job file not written: ${r.jobFileError}` : r.jobFile ? "; job file written" : ""}`);
    } catch (e) {
      const err = e as Error & { status?: number; data?: { modifiedBy?: string; modifiedAt?: string; user?: string; since?: string;
        nameTaken?: boolean; existingId?: string; existingName?: string; suggestion?: string } };
      if (err.status === 409 && err.data?.nameTaken && err.data.existingId) {
        setNameTaken({ jobId, asNew, existingId: err.data.existingId, existingName: err.data.existingName ?? title, name: err.data.suggestion ?? "", overwrite: false });
        diag("save", `Job ${title} not saved: the name is taken for this machine`, { job: jobId, existing: err.data.existingId });
        return false;
      }
      if (err.status === 423) {
        setToast(`Not saved: ${lockedText(title, err.data)}. Close it there first, or SAVE AS a new job`);
        diag("save", `Job ${title} not saved: open elsewhere`, { job: jobId, by: err.data?.user });
        return false;
      }
      if (err.status === 409) {
        const when = err.data?.modifiedAt ? fullDate(err.data.modifiedAt) : "";
        setSaveConflict({ jobId, title, text: `${err.message}${when ? ` (${when})` : ""}` });
        diag("save", `Job ${title} not saved: saved by ${err.data?.modifiedBy ?? "someone else"} since`, { job: jobId });
        return false;
      }
      setToast(`Not saved: ${(e as Error).message}`);
      return false;
    }
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "s" || !job) return;
      e.preventDefault();
      void saveJob(job.id, job.title);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Server build: parts sent to a job someone else has open (Parts list -> Send to someone's job). Every few
  // seconds the server is asked for parts sent to the jobs open here (asked one offer at a time) and for
  // the answers to this page's own (said in the toast).
  const serverMode = !demoMode && !!authState?.required && !!me;
  const [sendParts, setSendParts] = useState<PartSummary[] | null>(null);
  const [inbox, setInbox] = useState<IncomingOffer[]>([]);
  const [answering, setAnswering] = useState(false);
  const answered = useRef(new Set<string>());
  useEffect(() => {
    if (!serverMode) return;
    let alive = true;
    const told = (a: OfferAnswer) => {
      const what = `${a.partCount} ${a.partCount === 1 ? "part" : "parts"} (${a.pieces} ${a.pieces === 1 ? "piece" : "pieces"})`;
      return a.state === "accepted" ? `${a.toUser} accepted your ${what} into ${a.jobName}`
        : a.state === "refused" ? `${a.toUser} refused your ${what} for ${a.jobName}`
        : `${a.jobName} was closed before ${a.toUser} answered: your ${what} were not added`;
    };
    const poll = () => api.offers().then((r) => {
      if (!alive) return;
      if (r.answers.length) {
        setToast(r.answers.map(told).join(". "));
        r.answers.forEach((a) => diag("tab", told(a), { offer: a.id }));
      }
      setInbox((q) => {
        const now = r.incoming.filter((o) => !answered.current.has(o.id));
        // the server's list is the truth (an offer gone meanwhile disappears); the order stays
        return [...q.filter((o) => now.some((x) => x.id === o.id)), ...now.filter((o) => !q.some((x) => x.id === o.id))];
      });
    }).catch(() => { /* the server away: asked again */ });
    void poll();
    const t = window.setInterval(() => void poll(), 4000);
    return () => { alive = false; window.clearInterval(t); };
  }, [serverMode]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** Parts accepted from someone: into the job's work parts (a part already there: its quantity goes up). */
  const addOffered = (jid: string, title: string, items: { part: PartSummary; qty: number }[]) => {
    setJobParts((m) => {
      const list = m[jid] ?? [];
      let next = list.reduce((n, jp) => Math.max(n, jp.no ?? 0), 0);
      const updated = list.map((jp) => {
        const x = items.find((i) => i.part.id === jp.part.id);
        return x ? { ...jp, qty: jp.qty + x.qty, qtyMax: (jp.qtyMax ?? jp.qty) + x.qty } : jp;
      });
      const fresh = items.filter((i) => !list.some((jp) => jp.part.id === i.part.id))
        .map((i) => ({ part: i.part, qty: i.qty, qtyMax: i.qty, no: ++next, nested: 0 }));
      return { ...m, [jid]: [...updated, ...fresh] };
    });
    const pieces = items.reduce((n, i) => n + i.qty, 0);
    setToast(`Added ${items.length} ${items.length === 1 ? "part" : "parts"} (${pieces} ${pieces === 1 ? "piece" : "pieces"}) to ${title}`);
  };
  const answerOffer = async (o: IncomingOffer, accept: boolean) => {
    setAnswering(true);
    const tab = state.tabs.find((t) => t.kind === "job" && t.jobId && savedIdOf(t.jobId) === o.jobId);
    try {
      if (accept && !tab?.jobId) throw new Error(`${o.jobName} is not open here any more`);
      await api.answerOffer(o.id, accept);
      if (accept && tab?.jobId) addOffered(tab.jobId, tab.title, o.parts);
      else if (!accept) setToast(`Refused the parts from ${o.fromUser}: they are told`);
      diag("tab", `Parts from ${o.fromUser} for ${o.jobName} ${accept ? "accepted" : "refused"}`, { offer: o.id });
    } catch (e) {
      setToast(`Could not answer ${o.fromUser}: ${(e as Error).message}`);
    } finally {
      answered.current.add(o.id);
      setInbox((q) => q.filter((x) => x.id !== o.id));
      setAnswering(false);
    }
  };

  // The saved jobs open here, kept open every half minute (a page that stops renewing loses them after two
  // minutes) and let go as the page closes. One taken meanwhile (this computer was asleep) is said once.
  const heldJobs = useRef<{ id: string; title: string }[]>([]);
  heldJobs.current = state.tabs.flatMap((t) => (t.kind === "job" && t.jobId && savedIdOf(t.jobId) ? [{ id: savedIdOf(t.jobId)!, title: t.title }] : []));
  useEffect(() => {
    if (demoMode) return;
    const lost = new Set<string>();
    const keep = () => {
      for (const { id, title } of heldJobs.current) {
        api.keepJobLock(id).then(() => lost.delete(id)).catch((e) => {
          const err = e as LockError;
          if (err.status !== 423 || lost.has(id)) return;
          lost.add(id);
          setToast(`${lockedText(title, err.data)} now: it was opened there while this one was away. Saving here is refused; SAVE AS keeps your changes`);
          diag("tab", `Job ${title} taken over elsewhere`, { job: id, by: err.data?.user });
        });
      }
    };
    const t = window.setInterval(keep, 30_000);
    const bye = () => { for (const { id } of heldJobs.current) api.closeJobLock(id, true); };
    // back from the browser's page cache (let go as it left): taken again at once
    const back = (e: PageTransitionEvent) => { if (e.persisted) keep(); };
    window.addEventListener("pagehide", bye);
    window.addEventListener("pageshow", back);
    return () => { window.clearInterval(t); window.removeEventListener("pagehide", bye); window.removeEventListener("pageshow", back); };
  }, []);

  // Another machine for a job: of another technology (laser -> plasma, ...) its solutions are out of
  // date and it has to be nested again; of the same one they stay, with a reminder to check the gaps.
  // Another machine for a job: gaps, cutting area, materials and thicknesses all change with it, so
  // the stock and the solutions go (asked first when there are any); the name and part list stay.
  const [machineAsk, setMachineAsk] = useState<{ jobId: string; id: string } | null>(null);
  /** a saved job opened whose machine was deleted: which machine it is for now */
  // (several opened at once: asked one after another)
  const [goneQueue, setGoneQueue] = useState<{ jobId: string; name: string; pick: string }[]>([]);
  const machineGone = goneQueue[0] ?? null;
  const setMachineGone = (g: { jobId: string; name: string; pick: string } | null) =>
    setGoneQueue((q) => (g ? [g, ...q.slice(1)] : q.slice(1)));
  const changeMachine = (jobId: string, id: string, confirmed = false) => {
    if (machineFor(jobId).id === id) return;
    const has = (jobStock[jobId] ?? []).length > 0 || solsOf(jobId).list.length > 0;
    if (solsOf(jobId).list.some((x) => !isFinished(x.run) && !x.error)) { setToast("A solution is running: stop it first"); setMachineAsk(null); return; }
    if (has && !confirmed) { setMachineAsk({ jobId, id }); return; }
    setJobMachine((m) => ({ ...m, [jobId]: id }));
    setJobStock((m) => ({ ...m, [jobId]: [] }));
    setJobSol((m) => ({ ...m, [jobId]: undefined }));
    setJobScreen((m) => ({ ...m, [jobId]: "parts" }));
    setMachineAsk(null);
  };
  // ---- Restore unsaved work: a recovery copy of each job tab with unsaved changes, on the server
  // (the desktop: its data file), written every few seconds; offered back on the next start.
  const draftIds = useRef<Record<string, string>>({});      // job tab -> its copy
  const draftSnap = useRef<Record<string, string>>({});     // what was last written for it
  const restoredIds = useRef<Record<string, string>>({});   // restored tabs carry on with their copy
  const dropDraft = (jid: string) => {
    const id = draftIds.current[jid] ?? restoredIds.current[jid];
    delete draftIds.current[jid]; delete draftSnap.current[jid]; delete restoredIds.current[jid];
    if (id) void drafts.remove(id).catch(() => {});
  };
  const draftTick = useRef<() => void>(() => {});
  draftTick.current = () => {
    if (demoMode || !authState || (authState.required && !me)) return;
    const open = new Set<string>();
    for (const t of state.tabs) {
      if (t.kind !== "job" || !t.jobId) continue;
      const jid = t.jobId;
      open.add(jid);
      const parts = jobParts[jid];
      if (!parts) continue;
      if (!jobDirty(jid)) { if (draftIds.current[jid]) dropDraft(jid); continue; }
      const st = solsOf(jid), stock = jobStock[jid] ?? [], machine = machineFor(jid).id;
      const snap = `${t.title}\n${snapOf(parts, stock, st.list, machine)}`;
      if (draftSnap.current[jid] === snap) continue;
      const id = (draftIds.current[jid] ??= restoredIds.current[jid] ?? newDraftId());
      delete restoredIds.current[jid];
      draftSnap.current[jid] = snap;
      const content: DraftContent = {
        title: t.title, jobId: jobServerId[jid] ?? (jid.startsWith("new-") ? null : jid), machine,
        parts, stock, nest: nestsOfJob(st.list, st.sel.sol), screen: jobScreen[jid],
        ...(savedAt.current[jid] ? { baseModifiedAt: savedAt.current[jid] } : {}),
      };
      drafts.put(id, content).catch(() => { delete draftSnap.current[jid]; });   // tried again next time
    }
    for (const jid of Object.keys(draftIds.current)) if (!open.has(jid)) dropDraft(jid);
  };
  useEffect(() => {
    const t = window.setInterval(() => draftTick.current(), 4000);
    return () => window.clearInterval(t);
  }, []);
  // on start (signed in): copies left from last time
  const [restoreRows, setRestoreRows] = useState<DraftRow[] | null>(null);
  const restoreAsked = useRef(false);
  useEffect(() => {
    if (restoreAsked.current || demoMode || !authState || (authState.required && !me)) return;
    restoreAsked.current = true;
    drafts.list().then((r) => { if (r.length) setRestoreRows(r); }).catch(() => { /* an older server */ });
  }, [authState, me]);
  const doneWith = (ids: string[]) => setRestoreRows((rows) => {
    const left = (rows ?? []).filter((r) => !ids.includes(r.id));
    return left.length ? left : null;
  });
  const restoreDrafts = async (ids: string[]) => {
    doneWith(ids);
    const taken = new Set(state.tabs.map((t) => t.jobId).filter(Boolean));
    for (const id of ids) {
      try {
        const c = (await drafts.get(id)).content;
        // open on another computer: restored as a new job (its SAVE makes another job, nothing is saved over theirs)
        let elsewhere = false;
        if (c.jobId && !taken.has(c.jobId)) {
          try { await api.openJobLock(c.jobId); }
          catch (e) {
            const err = e as LockError;
            if (err.status === 423) { elsewhere = true; setToast(`${lockedText(c.title, err.data)}: your unsaved copy is restored as a new job`); }
          }
        }
        // the saved job's own tab, unless it is open already: then a new tab, saving over that job
        const jid = c.jobId && !taken.has(c.jobId) && !elsewhere ? c.jobId : `new-${++newJobCount.current}`;
        taken.add(jid);
        const sols = solutionsFromSaved(c.nest);
        setJobParts((m) => ({ ...m, [jid]: c.parts }));
        setJobStock((m) => ({ ...m, [jid]: c.stock ?? [] }));
        if (machines.list.some((x) => x.id === c.machine)) setJobMachine((m) => ({ ...m, [jid]: c.machine }));
        if (sols) setJobSol((m) => ({ ...m, [jid]: sols }));
        if (c.screen) setJobScreen((m) => ({ ...m, [jid]: c.screen }));
        if (c.jobId && jid !== c.jobId && !elsewhere) setJobServerId((m) => ({ ...m, [jid]: c.jobId! }));
        // the version these changes were made on (an older draft: the job's version now, as before)
        if (c.jobId && !elsewhere) {
          const base = c.baseModifiedAt ?? (await api.job(c.jobId).catch(() => null))?.modifiedAt;
          if (base) savedAt.current[jid] = base;
        }
        setSavedSnap((m) => ({ ...m, [jid]: "restored" }));   // unsaved until SAVE
        restoredIds.current[jid] = id;
        dispatch({ type: "open", tab: jobTab(jid, c.title) });
        diag("save", `Restored unsaved job ${c.title}`, { job: jid, parts: c.parts.length, solutions: sols?.list.length ?? 0 });
      } catch (e) {
        setToast(`Could not restore: ${(e as Error).message}`);
      }
    }
  };
  const discardDrafts = (ids: string[]) => {
    doneWith(ids);
    for (const id of ids) void drafts.remove(id).catch(() => {});
  };

  // closing the browser window with unsaved jobs or a nest running: the browser asks first; the desktop
  // build's window (closing it closes GNEZDO): always
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (leaving.now) return;
      const busy = (jid: string) => jobDirty(jid) || solsOf(jid).list.some((x) => x.run && !isFinished(x.run) && !x.error);
      if (!desktop.on && !state.tabs.some((t) => t.kind === "job" && t.jobId && busy(t.jobId))) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  });
  const [saveAsFor, setSaveAsFor] = useState<{ jobId: string; name: string } | null>(null);
  // the cutting area that the STOCK panel checks: the shown job's machine
  // (set while rendering, before the STOCK panel and the dialogs check sizes against it)
  { const m = machineFor(job?.id); setMachineLimit(m.cutLengthMm, m.cutWidthMm); }

  // One nested sheet changed by hand (its own size, trims, gap, cut number): only that sheet changes.
  // ---- sheets an operator began to cut at the machine (told by an app there): locked, as they lie on the machine now
  const [cutting, setCutting] = useState<Record<string, SheetSentRow[]>>({});
  const readCutting = async (jobId: string): Promise<SheetSentRow[]> => {
    const sid = savedIdOf(jobId);
    const rows = sid && api.hasServer ? (await api.jobSent(sid)).filter((r) => r.startedAt) : [];
    setCutting((m) => (JSON.stringify(m[jobId] ?? []) === JSON.stringify(rows) ? m : { ...m, [jobId]: rows }));
    return rows;
  };
  const cuttingText = (r: SheetSentRow) => (r.cutAt ? `Sheet ${r.sheet} is cut (${r.cutBy})` : `Sheet ${r.sheet} is being cut since ${fullDate(r.startedAt!)} (${r.startedBy})`) + ": it cannot be changed";
  /** the solution's sheet somebody began to cut: the one with those parts, so another solution's sheet of the same number is free */
  const cuttingOf = (jobId: string, solId: string, i: number): SheetSentRow | undefined => {
    const r = cutting[jobId]?.find((x) => x.sheet === i + 1), sh = r && solsOf(jobId).list.find((x) => x.id === solId)?.run?.result?.sheets[i];
    if (!r || !sh) return undefined;
    const n = countsOf([sh]), a = Object.keys(n), b = r.parts ?? {};
    return a.length === Object.keys(b).length && a.every((k) => n[k] === b[k]) ? r : undefined;
  };
  const withCutting = (jobId: string) => {
    const list = solsOf(jobId).list;
    if (!cutting[jobId]?.length) return list;
    return list.map((x) => { const add = cutting[jobId].map((r) => r.sheet - 1).filter((i) => !x.locked.includes(i) && cuttingOf(jobId, x.id, i)); return add.length ? { ...x, locked: [...x.locked, ...add] } : x; });
  };
  const cuttingJob = job ? `${job.id}|${savedIdOf(job.id) ?? ""}` : "";
  useEffect(() => {
    if (!job || !savedIdOf(job.id) || !api.hasServer) return;
    const id = job.id, ask = () => { if (!document.hidden) void readCutting(id).catch(() => undefined); };
    ask();
    const h = window.setInterval(ask, 20000);
    document.addEventListener("visibilitychange", ask);
    return () => { window.clearInterval(h); document.removeEventListener("visibilitychange", ask); };
  }, [cuttingJob]);   // eslint-disable-line react-hooks/exhaustive-deps

  const editSheet = (jobId: string, solId: string, index: number, patch: Partial<NestedSheet>) => {
    const now = cuttingOf(jobId, solId, index);
    if (now) { setToast(cuttingText(now)); return; }
    const sheets = solsOf(jobId).list.find((x) => x.id === solId)?.run?.result?.sheets;
    const stockOf = sheets?.[index] && (jobStock[jobId] ?? []).find((s) => s.id === sheets[index].sheetId);
    if (sheets && stockOf && !stockOf.unlimited && patch.cutNumber !== undefined) {
      const used = sheets.reduce((n, sh, i) => n + (sh.sheetId === stockOf.id ? (i === index ? patch.cutNumber! : sh.cutNumber ?? 1) : 0), 0);
      if (used > stockOf.qty) setToast(`The layouts now need ${used} of this stock sheet; the stock has ${stockOf.qty}`);
    }
    // a new size keeps the parts where they are from the 0,0 corner (a right or bottom corner moves
    // with the sheet's edge: the parts go with it)
    const resized = (sh: NestedSheet, origin: Origin): NestedSheet => {
      const dx = patch.lengthMm !== undefined && origin.endsWith("right") ? patch.lengthMm - sh.lengthMm : 0;
      const dy = patch.widthMm !== undefined && origin.startsWith("bottom") ? patch.widthMm - sh.widthMm : 0;
      const moved = shiftSheet(sh, dx, dy);
      // the list of parts changed (one deleted, pasted): the cut path follows the parts to their new places in it
      const cut = patch.parts && patch.cut === undefined && moved.cut ? { cut: remapCut(moved.cut, moved.parts, patch.parts) } : {};
      // the remnant was worked out for the old size (its pieces reach the old edges): dropped, and said so
      const sized = (patch.lengthMm !== undefined && patch.lengthMm !== sh.lengthMm) || (patch.widthMm !== undefined && patch.widthMm !== sh.widthMm);
      if (sized && sh.remnant && patch.remnant === undefined) return { ...moved, remnant: undefined, ...patch, ...cut };
      return { ...moved, ...patch, ...cut };
    };
    const was = sheets?.[index];
    if (was?.remnant && patch.remnant === undefined && ((patch.lengthMm ?? was.lengthMm) !== was.lengthMm || (patch.widthMm ?? was.widthMm) !== was.widthMm)) {
      setToast("The remnant on this sheet was worked out for its old size: work it out again in REMNANT");
    }
    patchSol(jobId, solId, (x) => x.run?.result ? {
      ...x, run: { ...x.run, result: { ...x.run.result, sheets: x.run.result.sheets.map((sh, i) => (i === index ? resized(sh, x.origin ?? machineFor(jobId).origin) : sh)) } },
    } : x);
  };
  // Re-nest this sheet: its parts nested again on it alone (the other sheets stay as they are)
  const [renesting, setRenesting] = useState<string | null>(null);   // "solId:index"
  const renestRun = useRef<{ key: string; runId: string } | null>(null);
  // the solutions as they are now (a re-nest checks, when it is done, that its sheet did not change meanwhile)
  const jobSolNow = useRef(jobSol);
  jobSolNow.current = jobSol;
  const poses = (parts: PlacedPart[]) => parts.map((p) => `${p.partId}@${p.x.toFixed(3)},${p.y.toFixed(3)},${p.angle.toFixed(3)},${p.mirror ? 1 : 0}`).join(";");
  /** A sheet's layout as the same sheet with the same parts (where ever they lie). */
  const layoutSig = (sh: NestedSheet) => `${sh.sheetId}|${sh.lengthMm}x${sh.widthMm}|${sh.material}|${sh.thicknessMm}|${sh.parts.map((p) => p.partId).sort().join(",")}`;
  // the layouts a last sheet had before it was nested again, by rule (this session): picking that rule
  // again brings its layout back at once, so the rules can be compared
  const lastLayouts = useRef(new Map<string, { goal: LastSheetGoal; parts: PlacedPart[]; sig: string }[]>());
  /** Solutions → last sheet → its rule picked: a layout it had with that rule comes back; true if one did. */
  const lastRulePicked = (jobId: string, solId: string, index: number, goal: LastSheetGoal): boolean => {
    const sol = solsOf(jobId).list.find((x) => x.id === solId);
    const sh = sol?.run?.result?.sheets[index];
    if (!sol || !sh) return false;
    const key = `${jobId}:${solId}:${index}`;
    const kept = lastLayouts.current.get(key) ?? [];
    // the same sheet with the same parts, and the parts locked now (Manual nest) where they lie now
    const lockedNow = poses(sh.parts.filter((p) => p.lock !== undefined)).split(";").filter(Boolean);
    const hit = kept.find((k) => k.goal === goal && k.sig === layoutSig(sh) && lockedNow.every((q) => poses(k.parts).split(";").includes(q)));
    if (!hit) return false;
    const now = sh.lastGoal ?? sol.lastSheet ?? loadNestingRules().lastSheet;
    lastLayouts.current.set(key, [...kept.filter((k) => k !== hit && k.goal !== now), { goal: now, parts: sh.parts, sig: layoutSig(sh) }]);
    editSheet(jobId, solId, index, { parts: hit.parts, lastGoal: goal, remnant: undefined });
    setToast(`Sheet ${index + 1}: its ${LAST_GOAL_LABEL[goal]} layout back`);
    return true;
  };
  const stopRenest = async () => {
    const r = renestRun.current;
    if (r?.runId) { try { await nestApi.stop(r.runId); } catch (e) { setToast((e as Error).message); } }
  };
  /** Nest a sheet's parts again on it alone. `last`: a last sheet with the solution's strategy and this
   *  Last sheet rule (Solutions → refresh); without it: Fast with the rules' (Re-nest this sheet). */
  const renestSheet = async (jobId: string, solId: string, index: number, last?: LastSheetGoal) => {
    const sol = solsOf(jobId).list.find((x) => x.id === solId);
    const sh = sol?.run?.result?.sheets[index];
    if (!sol || !sh) return;
    const now = cuttingOf(jobId, solId, index);
    if (now) { setToast(cuttingText(now)); return; }
    // one sheet at a time
    if (renestRun.current || renesting) { setToast("A sheet is being nested again: wait for it, or stop it"); return; }
    // locked parts (Manual nest) stay where they are: the others are nested around them
    const pinned = sh.parts.filter((p) => p.lock !== undefined);
    const loose = sh.parts.filter((p) => p.lock === undefined);
    if (!loose.length) { setToast(sh.parts.length ? "Every part on this sheet is locked: nothing to nest again" : "No parts on this sheet: nothing to nest again"); return; }
    const counts = new Map<string, number>();
    for (const p of loose) counts.set(p.partId, (counts.get(p.partId) ?? 0) + 1);
    const jparts = (jobParts[jobId] ?? []).filter((jp) => counts.has(jp.part.id)).map((jp) => ({ ...jp, qty: counts.get(jp.part.id)! }));
    const m = machineFor(jobId);
    const key = `${solId}:${index}`;
    setRenesting(key);
    renestRun.current = { key, runId: "" };
    try {
      // (a solution made by hand in Manual nest: Fast)
      const req = last ? await buildRequest(jparts, [], sol.mode === "manual" ? "fast" : sol.mode, sol.mode === "custom" ? sol.custom : undefined, sol.origin ?? m.origin)
        : await buildRequest(jparts, [], "fast", undefined, sol.origin ?? m.origin);
      if (last) req.lastSheet = last;
      if (pinned.length) {
        // the sheet as a fixed sheet with its locked parts on it, no other stock
        const pathOf = new Map<string, string>((jobParts[jobId] ?? []).map((jp) => [jp.part.id, jp.part.path]));
        req.sheets = [];
        req.fixedSheets = [{
          index: 0, id: sh.sheetId, material: sh.material, thicknessMm: sh.thicknessMm, lengthMm: sh.lengthMm, widthMm: sh.widthMm,
          outline: sh.outline, trims: sh.trims ?? gapsFor(m, sh.material, sh.thicknessMm).trims, partGapMm: sh.partGapMm ?? gapsFor(m, sh.material, sh.thicknessMm).partGapMm, kerfMm: sh.kerfMm,
          parts: pinned.flatMap((p) => { const path = pathOf.get(p.partId); return path ? [{ path, x: p.x, y: p.y, angle: p.angle, mirror: p.mirror }] : []; }),
        }];
      } else {
        req.sheets = [{ id: sh.sheetId, material: sh.material, thicknessMm: sh.thicknessMm, lengthMm: sh.lengthMm, widthMm: sh.widthMm,
          qty: 1, source: "nested", trims: sh.trims ?? gapsFor(m, sh.material, sh.thicknessMm).trims, partGapMm: sh.partGapMm ?? gapsFor(m, sh.material, sh.thicknessMm).partGapMm, kerfMm: sh.kerfMm, outline: sh.outline }];
      }
      let run = await nestApi.start(req);
      renestRun.current = { key, runId: run.id };
      while (!isFinished(run)) { await new Promise((r) => setTimeout(r, 1000)); run = await nestApi.get(run.id); }
      if (run.error) throw new Error(run.error);
      // a layout that failed the check (parts closer than the part gap, outside the trims): never used
      if (run.result && run.result.valid === false) {
        const e = run.result.errors ?? [];
        setToast(`Sheet ${index + 1}: the layout found is not valid (${e[0] ?? "it failed the check"}${e.length > 1 ? ` and ${e.length - 1} more` : ""}): it is kept as it was`);
        return;
      }
      const out = pinned.length ? run.result?.sheets.find((s) => s.fixedIndex === 0) : run.result?.sheets[0];
      const placed = out?.parts.length ?? 0;
      if (!out || placed < loose.length) {
        setToast(`Only ${placed} of ${loose.length} parts fit on this sheet${pinned.length ? " around the locked ones" : ""}: it is kept as it was`);
        return;
      }
      // the sheet changed meanwhile (edited, deleted, its parts taken off, the solution removed): left as it is now
      const cur = jobSolNow.current[jobId]?.list.find((x) => x.id === solId)?.run?.result?.sheets[index];
      if (!cur || cur.sheetId !== sh.sheetId || cur.lengthMm !== sh.lengthMm || cur.widthMm !== sh.widthMm || poses(cur.parts) !== poses(sh.parts)) {
        setToast(`Sheet ${index + 1} was changed while it was nested again: it is kept as it is now`);
        return;
      }
      if (last) {
        // the layout it had, kept under its rule (to come back when that rule is picked again)
        const lk = `${jobId}:${solId}:${index}`, was = sh.lastGoal ?? sol.lastSheet ?? loadNestingRules().lastSheet;
        lastLayouts.current.set(lk, [...(lastLayouts.current.get(lk) ?? []).filter((k) => k.goal !== was && k.goal !== last), { goal: was, parts: sh.parts, sig: layoutSig(sh) }]);
      }
      editSheet(jobId, solId, index, { parts: [...pinned, ...out.parts], ...(last ? { lastGoal: last, remnant: undefined } : {}) });
      setToast(`Sheet ${index + 1} nested again${last ? `: ${LAST_GOAL_LABEL[last]}${run.state === "stopped" ? " (stopped: the best layout found)" : ""}` : ""}`);
    } catch (e) {
      setToast(`Not nested again: ${(e as Error).message}`);
    } finally {
      setRenesting(null);
      renestRun.current = null;
    }
  };

  /** Pieces per part of the solution shown. */
  const nestedCounts = (jobId: string): Record<string, number> | null => {
    const st = jobSol[jobId];
    if (!st) return null;
    const done = (x: Solution) => !!x.run?.result && (x.run.state === "done" || x.run.state === "stopped");
    const sol = st.list.find((x) => x.id === st.sel.sol && done(x));
    // every sheet's parts times its cut number (how many times that layout is cut)
    return sol?.run?.result ? countsOf(sol.run.result.sheets) : null;
  };
  // the solutions (their numbers) with a part on their sheets: its material and thickness are locked
  const nestedSols = (jobId: string): Record<string, number[]> => {
    const out: Record<string, number[]> = {};
    for (const x of jobSol[jobId]?.list ?? []) {
      if (x.error) continue;   // a failed solution's last layout so far is not a nest
      for (const sh of x.run?.result?.sheets ?? x.run?.best?.sheets ?? [])
        for (const pl of sh.parts) {
          const l = (out[pl.partId] ??= []);
          if (!l.includes(x.no)) l.push(x.no);
        }
    }
    return out;
  };
  // Solution info -> Export to DXF: the solution shown in the job tab, every sheet in one file
  const shownSolution = () => {
    if (!job) return null;
    const st = jobSol[job.id];
    const sol = st?.list.find((x) => x.id === st.sel.sol);
    return sol?.run?.result?.sheets.length && (sol.run.state === "done" || sol.run.state === "stopped") ? sol : null;
  };
  const exportDxf = async () => {
    const sol = shownSolution();
    if (!job || !sol) return;
    try {
      await exportSolutionDxf({ jobName: job.title, solutionNo: sol.no, sheets: sol.run!.result!.sheets, parts: jobParts[job.id] ?? [], origin: sol.origin ?? machineFor(job.id).origin });
      setToast(`Solution ${sol.no} exported to DXF`);
    } catch (e) {
      setToast(`Not exported: ${(e as Error).message}`);
    }
  };
  // manual nesting (EDIT / VIEW on a sheet) opens Manual nest on the toolbar, BACK Automatic nest;
  // opening Automatic nest there leaves manual nesting
  const [toolbarReq, setToolbarReq] = useState<{ section: SectionId | null; n: number }>({ section: null, n: 0 });
  // the job toolbar's open section, per job: a job's tab comes back with the section it had
  const [jobSection, setJobSection] = useState<Record<string, SectionId | null>>({});
  // and the sheet each job has open in Manual nest (null: its sheets)
  const [jobFull, setJobFull] = useState<Record<string, number | null>>({});
  // Process open on the toolbar: the nest screen shows a sheet with the AUTO CUT panel
  const [processOn, setProcessOn] = useState<Record<string, false | ProcessTool>>({});
  /** the Process tool last used per job (the Process tile opens it again) */
  const lastProcess = useRef<Record<string, ProcessTool>>({});
  const [leaveManual, setLeaveManual] = useState(0);
  // Manual nest tools: to the sheet open in manual nest (a new n each click)
  const [manualTool, setManualTool] = useState<{ tool: string; n: number }>({ tool: "", n: 0 });
  // -- Manual nest: Add sheet / Delete sheet ------------------------------------------------------
  const [addSheetFor, setAddSheetFor] = useState<{ jobId: string; sheet: StockSheet } | null>(null);
  const [deleteAsk, setDeleteAsk] = useState<{ jobId: string; solId: string; index: number; parts: number } | null>(null);
  const [openManual, setOpenManual] = useState<{ sheet: number; n: number }>({ sheet: 0, n: 0 });
  const manualOn = useRef(false);   // Manual nest open (a sheet in place of the sheets), in the job shown
  // another job's tab: Manual nest is open there if that job had a sheet open
  useEffect(() => { manualOn.current = !!job && jobFull[job.id] != null; }, [job?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Add sheet: the dialog, filled in like the shown sheet, else the first material of the part list. */
  const askAddSheet = (jobId: string) => {
    const st = solsOf(jobId);
    const cur = st.list.find((x) => x.id === st.sel.sol)?.run?.result?.sheets[st.sel.sheet];
    const m = machineFor(jobId);
    const first = (jobParts[jobId] ?? [])[0]?.part;
    setAddSheetFor({ jobId, sheet: newSheet({
      source: "manual", material: cur?.material ?? first?.material ?? "", thicknessMm: cur?.thicknessMm ?? first?.thicknessMm ?? 0,
      lengthMm: cur && !cur.outline ? cur.lengthMm : stockSettings.globalLengthMm, widthMm: cur && !cur.outline ? cur.widthMm : stockSettings.globalWidthMm,
      qty: 1, unlimited: false,
      ...(cur ? { trims: { ...(cur.trims ?? gapsFor(m, cur.material, cur.thicknessMm).trims) }, partGapMm: cur.partGapMm ?? gapsFor(m, cur.material, cur.thicknessMm).partGapMm, kerfMm: cur.kerfMm }
        : gapsFor(m, first?.material ?? "", first?.thicknessMm ?? 0)),
    }) });
  };

  /** ADD SHEET: into the stock (one more of the same sheet when it is there already) and, empty, onto
   * the shown solution, or a new Manual nest solution when there is none to add to; then opened. */
  const addSheet = (jobId: string, s: StockSheet) => {
    const stock = jobStock[jobId] ?? [];
    // an identical stock sheet gets one more; never a remnant or a DXF sheet (each is a piece of its own)
    const own = s.source === "remnant" || s.source === "dxf";
    const same = own ? undefined : stock.find((x) => !x.outline && x.source !== "remnant" && x.source !== "dxf" && x.material.trim().toLowerCase() === s.material.trim().toLowerCase()
      && Math.abs(x.thicknessMm - s.thicknessMm) < 1e-6 && x.lengthMm === s.lengthMm && x.widthMm === s.widthMm
      && JSON.stringify(x.trims) === JSON.stringify(s.trims) && x.partGapMm === s.partGapMm && x.kerfMm === s.kerfMm);
    let sheetId = s.id;
    if (same) {
      sheetId = same.id;
      if (!same.unlimited) setJobStock((mm) => ({ ...mm, [jobId]: (mm[jobId] ?? []).map((x) => (x.id === same.id ? { ...x, qty: x.qty + 1 } : x)) }));
    } else {
      // as added (Reset goes back to it); a DXF sheet turned to fit keeps the shape it came with
      setJobStock((mm) => ({ ...mm, [jobId]: [...(mm[jobId] ?? []), { ...s, original: s.original ?? { lengthMm: s.lengthMm, widthMm: s.widthMm, outline: s.outline } }] }));
    }
    const nested: NestedSheet = {
      sheetId, lengthMm: s.lengthMm, widthMm: s.widthMm, material: s.material.trim(), thicknessMm: s.thicknessMm,
      trims: s.trims, partGapMm: s.partGapMm, kerfMm: s.kerfMm, parts: [],
      ...(s.outline ? { outline: s.outline } : {}),   // a remnant's shape from its DXF
    };
    const st = solsOf(jobId);
    const sol = st.list.find((x) => x.id === st.sel.sol && !x.error && !x.outdated && isFinished(x.run) && x.run?.result);
    let at = 0;
    if (sol) {
      at = sol.run!.result!.sheets.length;
      patchSol(jobId, sol.id, (x) => ({ ...x, run: { ...x.run!, result: { ...x.run!.result!, sheets: [...x.run!.result!.sheets, nested] } } }));
      setSols(jobId, (s0) => ({ ...s0, sel: { sol: sol.id, sheet: at } }));
    } else {
      const id = `sol${Date.now().toString(36)}`;
      const no = Math.max(0, ...st.list.map((x) => x.no)) + 1;
      const run: NestRun = { id, state: "done", stopAsked: false, seconds: 0,
        result: { state: "done", seconds: 0, sheets: [nested], nested: {}, skipped: [], valid: true, errors: [] } };
      setSols(jobId, (s0) => ({ list: [...s0.list, { id, no, mode: "manual", run, startedAt: Date.now(), locked: [], origin: machineFor(jobId).origin, machine: machineFor(jobId).id }],
        sel: { sol: id, sheet: 0 } }));
    }
    setJobScreen((mm) => ({ ...mm, [jobId]: "nest" }));
    setOpenManual((o) => ({ sheet: at, n: o.n + 1 }));
    diag("sheet", `Sheet added${s.source === "dxf" ? ` from ${s.fileName}.dxf` : s.source === "remnant" ? " (remnant)" : ""}: ${s.material} ${s.thicknessMm} mm ${s.lengthMm}x${s.widthMm}${sol ? `, onto solution ${sol.no} as sheet ${at + 1}` : ", new manual solution"}`, { job: jobId });
  };

  /** Manual nest opened with no solution to work on: the stock sheets are laid out ready for parts, one
   *  empty sheet per stock line (an unlimited one once), so nobody has to go through Add sheet first. */
  const manualFromStock = (jobId: string) => {
    const st = solsOf(jobId);
    if (st.list.some((x) => !x.error && isFinished(x.run) && x.run?.result?.sheets.length)) return;
    if (st.list.some((x) => !x.error && !isFinished(x.run))) return;   // a run is going: its result comes
    const sheets: NestedSheet[] = (jobStock[jobId] ?? []).filter((s) => s.lengthMm > 0 && s.widthMm > 0 && s.material.trim()).map((s) => ({
      sheetId: s.id, lengthMm: s.lengthMm, widthMm: s.widthMm, material: s.material.trim(), thicknessMm: s.thicknessMm,
      trims: s.trims, partGapMm: s.partGapMm, kerfMm: s.kerfMm, parts: [], ...(s.outline ? { outline: s.outline } : {}),
    }));
    if (!sheets.length) return;
    const id = `sol${Date.now().toString(36)}`;
    const no = Math.max(0, ...st.list.map((x) => x.no)) + 1;
    const run: NestRun = { id, state: "done", stopAsked: false, seconds: 0,
      result: { state: "done", seconds: 0, sheets, nested: {}, skipped: [], valid: true, errors: [] } };
    setSols(jobId, (s0) => ({ list: [...s0.list, { id, no, mode: "manual", run, startedAt: Date.now(), locked: [], origin: machineFor(jobId).origin, machine: machineFor(jobId).id }],
      sel: { sol: id, sheet: 0 } }));
    diag("sheet", `Manual nest: ${sheets.length} empty ${sheets.length === 1 ? "sheet" : "sheets"} from the stock, solution ${no}`, { job: jobId });
  };

  /** Delete sheet (Sheet properties of a nested sheet): a sheet with parts asks first. */
  const askDeleteSheet = (jobId: string, solId: string, i: number) => {
    const sol = solsOf(jobId).list.find((x) => x.id === solId);
    const sheets = sol?.run?.result?.sheets;
    if (!sol || !sheets?.[i] || !isFinished(sol.run)) return;
    // (one before it: it would get another number)
    const now = sheets.map((_, k) => (k >= i ? cuttingOf(jobId, solId, k) : undefined)).find(Boolean);
    if (now) { setToast(`${cuttingText(now)}${now.sheet !== i + 1 ? ", and keeps its number" : ""}`); return; }
    if (sol.locked.includes(i)) { setToast(`Sheet ${i + 1} is locked: unlock it to delete it`); return; }
    if (!sheets[i].parts.length) deleteSheet(jobId, sol.id, i);
    else setDeleteAsk({ jobId, solId: sol.id, index: i, parts: sheets[i].parts.length });
  };
  /** Work parts -> remove: not nested, at once; nested, asked first (its pieces come off the sheets). */
  const askRemovePart = (jobId: string, partId: string) => {
    const jp = (jobParts[jobId] ?? []).find((x) => x.part.id === partId);
    const list = solsOf(jobId).list;
    // a nest still running (it nests every part of the job) would bring its pieces back
    if (list.some((x) => x.run && !x.error && !isFinished(x.run))) { setToast("A nest is running: stop it first, then remove the part"); return; }
    // on a sheet that lies on the machine now
    const now = list.flatMap((x) => (x.run?.result?.sheets ?? []).map((sh, i) => (sh.parts.some((pl) => pl.partId === partId) ? cuttingOf(jobId, x.id, i) : undefined))).find(Boolean);
    if (now) { setToast(`${cuttingText(now)}, so the part stays in the job`); return; }
    let pieces = 0;
    const sols: number[] = [];
    for (const x of list) {
      if (x.error || !x.run?.result) continue;
      let n = 0;
      for (const sh of x.run.result.sheets) n += sh.parts.filter((pl) => pl.partId === partId).length * (sh.cutNumber ?? 1);
      if (n) { pieces += n; sols.push(x.no); }
    }
    if (!sols.length) { removePart(jobId, partId); return; }
    setRemovingPart({ jobId, partId, name: jp?.part.name ?? "the part", sols, pieces });
  };
  const removePart = (jobId: string, partId: string) => {
    setJobParts((m) => ({ ...m, [jobId]: (m[jobId] ?? []).filter((jp) => jp.part.id !== partId) }));
    // its pieces off every sheet; the sheets stay, also those left empty (to nest on again by hand)
    setSols(jobId, (st) => {
      const list = st.list.map((x) => {
        const sheets = x.run?.result?.sheets;
        if (x.error || !sheets || !sheets.some((sh) => sh.parts.some((pl) => pl.partId === partId))) return x;
        // (the cut path of the parts that stay follows them to their new places in the list)
        const without = (sh: NestedSheet): NestedSheet => { const parts = sh.parts.filter((pl) => pl.partId !== partId); return { ...sh, parts, ...(sh.cut ? { cut: remapCut(sh.cut, sh.parts, parts) } : {}) }; };
        return { ...x, run: { ...x.run!, result: { ...x.run!.result!, sheets: sheets.map(without) } } };
      });
      const sel = list.some((x) => x.id === st.sel.sol) ? { sol: st.sel.sol, sheet: Math.min(st.sel.sheet, Math.max(0, (list.find((x) => x.id === st.sel.sol)?.run?.result?.sheets.length ?? 1) - 1)) }
        : { sol: list.at(-1)?.id ?? null, sheet: 0 };
      return { list, sel };
    });
  };

  const deleteSheet = (jobId: string, solId: string, i: number) => {
    const st = solsOf(jobId);
    const sol = st.list.find((x) => x.id === solId);
    const sheets = sol?.run?.result?.sheets;
    if (!sol || !sheets?.[i]) return;
    diag("sheet", `Sheet ${i + 1} of solution ${sol.no} deleted (${sheets[i].parts.length} parts back to the list)`, { job: jobId });
    if (sheets.length === 1) {
      // its last sheet: the solution goes
      setSols(jobId, (s0) => {
        const list = s0.list.filter((x) => x.id !== solId);
        return { list, sel: s0.sel.sol === solId ? { sol: list.length ? list[list.length - 1].id : null, sheet: 0 } : s0.sel };
      });
      if (manualOn.current) setLeaveManual((n) => n + 1);
      setToast(`Solution ${sol.no} had only this sheet: removed`);
      return;
    }
    patchSol(jobId, solId, (x) => ({
      ...x, locked: x.locked.filter((n) => n !== i).map((n) => (n > i ? n - 1 : n)),
      run: { ...x.run!, result: { ...x.run!.result!, sheets: x.run!.result!.sheets.filter((_, k) => k !== i) } },
    }));
    const next = Math.min(i, sheets.length - 2);
    setSols(jobId, (s0) => ({ ...s0, sel: { sol: solId, sheet: next } }));
    if (manualOn.current) setOpenManual((o) => ({ sheet: next, n: o.n + 1 }));
  };

  const onJobTool = (section: string, tool: string, custom?: CustomNestSettings) => {
    if (!job) return;
    diag("tool", `${section}: ${tool}`, { job: job.id, custom });
    if (section === "manual" && tool === "addSheet") { askAddSheet(job.id); return; }
    if (section === "manual" && tool === "commonCut") {
      // an action, as Arrange: the selected parts join into common cut blocks (when the machine does it)
      const jm = machineFor(job.id);
      if (!machineCan(jm, "commonCut")) { setToast(`${jm.name} does not do common cut (Settings > Machines)`); return; }
      setManualTool((t) => ({ tool, n: t.n + 1 }));
      return;
    }
    if (section === "manual") { setManualTool((t) => ({ tool, n: t.n + 1 })); return; }
    if (section === "report" && (tool === "nestReport" || tool === "costReport")) { setJobScreen((m) => ({ ...m, [job.id]: tool })); return; }
    if (section === "process") {
      if (tool === "autoCut" || tool === "manualCut" || tool === "movement" || tool === "breakCut" || tool === "microJoint" || tool === "inlineCut" || tool === "commonPierce" || tool === "remnant" || tool === "processDel" || tool === "postProcess" || tool === "leadInOut" || tool === "cornerLoop" || tool === "simulation") {
        lastProcess.current[job.id] = tool;
        setProcessOn((m) => ({ ...m, [job.id]: tool }));
        setJobScreen((m) => ({ ...m, [job.id]: "nest" }));
      } else setToast("Not built yet: Auto cut, Manual cut, Break cut, Micro joint, Lead in / out, Movement, Remnant, Process del, Post process and Simulation work so far");
      return;
    }
    if (tool === "fastNest") void startNest(job.id, "fast");
    else if (tool === "thoroughNest") void startNest(job.id, "thorough");
    else if (tool === "customNest") { if (custom) void startNest(job.id, "custom", custom); else setCustomFor({ jobId: job.id, fresh: false }); }
  };

  // the server build without a signed-in user: only the sign-in page
  if (!authState) return <div className="signin" aria-busy="true" />;
  // first sign-in on this page: reloaded, so everything loads as this user; signed out while working:
  // the same person carries on where they were, someone else gets a fresh page
  const signedIn = (m: Me) => {
    signedOut.current = false;
    if (signedInAs.current && signedInAs.current === m.name) { setMe(m); setAuthState({ ...authState, user: m }); }
    else window.location.reload();
  };
  if (authState.dbSetup) return <DatabaseSetupPage onDone={() => window.location.reload()} />;
  if (authState.required && !me && !signedInAs.current) return <SignInPage defaultAdmin={authState.defaultAdmin} onSignedIn={signedIn} />;

  /** A section of the job toolbar chosen (a click on its tile, or its pie's key). */
  const sectionChosen = (sec: SectionId | null) => {
    if (job) setProcessOn((m) => ({ ...m, [job.id]: sec === "process" ? lastProcess.current[job.id] ?? "autoCut" : false }));
    // Automatic nest (and Work parts) go back to the sheets; Manual nest and Process keep the view as it is
    if (sec === "auto" || sec === "work") { setLeaveManual((n) => n + 1); manualOn.current = false; }
    if (sec === "process") manualOn.current = false;
    if (sec === "manual" && job) manualFromStock(job.id);
    if (job && sec) setJobScreen((m) => ({ ...m, [job.id]: sec === "work" ? "parts" : sec === "auto" || sec === "manual" || sec === "process" ? "nest" : m[job.id] === "nestReport" || m[job.id] === "costReport" ? (sec === "report" ? m[job.id] : "nest") : m[job.id] }));
  };

  /** The sheet Manual nest's pie opens in edit mode: the one chosen, or the first of the sheets laid out
   *  from the stock; null when there is none (a nest still running, or nothing to lay out). */
  const sheetToEdit = (jobId: string): number | null => {
    const st = solsOf(jobId);
    const usable = (x: (typeof st.list)[number]) => !x.error && isFinished(x.run) && !!x.run?.result?.sheets.length;
    const sol = st.list.find((x) => x.id === st.sel.sol && usable(x));
    if (sol) return Math.max(0, Math.min(st.sel.sheet ?? 0, sol.run!.result!.sheets.length - 1));
    if (st.list.some(usable) || st.list.some((x) => !x.error && !isFinished(x.run))) return null;
    return (jobStock[jobId] ?? []).some((s) => s.lengthMm > 0 && s.widthMm > 0 && s.material.trim()) ? 0 : null;
  };

  /** A section's pie pressed in a job: Process opens (the view as it is), Manual nest opens with a sheet in
   *  edit mode. Says where the pie then comes; null: here, nothing changes. */
  const openForPie = (pie: Pie, at: Place): Place[] | null => {
    if (active.kind !== "job" || !job) return null;
    if (pie.tab === "process") {
      if (at === "processGrid" || at === "processEdit") return null;
      setToolbarReq((r) => ({ section: "process", n: r.n + 1 }));
      sectionChosen("process");
      return ["processGrid", "processEdit"];
    }
    if (pie.tab === "manual") {
      if (at === "manualEdit") return null;
      // a sheet already open full screen (in Process) stays the one worked on
      const sheet = at === "processEdit" ? null : sheetToEdit(job.id);
      if (at !== "manualGrid") { setToolbarReq((r) => ({ section: "manual", n: r.n + 1 })); sectionChosen("manual"); }
      if (at === "processEdit") return ["manualEdit"];
      if (sheet === null) return ["manualGrid", "manualEdit"];
      setOpenManual((o) => ({ sheet, n: o.n + 1 }));
      return ["manualEdit"];
    }
    return null;
  };

  // where a shortcut key was pressed (asked at each key): the screen, and for a job's sheets the view
  const placeNow = (): Place => {
    if (active.kind === "drawing") return active.drawingId?.startsWith("x3-") ? "extract" : "import";
    if (active.kind === "extract") return "extract";
    if (active.kind === "job" && job) {
      const scr = jobScreen[job.id];
      if (scr === "nestReport" || scr === "costReport") return "report";
      // the job's part list: its keys, whatever section was open before (Process's keys stay in Process)
      if (scr === "parts") return "work";
      const sec = jobSection[job.id] ?? null;
      const full = !!document.querySelector(".nest-page.is-manual");
      if (sec === "manual") return full ? "manualEdit" : "manualGrid";
      if (sec === "process") return full ? "processEdit" : "processGrid";
      if (sec === "auto") return "auto";
      return scr === "nest" ? (full ? "manualEdit" : "manualGrid") : "work";
    }
    return "other";
  };

  return (
    <ShortcutProvider place={placeNow} onNotice={setToast} iconOf={pieIcon} openFor={openForPie}>
    <JobCommands job={job ? { id: job.id, machineCommonCut: machineCan(machineFor(job.id), "commonCut") } : null}
      onTool={(section, tool) => onJobTool(section, tool)} />
    <div className="app">
      <ConnectionBanner />
      {authState.required && !me && <div className="signin-over"><SignInPage onSignedIn={signedIn} /></div>}
      {restoreRows && <RestoreDialog rows={restoreRows} onRestore={(ids) => void restoreDrafts(ids)} onDiscard={discardDrafts} onLater={() => setRestoreRows(null)} />}
      {accountDlg === "password" && me && <PasswordDialog me={me} onMe={setMe} onClose={() => setAccountDlg(null)} />}
      <TabBar
        tabs={state.tabs}
        activeId={state.activeId}
        userName={userName}
        account={authState?.required && me ? {
          isAdmin: me.isAdmin, hasPassword: me.hasPassword,
          onPick: (id) => {
            // signed out: a fresh page, so the next person does not see these tabs
            if (id === "signout") { diag("auth", `${me.name} signed out`); void flush().finally(() => auth.signOut().finally(() => window.location.reload())); }
            else if (id === "admin") { setSettingsAt((a) => ({ section: "admin", n: (a?.n ?? 0) + 1 })); showView("settings"); }
            else setAccountDlg(id);
          },
        } : undefined}
        onActivate={(id) => dispatch({ type: "activate", id })}
        onClose={(id) => requestClose(id)}
        onSettings={() => { setSettingsAt(null); showView("settings"); }}
        undo={undoState}
        save={job ? { onSave: () => void saveJob(job.id, job.title), onSaveAs: () => setSaveAsFor({ jobId: job.id, name: `${job.title} copy` }) } : null}
      />
      <div className={`body${drawer ? " has-drawer" : ""}`}>
        <Drawer
          showQty={rules.qtyFromName}
          mode={drawer}
          onMode={(m) => { setDrawer(m); if (m === "remnants") showView("remnants"); }}
          targetJob={job}
          onAddToJob={(parts) => job && addParts(job.id, job.title, parts)}
          onSendParts={serverMode ? setSendParts : undefined}
          onJobSearch={runJobSearch}
          onRemnantSearch={runRemnantSearch}
          remnant={{ selected: remnantSel, onChanged: (name) => { setRemnantPick(name); setRemnantSearch((s) => ({ ...s, run: s.run + 1 })); showView("remnants"); },
            openJobs: state.tabs.flatMap((t) => (t.kind === "job" && t.jobId
              ? [{ id: t.jobId, title: t.title, remnants: (jobStock[t.jobId] ?? []).flatMap((x) => (x.remnant ? [x.remnant] : [])) }] : [])),
            onAddTo: remnantToJob }}
          machines={machines}
          homeActive={!activeTab && state.view === "home"}
          onRail={onRail}
          screen={sectionOf()}
          onHome={() => showView("home")}
          onNewJob={newJob}
          importPanel={importPanel}
          extractPanel={{ ...extractPanel, openId: shownPart?.id ?? null }}
        />
        <div className="workspace">
          {active.kind === "job" ? <JobToolbar key={job?.id} onTool={onJobTool} request={toolbarReq}
            initial={job ? jobSection[job.id] ?? null : null}
            onOpen={(sec) => { if (job) setJobSection((m) => ({ ...m, [job.id]: sec })); }}
            onSection={sectionChosen} />
            : active.kind !== "jobSearch" && active.kind !== "drawing" && active.kind !== "rules" && active.kind !== "settings" && toolsFor(active.kind).length > 0 &&
              <ToolStrip tools={toolsFor(active.kind).map((t) => (t.id === "import" ? { ...t, count: importPanel.items.length } : t))} onTool={onTool} />}
          <main className={`page${active.kind === "jobSearch" || active.kind === "remnants" || active.kind === "drawing" || active.kind === "rules" || active.kind === "settings" || active.kind === "extract" || active.kind === "special" ? " page-flush" : ""}`} aria-label={active.title}>
            {active.kind === "home" && <HomePage onAction={onHome} server={serverMode} machines={machines} />}
            {active.kind === "job" && job && jobScreen[job.id] === "nest" && (
              <NestPage key={job.id}
                initialFull={jobFull[job.id] ?? null}
                onFull={(i) => setJobFull((m) => ({ ...m, [job.id]: i }))}
                onExportDxf={() => void exportDxf()}
                onManual={(on) => { manualOn.current = on; setToolbarReq((r) => ({ section: on ? "manual" : "auto", n: r.n + 1 })); }}
                leaveManual={leaveManual}
                openManual={openManual}
                onManualOpened={() => setOpenManual((o) => ({ ...o, sheet: -1 }))}
                onDeleteSheet={(solId, i) => askDeleteSheet(job.id, solId, i)}
                manualTool={manualTool}
                parts={jobParts[job.id] ?? []}
                solutions={withCutting(job.id)}
                selected={solsOf(job.id).sel}
                onSelect={(sel) => setSols(job.id, (st) => ({ ...st, sel }))}
                onAdd={(mode) => (mode === "custom" ? setCustomFor({ jobId: job.id, fresh: true }) : void startNest(job.id, mode, undefined, true))}
                onStop={(id) => void stopNest(job.id, id)}
                onRemove={(id) => {
                  const now = (solsOf(job.id).list.find((x) => x.id === id)?.run?.result?.sheets ?? []).map((_, i) => cuttingOf(job.id, id, i)).find(Boolean);
                  if (now) { setToast(cuttingText(now)); return; }
                  setRemovingSol({ jobId: job.id, id });
                }}
                machine={machineFor(job.id)}
                stock={jobStock[job.id] ?? []}
                renesting={renesting}
                onEditSheet={(id, i, patch) => editSheet(job.id, id, i, patch)}
                onProcessChoices={(id, patch) => patchSol(job.id, id, (x) => ({ ...x, process: { ...x.process, ...patch } }))}
                onRenestSheet={(id, i) => void renestSheet(job.id, id, i)}
                lastRule={{
                  pick: (id, i, g) => lastRulePicked(job.id, id, i, g),
                  refresh: (id, i, g) => void renestSheet(job.id, id, i, g),
                  stop: () => void stopRenest(),
                  fallback: nestingRules.lastSheet,
                }}
                onToggleLock={(id, i) => { const now = cuttingOf(job.id, id, i); if (now) { setToast(cuttingText(now)); return; } patchSol(job.id, id, (x) => ({ ...x, locked: x.locked.includes(i) ? x.locked.filter((n) => n !== i) : [...x.locked, i] })); }}
                beingCut={(id, i) => { const r = cuttingOf(job.id, id, i); return r ? cuttingText(r) : null; }}
                askBeingCut={async () => new Map((await readCutting(job.id)).map((r) => [r.sheet, cuttingText(r)]))}
                process={processOn[job.id] ?? false}
                jobName={job.title}
                remnantSettings={stockSettings.remnant}
                onRemnantSettings={(remnant) => setStockSettings({ ...stockSettings, remnant })}
                needsSave={!(jobServerId[job.id] ?? (job.id.startsWith("new-") ? null : job.id))}
                jobDirty={jobDirty(job.id)}
                onSaveJob={() => saveJob(job.id, job.title)}
                onSent={(r) => {
                  const sid = serverIds.current[job.id] ?? jobServerId[job.id] ?? (job.id.startsWith("new-") ? null : job.id);
                  if (!sid) return;
                  return api.recordSent(sid, r).then((x) => x?.moved, (e) => { diag("error", `Sent to the machine not recorded: ${(e as Error).message}`, { job: job.id }); return undefined; });
                }}
              />
            )}
            {active.kind === "job" && job && (jobScreen[job.id] === "nestReport" || jobScreen[job.id] === "costReport") && (() => {
              const st = solsOf(job.id);
              const sol = st.list.find((x) => x.id === st.sel.sol) ?? st.list.find((x) => x.run?.result?.sheets.length);
              const rj = { id: job.id, title: job.title, machine: machineFor(job.id), origin: sol?.origin ?? machineFor(job.id).origin, solutionNo: sol?.no,
                editedBy: jobEdited[job.id]?.by, editedAt: jobEdited[job.id]?.at,
                notes: Object.fromEntries((jobStock[job.id] ?? []).filter((s) => s.note).map((s) => [s.id, s.note!])) };
              return jobScreen[job.id] === "nestReport"
                ? <NestReportPage key={`${job.id}:${sol?.id ?? ""}`} job={rj} sheets={sol?.run?.result?.sheets ?? []} jobParts={jobParts[job.id] ?? []} />
                : <CostReportPage key={job.id} job={rj} jobParts={jobParts[job.id] ?? []} userName={userName}
                    prices={costPrices} onPrices={isAdmin ? setCostPrices : undefined} />;
            })()}
            {active.kind === "job" && job && jobScreen[job.id] !== "nest" && jobScreen[job.id] !== "nestReport" && jobScreen[job.id] !== "costReport" && (
              <JobPage
                title={job.title}
                parts={(() => {
                  const counts = nestedCounts(job.id);
                  const list = jobParts[job.id];
                  return counts && list ? list.map((jp) => ({ ...jp, nested: counts[jp.part.id] ?? 0 })) : list;
                })()}
                nestedIn={nestedSols(job.id)}
                stock={jobStock[job.id] ?? []}
                stockSettings={stockSettings}
                onStock={(st) => setJobStock((m) => ({ ...m, [job.id]: st }))}
                onDropParts={(parts) => addParts(job.id, job.title, parts)}
                onPart={(pid, patch) => setJobParts((m) => ({
                  ...m, [job.id]: (m[job.id] ?? []).map((jp) => (jp.part.id === pid ? { ...jp, ...patch } : jp)),
                }))}
                onNotice={setToast}
                machine={machineFor(job.id)}
                machines={machines}
                onMachine={(id) => changeMachine(job.id, id)}
                onRemove={(pid, deleted) => (deleted ? removePart(job.id, pid) : askRemovePart(job.id, pid))}
                onOpenParts={() => setDrawer("parts")}
              />
            )}
            {addSheetFor && (
              <SheetPropertiesDialog adding index={(jobStock[addSheetFor.jobId] ?? []).length} sheet={addSheetFor.sheet}
                machine={machineFor(addSheetFor.jobId)}
                taken={new Set((jobStock[addSheetFor.jobId] ?? []).flatMap((x) => (x.remnant ? [x.remnant] : [])))}
                job={state.tabs.find((t) => t.kind === "job" && t.jobId === addSheetFor.jobId)?.title}
                onSave={(s) => addSheet(addSheetFor.jobId, s)} onClose={() => setAddSheetFor(null)} />
            )}
            {sendParts && (
              <SendPartsDialog parts={sendParts} qtyOf={(p) => (rules.qtyFromName ? p.qty : 0)}
                onClose={() => setSendParts(null)} onSent={(text) => { setSendParts(null); setToast(text); }} />
            )}
            {inbox[0] && <IncomingPartsDialog offer={inbox[0]} more={inbox.length - 1} busy={answering} onAnswer={(a) => void answerOffer(inbox[0], a)} />}
            {machineGone && (
              <ConfirmDialog title="This job's machine is gone" confirmLabel="Open for this machine" confirmDisabled={!machineGone.pick}
                onCancel={() => undefined}
                onConfirm={() => {
                  const g = machineGone; setMachineGone(null);
                  setJobMachine((m) => ({ ...m, [g.jobId]: g.pick }));
                  setToast(`The job is now for ${machines.list.find((x) => x.id === g.pick)?.name ?? "that machine"}: save it to keep that`);
                }}>
                It was saved for {machineGone.name ? <b>{machineGone.name}</b> : "a machine"}, which is no longer in Settings → Machines. Which machine is it for now?
                <select className="field name-taken-input" value={machineGone.pick} aria-label="Machine" onChange={(e) => setMachineGone({ ...machineGone, pick: e.target.value })}>
                  <option value="">Choose a machine…</option>
                  {machines.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
                Its sheets keep their sizes; check the cut settings and post process again for that machine.
              </ConfirmDialog>
            )}
            {nameTaken && (
              <ConfirmDialog title="Job name already used" confirmLabel={nameTaken.overwrite && !takenOpenHere(nameTaken) ? "Overwrite" : "Save"}
                safe={!(nameTaken.overwrite && !takenOpenHere(nameTaken))}
                confirmDisabled={!(nameTaken.overwrite && !takenOpenHere(nameTaken)) && !nameTaken.name.trim()}
                onCancel={() => setNameTaken(null)}
                onConfirm={() => {
                  const t = nameTaken; setNameTaken(null);
                  if (t.overwrite && !takenOpenHere(t)) void saveJob(t.jobId, t.existingName, false, true, { over: t.existingId, rename: true });
                  else void saveJob(t.jobId, t.name.trim(), t.asNew, false, { rename: true });
                }}>
                A job named <b>{nameTaken.existingName}</b> is already saved for this machine. Save this one under another name:
                <input className="field name-taken-input" value={nameTaken.name} disabled={nameTaken.overwrite && !takenOpenHere(nameTaken)} aria-label="New job name"
                  onChange={(e) => setNameTaken({ ...nameTaken, name: e.target.value })} />
                {(() => {
                  // the saved job open in another tab here: not overwritten under it (that tab would keep the old content)
                  const openHere = takenOpenHere(nameTaken);
                  return (
                    <label className="chk name-taken-over">
                      <input type="checkbox" checked={nameTaken.overwrite && !openHere} disabled={openHere}
                        onChange={(e) => setNameTaken({ ...nameTaken, overwrite: e.target.checked })} />
                      {openHere ? <>Overwrite the saved job {nameTaken.existingName}: it is open in another tab, close it first</>
                        : <>Overwrite the saved job {nameTaken.existingName} (its parts, stock and nest are replaced by this one&apos;s)</>}
                    </label>
                  );
                })()}
              </ConfirmDialog>
            )}
            {saveConflict && (
              <ConfirmDialog title="Saved by someone else" confirmLabel="Save over it"
                onCancel={() => setSaveConflict(null)}
                onConfirm={() => { const c = saveConflict; setSaveConflict(null); void saveJob(c.jobId, c.title, false, true); }}>
                {saveConflict.text} Saving over it replaces their save with yours (their changes are lost).
                To keep both, cancel and use <b>Save as</b> for yours.
              </ConfirmDialog>
            )}
            {deleteAsk && (
              <ConfirmDialog title={`Delete sheet ${deleteAsk.index + 1}?`} confirmLabel="Delete sheet"
                onCancel={() => setDeleteAsk(null)}
                onConfirm={() => { const d = deleteAsk; setDeleteAsk(null); deleteSheet(d.jobId, d.solId, d.index); }}>
                Its <b>{deleteAsk.parts} {deleteAsk.parts === 1 ? "part goes" : "parts go"} back</b> to the work part list, to be nested again.
                The sheet stays in the stock.
              </ConfirmDialog>
            )}
            {machineAsk && (
              <ConfirmDialog title="Change the machine?" confirmLabel={`Change to ${machineOf(machines, machineAsk.id).name}`}
                onCancel={() => setMachineAsk(null)} onConfirm={() => changeMachine(machineAsk.jobId, machineAsk.id, true)}>
                Gaps, cutting area, materials and thicknesses come from the machine, so the <b>stock sheets and all solutions</b> of this job are cleared
                and it has to be nested again. The job name and the work part list stay.
              </ConfirmDialog>
            )}
            {closingJob && (
              <div className="dlg-backdrop" role="presentation">
                <div className="dlg close-dlg" role="alertdialog" aria-modal="true" aria-labelledby="cj-title">
                  <header className="dlg-head"><span className="dlg-icon close-dlg-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4" /><circle cx="12" cy="17" r=".6" fill="currentColor" /></svg></span><div className="dlg-title"><h2 id="cj-title">Close without saving?</h2></div></header>
                  <p className="close-dlg-text"><b>{closingJob.title}</b> has changes that are not saved: parts, stock, machine or solutions.
                    {solsOf(closingJob.jobId).list.some((x) => !isFinished(x.run) && !x.error) ? " Its running nest stops." : ""}</p>
                  <footer className="dlg-foot">
                    <span className="proc-missing" />
                    <button type="button" className="btn btn-plain" onClick={() => setClosingJob(null)}>Cancel</button>
                    <button type="button" className="btn btn-plain" onClick={() => { const c = closingJob; setClosingJob(null); requestClose(`job:${c.jobId}`, true); }}>Don't save</button>
                    <button type="button" className="btn btn-save" autoFocus onClick={async () => {
                      const c = closingJob; setClosingJob(null);
                      if (await saveJob(c.jobId, c.title)) requestClose(`job:${c.jobId}`, true);
                    }}>Save and close</button>
                  </footer>
                </div>
              </div>
            )}
            {removingSol && (
              <ConfirmDialog title={`Remove solution ${solsOf(removingSol.jobId).list.find((x) => x.id === removingSol.id)?.no ?? ""}?`} confirmLabel="Remove"
                onCancel={() => setRemovingSol(null)}
                onConfirm={() => {
                  const { jobId, id } = removingSol; setRemovingSol(null);
                  setSols(jobId, (st) => ({ list: st.list.filter((x) => x.id !== id),
                    sel: st.sel.sol === id ? { sol: st.list.filter((x) => x.id !== id).at(-1)?.id ?? null, sheet: 0 } : st.sel }));
                }}>
                Its sheets are gone from the job (the saved job keeps it until the job is saved again).
              </ConfirmDialog>
            )}
            {removingPart && (
              <ConfirmDialog title={`Remove ${removingPart.name} from the job?`} confirmLabel="Remove"
                onCancel={() => setRemovingPart(null)}
                onConfirm={() => {
                  const r = removingPart; setRemovingPart(null);
                  removePart(r.jobId, r.partId);
                  diag("parts", `Removed ${r.name} from the job: ${r.pieces} nested pieces taken off solution ${r.sols.map((n) => `#${n}`).join(", ")}`, { job: r.jobId });
                }}>
                It is nested: {removingPart.pieces} {removingPart.pieces === 1 ? "piece" : "pieces"} in solution {removingPart.sols.map((n) => `#${n}`).join(", ")}.
                {" "}{removingPart.pieces === 1 ? "It is" : "They are"} taken off the sheets; the rest of the layout stays as it is (a sheet left empty stays, to nest on again).
              </ConfirmDialog>
            )}
            {saveAsFor && (
              <SaveAsDialog name={saveAsFor.name} onCancel={() => setSaveAsFor(null)}
                onSave={(name) => { const j = saveAsFor.jobId; setSaveAsFor(null); void saveJob(j, name, true); }} />
            )}
            {askDefault && (
              <ConfirmDialog title="No project set" confirmLabel={`Save under ${askDefault.project}`} onCancel={() => setAskDefault(null)}
                onConfirm={() => { const p = askDefault.project; setAskDefault(null); void importPanel.onProcessAll(p); }}>
                {askDefault.n} {askDefault.n === 1 ? "part has" : "parts have"} no project (the Properties' project box is empty). Every part is saved in a project: save {askDefault.n === 1 ? "it" : "them"} under the default project <b>{askDefault.project}</b>?
              </ConfirmDialog>
            )}
            {newJobOpen && <NewJobDialog defaultName={newJobOpen} machines={machines} onCreate={createJob} onCancel={() => setNewJobOpen(null)}
              suggest={async (machineId) => (await suggestJobName(machineId, openTitles.current, machinesRef.current.defaultId)) || newJobPlain.current} />}
            {customFor && (
              <CustomNestDialog onCancel={() => setCustomFor(null)}
                partIds={(jobParts[customFor.jobId] ?? []).filter((jp) => jp.qty > 0).map((jp) => jp.part.id)}
                noCommonCut={machineCan(machineFor(customFor.jobId), "commonCut") ? undefined : machineFor(customFor.jobId).name}
                onStart={(c) => { const cf = customFor; setCustomFor(null); void startNest(cf.jobId, "custom", c, cf.fresh); }} />
            )}
            {active.kind === "remnants" && (
              <RemnantsPage filter={remnantSearch.filter} run={remnantSearch.run} onShowFilters={() => setDrawer("remnants")}
                selected={remnantPick} onSelect={(r) => { setRemnantSel(r); setRemnantPick(r?.name ?? null); if (r) setDrawer("remnants"); }}
                onFresh={(r) => { setRemnantSel(r); if (!r) setRemnantPick(null); }} />
            )}
            {active.kind === "jobSearch" && (
              <JobSearchPage filter={jobSearch.filter} run={jobSearch.run} onOpenJob={openJob}
                openJobs={state.tabs.flatMap((t) => (t.kind === "job" && t.jobId ? [{ id: t.jobId, title: t.title }] : []))}
                onSendSheet={addSheetParts}
                machines={machines}
                canDelete={isAdmin && api.hasServer}
                openIds={state.tabs.flatMap((t) => (t.kind === "job" && t.jobId && savedIdOf(t.jobId) ? [savedIdOf(t.jobId)!] : []))}
                onShowFilters={() => setDrawer("jobs")} />
            )}
            {shownPart && (
              <ErrorBoundary key={shownPart.id} what={shownPart.name}>
              <UnfoldPage key={shownPart.id} name={shownPart.name} kind={shownPart.kind} section={shownPart.section} qty={shownPart.qty} sent={!!shownPart.sentTo}
                step={shownPart.step} material={shownPart.material || importProps.material} partMaterial={shownPart.material ?? ""} fileMaterial={shownPart.fileMaterial}
                onChange={(step) => patchPart(shownPart.id, { step })}
                onSend={() => sendToImport([shownPart.id])}
                onSendOne={() => sendOne(shownPart.id)}
                onName={(name, qty, material) => renamePart(shownPart.id, name, qty, material)} />
              </ErrorBoundary>
            )}
            {shownItem?.drawing && (
              <ErrorBoundary key={shownItem.id} what={shownItem.name}>
              {shownItem.from3d && extracts.some((x) => x.id === shownItem.from3d) && (
                <button type="button" className="btn btn-plain uf-back" onClick={() => { const x = extracts.find((p) => p.id === shownItem.from3d)!; setDrawer("extract"); open(drawingTab(x.id, x.name)); }}>Open in 3D Extractor</button>)}
              <ImportPage key={shownItem.id}
                partName={shownItem.name}
                manualCheck={!!shownItem.drawnHere}
                drawing={shownItem.drawing}
                processed={shownItem.processed}
                properties={shownItem.source ? { ...importProps, ...shownItem.source } : itemProps(shownItem, importProps)}
                nestRules={shownItem.source
                  ? { rotations: shownItem.source.rotations, mirror: shownItem.source.mirror, filler: shownItem.source.filler, commonCut: shownItem.source.commonCut }
                  : (({ rotations, filler, commonCut }) => ({ rotations, mirror: mirrorFor(shownItem, importProps, rules), filler, commonCut }))(itemProps(shownItem, importProps))}
                onProcess={() => setProcessing(shownItem.id)}
                onNestRules={(r) => {
                  if (shownItem.source) {
                    // a part from the database: its own rules change, not the batch's
                    patchItem(shownItem.id, { source: { ...shownItem.source, rotations: r.rotations, mirror: r.mirror, filler: r.filler, commonCut: r.commonCut } });
                    return;
                  }
                  // a part with tracing: Mirror ticked or unticked is for this part only (the batch's Mirror stays)
                  const traced = mirrorTraced(shownItem, rules);
                  if (traced && r.mirror !== mirrorFor(shownItem, importProps, rules)) patchItem(shownItem.id, { mirrorOk: r.mirror });
                  setImportProps((p) => ({ ...p, rotations: r.rotations, mirror: traced ? p.mirror : r.mirror, filler: r.filler, commonCut: r.commonCut }));
                }}
                mirrorBlocked={mirrorTraced(shownItem, rules)}
                snaps={snapsOn(rules.snaps, rules.snapsKnown)}
                fromDatabase={!!shownItem.source}
                onEdit={(drawing, label) => editDrawing(shownItem.id, shownItem.drawing!, drawing, label)}
                undone={undone}
                onSaveToList={shownItem.sketch ? () => setNaming({ id: shownItem.id }) : undefined}
                onSaveRemnant={() => void saveAsRemnant(shownItem)} />
              </ErrorBoundary>
            )}
            {active.kind === "special" && (
              <ErrorBoundary key="special" what="Special tools">
              <FittingsPage session={fit} onSession={setFit} stateOf={fitState}
                importMaterial={importProps.material} importThickness={importProps.thicknessMm ? `${importProps.thicknessMm} mm` : ""}
                onSend={(list, count, own) => { addFittings(list, count, own); }} />
              </ErrorBoundary>
            )}
            {(active.kind === "settings" || active.kind === "rules") && <SettingsPage onClose={() => showView("home")} startSection={active.kind === "rules" ? "rules" : settingsAt?.section} startNo={settingsAt?.n}
              admin={authState.required && me?.isAdmin ? { me, onMe: setMe } : undefined}
              rules={rules} onRules={(r) => {
                setRules(r);
                // a list that has not been touched yet follows the new defaults
                if (imports.length === 0) setImportProps((p) => ({ ...p, rotations: [...r.defaultRotations], mirror: r.mirrorWithoutTracing, filler: r.defaultFiller, commonCut: r.commonOnOutline }));
              }} onOpenJob={(id, name) => void openSaved(id, name)} stock={stockSettings} onStock={setStockSettings} nesting={nestingRules} onNesting={setNestingRules} machines={machines} onMachines={setMachines} shared={!demoMode} isAdmin={isAdmin}
              settingsFile={{ now: settingsNow, put: putSettings, unshared, userName: me?.name }} />}
            {active.kind !== "home" && active.kind !== "job" && active.kind !== "jobSearch" && active.kind !== "remnants" && active.kind !== "drawing" && active.kind !== "rules" && active.kind !== "settings" && active.kind !== "extract" && active.kind !== "special" && <PlaceholderPage tab={active} />}
            {active.kind === "extract" && <ExtractEmpty onPick={() => setDrawer("extract")} />}
          </main>
        </div>
      </div>
      {processingItem?.drawing && (
        <ProcessDialog surface={processingItem.own}
          drawing={processingItem.drawing}
          initial={processingItem.source ? { ...processingItem.source, rotations: [...processingItem.source.rotations] } : {
            ...itemProps(processingItem, importProps),
            mirror: mirrorFor(processingItem, importProps, rules),
            name: processingItem.name,
          }}
          mirrorBlocked={mirrorTraced(processingItem, rules)}
          onCancel={() => setProcessing(null)}
          onSave={async (v, replace) => {
            const [r] = await api.saveParts([toSave(processingItem, v, replace)], processingItem.fileName);
            forgetPartMarks();   // a drawing saved over: its marks are read again
            if (r?.status === "exists") throw new Error("a part with this project and name was just saved by someone else; check again");
            setProcessing(null);
            // a part opened from the database keeps its own values; they do not become the batch's
            // a Mirror off only because this part may not be mirrored (its tracing) is not carried over: the next part
            // starts with the Mirror the Properties had
            if (!processingItem.source) carryOver({ ...v, rotations: [...v.rotations], mirror: mirrorTraced(processingItem, rules) ? importProps.mirror : v.mirror });
            dropSaved([processingItem.id]);
            setToast(`${r?.status === "replaced" ? "Replaced" : "Saved"} ${v.name.trim()} in the database`);
          }}
        />
      )}
      {remDraft && (
        <RemnantDialog title="Save as remnant" fresh r={remDraft.r} names={remDraft.names} onCancel={() => setRemDraft(null)}
          onSave={(r) => void api.saveRemnants([r]).then(() => { setRemDraft(null); setToast(`${r.name} saved to the remnants`); diag("import", `Saved as remnant: ${r.name}`); },
            (e: Error) => setToast(`Not saved: ${e.message}`))} />
      )}
      {naming && (
        <SketchNameDialog taken={new Set(imports.filter((i) => !i.sketch).map((i) => i.name.toLowerCase()))}
          onCancel={() => setNaming(null)} onSave={(n) => nameSketch(naming.id, n, naming.close)} />
      )}
      {closingItem && (
        <CloseUnsavedDialog name={closingItem.sketch ? NEW_PART : closingItem.name} canProcess={statusOf(closingItem).openContours === 0}
          onToList={closingItem.sketch ? () => { setClosing(null); setNaming({ id: closingItem.id, close: true }); } : undefined}
          onCancel={() => setClosing(null)}
          onDiscard={() => closeWithoutSaving(closingItem.id)}
          onProcess={() => { setClosing(null); setProcessing(closingItem.id); }} />
      )}
      {removing && (
        <ConfirmDialog title={removing.length === 1 ? "Remove without saving?" : "Clear the list?"}
          confirmLabel={removing.length === 1 ? "Remove" : "Clear list"}
          onCancel={() => setRemoving(null)}
          onConfirm={() => { removeNow(removing); setRemoving(null); }}>
          {removingChanged.length === 1
            ? <><b>{removingChanged[0].name}</b> has changes that are not saved in the database. They are lost when it leaves the list.</>
            : <>{removingChanged.length} parts have changes that are not saved in the database. They are lost when they leave the list.</>}
        </ConfirmDialog>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
      <div id="drag-ghost" className="drag-ghost" aria-hidden="true" />
      {/* the tools' tip cards (a 2 s hover, a long press on a tablet) */}
      <ToolTipLayer />
    </div>
    </ShortcutProvider>
  );
}

/** The job's commands for the keys (and pies): each starts its button of the job's tool strip. */
function JobCommands({ job, onTool }: {
  job: { id: string; machineCommonCut: boolean } | null;
  onTool: (section: string, tool: string) => void;
}) {
  const map: Record<string, CommandHandler> = {};
  const noJob = () => (job ? null : "open a job first");
  for (const c of COMMANDS) {
    if (!c.strip?.section || c.tab === "import") continue;
    const { section, tool } = c.strip;
    map[c.id] = {
      run: () => onTool(section!, tool),
      // the same as its button: what the button refuses, the screen says itself
      why: () => noJob() ?? (c.id === "manual.commonCut" && job && !job.machineCommonCut ? "this machine does not do common cut (Settings > Machines)" : null),
    };
  }
  useCommands(map);
  return null;
}
