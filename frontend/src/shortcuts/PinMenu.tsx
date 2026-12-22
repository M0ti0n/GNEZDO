import { useEffect, useRef, type ReactNode } from "react";
import { KEY_TABS, commandById, type Command } from "./commands";
import { PIE_COLORS, fitsPie, keyText, pieKeyId, withPie, type Pie, type ShortcutSet } from "./bindings";

/**
 * A right click on a strip button: the pies it may go in, each with its six slots. A click on a slot
 * puts the tool there (what was there leaves); its own slot again takes it out. New pie: a pie of its
 * own, its key set later in Settings > Personal > Shortcuts.
 */
export function PinMenu({ cmd, x, y, set, iconOf, onChange, onClose }: {
  cmd: Command; x: number; y: number; set: ShortcutSet;
  iconOf: (id: string) => ReactNode;
  onChange: (s: ShortcutSet, note?: string) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pies = set.pies.filter((p) => fitsPie(p, cmd));
  const short = cmd.label.replace(/ \(.*\)$/, "");
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("mousedown", down, true); window.removeEventListener("keydown", key, true); };
  }, [onClose]);
  // kept on the screen
  const W = 300;
  const left = Math.min(x, window.innerWidth - W - 8), top = Math.min(y, window.innerHeight - 80 - pies.length * 74);
  const put = (p: Pie, i: number) => {
    const slots = [...p.slots];
    if (slots[i] === cmd.id) { slots[i] = ""; onChange(withPie(set, { ...p, slots }), `${short} taken out of the ${p.name} pie`); onClose(); return; }
    const was = slots.indexOf(cmd.id);
    if (was >= 0) slots[was] = "";
    slots[i] = cmd.id;
    onChange(withPie(set, { ...p, slots }), `${short} pinned to the ${p.name} pie`);
    onClose();
  };
  const newPie = () => {
    const id = `p${Date.now().toString(36)}`;
    const p: Pie = { id, name: cmd.group.split(" ")[0].slice(0, 14) || "My pie", kind: cmd.kind === "action" && !cmd.strip ? "action" : "tool", tab: cmd.tab,
      color: (["blue", "green", "orange", "plum", "brown", "yellow", "red"] as const)[set.pies.length % 7], slots: [cmd.id, "", "", "", "", ""] };
    onChange(withPie(set, p), `New pie "${p.name}" with ${short}: set its key in Settings, Personal, Shortcuts`);
    onClose();
  };
  return (
    <div ref={box} className="pin-menu" role="menu" aria-label={`Pin ${short} to a pie`} style={{ left: Math.max(8, left), top: Math.max(8, top), width: W }}
      onContextMenu={(e) => e.preventDefault()}>
      <div className="pin-head">Pin <b>{short}</b> to a pie</div>
      {!pies.length && <p className="pin-none">No pie for {KEY_TABS.find((t) => t.id === cmd.tab)?.label} tools yet.</p>}
      {pies.map((p) => {
        const t = PIE_COLORS[p.color];
        const k = set.keys[pieKeyId(p)]?.[0];
        return (
          <div key={p.id} className="pin-pie">
            <div className="pin-name"><span className="pin-dot" style={{ background: t.c }} />{p.name}{k && <span className="pin-key">{keyText(k)}</span>}
              {p.kind === "action" && <span className="sc-kind is-action">action</span>}</div>
            <div className="pin-slots">
              {p.slots.map((id, i) => (
                <button key={i} type="button" role="menuitem" className={`pin-slot${id === cmd.id ? " is-me" : ""}${id ? "" : " is-empty"}`}
                  title={id === cmd.id ? `Take ${short} out of slot ${i + 1}` : id ? `Slot ${i + 1}: put ${short} in place of ${commandById.get(id)?.label ?? id}` : `Slot ${i + 1}: empty`}
                  style={id === cmd.id ? { borderColor: t.c, background: t.tint } : undefined} onClick={() => put(p, i)}>
                  {id ? <span className="pin-ico">{iconOf(id)}</span> : <span className="pin-plus">{i + 1}</span>}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <button type="button" className="btn btn-plain pin-new" onClick={newPie}>New pie with {short}</button>
    </div>
  );
}
