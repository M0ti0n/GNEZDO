/**
 * Every tool and action that a key (and later a pie) can start: one list, read by the keys, the
 * Shortcuts settings, the key letters on the tool strips and (later) the pies and the AI connector, so
 * they can never disagree about what exists and where it works.
 *
 * A TOOL starts something finished with the mouse, or opens its panel; it belongs to its own screen.
 * An ACTION is done at once. Where a command may run is two checks: the PLACE (screen and view, below)
 * and, there, a condition the screen answers when it registers the command (see engine.tsx).
 */

/** Where a key is pressed: a screen, and for the job's sheets its view (grid of sheets, or one sheet). */
export type Place =
  | "import" | "extract"
  | "work" | "auto" | "manualGrid" | "manualEdit" | "processGrid" | "processEdit" | "report"
  | "other";

/** The tabs of Settings > Personal > Shortcuts: a command's keys are set on its tab. */
export type KeyTab = "import" | "job" | "manual" | "process" | "everywhere";

export const KEY_TABS: { id: KeyTab; label: string; help: string }[] = [
  { id: "import", label: "Import 2D", help: "Keys for the drawing editor, with a part open." },
  { id: "job", label: "Job", help: "Keys on every screen of an open job (Work parts, Automatic nest, Manual nest, Process, Report)." },
  { id: "manual", label: "Manual nest", help: "Keys in Manual nest: its tools work on a full-screen sheet." },
  { id: "process", label: "Process", help: "Keys in Process, on the sheets and on a full-screen sheet." },
  { id: "everywhere", label: "Everywhere", help: "Keys that work on every screen; no other tab can use them." },
];

/** The tabs listening in a place (a key is looked up in these, in this order). */
export function tabsIn(place: Place): KeyTab[] {
  switch (place) {
    case "import": return ["import", "everywhere"];
    case "manualGrid": case "manualEdit": return ["manual", "job", "everywhere"];
    case "processGrid": case "processEdit": return ["process", "job", "everywhere"];
    case "work": case "auto": case "report": return ["job", "everywhere"];
    default: return ["everywhere"];
  }
}

const ALL_PLACES: Place[] = ["import", "extract", "work", "auto", "manualGrid", "manualEdit", "processGrid", "processEdit", "report", "other"];
/** Two tabs that can listen at the same time may not share a key. */
export function tabsTogether(a: KeyTab, b: KeyTab): boolean {
  return ALL_PLACES.some((p) => { const t = tabsIn(p); return t.includes(a) && t.includes(b); });
}

export const PLACE_LABEL: Record<Place, string> = {
  import: "Import 2D", extract: "3D Extractor", work: "Work parts", auto: "Automatic nest",
  manualGrid: "Manual nest (sheets)", manualEdit: "Manual nest (a full-screen sheet)",
  processGrid: "Process (sheets)", processEdit: "Process (a full-screen sheet)", report: "Report", other: "other screens",
};

export interface Command {
  /** unique; `<tab>.<the strip's own tool id>` where the command is a strip button */
  id: string;
  label: string;
  kind: "tool" | "action";
  tab: KeyTab;
  /** where it may run; everywhere else it is grayed, with these named as the reason */
  places: Place[];
  /** the strip button it starts (its section for job tools), to show its key letter on it */
  strip?: { section?: string; tool: string };
  /** a short group heading in the Shortcuts table */
  group: string;
  /** a shorter name for a pie slot */
  short?: string;
}

/** A command's name in a pie slot. */
export const pieLabel = (c: Command) => c.short ?? c.label.replace(/ \(.*\)$/, "");

const JOB: Place[] = ["work", "auto", "manualGrid", "manualEdit", "processGrid", "processEdit", "report"];
const PROC: Place[] = ["processGrid", "processEdit"];

const imp = (tool: string, label: string, group: string, kind: Command["kind"] = "tool"): Command =>
  ({ id: `import.${tool}`, label, kind, tab: "import", places: ["import"], strip: { tool }, group });
const man = (tool: string, label: string, kind: Command["kind"], places: Place[], group: string): Command =>
  ({ id: `manual.${tool}`, label, kind, tab: "manual", places, strip: { section: "manual", tool }, group });
const proc = (tool: string, label: string): Command =>
  ({ id: `process.${tool}`, label, kind: "tool", tab: "process", places: PROC, strip: { section: "process", tool }, group: "Tools" });

