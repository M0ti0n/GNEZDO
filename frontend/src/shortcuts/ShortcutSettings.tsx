import { useEffect, useMemo, useState } from "react";
import { loadKeys } from "../job/manualKeys";
import { COMMANDS, KEY_TABS, type KeyTab } from "./commands";
import { DEFAULT_SHORTCUTS, PIE_COLORS, bindables, fitsPie, keyOfEvent, keyOfMouse, keyText, keysUsedWith, pieKeyId, withKey, withPie, withoutPie,
  type Bindable, type KeyName, type Pie, type PieColor, type ShortcutSet } from "./bindings";
import { useIconOf, useShortcutSet } from "./engine";
import { PieMenu } from "./PieMenu";

/**
 * Settings > Personal > Shortcuts: a key and a second key for each tool and action, one tab per screen.
 * A key box opens a keyboard: the keys already used where this one would work are gray. Pressing a
 * letter, Shift + a letter or a side mouse button picks it (the keyboard shows what is free).
 */
export function ShortcutSettings() {
  const { set, setSet } = useShortcutSet();
  const [tab, setTab] = useState<KeyTab>("import");
  const [pick, setPick] = useState<{ id: string; slot: 0 | 1 } | null>(null);
  const [find, setFind] = useState("");
  const list = COMMANDS.filter((c) => c.tab === tab && (!find.trim() || c.label.toLowerCase().includes(find.trim().toLowerCase())));
  const groups = [...new Set(list.map((c) => c.group))];
  const info = KEY_TABS.find((t) => t.id === tab)!;
  return (
    <section className="rule sc-sec">
      <div className="sc-top">
        <h3>Shortcuts</h3>
        <div className="seg2" role="tablist" aria-label="Screen">
          {KEY_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <span className="sc-grow" />
        <button type="button" className="btn btn-plain sc-reset" onClick={() => setSet(structuredClone(DEFAULT_SHORTCUTS))}>Reset to defaults</button>
      </div>
      <p className="rule-help">{info.help} A key is a letter or Shift + a letter, or a side mouse button (4 or 5); Ctrl and Alt combinations keep their jobs.
        While a value box or a text field is open, letters go into it. Your shortcuts are yours: they follow you to any PC. The key shows on its tool&apos;s button.</p>
      <div className="sc-find">
        <input className="field" type="search" value={find} placeholder="Find a tool or action…" aria-label="Find a tool or action" onChange={(e) => setFind(e.target.value)} />
      </div>
      <div className="keys-table sc-table" role="table" aria-label={`${info.label} keys`}>
        <div className="keys-head" role="row"><span>Tool or action</span><span>Key</span><span>Second key</span></div>
        {groups.map((g) => (
          <div key={g} role="rowgroup">
            <div className="sc-group">{g}</div>
            {list.filter((c) => c.group === g).map((c) => (
              <div key={c.id} className="keys-row" role="row">
                <span className="sc-name">{c.label}<span className={`sc-kind is-${c.kind}`}>{c.kind}</span></span>
                {([0, 1] as const).map((slot) => {
                  const k = set.keys[c.id]?.[slot] ?? "";
                  return (
                    <button key={slot} type="button" className={`key-cap${k ? "" : " is-empty"}`} onClick={() => setPick({ id: c.id, slot })}
                      aria-label={`${c.label}: ${slot ? "second key" : "key"} ${k ? keyText(k) : "none"}. Click to change`}>{keyText(k)}</button>
                  );
                })}
              </div>
            ))}
          </div>
        ))}
        {!list.length && <p className="rule-help">Nothing matches.</p>}
      </div>
      <PieEditor tab={tab} set={set} setSet={setSet} onKey={(id, slot) => setPick({ id, slot })} />
      {pick && bindables(set).some((b) => b.id === pick.id) && (
        <KeyPicker set={set} cmd={bindables(set).find((b) => b.id === pick.id)!} slot={pick.slot}
          onPick={(k) => { setSet(withKey(set, pick.id, pick.slot, k)); setPick(null); }}
          onClose={() => setPick(null)} />
      )}
    </section>
  );
}

const ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];

