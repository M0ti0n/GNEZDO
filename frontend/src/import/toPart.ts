import type { Aid } from "./draw";
import type { SavePart } from "../api/api";
import { buildContours, checkGeometry, commonLineIds, endsOf, pointsAlong, roleOf, type Contour, type Drawing, type Entity, type Pt } from "./geometry";
import { hypot } from "../job/detMath";
import { MARKINGS, NAME_ID, NAME_MARK, markingEntities, placeName, type NameAt, type NameAt2 } from "./markings";

const TOL = 0.01;
const near = (a: Pt, b: Pt) => hypot(a.x - b.x, a.y - b.y) <= TOL;

/** Points of a closed contour in order around it (entities may be drawn in any direction). */
export function loopPoints(c: Contour, byId: Map<string, Entity>): Pt[] {
  const left = c.entityIds.map((id) => byId.get(id)!);
  const first = left.shift()!;
  const pts = pointsAlong(first);
  if (first.kind === "circle") return pts;
  while (left.length) {
    const end = pts[pts.length - 1];
    const i = left.findIndex((e) => { const ends = endsOf(e); return !!ends && (near(ends[0], end) || near(ends[1], end)); });
    if (i < 0) break;
    const e = left.splice(i, 1)[0];
    const p = pointsAlong(e);
    if (!near(p[0], end)) p.reverse();
    pts.push(...p.slice(1));
  }
  return pts;
}

/** Entity ids of a chain in order from one end to the other (a loop: around it). */
function orderChain(c: Contour, byId: Map<string, Entity>): string[] {
  const left = [...c.entityIds];
  if (left.length < 2) return left;
  // start at an entity that has a loose end, so the chain is walked end to end
  const startEnd = c.openEnds[0];
  let i = startEnd ? left.findIndex((id) => { const en = endsOf(byId.get(id)!); return !!en && (near(en[0], startEnd) || near(en[1], startEnd)); }) : 0;
  if (i < 0) i = 0;
  const first = left.splice(i, 1)[0];
  const order = [first];
  const fe = endsOf(byId.get(first)!)!;
  let end = startEnd && near(fe[0], startEnd) ? fe[1] : startEnd && near(fe[1], startEnd) ? fe[0] : fe[1];
  while (left.length) {
    const j = left.findIndex((id) => { const en = endsOf(byId.get(id)!); return !!en && (near(en[0], end) || near(en[1], end)); });
    if (j < 0) { order.push(...left); break; }   // a branch: the rest keeps drawing order
    const id = left.splice(j, 1)[0];
    const en = endsOf(byId.get(id)!)!;
    end = near(en[0], end) ? en[1] : en[0];
    order.push(id);
  }
  return order;
}

/**
 * What path generation does with the part's lines. Saved inside Part.Geometry, next to the lines.
 *   cut      closed cutting contour; lead-in / lead-out from the technology table. slow = marked as
 *            a hole: machines and post processors that can, cut it at a slower speed. common = its
 *            the outline's straight lines that may be common cut (all but those left out)
 *   openCut  connected open cut lines cut in one go, on the inside of the contour; no lead-in and
 *            no lead-out: piercing is exactly at one end of the chain. Which end, and the direction,
 *            is decided by the cut order rules when the part is placed on a sheet.
 *   engrave  tracing: a separate operation (engraving), not cut through; order and direction are
 *            chosen by path generation for the shortest travel.
 */
export type Operation =
  | { op: "cut"; entityIds: string[]; outer: boolean; slow: boolean; common?: string[] }
  | { op: "openCut"; entityIds: string[]; closed: boolean; ends: Pt[]; leadInMm: 0; leadOutMm: 0; start: "cutOrder" }
  | { op: "engrave"; entityIds: string[] };

/** Saved geometry of a part (Part.Geometry, JSON). Version 1 was the bare entity list. */
export interface PartGeometryJson {
  format: "gnezdo-part";
  version: 2;
  units: "mm";
  entities: Entity[];
  operations: Operation[];
  /** the part's surface: grain direction in this drawing, protective foil / finish on the top side */
  marks?: SurfaceMarks;
  /** aid lines and dimensions: only for editing on the importer canvas (never cut or nested) */
  aids?: Aid[];
}

export interface SurfaceMarks { grain?: "x" | "y"; foil?: boolean }

