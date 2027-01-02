import { useEffect, useRef, useState } from "react";
import { SideScroll } from "../components/SideScroll";
import type { CustomNestSettings } from "../components/CustomNestDialog";

// Toolbar of a job tab, drawn after Fab's layout: five sections, left to right. Collapsed, a
// section is one coloured tile. Pressing the tile opens it: the tile gives way to a narrow back
// button and the section's tools, in a frame of the section's colour. Opening another section
// closes the open one; the back button (or Esc) closes it.

export type SectionId = "work" | "auto" | "manual" | "process" | "report";

import { commandOfStrip } from "../shortcuts/commands";
import { keyText } from "../shortcuts/bindings";
import { useKeysOf, usePinMenu } from "../shortcuts/engine";
import { tipProps, touchPress } from "./ToolTip";
import { SECTIONS } from "./jobTools";

export function JobToolbar({ onTool, onSection, onOpen, request, initial = null, lit = {} }: {
  /** switches that are on (Common cut) */
  lit?: Record<string, boolean>;
  onTool?: (section: SectionId, tool: string, custom?: CustomNestSettings) => void;
  /** a section was opened (null: closed) */
  onSection?: (section: SectionId | null) => void;
  /** Opens a section from outside (EDIT / VIEW on a sheet: Manual nest); a new n each time. */
  request?: { section: SectionId | null; n: number };
  /** the section open when the toolbar comes (the job's tab opened again: the one it had) */
  initial?: SectionId | null;
  /** the open section changed (by a click or from outside): kept per job */
  onOpen?: (section: SectionId | null) => void;
}) {
  const keysOf = useKeysOf();
  const pinMenu = usePinMenu();
  const [open, setOpenState] = useState<SectionId | null>(initial);
  const show = (s: SectionId | null) => { setOpenState(s); onOpen?.(s); };
  const setOpen = (s: SectionId | null) => { show(s); onSection?.(s); };
  // a request made before this toolbar came (another job's tab: EDIT on its sheet) is not for it
  const seen = useRef(request?.n ?? 0);
  useEffect(() => { if (request?.n && request.n !== seen.current) { seen.current = request.n; show(request.section); } }, [request?.n]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // in manual nest Escape clears the selection only
      if (e.key !== "Escape" || document.querySelector(".dlg-backdrop, .full-view, .mn")) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, select, textarea")) return;
      setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (<>
    {/* Process or Report open: the row to its right end (Report at the screen's edge, Work parts partly out
        of sight on the left); Work parts or Automatic nest: to its left end */}
    <SideScroll className="jtools" wrapClassName="jtools-wrap" role="toolbar" label="Job tools" more="tools" activeKey={open}
      align={open === "process" || open === "report" ? "end" : open === "work" || open === "auto" ? "start" : undefined}>
      {SECTIONS.map((s) => open === s.id ? (
        <div key={s.id} className={`jsec jsec-${s.id} is-open is-active`} role="group" aria-label={s.label}>
          <button type="button" className="jsec-back" onClick={() => setOpen(null)} title={`Close ${s.label} (Esc)`} aria-label={`Close ${s.label}`}>
            <svg viewBox="0 0 20 60" width="20" height="60" aria-hidden="true"><path d="M16 2 3 30l13 28Z" fill="currentColor" /></svg>
          </button>
          {s.tools.length ? s.tools.map((t) => {
            // its keys (Settings > Personal > Shortcuts) and how to use it: on its tip card ("Fast nest: about 30 s …")
            const cmd = commandOfStrip(t.id, s.id)?.id;
            const keys = keysOf(cmd);
            const hint = t.hint ?? t.label;
            const cut = hint.indexOf(": ");
            const tip = () => ({ name: cut > 0 ? hint.slice(0, cut) : t.label, text: cut > 0 ? hint.slice(cut + 2) : hint === t.label ? undefined : hint,
              why: t.ready ? undefined : "Not built yet", keys: keysOf(cmd), bindable: !!cmd });
            return (
              <button key={t.id} type="button" className={`itool jtool${lit[t.id] ? " is-on" : ""}`}
                aria-pressed={t.id in lit ? !!lit[t.id] : undefined} aria-keyshortcuts={keys.length ? keys.map((k) => keyText(k).replace(" ", "")).join(" ") : undefined}
                {...tipProps(tip)}
                onClick={() => onTool?.(s.id, t.id)} onContextMenu={(e) => { if (touchPress()) { e.preventDefault(); return; } pinMenu(e, cmd); }}>
                <span className={`itool-box${t.svg ? " is-svg" : ""}`}>{t.svg ?? <img src={t.icon} alt="" draggable={false} />}</span>
                <span className="itool-label">{t.label}</span>
              </button>
            );
          }) : <span className="jsec-empty">Tools for {s.label.toLowerCase()} come next</span>}
        </div>
      ) : (
        <button key={s.id} type="button" className={`jsec jsec-${s.id} jsec-tile`} onClick={() => { if (s.expands === false) { show(null); onSection?.(s.id); } else setOpen(s.id); }}
          aria-expanded={s.expands === false ? undefined : false} title={s.expands === false ? `${s.label}: the job part list` : `Open ${s.label}`}>
          <img className="jsec-icon" src={s.icon} alt="" draggable={false} />
          <span className="jsec-label">{s.label}</span>
        </button>
      ))}
    </SideScroll>
  </>);
}
