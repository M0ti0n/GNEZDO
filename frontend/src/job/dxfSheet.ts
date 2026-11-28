// A stock sheet from a DXF file (a remnant drawn in CAD): its size and shape. Used by the STOCK panel
// (Add from DXF) and Manual nest's Add sheet (ADD FROM DXF).
import { readDrawingFile } from "../import/drawingFile";
import { boxOf, checkGeometry, union, type Entity } from "../import/geometry";
import { loopPoints } from "../import/toPart";
import { fitsMachine, rotateSheet, type StockSheet } from "./stock";
import { hypot } from "./detMath";

export type DxfSheet =
  | { ok: true; sheet: StockSheet; turned: boolean }
  | { ok: false; tooBig?: { l: number; w: number }; message: string };

/**
 * The file's sheet on top of `base` (material, gaps...): size from its extents, its own shape when it
 * is not a plain rectangle; turned 90° when it fits the machine only that way.
 */
export async function sheetFromDxf(f: File, base: StockSheet): Promise<DxfSheet> {
  try {
    const { drawing } = await readDrawingFile(f);
    if (!drawing.entities.length) return { ok: false, message: `${f.name}: no lines to take the sheet size from` };
    const b = drawing.entities.map(boxOf).reduce(union);
    const r = (v: number) => Math.round(v * 10) / 10;
    const l = r(b.maxX - b.minX), w = r(b.maxY - b.minY);
    const turn = !fitsMachine(l, w) && fitsMachine(w, l);
    if (!fitsMachine(l, w) && !turn) return { ok: false, tooBig: { l, w }, message: `${f.name} is ${l} × ${w} mm: bigger than the machine can cut` };
    let sheet: StockSheet = {
      ...base, source: "dxf", remnant: undefined, lengthMm: l, widthMm: w, qty: 1, unlimited: false,
      fileName: f.name.replace(/\.(dxf|dwg|svg)$/i, ""), outline: dxfOutline(drawing.entities, b), original: undefined,
    };
    if (turn) {
      sheet = rotateSheet(sheet);
      sheet = { ...sheet, original: { lengthMm: sheet.lengthMm, widthMm: sheet.widthMm, outline: sheet.outline } };
    }
    return { ok: true, sheet, turned: turn };
  } catch (e) {
    return { ok: false, message: `${f.name}: ${(e as Error).message}` };
  }
}

/**
 * A DXF sheet's own shape: its closed contours, mm, y down from the top-left of its extents; the
 * largest is the outline, the others holes. Null for a plain rectangle (the size says it all).
 */
export function dxfOutline(entities: Entity[], b: { minX: number; minY: number; maxX: number; maxY: number }, keepRect = false): [number, number][][] | undefined {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const area = (p: { x: number; y: number }[]) => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q.x * r.y - r.x * q.y; }, 0)) / 2;
  const loops = checkGeometry(entities.map((e) => ({ ...e, role: "cut" as const }))).contours
    .filter((c) => c.closed).map((c) => loopPoints(c, byId)).filter((p) => p.length > 2)
    .sort((a, c) => area(c) - area(a));
  if (!loops.length) return undefined;
  const r = (v: number) => Math.round(v * 100) / 100;
  // no point twice in a row, and not the first again at the end (rounding can make two equal):
  // the nesting engine refuses a sheet with a zero-length edge
  const clean = (lp: [number, number][]) => {
    const q: [number, number][] = [];
    for (const p of lp) if (!q.length || hypot(p[0] - q[q.length - 1][0], p[1] - q[q.length - 1][1]) > 0.01) q.push(p);
    while (q.length > 2 && hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) <= 0.01) q.pop();
    // a line is drawn in pieces (points along it): its middle points go, a rectangle is 4 corners again
    for (let i = 0; q.length > 3 && i < q.length;) {
      const a = q[(i + q.length - 1) % q.length], p = q[i], c = q[(i + 1) % q.length];
      const l = hypot(c[0] - a[0], c[1] - a[1]);
      const off = l > 0 ? Math.abs((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])) / l : 0;
      const between = (p[0] - a[0]) * (c[0] - a[0]) + (p[1] - a[1]) * (c[1] - a[1]) > 0 && (p[0] - c[0]) * (a[0] - c[0]) + (p[1] - c[1]) * (a[1] - c[1]) > 0;
      if (off < 0.02 && between) q.splice(i, 1); else i++;
    }
    return q;
  };
  const out = loops.map((p) => clean(p.map((q) => [r(q.x - b.minX), r(b.maxY - q.y)] as [number, number]))).filter((lp) => lp.length > 2);
  if (!out.length) return undefined;
  if (keepRect) return out;
  const rect = out.length === 1 && out[0].length === 4 && area(loops[0]) >= 0.999 * (b.maxX - b.minX) * (b.maxY - b.minY);
  return rect ? undefined : out;
}