export function operationsOf(entities: Entity[]): Operation[] {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const of = (role: string) => buildContours(entities.filter((e) => roleOf(e) === role));
  const ops: Operation[] = [];
  // cutting contours come from the geometry check, which also finds the outside contour; the outline's
  // straight lines but those left out may be common cut (when the part's Common cut is ticked)
  const shared = commonLineIds(entities);
  for (const c of checkGeometry(entities).contours) {
    if (!c.closed) continue;
    const common = c.outer ? c.entityIds.filter((id) => shared.has(id)) : [];
    ops.push({ op: "cut", entityIds: orderChain(c, byId), outer: c.outer, slow: c.entityIds.some((id) => byId.get(id)?.slow), ...(common.length ? { common } : {}) });
  }
  for (const c of of("openCut")) {
    ops.push({ op: "openCut", entityIds: orderChain(c, byId), closed: c.closed, ends: c.openEnds, leadInMm: 0, leadOutMm: 0, start: "cutOrder" });
  }
  for (const c of of("trace")) ops.push({ op: "engrave", entityIds: orderChain(c, byId) });
  return ops;
}

const shoelace = (p: Pt[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;

/** Library fields of a checked drawing: size, net area, outline for thumbnails, geometry. */
export function partGeometry(d: Drawing, marks?: SurfaceMarks): Pick<SavePart, "widthMm" | "heightMm" | "areaMm2" | "outlinePath" | "engraved" | "geometry"> {
  const report = checkGeometry(d.entities);
  const byId = new Map(d.entities.map((e) => [e.id, e]));
  const loops = report.contours.filter((c) => c.closed).map((c) => ({ c, pts: loopPoints(c, byId) }));
  const outer = loops.find((l) => l.c.outer);
  const box = outer?.c.box ?? report.box;
  const area = outer ? shoelace(outer.pts) - loops.filter((l) => !l.c.outer).reduce((s, l) => s + shoelace(l.pts), 0) : 0;

  // thumbnails: y down, origin at the top-left corner of the part
  const f = (n: number) => +n.toFixed(2);
  const outlinePath = loops
    .map((l) => l.pts.map((p, i) => `${i ? "L" : "M"}${f(p.x - box.minX)} ${f(box.maxY - p.y)}`).join("") + "Z")
    .join(" ");

  return {
    widthMm: f(box.maxX - box.minX),
    heightMm: f(box.maxY - box.minY),
    areaMm2: Math.round(area),
    outlinePath,
    engraved: d.entities.some((e) => roleOf(e) === "trace"),
    geometry: JSON.stringify(geometryJson(d, marks)),
  };
}

export function geometryJson(d: Drawing, marks?: SurfaceMarks): PartGeometryJson {
  const entities = d.entities.map((e) => ({ ...e, role: roleOf(e) }));
  const m = marks && (marks.grain || marks.foil) ? { marks: { ...(marks.grain ? { grain: marks.grain } : {}), ...(marks.foil ? { foil: true } : {}) } } : {};
  // the operations from the drawing's own list (the same roles: roleOf), so its geometry check is not run again
  return { format: "gnezdo-part", version: 2, units: "mm", entities, operations: operationsOf(d.entities), ...m, ...(d.aids?.length ? { aids: d.aids } : {}) };
}

/** Settings -> Import rules -> Part name marking: the part's name traced where it fits (see placeName), unless
 *  the part has a part name marking already (placed by hand) or the name fits nowhere. */
export function withNameMark(d: Drawing, name: string, near: NameAt = "middle", opt: { second?: NameAt2; bigFromMm?: number } = {}): { drawing: Drawing; placed: boolean } {
  if (!name.trim() || d.entities.some((e) => e.id.startsWith(NAME_ID))) return { drawing: d, placed: false };
  const report = checkGeometry(d.entities);
  const byId = new Map(d.entities.map((e) => [e.id, e]));
  const loops = report.contours.filter((c) => c.closed).map((c) => ({ c, pts: loopPoints(c, byId) }));
  const outer = loops.find((l) => l.c.outer);
  if (!outer) return { drawing: d, placed: false };
  const traced = d.entities.filter((e) => roleOf(e) !== "cut")
    .flatMap((e) => { const p = pointsAlong(e); return p.slice(1).map((q, i): [Pt, Pt] => [p[i], q]); });
  const spot = placeName(name, outer.pts, loops.filter((l) => l !== outer).map((l) => l.pts), traced, near, opt);
  if (!spot) return { drawing: d, placed: false };
  let n = 0;
  const shape = MARKINGS.find((m) => m.id === NAME_MARK)!;
  const ents = markingEntities(shape, spot.at, spot.size, name, () => `${NAME_ID}${Date.now().toString(36)}a${++n}`);
  return { drawing: { ...d, entities: [...d.entities, ...ents] }, placed: true };
}