/** The keyboard pop-up: used keys gray (naming what has them), Shift for the Shift + letter keys. */
function KeyPicker({ set, cmd, slot, onPick, onClose }: {
  set: ShortcutSet; cmd: Bindable; slot: 0 | 1; onPick: (k: KeyName) => void; onClose: () => void;
}) {
  const [shift, setShift] = useState(false);
  const [taken, setTaken] = useState<{ key: KeyName; by: string } | null>(null);
  const cur = set.keys[cmd.id]?.[slot] ?? "";
  const used = useMemo(() => {
    const m = new Map<KeyName, string>([...keysUsedWith(set, cmd.tab)].filter(([, c]) => c.id !== cmd.id).map(([k, c]) => [k, c.label]));
    // the manual nest move and turn keys come first on a sheet
    if (cmd.tab === "manual" || cmd.tab === "process" || cmd.tab === "job" || cmd.tab === "everywhere") {
      for (const pair of Object.values(loadKeys())) for (const k of pair) if (k && /^Key[A-Z]$/.test(k) && !m.has(k)) m.set(k, "a Manual nest move or turn key");
    }
    return m;
  }, [set, cmd]);
  const choose = (k: KeyName) => {
    const by = used.get(k);
    if (by && by.startsWith("a Manual nest")) { setTaken({ key: k, by }); return; }
    if (by && taken?.key !== k) { setTaken({ key: k, by }); return; }
    onPick(k);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key === "Shift") { setShift(true); return; }
      const k = keyOfEvent(e);
      if (k) { e.preventDefault(); e.stopPropagation(); choose(k); }
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === "Shift") setShift(false); };
    const onMouse = (e: MouseEvent) => { const k = keyOfMouse(e.button); if (k) { e.preventDefault(); e.stopPropagation(); choose(k); } };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    window.addEventListener("mousedown", onMouse, true);
    return () => { window.removeEventListener("keydown", onKey, true); window.removeEventListener("keyup", onUp, true); window.removeEventListener("mousedown", onMouse, true); };
  });
  const keyBtn = (k: KeyName, text: string, wide = false) => {
    const by = used.get(k);
    return (
      <button key={k} type="button" className={`kb-key${wide ? " is-wide" : ""}${by ? " is-used" : ""}${k === cur ? " is-cur" : ""}${taken?.key === k ? " is-ask" : ""}`}
        title={by ? `${text}: ${by}` : k === cur ? `${text}: this one's key now` : text} aria-label={by ? `${text}, used by ${by}` : text}
        onClick={() => choose(k)}>{text}</button>
    );
  };
  return (
    <div className="dlg-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dlg kb-dlg" role="dialog" aria-modal="true" aria-labelledby="kb-title">
        <header className="dlg-head">
          <div className="dlg-title"><h2 id="kb-title">{slot ? "Second key" : "Key"} for {cmd.label}</h2></div>
        </header>
        <div className="kb-body">
          <p className="rule-help">Press a letter, Shift + a letter or a side mouse button, or click a key. Gray keys are used by another tool or action
            where this one works too: point at one to see which.</p>
          <div className="kb" aria-label="Keyboard">
            {ROWS.map((r, i) => (
              <div key={r} className={`kb-row kb-row-${i}`}>
                {i === 2 && <button type="button" className={`kb-key is-shift${shift ? " is-on" : ""}`} aria-pressed={shift} onClick={() => setShift(!shift)}>Shift</button>}
                {[...r].map((ch) => keyBtn(`${shift ? "Shift+" : ""}Key${ch}`, shift ? `Shift+${ch}` : ch))}
              </div>
            ))}
            <div className="kb-row kb-mouse">
              {keyBtn("Mouse4", "Mouse 4", true)}
              {keyBtn("Mouse5", "Mouse 5", true)}
            </div>
          </div>
          {taken && (
            <p className={`tech-msg${taken.by.startsWith("a Manual nest") ? " is-bad" : ""}`} role="status">
              {taken.by.startsWith("a Manual nest")
                ? <><b>{keyText(taken.key)}</b> is {taken.by} (Shortcuts below): change that first.</>
                : <><b>{keyText(taken.key)}</b> is the key of <b>{taken.by}</b>. Click or press it again to use it here ({taken.by} loses it).</>}
            </p>
          )}
        </div>
        <footer className="dlg-foot">
          <span className="kb-now">Now: <b>{cur ? keyText(cur) : "none"}</b></span>
          <span className="sc-grow" />
          {cur && <button type="button" className="btn btn-plain" onClick={() => onPick("")}>No key</button>}
          <button type="button" className="btn btn-plain" onClick={onClose} autoFocus>Cancel</button>
        </footer>
      </div>
    </div>
  );
}

const SLOT_NAMES = ["top", "upper right", "lower right", "bottom", "lower left", "upper left"];

