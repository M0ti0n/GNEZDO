// Import 2D → MARKINGS: ready-made marks traced (engraved) on the part, each with an optional annotation
// beside it. Click where it goes, then pick the marking, type the annotation, pick the size.
//
// The shapes are the shop's own marking blocks (lines, mm, drawn from 0,0 at the lower left), at their
// MEDIUM size; SMALL is half of it, BIG twice. The annotation's letters follow the size.

import { pointsAlong, type Entity, type Pt, type Role } from "./geometry";
import { textLines, textWidth } from "./singleLine";
import { hypot } from "../job/detMath";

type Seg = [number, number, number, number];

/** The Part name marking's id: its text is the part's name. */
export const NAME_MARK = "name";

export interface MarkingShape {
  id: string;
  label: string;
  /** its box at MEDIUM [mm] */
  w: number;
  h: number;
  lines: Seg[];
}

export const MARKINGS: MarkingShape[] = [
  { id: "u", label: "U", w: 12, h: 7, lines: [[0, 7, 0, 0], [0, 0, 12, 0], [12, 0, 12, 7]] },
  { id: "v", label: "V", w: 12, h: 6, lines: [[0, 6, 6, 0], [12, 6, 6, 0]] },
  { id: "plus", label: "Cross +", w: 12, h: 12, lines: [[12, 6, 0, 6], [6, 0, 6, 12]] },
  { id: "x", label: "Cross ×", w: 8.485, h: 8.485, lines: [[8.485, 8.485, 0, 0], [8.485, 0, 0, 8.485]] },
  {
    id: "octagon", label: "Octagon /", w: 12, h: 12, lines: [
      [0, 0, 12, 12], [10.469, 9.781, 10.469, 2.219], [1.531, 9.781, 1.531, 2.219], [3.75, 12, 1.531, 9.781],
      [3.75, 0, 1.531, 2.219], [8.25, 12, 10.469, 9.781], [8.25, 0, 10.469, 2.219], [3.75, 12, 8.25, 12], [3.75, 0, 8.25, 0],
    ],
  },
  // the part's name itself, traced, centered on the place (no annotation step)
  { id: NAME_MARK, label: "Part name", w: 0, h: 0, lines: [] },
];

export type MarkSize = "small" | "medium" | "big";
export const MARK_SIZES: { id: MarkSize; label: string; k: number }[] = [
  { id: "small", label: "SMALL", k: 0.5 },
  { id: "medium", label: "MEDIUM", k: 1 },
  { id: "big", label: "BIG", k: 2 },
];
const kOf = (s: MarkSize) => MARK_SIZES.find((x) => x.id === s)?.k ?? 1;

/** The annotation's letter height at MEDIUM [mm] (SMALL half, BIG twice), and its gap from the marking. */
export const MARK_TEXT_MM = 7;
const GAP_MM = 3;

/** A marking's lines and its annotation's strokes, centered on `at` (the text to its right), in mm. */
export function markingStrokes(shape: MarkingShape, at: Pt, size: MarkSize, text: string): [number, number][][] {
  const k = kOf(size);
  if (shape.id === NAME_MARK) {
    const t = text.trim();
    return t ? textLines(t, { at: [at.x - textWidth(t, MARK_TEXT_MM * k) / 2, at.y], capMm: MARK_TEXT_MM * k, valign: "middle" }) : [];
  }
  const x0 = at.x - (shape.w * k) / 2, y0 = at.y - (shape.h * k) / 2;
  const out: [number, number][][] = shape.lines.map(([ax, ay, bx, by]) => [[x0 + ax * k, y0 + ay * k], [x0 + bx * k, y0 + by * k]]);
  const t = text.trim();
  if (t) out.push(...textLines(t, { at: [at.x + (shape.w * k) / 2 + GAP_MM * k, at.y], capMm: MARK_TEXT_MM * k, valign: "middle" }));
  return out;
}

/** How wide the marking and its annotation are together [mm] (for the preview). */
export const markingWidth = (shape: MarkingShape, size: MarkSize, text: string) =>
  shape.id === NAME_MARK ? textWidth(text.trim(), MARK_TEXT_MM * kOf(size))
    : kOf(size) * (shape.w + (text.trim() ? GAP_MM : 0)) + (text.trim() ? textWidth(text.trim(), MARK_TEXT_MM * kOf(size)) : 0);

/** The marking as lines of the drawing: traced (engraved). */
export function markingEntities(shape: MarkingShape, at: Pt, size: MarkSize, text: string, newId: () => string): Entity[] {
  const role: Role = "trace";
  return markingStrokes(shape, at, size, text).flatMap((pl) => pl.slice(1).flatMap((q, i): Entity[] =>
    hypot(q[0] - pl[i][0], q[1] - pl[i][1]) > 1e-6
      ? [{ id: newId(), kind: "line", a: { x: pl[i][0], y: pl[i][1] }, b: { x: q[0], y: q[1] }, role }]
      : []));
}