export const COMMANDS: Command[] = [
  // Import 2D: everything works on the part that is open
  ...([["line", "Line"], ["circle", "Circle"], ["arc", "Arc"], ["rect", "Rect."], ["polygon", "Polygon"], ["slot", "Slot"], ["xline", "Aid line"],
    ["offset", "Offset"], ["fillet", "Radius (fillet)"], ["chamfer", "Chamfer"]] as const).map(([t, l]) => imp(t, l, "Drawing")),
  ...([["extend", "Extend"], ["trim", "Trim"], ["alignH", "Align H"], ["alignV", "Align V"], ["erase", "Erase"]] as const).map(([t, l]) => imp(t, l, "Edit")),
  ...([["dimension", "Length"], ["diameter", "Diameter"], ["radius", "Radius (dimension)"], ["arclen", "Arc length"], ["angle", "Angle"], ["annotate", "Annotation"], ["markings", "Markings"]] as const)
    .map(([t, l]) => imp(t, l, "Dimension and text")),
  ...([["rotate", "Rotate"], ["mirror", "Mirror"], ["move", "Move"], ["scale", "Scale"], ["patternL", "Linear pattern"], ["patternC", "Circular pattern"]] as const)
    .map(([t, l]) => imp(t, l, "Manipulate")),
  ...([["trace", "Trace"], ["openCut", "Open cut"], ["hole", "Hole"], ["commonCut", "Common cut"], ["colourLines", "Color lines"], ["sweep", "Sweep"]] as const)
    .map(([t, l]) => imp(t, l, "Lines")),
  imp("checkLines", "Check lines", "Actions", "action"),
  imp("process", "Process all (the import list)", "Actions", "action"),

  // a job: nesting runs and the reports
  { id: "job.fastNest", label: "Fast nest", kind: "action", tab: "job", places: ["work", "auto"], strip: { section: "auto", tool: "fastNest" }, group: "Automatic nest" },
  { id: "job.thoroughNest", label: "Thorough nest", kind: "action", tab: "job", places: ["work", "auto"], strip: { section: "auto", tool: "thoroughNest" }, group: "Automatic nest" },
  { id: "job.customNest", label: "Custom nest", kind: "tool", tab: "job", places: ["work", "auto"], strip: { section: "auto", tool: "customNest" }, group: "Automatic nest" },
  { id: "job.nestReport", label: "Nest report", kind: "tool", tab: "job", places: JOB, strip: { section: "report", tool: "nestReport" }, group: "Report" },
  { id: "job.costReport", label: "Cost report", kind: "tool", tab: "job", places: JOB, strip: { section: "report", tool: "costReport" }, group: "Report" },

  // Manual nest: its tools work on a full-screen sheet (in the grid of sheets they do nothing)
  man("addSheet", "Add sheet", "tool", ["manualGrid", "manualEdit"], "Tools"),
  man("alignEdge", "Align edge", "tool", ["manualEdit"], "Tools"),
  ...([["arrange", "Arrange"], ["stackV", "Stack V"], ["stackH", "Stack H"], ["stackGrid", "Stack grid"], ["mirrorV", "Mirror V"], ["mirrorH", "Mirror H"], ["commonCut", "Common cut"]] as const)
    .map(([t, l]) => man(t, l, "action", ["manualEdit"], "Actions on the selected parts")),

  // Process: its tools (their panels), on the sheets and on a full-screen sheet
  ...([["autoCut", "Auto cut"], ["manualCut", "Manual cut"], ["breakCut", "Break cut"], ["microJoint", "Micro joint"], ["inlineCut", "Inline cut"],
    ["commonPierce", "Common pierce"], ["leadInOut", "Lead in / out"], ["cornerLoop", "Corner loop"], ["movement", "Movement"], ["remnant", "Remnant"],
    ["postProcess", "Post process"], ["simulation", "Simulation"], ["processDel", "Process del"]] as const).map(([t, l]) => proc(t, l)),

  // every screen with a drawing or a full-screen sheet
  // done at once on the sheet open (or selected among the sheets), from Manual nest too: no panel, no question
  // (UNDO THE LAST DELETE brings a delete back)
  ...([["delProcess", "Delete process (this sheet)"], ["delCut", "Delete cut path (this sheet)"], ["delRemnant", "Delete remnant (this sheet)"],
    ["delAll", "Delete all process (every sheet)"], ["delUndo", "Undo the last delete", "Undo delete"]] as const)
    .map(([t, l, sh]: readonly string[]): Command => ({ id: `job.${t}`, label: l, short: sh, kind: "action", tab: "job", places: ["manualGrid", "manualEdit", "processGrid", "processEdit"], group: "Process del" })),
  { id: "job.autoCutQuick", label: "Auto cut with the last settings (then A: all sheets, S: this sheet)", short: "Auto cut, last settings", kind: "action", tab: "job",
    places: ["manualGrid", "manualEdit", "processGrid", "processEdit"], group: "Process" },

  { id: "everywhere.fit", label: "Fit view (a double middle click does it too)", kind: "action", tab: "everywhere",
    places: ["import", "extract", "manualEdit", "processEdit"], group: "View" },
];

export const commandById = new Map(COMMANDS.map((c) => [c.id, c]));

/** The command a strip button starts (its key letter is shown on it). */
export function commandOfStrip(tool: string, section?: string): Command | undefined {
  return COMMANDS.find((c) => c.strip && c.strip.tool === tool && (c.strip.section ?? undefined) === section);
}

/** Where a command works, in words, for the note when its key is pressed elsewhere. */
export function placesText(c: Command): string {
  const all = c.places.map((p) => PLACE_LABEL[p]);
  if (c.places.length >= JOB.length && JOB.every((p) => c.places.includes(p))) return "in an open job";
  return all.length > 2 ? `in ${all.slice(0, -1).join(", ")} or ${all.at(-1)}` : `in ${all.join(" or ")}`;
}