/** The pies of a tab: each drawn as it opens, with its name, color, keys and six slots to fill. */
function PieEditor({ tab, set, setSet, onKey }: {
  tab: KeyTab; set: ShortcutSet; setSet: (s: ShortcutSet) => void; onKey: (id: string, slot: 0 | 1) => void;
}) {
  const iconOf = useIconOf();
  const pies = set.pies.filter((p) => p.tab === tab);
  const add = (kind: Pie["kind"]) => {
    const p: Pie = { id: `p${Date.now().toString(36)}`, name: kind === "action" ? "Actions" : "My tools", kind, tab,
      color: kind === "action" ? "orange" : (["blue", "green", "plum", "brown", "yellow", "red"] as const)[pies.length % 6], slots: ["", "", "", "", "", ""] };
    setSet(withPie(set, p));
  };
  return (
    <div className="pie-ed">
      <div className="sc-top">
        <h4>Pies</h4>
        <span className="sc-grow" />
        {tab !== "everywhere" && <button type="button" className="btn btn-plain sc-reset" onClick={() => add("tool")}>New tool pie</button>}
        <button type="button" className="btn btn-plain sc-reset" onClick={() => add("action")}>New action pie</button>
      </div>
      <p className="rule-help">A pie opens round the pointer: hold its key, point at a slot and let go, or tap the key and click a slot (1 to 6 take a slot too, Esc closes).
        A <b>tool pie</b> holds this screen&apos;s tool buttons; an <b>action pie</b> holds actions done at once, from any screen, grayed where they can&apos;t run.
        {tab === "everywhere" ? " An action pie made here opens on every screen." : " For an action pie on every screen, make it on the Everywhere tab."}
        {" "}A right click on a tool&apos;s button pins it into a pie.</p>
      {!pies.length && <p className="rule-help">No pies here yet.</p>}
      <div className="pie-cards">
        {pies.map((p) => {
          const fits = COMMANDS.filter((c) => fitsPie(p, c));
          const groups = [...new Set(fits.map((c) => (p.kind === "action" ? `${KEY_TABS.find((t) => t.id === c.tab)?.label}` : c.group)))];
          const set2 = (q: Partial<Pie>) => setSet(withPie(set, { ...p, ...q }));
          return (
            <div key={p.id} className="pie-card">
              <div className="pie-card-view">
                <PieMenu preview pie={p} x={0} y={0} hot={-1} reasons={p.slots.map(() => null)} iconOf={iconOf} keys={(set.keys[pieKeyId(p)] ?? []).filter(Boolean)} />
              </div>
              <div className="pie-form">
                <div className="pie-form-row">
                  <input className="field pie-name-in" value={p.name} maxLength={30} aria-label="Pie name" onChange={(e) => set2({ name: e.target.value })} />
                  <span className={`sc-kind is-${p.kind}`}>{p.kind} pie</span>
                </div>
                <div className="pie-form-row">
                  <span className="pie-form-label">Key</span>
                  {([0, 1] as const).map((slot) => {
                    const k = set.keys[pieKeyId(p)]?.[slot] ?? "";
                    return <button key={slot} type="button" className={`key-cap${k ? "" : " is-empty"}`} onClick={() => onKey(pieKeyId(p), slot)}
                      aria-label={`${p.name} pie: ${slot ? "second key" : "key"} ${k ? keyText(k) : "none"}. Click to change`}>{keyText(k)}</button>;
                  })}
                  <span className="pie-colors" role="radiogroup" aria-label="Color">
                    {(Object.keys(PIE_COLORS) as PieColor[]).map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={p.color === c} aria-label={PIE_COLORS[c].label} title={PIE_COLORS[c].label}
                        className={`pie-swatch${p.color === c ? " is-on" : ""}`} style={{ background: PIE_COLORS[c].c }} onClick={() => set2({ color: c })} />
                    ))}
                  </span>
                </div>
                {p.slots.map((id, i) => (
                  <label key={i} className="pie-form-row pie-slot-row">
                    <span className="pie-form-label">{i + 1} <small>{SLOT_NAMES[i]}</small></span>
                    <select className="field" value={id} onChange={(e) => {
                      const slots = p.slots.map((x) => (x === e.target.value ? "" : x));
                      slots[i] = e.target.value;
                      set2({ slots });
                    }}>
                      <option value="">Empty</option>
                      {groups.map((g) => (
                        <optgroup key={g} label={g}>
                          {fits.filter((c) => (p.kind === "action" ? KEY_TABS.find((t) => t.id === c.tab)?.label : c.group) === g)
                            .map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                ))}
                <div className="pie-form-row">
                  <span className="sc-grow" />
                  <button type="button" className="btn btn-plain sc-reset" onClick={() => setSet(withoutPie(set, p.id))}>Delete pie</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