/** A small picture of the shape for its button: an SVG path in a 0..1 box (y down), centered. */
export function markingIconPath(shape: MarkingShape): string {
  const s = 1 / Math.max(shape.w, shape.h);
  const ox = (1 - shape.w * s) / 2, oy = (1 - shape.h * s) / 2;
  const f = (v: number) => Math.round(v * 1000) / 1000;
  return shape.lines.map(([ax, ay, bx, by]) =>
    `M${f(ox + ax * s)} ${f(1 - (oy + ay * s))}L${f(ox + bx * s)} ${f(1 - (oy + by * s))}`).join("");
}

// the last marking and size, for the next one
const PREFS = "gnezdo.markings";
export function loadMarkPrefs(): { shape: string; size: MarkSize } {
  try {
    const o = JSON.parse(localStorage.getItem(PREFS) ?? "null") as { shape?: string; size?: MarkSize } | null;
    return { shape: MARKINGS.some((m) => m.id === o?.shape) ? o!.shape! : MARKINGS[0].id, size: MARK_SIZES.some((x) => x.id === o?.size) ? o!.size! : "medium" };
  } catch { return { shape: MARKINGS[0].id, size: "medium" }; }
}
export function saveMarkPrefs(p: { shape: string; size: MarkSize }) {
  try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* not kept */ }
}

/** Entity ids of a part name marking start with this (an automatic one is not added twice). */
export const NAME_ID = "nm";

/** Import 2D → TEXT: its lines' ids. */
export const TEXT_ID = "tx";

/** Lines of text: a Part name (placed by hand or on new parts) or TEXT. They don't stop a part being mirrored,
 *  because a mirrored part gets its text flipped back where it lands (nameSpans). Markings (and their
 *  annotations) do: a hole or bend mark on the wrong side is wrong. */
export const isNameLine = (e: Pick<Entity, "id">) => e.id.startsWith(NAME_ID) || e.id.startsWith(TEXT_ID);

/**
 * The Part name and TEXT lines among these entities, each with the x range of its name (or text): the lines of one name lie
 * within about a letter height of each other (a space between words included), so two names on one part
 * stay apart. The letter height is the tallest line's: a name is drawn as many short lines (an underscore, a
 * curve's piece), and a gap measured by those alone split one name in pieces that then swapped places. A mirrored part draws each name's lines flipped across that range (x -> x0 + x1 - x): the
 * part's mirror then turns them back, so the name reads at the mirrored spot, in the same box.
 */
