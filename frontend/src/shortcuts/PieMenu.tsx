import type { ReactNode } from "react";
import { PIE_COLORS, keyText, type KeyName, type Pie } from "./bindings";
import { commandById } from "./commands";

/**
 * A pie menu: six slots round the pointer, the strip's own buttons a bit smaller. Held, the slot the
 * pointer points to is taken when the key is let go; tapped, it stays open for a click (Esc, a click
 * outside or the key again closes it). A slot that can't run here is gray, its reason shown below.
 */

export const PIE_R0 = 43;
export const PIE_R1 = 133;
const GAP = 3;
const W = 2 * PIE_R1 + 34;

/** The slot (0-5, clockwise from the top) a pointer at dx, dy from the middle points to; -1 in the middle. */
export function slotAt(dx: number, dy: number): number {
  if (Math.hypot(dx, dy) < PIE_R0 - 4) return -1;
  const a = (Math.atan2(dy, dx) * 180) / Math.PI + 90;   // 0 = up, clockwise
  return ((Math.round(a / 60) % 6) + 6) % 6;
}

/** Where a pie opens: at the pointer, kept on the screen. */
export function pieCenter(x: number, y: number): { x: number; y: number } {
  const h = W / 2;
  return { x: Math.min(Math.max(x, h), Math.max(h, window.innerWidth - h)), y: Math.min(Math.max(y, h), Math.max(h, window.innerHeight - h)) };
}

const pt = (r: number, a: number): [number, number] => [W / 2 + r * Math.cos((a * Math.PI) / 180), W / 2 + r * Math.sin((a * Math.PI) / 180)];
function sector(i: number): string {
  const mid = -90 + i * 60, a = mid - 30, b = mid + 30;
  // the gap is the same width all along: each edge shifted by GAP/2 sideways
  const d0 = ((GAP / 2 / PIE_R0) * 180) / Math.PI, d1 = ((GAP / 2 / PIE_R1) * 180) / Math.PI;
  const [x1, y1] = pt(PIE_R1, a + d1), [x2, y2] = pt(PIE_R1, b - d1), [x3, y3] = pt(PIE_R0, b - d0), [x4, y4] = pt(PIE_R0, a + d0);
  return `M${x1} ${y1}A${PIE_R1} ${PIE_R1} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${PIE_R0} ${PIE_R0} 0 0 0 ${x4} ${y4}Z`;
}

const Bolt = ({ size, color }: { size: number; color: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2 4.5 13.5h6.5L9.5 22l10-12.5H13z" fill={color} /></svg>
);

export function PieMenu({ pie, x, y, keys, hot, reasons, iconOf, onPick, preview }: {
  pie: Pie;
  /** the middle, on the screen (fixed) */
  x: number; y: number;
  keys: KeyName[];
  /** the slot pointed at (-1: none) */
  hot: number;
  /** per slot: why it can't run here (null: it can) */
  reasons: (string | null)[];
  iconOf: (id: string) => ReactNode;
  onPick?: (slot: number) => void;
  /** drawn in place (the settings), not over the page */
  preview?: boolean;
}) {
  const t = PIE_COLORS[pie.color];
  const action = pie.kind === "action";
  const hotCmd = hot >= 0 ? commandById.get(pie.slots[hot]) : undefined;
  const hotWhy = hot >= 0 ? reasons[hot] : null;
  return (
    <div className={`pie${preview ? " is-preview" : ""}`} role="menu" aria-label={`${pie.name} pie`}
      style={preview ? { width: W, height: W } : { left: x - W / 2, top: y - W / 2, width: W, height: W }}>
      <svg className="pie-svg" width={W} height={W} aria-hidden="true">
        {pie.slots.map((id, i) => {
          const empty = !id, gray = !empty && !!reasons[i], on = hot === i;
          return (
            <path key={i} d={sector(i)} fill={on ? (gray ? "#eef1f1" : t.tint) : empty ? "rgba(255,255,255,.82)" : gray ? "#f3f5f5" : "#fff"}
              stroke={empty ? "#b9c8c8" : gray ? "#b9c8c8" : t.c} strokeWidth={on ? 3 : 1.5} strokeDasharray={empty ? "6 5" : undefined} />
          );
        })}
        <circle cx={W / 2} cy={W / 2} r={PIE_R0 - 7} fill={action ? t.c : "#fff"} stroke={t.c} strokeWidth={3} />
      </svg>
      <div className="pie-mid" style={{ color: action ? "#fff" : t.ink }}>
        <span className="pie-caps">
          {action && <Bolt size={15} color="#fff" />}
          {keys.slice(0, action ? 1 : 2).map((k, i) => (
            <span key={k} className={`pie-cap${i ? " is-small" : ""}`} style={{ borderColor: t.c }}>{keyText(k)}</span>
          ))}
        </span>
        <span className="pie-name">{pie.name}</span>
      </div>
      {pie.slots.map((id, i) => {
        const c = commandById.get(id);
        const [sx, sy] = pt((PIE_R0 + PIE_R1) / 2 + 2, -90 + i * 60);
        const gray = !!c && !!reasons[i];
        return (
          <button key={i} type="button" role="menuitem" tabIndex={-1} className={`pie-slot${c ? "" : " is-empty"}${gray ? " is-gray" : ""}${hot === i ? " is-hot" : ""}`}
            style={{ left: sx - 38, top: sy - 34 }} aria-disabled={!c || gray} aria-label={c ? (gray ? `${c.label}: ${reasons[i]}` : c.label) : "Empty"}
            onMouseDown={(e) => { if (e.button === 0) { e.preventDefault(); e.stopPropagation(); onPick?.(i); } }}>
            <span className="pie-tile">
              {c ? <span className="pie-ico">{iconOf(id)}</span> : <span className="pie-plus">+</span>}
              {c && action && <span className="pie-bolt" style={{ background: t.c }}><Bolt size={11} color="#fff" /></span>}
            </span>
            <span className="pie-label">{c ? c.label.replace(/ \(.*\)$/, "") : "Empty"}</span>
          </button>
        );
      })}
      {!preview && hotCmd && hotWhy && <div className="pie-why" role="status"><b>{hotCmd.label.replace(/ \(.*\)$/, "")}</b>: {hotWhy}</div>}
    </div>
  );
}
