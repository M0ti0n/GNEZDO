import type { ReactNode } from "react";
import { IMPORT_TOOLS } from "../import/ImportTools";
import { SECTIONS } from "../shell/jobTools";
import type { Command } from "./commands";
import pdProcess from "../shell/jobtools/pd-process.png";
import pdAll from "../shell/jobtools/pd-all.png";
import pdCut from "../shell/jobtools/pd-cut.png";
import pdRemnant from "../shell/jobtools/pd-remnant.png";
import toolAutoCut from "../shell/jobtools/tool-autoCut.png";

/** actions with no strip button of their own: the icon of the panel button they stand for */
const OWN: Record<string, string> = {
  "job.delProcess": pdProcess, "job.delAll": pdAll, "job.delCut": pdCut, "job.delRemnant": pdRemnant, "job.autoCutQuick": toolAutoCut,
};

/** A command's icon in a pie: its strip button's own icon (one look everywhere), or a plain one. */
export function commandIcon(c: Command): ReactNode {
  if (c.strip && !c.strip.section) {
    const t = IMPORT_TOOLS.find((x) => x.id === c.strip!.tool);
    if (t) return t.icon;
  }
  if (c.strip?.section) {
    const t = SECTIONS.find((s) => s.id === c.strip!.section)?.tools.find((x) => x.id === c.strip!.tool);
    if (t) return t.svg ?? <img src={t.icon} alt="" draggable={false} />;
  }
  if (OWN[c.id]) return <img src={OWN[c.id]} alt="" draggable={false} />;
  if (c.id === "job.delUndo") {
    return (
      <svg viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="#3a3a3a" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 12 7 19l7 7" /><path d="M8 19h18a10 10 0 0 1 0 20h-6" stroke="#d8262c" />
      </svg>
    );
  }
  if (c.id === "everywhere.fit") {
    return (
      <svg viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="#3a3a3a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 16V8h8M28 8h8v8M36 28v8h-8M16 36H8v-8" />
        <rect x="15" y="15" width="14" height="14" rx="1.5" stroke="#3aa9d9" />
      </svg>
    );
  }
  // an action with no button of its own: a bolt
  return (
    <svg viewBox="0 0 44 44" aria-hidden="true"><path d="M25 6 11 25h10l-3 13 15-20H23z" fill="#e8730c" /></svg>
  );
}