export function nameSpans(entities: Entity[]): Map<string, [number, number]> {
  const names = entities.filter(isNameLine).map((e) => {
    const pts = pointsAlong(e);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { id: e.id, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  const tol = 1.2 * Math.max(1, ...names.map((n) => n.y1 - n.y0));
  const up = names.map((_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = names[i], b = names[j];
    const dx = Math.max(0, b.x0 - a.x1, a.x0 - b.x1), dy = Math.max(0, b.y0 - a.y1, a.y0 - b.y1);
    if (dx <= tol && dy <= tol) up[root(i)] = root(j);
  }
  const span = new Map<number, [number, number]>();
  names.forEach((n, i) => { const r = root(i), s = span.get(r); span.set(r, s ? [Math.min(s[0], n.x0), Math.max(s[1], n.x1)] : [n.x0, n.x1]); });
  return new Map(names.map((n, i) => [n.id, span.get(root(i))!]));
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-12) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
};
const segHitsRect = (a: Pt, b: Pt, r: Rect) =>
  (a.x >= r.x0 && a.x <= r.x1 && a.y >= r.y0 && a.y <= r.y1) || (b.x >= r.x0 && b.x <= r.x1 && b.y >= r.y0 && b.y <= r.y1)
  || cross(a.x, a.y, b.x, b.y, r.x0, r.y0, r.x1, r.y0) || cross(a.x, a.y, b.x, b.y, r.x1, r.y0, r.x1, r.y1)
  || cross(a.x, a.y, b.x, b.y, r.x1, r.y1, r.x0, r.y1) || cross(a.x, a.y, b.x, b.y, r.x0, r.y1, r.x0, r.y0);
const inside = (p: Pt, poly: Pt[]) => {
  let n = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) n = !n;
  }
  return n;
};

/**
 * Settings -> Import rules -> Part name marking: where the part's name fits on the part, as a part name
 * marking (traced). In the material: inside the outline, clear of every hole and of the lines already traced,
 * with a margin; MEDIUM letters, else SMALL; as near the middle of the part (or the corner chosen) as it goes. None: the name does
 * not fit anywhere (or the part has no closed outline).
 */
/** Where on the part the name goes (Settings -> Import rules): as near this point of the part's box as it fits. */
export type NameAt = "middle" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
export const NAME_ATS: { id: NameAt; label: string }[] = [
  { id: "top-left", label: "Top left" }, { id: "top-right", label: "Top right" }, { id: "middle", label: "Middle" },
  { id: "bottom-left", label: "Bottom left" }, { id: "bottom-right", label: "Bottom right" },
];

/** If the name does not fit at the first choice: another place, or anywhere on the part, or no name. */
export type NameAt2 = NameAt | "anywhere" | "nowhere";

export function placeName(name: string, outer: Pt[], holes: Pt[][], traced: [Pt, Pt][], near: NameAt = "middle",
  opt: { second?: NameAt2; bigFromMm?: number } = {}): { at: Pt; size: MarkSize } | null {
  const t = name.trim();
  if (!t || outer.length < 3) return null;
  const second = opt.second ?? "anywhere";
  const xs = outer.map((p) => p.x), ys = outer.map((p) => p.y);
  const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  const W = bx1 - bx0, H = by1 - by0, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
  // the point of a place: the middle of the part's box, or one of its corners (y up: top = max y)
  const pointOf = (a: NameAt) => ({
    x: a.endsWith("left") ? bx0 : a.endsWith("right") ? bx1 : cx,
    y: a.startsWith("top") ? by1 : a.startsWith("bottom") ? by0 : cy,
  });
  // the area of a place: a corner's quarter of the box, the middle half for Middle
  const inArea = (a: NameAt, p: Pt) => a === "middle" ? Math.abs(p.x - cx) <= W / 4 && Math.abs(p.y - cy) <= H / 4
    : (a.endsWith("left") ? p.x <= cx : p.x >= cx) && (a.startsWith("top") ? p.y >= cy : p.y <= cy);
  const edges: [Pt, Pt][] = [...[outer, ...holes].flatMap((l) => l.map((p, i): [Pt, Pt] => [p, l[(i + 1) % l.length]])), ...traced];
  const edgeBox = edges.map(([a, b]) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }));
  /** the free spot nearest `to` for letters of `size` (only in the area of `area`, when given) */
  const search = (size: MarkSize, to: Pt, area?: NameAt): Pt | null => {
    // the margin: clear of the edges and holes by most of a letter's height (at least 3 mm)
    const cap = MARK_TEXT_MM * kOf(size), w = textWidth(t, cap), h = cap * 1.3, m = Math.max(3, cap * 0.7);
    if (w + 2 * m > W || h + 2 * m > H) return null;
    const step = Math.max(1, Math.min(w, h) / 3, Math.max(W, H) / 80);
    // the places nearest first: the first that is free is the one (a part with thousands of edges stays quick)
    const cand: { x: number; y: number; d: number }[] = [];
    for (let y = by0 + h / 2 + m; y <= by1 - h / 2 - m + 1e-9; y += step) {
      for (let x = bx0 + w / 2 + m; x <= bx1 - w / 2 - m + 1e-9; x += step) {
        // a corner: the whole name in that quarter; the middle: its centre in the middle area
        const ok = !area || (area === "middle" ? inArea(area, { x, y })
          : inArea(area, { x: x - w / 2, y: y - h / 2 }) && inArea(area, { x: x + w / 2, y: y + h / 2 }));
        if (ok) cand.push({ x, y, d: (x - to.x) ** 2 + (y - to.y) ** 2 });
      }
    }
    cand.sort((a, b) => a.d - b.d);
    for (const { x, y } of cand) {
      const r: Rect = { x0: x - w / 2 - m, y0: y - h / 2 - m, x1: x + w / 2 + m, y1: y + h / 2 + m };
      if (!inside({ x, y }, outer) || holes.some((hl) => inside({ x, y }, hl))) continue;
      if (edgeBox.some((b, i) => b.x1 >= r.x0 && b.x0 <= r.x1 && b.y1 >= r.y0 && b.y0 <= r.y1 && segHitsRect(edges[i][0], edges[i][1], r))) continue;
      return { x, y };
    }
    return null;
  };
  // BIG letters on a big part (its shorter side from bigFromMm), else MEDIUM; SMALL last. Bigger letters before
  // the place: BIG at the first choice, BIG at the second, then MEDIUM at the first ...
  const sizes: MarkSize[] = Math.min(W, H) >= (opt.bigFromMm ?? Infinity) ? ["big", "medium", "small"] : ["medium", "small"];
  const areas: NameAt[] = [near, ...(second !== "anywhere" && second !== "nowhere" && second !== near ? [second] : [])];
  for (const size of sizes) {
    for (const a of areas) { const at = search(size, pointOf(a), a); if (at) return { at, size }; }
    // Anywhere: the free spot nearest the first choice, wherever it is, before smaller letters
    if (second === "anywhere") { const at = search(size, pointOf(near)); if (at) return { at, size }; }
  }
  return null;
}
