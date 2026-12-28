import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImportToolStrip, IMPORT_TOOLS } from "../import/ImportTools";
import { ROTATIONS, loadRules, splineTolOf, type Rotation } from "../import/rules";
import { FILLER_TIP } from "../import/filler";
import { COMMON_CUT_TIP } from "../import/commonCut";
import { textLines, textWidth } from "../import/singleLine";
import { ColourLinesDialog, applyColours } from "../import/ColourLinesDialog";
import { angleOf, arcLengthOf, arcPoints, diameterOf, dimSide, dimensionOf, pickEntity, radiusOf, type Measure, type Pick } from "../import/measure";
import { alignAt, diagnoseEnds, eraseAt, extendAt, trimAt, type EditResult, type EndIssue } from "../import/edit";
import type { BatchProperties } from "../import/batch";
import { DynamicInput } from "../components/DynamicInput";
import { splinesToPolylines } from "../import/splines";
import { useMiddleDouble } from "../components/middleDouble";
import { COMMANDS } from "../shortcuts/commands";
import { useCommands, type CommandHandler } from "../shortcuts/engine";
import { MARKINGS, MARK_SIZES, NAME_ID, NAME_MARK, TEXT_ID, loadMarkPrefs, markingEntities, markingIconPath, markingStrokes, saveMarkPrefs, type MarkSize } from "../import/markings";
import { DynFields } from "../components/DynFields";
import {
  ALL_SNAPS, aidId, angleOf as dirAngle, carcEnt, chamferAt, clipLine, cornerAt, dirAt, dragGrip, filletAt, findSnap, gripAt, gripsOf, handAngle, joinLines, offsetOf, offsetSide,
  mirrorEnt, mirrorPt, moveEnt, orthoSnap, rotateEnt, rotPt, slotOf, slotRadius, toAid, typed, xlineAt, xlineMiddle, xlineThrough, type Aid, type Corner, type GripKind, type SnapKind,
} from "../import/draw";
import { factorFor, factorText, parseScale, scalePart, sizeOf } from "../import/scale";
import {

  boxOf, checkGeometry, commonCutOk, findDoubles, keepMarkRules, markRulesText, pathOf, pointsAlong, roleOf, union,
  type Box, type CheckId, type Drawing, type Entity, type Pt, type Role,
} from "../import/geometry";
import { atan2, cos, hypot, sin } from "../job/detMath";

type NestRules = { rotations: Rotation[]; mirror: boolean; filler: boolean; commonCut: boolean };

/** Lines copied with Ctrl+C (kept while the app is open, also for other parts); base: the middle of their box. */
let clipboard: { ents: Entity[]; base: Pt } | null = null;

/** Screen = (x * s + tx, -y * s + ty): s pixels per mm, y flipped (CAD y points up). */
interface View { s: number; tx: number; ty: number }

const PANEL_W = 350;   // geometry check panel, kept clear when fitting
const MARGIN = 48;

/** Tools that mark lines by clicking them, and the role they give. */
const MARKING: Record<string, { role: Role; hint: string }> = {
  trace: { role: "trace", hint: "Tracing is engraved, not cut through. Click a line, or drag a window, to mark it; again to unmark. Right drag moves the drawing." },
  openCut: { role: "openCut", hint: "Open cut: cut inside the part with no lead-in or lead-out; piercing exactly at one end (chosen by the cut order on the sheet). Click a line, or drag a window, to mark it; again to unmark." },
};

/** Tools that change lines by clicking them (AutoCAD quick mode); Shift swaps trim and extend. */
/** Pixels within which a point snaps to the end of a line. */
const SNAP_PX = 12;
const HOLE_HINT = "Click a closed cutting contour, or drag a window, to mark it as a hole: cut at slower speed by machines that can (e.g. plasma). Again to unmark.";
const COMMON_HINT = "Common cut: with Common cut ticked (Properties), every straight line of the outline may be shared with a neighboring part and cut once (blue). Click a line, or drag a window, to leave it out (it is cut on its own, dashed); again to take it back.";
const MARK_HINT = "Markings: click where the marking goes (ends, middles, centers and lines snap), then pick the marking, type an annotation if it needs one (Enter), and pick the size: SMALL, MEDIUM or BIG. It is traced (engraved). Esc steps back.";
const ANNOT_HINT = "Annotation: drag a box (or click) and type; the text is in the single-line font and is traced (engraved) on the part. Its height is set above the box; Enter starts a new line. Until it is placed, drag the box's frame to move it, its handles to resize it. Click outside the box or OK to place it, Esc to drop it.";
/** Annotation: the text's lines laid out in the box (mm): words wrap at the box's width, Enter starts a line. */
const ANNOT_PAD = 0.3, ANNOT_LEAD = 1.6;
function annotRows(text: string, cap: number, width: number): string[] {
  const room = Math.max(width - 2 * ANNOT_PAD * cap, cap);
  const rows: string[] = [];
  for (const para of text.split("\n")) {
    let row = "";
    for (const word of para.split(" ")) {
      const next = row ? `${row} ${word}` : word;
      if (textWidth(next, cap) <= room || !row) { row = next; } else { rows.push(row); row = word; }
      // a word longer than the box: broken where it no longer fits
      while (textWidth(row, cap) > room && row.length > 1) {
        let k = row.length - 1;
        while (k > 1 && textWidth(row.slice(0, k), cap) > room) k--;
        rows.push(row.slice(0, k)); row = row.slice(k);
      }
    }
    rows.push(row);
  }
  return rows;
}
/** The box's bottom grows with the text: rows at ANNOT_LEAD x the height apart, a padding all round. */
const annotBottom = (a: { maxY: number; minY: number }, rows: number, cap: number) =>
  Math.min(a.minY, a.maxY - cap * (2 * ANNOT_PAD + 1 + (rows - 1) * ANNOT_LEAD + 0.35));
const SWEEP_HINT = "Highlighted: lines on top of other lines (within 0.1 mm), lines outside the part outline and loose points. Click a line to keep it; Delete removes the rest.";
const SCALE_HINT = "Click a line, an arc or a circle (or drag a window, Ctrl+A for all; or pick first, then the tool), then type a size with a unit (200mm: one item gets that size) or a scale factor (2). Enter scales the whole part.";
const LINE_HINT = "Click the start point, then the end point (or type length [Tab] angle + Enter; angle + counter-clockwise, − clockwise); the line goes on from there. Points snap. Esc or right click finishes.";
/** Drawing tools besides Line: what to click (ends of lines snap; Esc or right click starts again). */
const SHAPES: Record<string, { hint: string; next: string[] }> = {
  circle: { hint: "Click the center, then a point on the circle, or type its diameter + Enter. Points snap. Esc starts again.", next: ["Now click a point on the circle, or type its diameter + Enter"] },
  arc: { hint: "Click the start, a point the arc goes through, then its end. Points snap. Esc starts again.", next: ["Now click a point the arc goes through", "Now click the end of the arc"] },
  rect: { hint: "Click one corner, then the opposite one; or type X [Tab] Y + Enter (minus: left / down). Points snap. Esc starts again.", next: ["Now click the opposite corner, or type X [Tab] Y + Enter"] },
  polygon: { hint: "Click the center, then the middle of a side (FLAT) or a corner (CORNER); or type the size + Enter. Points snap. Esc starts again.", next: ["Now click the middle of a side, or type the size across flats + Enter"] },
  slot: { hint: "Click the center of one end, then the other center, then a point on its side (the radius); or after the first center type the distance [Tab] radius + Enter. Esc starts again.", next: ["Now click the other center, or type distance [Tab] radius (+ [Tab] angle) + Enter", "Now click a point on its side, or type the radius + Enter"] },
};
/** Polygon: what the size is (across flats, or the corner circle's diameter), what to click. */
type PolyMode = "flat" | "corner";
const POLY_NEXT: Record<PolyMode, string> = {
  flat: "Click the middle of a side, or type across flats + Enter",
  corner: "Click a corner, or type the Ø + Enter",
};
const POLY_N_KEY = "gnezdo.import.polyN", POLY_MODE_KEY = "gnezdo.import.polyMode";
/** the corners used last (6 at first) */
const polyNLast = () => { try { const n = Number(localStorage.getItem(POLY_N_KEY)); return Number.isInteger(n) && n >= 3 && n <= 100 ? n : 6; } catch { return 6; } };
/** FLAT or CORNER for so many corners: as switched for that number before, else even FLAT, odd CORNER */
const polyModeFor = (n: number): PolyMode => {
  try { const m = JSON.parse(localStorage.getItem(POLY_MODE_KEY) ?? "{}")[n]; if (m === "flat" || m === "corner") return m; } catch { /* none kept */ }
  return n % 2 ? "corner" : "flat";
};
const DRAWING_TOOLS = new Set(["line", "circle", "arc", "rect", "polygon", "slot", "xline", "offset", "fillet", "chamfer"]);
const XLINE_HINT = "Aid line (endless, only for drawing): click a point, then a second one it goes through, or type its angle + Enter (minus: clockwise). Ctrl + click a line, then a point or a parallel line: an aid line half way between them. Esc finishes.";
const OFFSET_HINT = "Click a line, an arc, a circle or an aid line, then click the side (points snap) or type the distance + Enter. Esc finishes.";
const FILLET_HINT = "Click a corner where two straight lines meet, type the radius + Enter. The arc's setback can't be longer than the shorter line.";
const ROTATE_HINT = "Click a line, an arc or a circle, or drag a window, to rotate it (hold Ctrl to pick more, then let go; Ctrl+A: the whole part; or pick first, then the tool). Then click the point to turn around and turn by hand, or type the angle + Enter.";
const ROT_PIVOT = "Now click the point to turn around (ends, middles and centers snap)";
const MIRROR_HINT = "Click a line, an arc or a circle, or drag a window, to mirror it (hold Ctrl to pick more, then let go; Ctrl+A: the whole part; or pick first, then the tool). Then click the mirror axis: any straight line or aid line, and choose: keep the original (a mirrored copy is added) or delete it.";
const MIRROR_AXIS = "Now click the mirror axis: a straight line or an aid line (the mirror image shows in green)";
/** Mirror's last answer to "keep the original?" (the box offers it first). */
const MIRROR_KEEP_KEY = "gnezdo.import.mirrorKeep";
const mirrorKeepLast = () => { try { return localStorage.getItem(MIRROR_KEEP_KEY) !== "delete"; } catch { return true; } };
const MOVE_HINT = "Click a line, an arc or a circle, or drag a window, to move it (hold Ctrl to pick more, then let go; Ctrl+A: the whole part; or pick first, then the tool). Then click the pick-up point and move by hand, or type distance [Tab] angle + Enter.";
const MOVE_BASE = "Now click the pick-up point (ends, middles and centers snap)";
/** Rotate, Mirror and Move (Manipulate group): pick the items, then the point (or axis), then where. */
const MANIP = new Set(["rotate", "mirror", "move", "patternL", "patternC"]);
/** Pattern tools: copies of what is picked (the originals stay) */
const PATTERN = new Set(["patternL", "patternC"]);
const PATTERN_L_HINT = "Linear pattern: click a line, an arc or a circle (a hole), or drag a window, to copy it (Ctrl: more; or pick first, then the tool). Then click the pick-up point and type count [Tab] distance [Tab] angle + Enter: count is how many in all, the original included; the distance is between two neighbors (or by hand, with the pointer).";
const PATTERN_C_HINT = "Circular pattern: click a line, an arc or a circle (a hole), or drag a window, to copy it (Ctrl: more; or pick first, then the tool). Then click the axis point (the center to copy around) and type the count + Enter: how many in all, the original included, evenly round the full circle (or [Tab] a smaller angle to spread them over).";
const PATTERN_AXIS = "Now click the axis point: the center the copies go round (centers and ends snap)";
const PATTERN_BASE = "Now click the pick-up point (ends, middles and centers snap)";
/** The second step of a Manipulate tool. */
const manipNext = (tool: string | null) => (tool === "mirror" ? MIRROR_AXIS : tool === "move" ? MOVE_BASE : tool === "patternC" ? PATTERN_AXIS : tool === "patternL" ? PATTERN_BASE : ROT_PIVOT);
const CHAMFER_HINT = "Click a corner where two straight lines meet (nearer the line for the first distance), type distance 1 [Tab] distance 2 + Enter.";
const JOIN_HINT = "Ctrl + click two straight lines: both are lengthened (or cut back) to where they cross.";
/** What a snap mark says. */
const SNAP_LABEL: Record<SnapKind, string> = { end: "End", mid: "Mid", center: "Center", quadrant: "Quadrant", intersection: "Intersection", perpendicular: "Perpendicular", tangent: "Tangent", nearest: "On line", ortho: "H" };

/** The circle through three points (null when they are on one line). */
function circleThrough(a: Pt, b: Pt, c: Pt): { c: Pt; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const ux = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const uy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { c: { x: ux, y: uy }, r: hypot(a.x - ux, a.y - uy) };
}
/** The arc from a through m to b (counter-clockwise start and end angles, degrees, as in DXF). */
function arcThrough(a: Pt, m: Pt, b: Pt): { c: Pt; r: number; start: number; end: number } | null {
  const k = circleThrough(a, m, b);
  if (!k) return null;
  const ang = (p: Pt) => (atan2(p.y - k.c.y, p.x - k.c.x) * 180) / Math.PI;
  // a -> m -> b turning left: counter-clockwise from a to b; else from b to a
  const ccw = (m.x - a.x) * (b.y - a.y) - (m.y - a.y) * (b.x - a.x) > 0;
  return ccw ? { ...k, start: ang(a), end: ang(b) } : { ...k, start: ang(b), end: ang(a) };
}

const EDITING: Record<string, { hint: string }> = {
  trim: { hint: "Click the piece of a line to cut off (all lines are cutting edges). Shift+click extends. Ctrl+Z undoes." },
  extend: { hint: `Click a line near the end to lengthen it to the next line. Shift+click trims. ${JOIN_HINT} Ctrl+Z undoes.` },
  erase: { hint: "Click a line, arc, circle, aid line or dimension to erase it. Ctrl+Z undoes." },
  alignH: { hint: "Click a straight line: the whole part turns counter-clockwise until that line is horizontal." },
  alignV: { hint: "Click a straight line: the whole part turns counter-clockwise until that line is vertical." },
};

/** Dimension tools: they only read the drawing; their dimensions stay with the part (only on this canvas; Erase removes one). */
const MEASURING: Record<string, { hint: string }> = {
  diameter: { hint: "Click an arc or a circle to show its diameter." },
  radius: { hint: "Click an arc or a circle to show its radius." },
  arclen: { hint: "Click an arc to show its length along the curve." },
  angle: { hint: "Click the first line, then the second. Click near the ends that form the angle you want." },
  dimension: { hint: "Click two things: end points (green square), lines, or arcs and circles (their center). Esc starts again." },
};

interface Props {
  drawing: Drawing;
  processed: boolean;
  properties?: BatchProperties;
  /** Rotations, mirror and filler this part gets (or got, when processed). */
  nestRules?: NestRules;
  /** A change to the lines, recorded in the tab's history under this name. Clears "processed". */
  onEdit: (drawing: Drawing, label: string) => void;
  /** Set after Undo / Redo: what was undone or redone (a new object each time). */
  undone?: { text: string } | null;
  /** Opened from the database (EDIT): its own properties and rules are shown and saved back over it. */
  fromDatabase?: boolean;
  /** Process tool on a part without problems: opens the save pop-up. */
  onProcess: () => void;
  /** Properties tool: opens the part's properties. */
  /** Nesting rules changed here: they are the list's Properties. */
  onNestRules?: (r: NestRules) => void;
  /** Mirror is not allowed for this part (tracing and the rule says so). */
  mirrorBlocked?: boolean;
  /** What drawing snaps to (Settings → Rules); missing: everything. */
  snaps?: SnapKind[];
  /** The New part (an empty canvas to draw on): Save to list names it and puts it in the import list. */
  onSaveToList?: () => void;
  /** Save as remnant: the drawing (a remnant sketched, a damaged part) into the saved remnants. */
  onSaveRemnant?: () => void;
  /** A part drawn here: the Geometry check runs when CHECK is pressed (a half-drawn part is all open lines),
   *  and it must have been checked before PROCESS. A part from a file is checked all the time. */
  manualCheck?: boolean;
  /** The part's name (MARKINGS -> Part name traces it). */
  partName?: string;
}

export function ImportPage({ drawing, processed, properties, nestRules, onEdit, undone, onProcess, onNestRules, mirrorBlocked = false, fromDatabase = false, snaps, onSaveToList, onSaveRemnant, manualCheck = false, partName = "" }: Props) {
  const report = useMemo(() => checkGeometry(drawing.entities), [drawing]);
  // A part drawn here: checked from CHECK on (and while its problems are being fixed), until a drawing tool is
  // taken again; a part from a file: always
  const [checking, setChecking] = useState(false);
  const live = !manualCheck || checking;
  const [tool, setTool] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [selected, setSelected] = useState<CheckId | null>(null);

  const host = useRef<HTMLDivElement>(null);

  // Every change to the lines is one step in the tab's history (Undo / Redo in the green bar).
  const commit = (next: Drawing, label: string) => onEdit(next, label);

  // Annotation: a box being typed in (drawing mm, y up), as in Paint; placed as traced lines
  const [annot, setAnnot] = useState<{ minX: number; maxX: number; minY: number; maxY: number; text: string } | null>(null);
  const [annotCap, setAnnotCap] = useState<number>(() => { try { return Number(localStorage.getItem("gnezdo.annot.cap")) || 10; } catch { return 10; } });
  const [annotCapText, setAnnotCapText] = useState(String(annotCap));
  const annotInput = useRef<HTMLTextAreaElement | null>(null);
  // MARKINGS: where it goes and what is chosen so far (1 marking, 2 annotation, 3 size)
  const [mark, setMark] = useState<{ at: Pt; step: 1 | 2 | 3; shape: string; text: string; size: MarkSize } | null>(null);
  const markText = useRef<HTMLInputElement | null>(null);
  const markPanel = useRef<HTMLDivElement | null>(null);
  // the box moved by its frame or resized by its handles (as in Paint) until it is placed
  const annotDrag = useRef<{ kind: string; x: number; y: number; a: NonNullable<typeof annot>; bottom: number } | null>(null);
  const annotGrab = (kind: string, bottom: number) => (e: React.PointerEvent) => {
    if (e.button !== 0 || !annot) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    annotDrag.current = { kind, x: e.clientX, y: e.clientY, a: annot, bottom };
  };
  const annotMove = (e: React.PointerEvent) => {
    const d = annotDrag.current;
    if (!d || !view) return;
    const dx = (e.clientX - d.x) / view.s, dy = -(e.clientY - d.y) / view.s;
    const a = d.a, min = annotCap * 1.2;
    if (d.kind === "move") { setAnnot({ ...a, minX: a.minX + dx, maxX: a.maxX + dx, minY: d.bottom + dy, maxY: a.maxY + dy }); return; }
    let { minX, maxX, maxY } = a, minY = d.bottom;
    if (d.kind.includes("w")) minX = Math.min(a.minX + dx, a.maxX - min);
    if (d.kind.includes("e")) maxX = Math.max(a.maxX + dx, a.minX + min);
    if (d.kind.includes("n")) maxY = Math.max(a.maxY + dy, d.bottom + min);
    if (d.kind.includes("s")) minY = Math.min(d.bottom + dy, a.maxY - min);
    setAnnot({ ...a, minX, maxX, minY, maxY });
  };
  const annotDrop = () => { annotDrag.current = null; annotInput.current?.focus({ preventScroll: true }); };
  const annotLines = (a: NonNullable<typeof annot>, cap: number) =>
    annotRows(a.text, cap, a.maxX - a.minX).flatMap((row, i) =>
      textLines(row, { at: [a.minX + ANNOT_PAD * cap, a.maxY - cap * (ANNOT_PAD + 1 + i * ANNOT_LEAD)], capMm: cap }));
  /** Places the text being typed (traced lines); an empty box just goes. */
  const placeAnnot = () => {
    const a = annot;
    setAnnot(null);
    if (!a || !a.text.trim()) return;
    const ents: Entity[] = annotLines(a, annotCap).flatMap((pl) => pl.slice(1).flatMap((q, i) =>
      hypot(q[0] - pl[i][0], q[1] - pl[i][1]) > 1e-6 ? [{ id: newId(TEXT_ID), kind: "line" as const, a: { x: pl[i][0], y: pl[i][1] }, b: { x: q[0], y: q[1] }, role: "trace" as Role }] : []));
    // a stroke that goes back over itself (as in a 3) would be traced twice: once is enough
    const twice = new Set(findDoubles(ents));
    commit({ ...drawing, entities: [...drawing.entities, ...ents.filter((e) => !twice.has(e.id))] }, "Annotation");
    const n = a.text.replace(/\s/g, "").length;
    setMessage({ text: `Annotation placed: ${n} ${n === 1 ? "character" : "characters"}, ${annotCap} mm high, traced (engraved)` });
  };
  /** Places the marking being chosen (traced lines) and keeps the marking and size for the next one. */
  const placeMark = (size: MarkSize) => {
    const m = mark;
    if (!m) return;
    const shape = MARKINGS.find((x) => x.id === m.shape) ?? MARKINGS[0];
    const isName = shape.id === NAME_MARK;
    if (isName && !partName.trim()) { setMessage({ text: "A new drawing has no name until it is saved (its name is set in Process): place the Part name after saving (Edit from the part list), or tick Settings → Import rules → Part name marking on new parts", bad: true }); return; }
    const ents = markingEntities(shape, m.at, size, isName ? partName : m.text, () => newId(isName ? NAME_ID : "mk"));
    const twice = new Set(findDoubles(ents));
    commit({ ...drawing, entities: [...drawing.entities, ...ents.filter((e) => !twice.has(e.id))] }, "Marking");
    saveMarkPrefs({ shape: shape.id, size });
    setMark(null);
    setMessage({ text: isName ? `Part name "${partName.trim()}" placed, ${size}, traced (engraved). Click the next place, or Esc`
      : `Marking ${shape.label}${m.text.trim() ? ` "${m.text.trim()}"` : ""} placed, ${size}, traced (engraved). Click the next place, or Esc` });
  };
  // the panel's step gets the keys (after the click on the canvas has moved the focus)
  useEffect(() => {
    if (!mark) return;
    const t = window.setTimeout(() => {
      const el = markPanel.current?.querySelector<HTMLElement>(mark.step === 2 ? ".mark-text" : mark.step === 1 ? ".mark-shapes .is-on" : ".mark-sizes .is-on");
      el?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(t);
  }, [mark?.at, mark?.step]);   // eslint-disable-line react-hooks/exhaustive-deps
  const markBack = () => {
    if (!mark) return;
    if (mark.step === 1) { setMark(null); setMessage({ text: "Marking dropped" }); return; }
    // Part name has no annotation step: back from the size to the markings
    setMark({ ...mark, step: (mark.shape === NAME_MARK && mark.step === 3 ? 1 : mark.step - 1) as 1 | 2 });
  };
  const setCap = (t: string) => {
    setAnnotCapText(t);
    const v = Number(t.replace(",", "."));
    if (v >= 0.5 && v <= 500) { setAnnotCap(v); try { localStorage.setItem("gnezdo.annot.cap", String(v)); } catch { /* not kept */ } }
  };

  // After an undo or redo: drop the hover preview and say what happened.
  const undoneAtMount = useRef(undone);   // an older undo from before this tab was shown again: not news
  useEffect(() => {
    if (!undone || undone === undoneAtMount.current) return;
    setPreview(null);
    setMessage({ text: undone.text });
  }, [undone]);

  // Line tool: start point, then each next point; points snap to the ends of lines.
  const [lineStart, setLineStart] = useState<Pt | null>(null);
  // Circle / Arc / Rect. / Slot: the points clicked so far
  const [shapePts, setShapePts] = useState<Pt[]>([]);
  /** Polygon: FLAT / CORNER as switched now (null: as for the number of corners) */
  const [polyPick, setPolyPick] = useState<{ n: number; mode: PolyMode } | null>(null);
  const [cursor, setCursor] = useState<{ p: Pt; snapped: boolean; kind?: SnapKind; dir?: "h" | "v" } | null>(null);
  // the last press on the canvas was a finger or a pen (the typing boxes dock in a corner then)
  const [touchInput, setTouchInput] = useState(false);
  const lineSeq = useRef(0);
  const newId = (k = "dw") => `${k}${Date.now().toString(36)}${++lineSeq.current}`;
  const aids = drawing.aids ?? [];
  const snapSet = useMemo(() => new Set<SnapKind>(snaps ?? ALL_SNAPS), [snaps]);
  // Typed values of the drawing tools (dynamic input), the field being typed in
  const [dyn, setDyn] = useState<string[]>([]);
  const [dynIdx, setDynIdx] = useState(0);
  const resetDyn = () => { setDyn([]); setDynIdx(0); };
  // Aid line: its points, or (Ctrl) the line it runs parallel to
  const [xPts, setXPts] = useState<Pt[]>([]);
  const [xBase, setXBase] = useState<{ a: Pt; b: Pt } | null>(null);
  // Offset: the line / arc / circle (or aid line) picked
  const [offPick, setOffPick] = useState<{ ent?: Entity; aid?: Aid } | null>(null);
  // Radius / Chamfer: the corner picked (and for chamfer, its first line)
  const [corner, setCorner] = useState<(Corner & { first: string }) | null>(null);
  const [cornerHover, setCornerHover] = useState<Pt | null>(null);
  // Extend with Ctrl: the first line of the two to join
  const [joinFirst, setJoinFirst] = useState<{ id: string; p: Pt } | null>(null);
  /** The last point placed (perpendicular and tangent snaps work from it). */
  const lastPt = (): Pt | null => tool === "line" ? lineStart : tool === "xline" ? xPts[0] ?? null : tool && SHAPES[tool] ? shapePts[shapePts.length - 1] ?? null : null;
  const snapAt = (clientX: number, clientY: number, v: View, from: Pt | null = lastPt()): { p: Pt; snapped: boolean; kind?: SnapKind; dir?: "h" | "v" } => {
    const p = toModel(clientX, clientY, v);
    const sn = findSnap(p, SNAP_PX / v.s, drawing.entities, aids, snapSet, from);
    if (sn) return { p: sn.p, snapped: true, kind: sn.kind };
    // a line, aid line, slot or polygon (its centre to a corner / flat) within 3° of horizontal / vertical: made exactly so
    const ortho = tool === "line" || tool === "xline" || ((tool === "slot" || tool === "polygon") && shapePts.length === 1) || tool === "move";
    const o = from && ortho && snapSet.has("ortho") ? orthoSnap(from, p) : null;
    return o ? { p: o.p, snapped: true, kind: "ortho", dir: o.dir } : { p, snapped: false };
  };
  /** Add aid lines (or dimensions) in one step of the history. */
  const addAids = (list: Aid[], label: string) => commit({ ...drawing, aids: [...aids, ...list] }, label);
  // Measuring: the first pick of Angle / Dimension, and what has been measured while the tool is on.
  const [firstPick, setFirstPick] = useState<Pick | null>(null);
  // dimensions stay with the part (aids): shown on this canvas only, erased with Erase
  const measures = useMemo(() => aids.flatMap((a) => (a.kind === "dim" ? [{ ...a.m, aidId: a.id }] : [])), [aids]);
  // Scale: the items picked (their size is read for "200mm") and what is typed
  const [scaleSel, setScaleSel] = useState<Set<string>>(new Set());
  const [scaleText, setScaleText] = useState("");
  const [scaleAt, setScaleAt] = useState<Pt | null>(null);   // where the typing box shows (drawing mm)
  const scaleItems = useMemo(() => drawing.entities.filter((e) => scaleSel.has(e.id)), [drawing, scaleSel]);
  const pickForScale = (ids: string[], toggle: boolean, at: Pt) => {
    const next = new Set(scaleSel);
    const all = ids.every((id) => next.has(id));
    for (const id of ids) { if (toggle && all) next.delete(id); else next.add(id); }
    setScaleSel(next);
    setScaleAt(at);
    setMessage(null);
  };
  // No tool on: lines picked with a click (Ctrl: more). Aid line turns them into aid lines; lines drawn here
  // show grips (also on hover) to drag: the ends stretch a line, its middle moves it; a center moves a circle
  // or an arc, a point on it sets its radius, an arc's ends lengthen it. Lines from the file stay where they are.
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [hoverId, setHoverId] = useState<string | null>(null);
  /** The centre of the circle or arc under the pointer (shown with a cross; with every tool). */
  const [hoverCenter, setHoverCenter] = useState<Pt | null>(null);
  const [grip, setGrip] = useState<{ id: string; g: GripKind; p: Pt; orig: Entity; now: Entity | null } | null>(null);
  const pickText = (ids: Set<string>): string => {
    if (!ids.size) return "";
    if ([...ids].every((id) => id.startsWith("aid:"))) return `${ids.size === 1 ? "Dimension" : `${ids.size} dimensions`} picked: Delete erases ${ids.size === 1 ? "it" : "them"} (Ctrl + click for more, Esc to clear)`;
    if (ids.size > 1) return `${ids.size} picked (Ctrl + click for more, Esc to clear). Ctrl+C copies them, Delete erases them; Aid line turns them into aid lines; Rotate, Mirror, Move, Scale and the patterns work on them`;
    const e = drawing.entities.find((x) => ids.has(x.id));
    if (!e) return "";
    if (!e.drawn) return "From the file: locked in place (the tools still work on it). Aid line turns it into an aid line";
    return e.kind === "line" ? "Drawn line: drag an end to stretch it, the middle to move it. Aid line turns it into an aid line"
      : e.kind === "circle" ? "Drawn circle: drag the center to move it, a point on it to change its size. Aid line turns it into an aid line"
      : "Drawn arc: drag the center to move it, an end to lengthen it, the middle for its radius. Aid line turns it into an aid line";
  };

  // Rotate: the items picked (stage 0), then the point turned around (1), then the angle (2)
  // Ctrl+V: the copied lines follow the pointer; each click places a copy (Esc or right click stops)
  const [paste, setPaste] = useState<{ ents: Entity[]; base: Pt } | null>(null);
  const PASTE_TIP = "Click to place the copy, again for more copies. Esc or right click to stop";
  const copyPicked = () => {
    const ents = drawing.entities.filter((x) => pick.has(x.id));
    if (!ents.length) { setMessage({ text: "Pick lines first (click, Ctrl + click or a window), then Ctrl+C", bad: true }); return; }
    const b = ents.map(boxOf).reduce(union);
    clipboard = { ents, base: { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } };
    setMessage({ text: `Copied ${ents.length} ${ents.length === 1 ? "line" : "lines"}. Ctrl+V to paste (also in another part)` });
  };
  const startPaste = () => {
    if (!clipboard) { setMessage({ text: "Nothing copied yet: pick lines, then Ctrl+C", bad: true }); return; }
    if (annot) placeAnnot();
    if (tool) onTool(tool);   // the tool is put away, as clicking its button again
    setPick(new Set());
    setHoverId(null);
    setPaste(clipboard);
    setMessage({ text: PASTE_TIP });
  };
  const placePaste = (at: Pt) => {
    if (!paste) return;
    const dx = at.x - paste.base.x, dy = at.y - paste.base.y;
    // a copy is as its original (an annotation stays traced and locked, a line drawn here keeps its grips)
    const made = paste.ents.map((x) => ({ ...moveEnt(x, dx, dy), id: newId("cp") }));
    commit({ ...drawing, entities: [...drawing.entities, ...made] }, "Paste");
    setSelected(null);
    setMessage({ text: `Pasted ${made.length} ${made.length === 1 ? "line" : "lines"}. ${PASTE_TIP}` });
  };
  const endPaste = (text = "Paste finished") => { setPaste(null); setCursor(null); setMessage({ text }); };

  const [rotSel, setRotSel] = useState<Set<string>>(new Set());
  const [rotStage, setRotStage] = useState<0 | 1 | 2>(0);
  const [rotPivot, setRotPivot] = useState<Pt | null>(null);
  const rotItems = useMemo(() => drawing.entities.filter((e) => rotSel.has(e.id)), [drawing, rotSel]);
  const rotDone = (sel = rotSel) => {
    if (!sel.size) { setMessage({ text: `Pick something to ${tool ?? "rotate"} first`, bad: true }); return; }
    setRotStage(1);
    const imported = drawing.entities.some((e) => !e.drawn && sel.has(e.id));
    setMessage({ text: imported && tool !== "rotate" && !(tool && PATTERN.has(tool)) ? `${manipNext(tool)}. The lines from the file go together: the whole part` : manipNext(tool) });
  };
  // Mirror: the axis under the pointer (a straight line or an aid line), shown with the mirror image
  const [mirAxis, setMirAxis] = useState<{ p: Pt; d: Pt; show: string } | null>(null);
  const axisUnder = (clientX: number, clientY: number): { p: Pt; d: Pt; show: string } | null => {
    const id = lineUnder(clientX, clientY);
    if (!id) return null;
    const dirOf = (a: Pt, b: Pt) => { const L = hypot(b.x - a.x, b.y - a.y); return L > 1e-9 ? { p: a, d: { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, show: id } : null; };
    if (id.startsWith("aid:")) {
      const a = aids.find((x) => `aid:${x.id}` === id);
      return a?.kind === "xline" ? { p: a.p, d: a.d, show: id } : a?.kind === "cline" ? dirOf(a.a, a.b) : null;
    }
    const en = drawing.entities.find((x) => x.id === id);
    return en?.kind === "line" ? dirOf(en.a, en.b) : null;
  };
  /** What the manipulated items are called in the messages. */
  const manipWhat = () => (rotSel.size === drawing.entities.length ? "Whole part" : rotSel.size === 1 ? "1 item" : `${rotSel.size} items`);
  const manipEnd = (text: string) => {
    setSelected(null);
    setMessage({ text: `${text}. Pick the next, or Esc` });
    setRotSel(new Set());
    setRotStage(0);
    setRotPivot(null);
    setMirAxis(null);
    resetDyn();
  };
  /** Mirror: the axis clicked, waiting for "keep the original or delete it" (a box at the pointer). */
  const [mirAsk, setMirAsk] = useState<{ ax: { p: Pt; d: Pt }; x: number; y: number } | null>(null);
  const applyMirror = (ax: { p: Pt; d: Pt }, keep: boolean) => {
    setMirAsk(null);
    if (!rotSel.size) return;
    try { localStorage.setItem(MIRROR_KEEP_KEY, keep ? "keep" : "delete"); } catch { /* not kept */ }
    if (keep) {
      // the original stays; the mirror image is added as drawn lines (as a pattern's copies)
      const made = drawing.entities.filter((e) => rotSel.has(e.id)).map((e) => ({ ...mirrorEnt(e, ax.p, ax.d), id: newId("mi"), drawn: true }));
      commit({ ...drawing, entities: [...drawing.entities, ...made] }, "Mirror (copy)");
      manipEnd(`${manipWhat()} mirrored, the original kept`);
      return;
    }
    const all = rotSel.size === drawing.entities.length;
    const entities = drawing.entities.map((e) => (rotSel.has(e.id) ? mirrorEnt(e, ax.p, ax.d) : e));
    const points = all && drawing.points ? { points: drawing.points.map((q) => ({ ...q, p: mirrorPt(q.p, ax.p, ax.d) })) } : {};
    commit({ ...drawing, entities, ...points }, "Mirror");
    manipEnd(`${manipWhat()} mirrored, the original deleted`);
  };
  const applyMove = (to: Pt) => {
    if (!rotPivot || !rotSel.size) return;
    const dx = to.x - rotPivot.x, dy = to.y - rotPivot.y;
    if (hypot(dx, dy) < 1e-9) { setMessage({ text: "0 mm: nothing to move. Move the pointer or type a distance", bad: true }); return; }
    const all = rotSel.size === drawing.entities.length;
    const entities = drawing.entities.map((e) => (rotSel.has(e.id) ? moveEnt(e, dx, dy) : e));
    const points = all && drawing.points ? { points: drawing.points.map((q) => ({ ...q, p: { x: q.p.x + dx, y: q.p.y + dy } })) } : {};
    commit({ ...drawing, entities, ...points }, "Move");
    manipEnd(`${manipWhat()} moved ${fmtMm(hypot(dx, dy))}`);
  };
  /** Patterns: the copies (each a set of the picked items), for the count, distance and angle typed (linear:
   *  the distance and angle follow the pointer where nothing is typed); null: not enough to go on yet. */
  const patternCopies = (at: Pt | null): Entity[][] | null => {
    if (!rotPivot || !rotSel.size || (tool !== "patternL" && tool !== "patternC")) return null;
    const n = typed(dyn[0] ?? "");
    const N = n === null ? (tool === "patternL" ? 2 : null) : Math.round(n);
    if (N === null || N < 2 || N > 500) return null;
    const out: Entity[][] = [];
    if (tool === "patternC") {
      const A = typed(dyn[1] ?? "");
      const full = A === null || Math.abs(Math.abs(A) - 360) < 1e-9;
      const step = full ? 360 / N : A! / (N - 1);
      if (Math.abs(step) < 1e-9) return null;
      for (let k = 1; k < N; k++) out.push(rotItems.map((e) => rotateEnt(e, rotPivot, step * k)));
      return out;
    }
    const to = polar(rotPivot, at, dyn[1], dyn[2]);
    if (!to) return null;
    const dx = to.x - rotPivot.x, dy = to.y - rotPivot.y;
    if (hypot(dx, dy) < 1e-9) return null;
    for (let k = 1; k < N; k++) out.push(rotItems.map((e) => moveEnt(e, dx * k, dy * k)));
    return out;
  };
  const applyPattern = (at: Pt | null) => {
    const copies = patternCopies(at);
    if (!copies) {
      setMessage({ text: tool === "patternC" ? "Type the count (2 or more, the original included) + Enter" : "Type count [Tab] distance [Tab] angle + Enter, or move the pointer away from the pick-up point", bad: true });
      return;
    }
    const made = copies.flat().map((e) => ({ ...e, id: newId("pt"), drawn: true }));
    commit({ ...drawing, entities: [...drawing.entities, ...made] }, tool === "patternC" ? "Circular pattern" : "Linear pattern");
    manipEnd(`${tool === "patternC" ? "Circular" : "Linear"} pattern: ${copies.length + 1} in all (${copies.length} ${copies.length === 1 ? "copy" : "copies"} of ${manipWhat().toLowerCase()})`);
  };
  /** Move: where the pick-up point goes (typed distance / angle win over the pointer). */
  const moveTarget = (at: Pt | null): Pt | null => (rotPivot ? polar(rotPivot, at, dyn[0], dyn[1]) : null);
  /** A click picks one (again: unpicks it), a window adds all in it; without Ctrl that ends the picking. */
  const pickForRotate = (ids: string[], more: boolean) => {
    const next = new Set(rotSel);
    // the lines that came with the file are locked together: one of them picked turns all of them (the part
    // stays whole); lines drawn here turn on their own
    const imported = drawing.entities.filter((e) => !e.drawn).map((e) => e.id);
    const isImp = new Set(imported);
    // a pattern copies just what is picked (a hole of the part), the part itself stays as it is
    const group = !(tool && PATTERN.has(tool)) && ids.some((id) => isImp.has(id)) ? [...new Set([...ids, ...imported])] : ids;
    if (ids.length === 1 && next.has(ids[0])) group.forEach((id) => next.delete(id)); else group.forEach((id) => next.add(id));
    setRotSel(next);
    if (!more && next.size) { rotDone(next); return; }
    setMessage({ text: next.size ? `${next.size} picked. Ctrl + click or window for more; let go of Ctrl (or Enter, right click) when done` : "Nothing picked" });
  };
  const applyRotate = (deg: number) => {
    if (!rotPivot || !rotSel.size) return;
    if (Math.abs(deg % 360) < 1e-9) { setMessage({ text: "0°: nothing to rotate. Turn the pointer or type an angle", bad: true }); return; }
    const all = rotSel.size === drawing.entities.length;
    const entities = drawing.entities.map((e) => (rotSel.has(e.id) ? rotateEnt(e, rotPivot, deg) : e));
    const points = all && drawing.points ? { points: drawing.points.map((q) => ({ ...q, p: rotPt(q.p, rotPivot, deg) })) } : {};
    commit({ ...drawing, entities, ...points }, `Rotate ${num(deg)}°`);
    setSelected(null);
    setMessage({ text: `${all ? "Whole part" : rotSel.size === 1 ? "1 item" : `${rotSel.size} items`} rotated ${num(deg)}°. Pick the next, or Esc` });
    setRotSel(new Set());
    setRotStage(0);
    setRotPivot(null);
    resetDyn();
  };

  const applyScale = () => {
    const r = factorFor(parseScale(scaleText), scaleItems);
    if (!r.ok) { setMessage({ text: r.message, bad: true }); return; }
    if (Math.abs(r.k - 1) < 1e-9) { setMessage({ text: "That is the size it already has: nothing to scale" }); return; }
    const out = scalePart(drawing.entities, r.k, drawing.points);
    commit({ ...drawing, entities: out.entities, points: out.points ?? drawing.points }, `Scale ${factorText(r.k)}×`);
    setSelected(null);
    setView(null);                                   // the part changed size: fit it again
    setScaleText("");
    setScaleSel(new Set());                          // done: pick again to scale again
    setScaleAt(null);
    const one = scaleItems.length === 1 ? sizeOf(scaleItems[0]) : null;
    setMessage({ text: `Part scaled ${factorText(r.k)}×${one ? ` (${one.what} ${num(one.mm)} → ${num(one.mm * r.k)} mm)` : ""}` });
  };
  /** What a click picks: with Dimension an end point snaps first; otherwise the line, arc or circle under the pointer. */
  const pickAt = (clientX: number, clientY: number, v: View, points: boolean): Pick | null => {
    if (points) { const s = snapAt(clientX, clientY, v); if (s.snapped) return { kind: "point", p: s.p }; }
    const id = lineUnder(clientX, clientY);
    const e = id ? drawing.entities.find((x) => x.id === id) : undefined;
    return e ? pickEntity(e, toModel(clientX, clientY, v)) : null;
  };
  const measureClick = (clientX: number, clientY: number, v: View) => {
    const pk = pickAt(clientX, clientY, v, tool === "dimension");
    const done = (res: ReturnType<typeof radiusOf>) => {
      setFirstPick(null);
      if (!res.ok) { setMessage({ text: res.message, bad: true }); return; }
      // a length along a contour's line: drawn set off from it (20 px), on the side away from the part's middle
      if (res.m.kind === "distance") {
        const box = drawing.entities.reduce((b, e) => union(b, boxOf(e)), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity } as Box);
        const side = dimSide(res.m, drawing.entities.flatMap((e) => (e.kind === "line" ? [e] : [])), { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });
        if (side) res = { ok: true, m: { ...res.m, side } };
      }
      addAids([{ id: aidId(), kind: "dim", m: res.m }], "Dimension");
      setMessage({ text: `${measureText(res.m)} · kept with the part (Erase removes it)` });
    };
    if (tool === "radius") return done(radiusOf(pk));
    if (tool === "diameter") return done(diameterOf(pk));
    if (tool === "arclen") return done(arcLengthOf(pk));
    if (!pk) { setMessage({ text: tool === "angle" ? "Click a straight line" : "Click an end point, a line, an arc or a circle", bad: true }); return; }
    if (tool === "angle" && pk.kind !== "line") { setMessage({ text: "Angle needs straight lines", bad: true }); return; }
    if (!firstPick) {
      setFirstPick(pk);
      setMessage({ text: tool === "angle" ? "Now click the second line" : "Now click the second end point, line, arc or circle" });
      return;
    }
    done(tool === "angle" ? angleOf(firstPick, pk) : dimensionOf(firstPick, pk));
  };

  /** A circle, an arc or a rectangle from the points clicked (or typed), as cutting lines. */
  const addShape = (kind: string, pts: Pt[]) => {
    const id = () => `dw${Date.now().toString(36)}${++lineSeq.current}`;
    let add: Entity[] = [];
    let text = "";
    if (kind === "circle") {
      const r = hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (r < 1e-6) return;
      add = [{ id: id(), kind: "circle", c: pts[0], r, role: "cut" }];
      text = `Circle Ø ${num(2 * r)} mm added`;
    } else if (kind === "arc") {
      const a = arcThrough(pts[0], pts[1], pts[2]);
      if (!a) { setShapePts([]); setMessage({ text: "The three points are on one line: no arc. Click the start again", bad: true }); return; }
      add = [{ id: id(), kind: "arc", c: a.c, r: a.r, start: a.start, end: a.end, role: "cut" }];
      text = `Arc R ${num(a.r)} mm added`;
    } else if (kind === "slot") {
      const r = pts.length > 2 ? slotRadius(pts[0], pts[1], pts[2]) : 0;
      return addSlot(pts[0], pts[1], r);
    } else if (kind === "rect") {
      const [p, q] = pts;
      const w = Math.abs(q.x - p.x), h = Math.abs(q.y - p.y);
      if (w < 1e-6 || h < 1e-6) { setMessage({ text: "A rectangle needs a width and a height", bad: true }); return; }
      const c: Pt[] = [p, { x: q.x, y: p.y }, q, { x: p.x, y: q.y }];
      add = c.map((a, i) => ({ id: id(), kind: "line" as const, a, b: c[(i + 1) % 4], role: "cut" as Role }));
      text = `Rectangle ${num(w)} × ${num(h)} mm added`;
    }
    if (!add.length) return;
    add = add.map((e) => ({ ...e, drawn: true }));
    commit({ ...drawing, entities: [...drawing.entities, ...add] }, kind === "rect" ? "Rectangle" : kind === "arc" ? "Arc" : "Circle");
    setSelected(null);
    setShapePts([]);
    resetDyn();
    setMessage({ text: `${text}. Next one, or Esc` });
  };
  /** A slot from center a to center b, radius r: its cutting lines and its center line (an aid). */
  const addSlot = (a: Pt, b: Pt, r: number) => {
    const sl = slotOf(a, b, r, () => newId());
    if (!sl) { setMessage({ text: "A slot needs two different centers and a radius", bad: true }); return; }
    commit({ ...drawing, entities: [...drawing.entities, ...sl.ents.map((e) => ({ ...e, drawn: true }))], aids: [...aids, sl.center] }, "Slot");
    setSelected(null);
    setShapePts([]);
    resetDyn();
    setMessage({ text: `Slot ${num(hypot(b.x - a.x, b.y - a.y))} mm center to center, R ${num(r)} added. Next one, or Esc` });
  };
  /** A line to p from the last point (the line goes on from there). */
  const addLineTo = (p: Pt) => {
    if (!lineStart || hypot(p.x - lineStart.x, p.y - lineStart.y) < 1e-6) return;
    const line: Entity = { id: newId("ln"), kind: "line", a: lineStart, b: p, role: "cut", drawn: true };
    commit({ ...drawing, entities: [...drawing.entities, line] }, "Line");
    setSelected(null);
    setLineStart(p);                                    // go on from the end, like AutoCAD
    resetDyn();
    setMessage({ text: `Line ${fmtMm(hypot(p.x - lineStart.x, p.y - lineStart.y))} added. Next point, or Esc to finish` });
  };

  // ---- the next point as the pointer gives it, held to what is typed (dynamic input)
  const cur = cursor?.p ?? null;
  /** From `from`: a typed length and / or angle (degrees: + counter-clockwise, - clockwise); empty follows the pointer. */
  const polar = (from: Pt, at: Pt | null, lenS = "", angS = ""): Pt | null => {
    const L = typed(lenS), A = typed(angS);
    if (L === null && A === null) return at;
    const v = at ? { x: at.x - from.x, y: at.y - from.y } : { x: 1, y: 0 };
    const d = dirAt(A ?? dirAngle(v));
    const l = L ?? Math.max(0, v.x * d.x + v.y * d.y);
    return { x: from.x + d.x * l, y: from.y + d.y * l };
  };
  /** Polygon: its corners (typed, else the last), FLAT / CORNER for them */
  const polyN = (): number | null => {
    const t = (dyn[0] ?? "").trim();
    if (!t) return polyNLast();
    const n = Number(t.replace(",", "."));
    return Number.isInteger(n) && n >= 3 && n <= 100 ? n : null;
  };
  const polyMode = (n: number): PolyMode => (polyPick && polyPick.n === n ? polyPick.mode : polyModeFor(n));
  const setPolyMode = (mode: PolyMode) => {
    const n = polyN() ?? polyNLast();
    setPolyPick({ n, mode });
    try { const m = JSON.parse(localStorage.getItem(POLY_MODE_KEY) ?? "{}"); m[n] = mode; localStorage.setItem(POLY_MODE_KEY, JSON.stringify(m)); } catch { /* not kept */ }
    if (shapePts.length) setMessage({ text: POLY_NEXT[mode] });
  };
  /**
   * The polygon about center c to the point p (a side's middle, FLAT, or a corner): typed size and angle
   * over p's. Its corners, and what it is; null with why not.
   */
  const polygonAt = (c: Pt, p: Pt | null): { pts: Pt[]; n: number; mode: PolyMode; size: number } | string => {
    const n = polyN();
    if (n === null) return "Corners: a whole number from 3 to 100";
    const mode = polyMode(n);
    const S = typed(dyn[1] ?? ""), A = typed(dyn[2] ?? "");
    const v = p ? { x: p.x - c.x, y: p.y - c.y } : { x: 0, y: 0 };
    const d = S !== null ? S / 2 : hypot(v.x, v.y);
    if (!(d > 1e-6)) return mode === "flat" ? "Type the size across flats (mm), or click the middle of a side" : "Type the corner circle's diameter (mm), or click a corner";
    const dir = A !== null ? (A * Math.PI) / 180 : v.x || v.y ? atan2(v.y, v.x) : 0;
    // FLAT: d is the distance to a side's middle (the corners half a step round, further out)
    const R = mode === "flat" ? d / cos(Math.PI / n) : d, a0 = mode === "flat" ? dir + Math.PI / n : dir;
    const pts = Array.from({ length: n }, (_, k) => ({ x: c.x + R * cos(a0 + (2 * Math.PI * k) / n), y: c.y + R * sin(a0 + (2 * Math.PI * k) / n) }));
    return { pts, n, mode, size: 2 * d };
  };
  const addPolygon = (c: Pt, p: Pt | null) => {
    const g = polygonAt(c, p);
    if (typeof g === "string") { setMessage({ text: g, bad: true }); return; }
    const id = () => `dw${Date.now().toString(36)}${++lineSeq.current}`;
    const add: Entity[] = g.pts.map((a, i) => ({ id: id(), kind: "line" as const, a, b: g.pts[(i + 1) % g.pts.length], role: "cut" as Role, drawn: true }));
    commit({ ...drawing, entities: [...drawing.entities, ...add] }, "Polygon");
    try { localStorage.setItem(POLY_N_KEY, String(g.n)); } catch { /* not kept */ }
    setSelected(null);
    setShapePts([]);
    resetDyn();
    setMessage({ text: `Polygon, ${g.n} corners, ${g.mode === "flat" ? `${num(g.size)} mm across flats` : `Ø ${num(g.size)} mm corner circle`}, added. Next one, or Esc` });
  };
  const rectCorner = (p0: Pt, at: Pt | null): Pt | null => {
    const X = typed(dyn[0] ?? ""), Y = typed(dyn[1] ?? "");
    if (X === null && Y === null) return at;
    return { x: p0.x + (X ?? (at ? at.x - p0.x : 0)), y: p0.y + (Y ?? (at ? at.y - p0.y : 0)) };
  };
  /** Dynamic input box widths (px): a length fits 9999.99 typed, an angle −179.99 or 355.55 */
  const LEN_W = 88, ANG_W = 80;
  /** What the dynamic input asks for now (none: no boxes). An empty box shows, in grey, the value the pointer
   *  gives now (the size as it is dragged); what is typed takes over. */
  const dynFields = (): { label: string; placeholder?: string; unit?: string; head?: React.ReactNode; width?: number }[] => {
    if (!tool) return [];
    const live = (v: number | null | undefined, fallback?: string) => (v === null || v === undefined || !Number.isFinite(v) ? fallback : num(Math.abs(v) < 0.005 ? 0 : v));
    const lenTo = (a: Pt | null | undefined) => (a && cur ? hypot(cur.x - a.x, cur.y - a.y) : null);
    // 0° = to the right, + counterclockwise (−180 … 180)
    const angTo = (a: Pt | null | undefined) => (a && cur && (cur.x !== a.x || cur.y !== a.y) ? (atan2(cur.y - a.y, cur.x - a.x) * 180) / Math.PI : null);
    if (tool === "line" && lineStart) return [{ label: "Length", unit: "mm", placeholder: live(lenTo(lineStart)), width: LEN_W }, { label: "Angle", unit: "°", placeholder: live(angTo(lineStart), "+ccw/−cw"), width: ANG_W }];
    if (tool === "circle" && shapePts.length === 1) { const r = lenTo(shapePts[0]); return [{ label: "Diameter", unit: "mm", placeholder: live(r === null ? null : 2 * r) }]; }
    if (tool === "rect" && shapePts.length === 1) return [
      { label: "X", unit: "mm", placeholder: live(cur ? cur.x - shapePts[0].x : null, "− left"), width: LEN_W },
      { label: "Y", unit: "mm", placeholder: live(cur ? cur.y - shapePts[0].y : null, "− down"), width: LEN_W }];
    if (tool === "polygon" && shapePts.length === 1) {
      const n = polyN() ?? polyNLast(), mode = polyMode(n);
      const d = lenTo(shapePts[0]);
      const sw = (
        <span className="poly-sw" onMouseDown={(e) => e.preventDefault()}>
          {(["flat", "corner"] as PolyMode[]).map((m) => <b key={m} className={mode === m ? "is-on" : ""} onClick={(e) => { e.preventDefault(); setPolyMode(m); }}>{m === "flat" ? "FLAT" : "CORNER"}</b>)}
        </span>
      );
      return [
        { label: "Corners", placeholder: String(polyNLast()), width: 53 },
        { label: mode === "flat" ? "Across flats" : "Corner circle Ø", head: sw, unit: "mm", placeholder: live(d === null ? null : 2 * d), width: 96 },
        { label: "Angle", unit: "°", placeholder: live(angTo(shapePts[0])), width: ANG_W }];
    }
    if (tool === "slot" && shapePts.length === 1) return [{ label: "Distance", unit: "mm", placeholder: live(lenTo(shapePts[0]), "centers"), width: LEN_W }, { label: "Radius", unit: "mm", width: LEN_W }, { label: "Angle", unit: "°", placeholder: live(angTo(shapePts[0])), width: ANG_W }];
    if (tool === "slot" && shapePts.length === 2) {
      // the pointer's distance from the line between the two centers
      const [a, b] = shapePts, L = hypot(b.x - a.x, b.y - a.y);
      const r = cur && L > 0 ? Math.abs((cur.x - a.x) * (b.y - a.y) - (cur.y - a.y) * (b.x - a.x)) / L : null;
      return [{ label: "Radius", unit: "mm", placeholder: live(r), width: LEN_W }];
    }
    if (tool === "xline" && xPts.length === 1) return [{ label: "Angle", unit: "°", placeholder: live(angTo(xPts[0]), "+ccw/−cw"), width: ANG_W }];
    if (tool === "offset" && offPick) {
      const x = offPick.aid?.kind === "xline" ? offPick.aid : null;
      const d = !cur ? null : x ? Math.abs((cur.x - x.p.x) * -x.d.y + (cur.y - x.p.y) * x.d.x) : offPick.ent ? offsetSide(offPick.ent, cur)?.d ?? null : null;
      return [{ label: "Distance", unit: "mm", placeholder: live(d) }];
    }
    if (tool === "fillet" && corner) return [{ label: "Radius", unit: "mm" }];
    if (tool === "chamfer" && corner) return [{ label: "Distance 1", unit: "mm", width: LEN_W }, { label: "Distance 2", unit: "mm", placeholder: "= 1", width: LEN_W }];
    if (tool === "rotate" && rotStage === 2) return [{ label: "Angle", unit: "°", placeholder: live(angTo(rotPivot), "+ccw/−cw"), width: ANG_W }];
    if (tool === "move" && rotStage === 2) return [{ label: "Distance", unit: "mm", placeholder: live(lenTo(rotPivot)) }, { label: "Angle", unit: "°", placeholder: live(angTo(rotPivot), "+ccw/−cw"), width: ANG_W }];
    if (tool === "patternL" && rotStage === 2) return [{ label: "Count", unit: "pcs", placeholder: "2" }, { label: "Distance", unit: "mm", placeholder: live(lenTo(rotPivot)) }, { label: "Angle", unit: "°", placeholder: live(angTo(rotPivot), "+ccw/−cw"), width: ANG_W }];
    if (tool === "patternC" && rotStage === 2) return [{ label: "Count", unit: "pcs", placeholder: "e.g. 6" }, { label: "Angle", unit: "°", placeholder: "360", width: ANG_W }];
    return [];
  };
  /** Where the dynamic input boxes stand (drawing mm). */
  const dynAt = (): Pt | null => tool === "line" ? lineStart : tool === "xline" ? xPts[0] ?? null : (tool === "rotate" || tool === "move" || tool === "patternL" || tool === "patternC") ? rotPivot
    : tool === "offset" ? cur : (tool === "fillet" || tool === "chamfer") ? corner?.at ?? null : shapePts[shapePts.length - 1] ?? null;

  /** Enter in the dynamic input: what is typed is placed. */
  const applyDyn = () => {
    const v = (i: number) => typed(dyn[i] ?? "");
    if (tool === "rotate" && rotStage === 2) {
      const A = v(0);
      if (A === null) { setMessage({ text: "Type the angle, e.g. 90 (minus: clockwise)", bad: true }); return; }
      applyRotate(A);
      return;
    }
    if ((tool === "patternL" || tool === "patternC") && rotStage === 2) { applyPattern(cur); return; }
    if (tool === "move" && rotStage === 2) {
      if (v(0) === null && v(1) === null) { setMessage({ text: "Type distance [Tab] angle, e.g. 50 [Tab] 90", bad: true }); return; }
      const to = moveTarget(cur);
      if (to) applyMove(to);
      return;
    }
    if (tool === "line" && lineStart) {
      if (v(0) === null && v(1) === null) { setMessage({ text: "Type a length and / or an angle", bad: true }); return; }
      const p = polar(lineStart, cur, dyn[0], dyn[1]);
      if (p) addLineTo(p);
      return;
    }
    if (tool === "circle" && shapePts.length === 1) {
      const D = v(0);
      if (!D || D <= 0) { setMessage({ text: "Type the diameter (mm), e.g. 20", bad: true }); return; }
      addShape("circle", [shapePts[0], { x: shapePts[0].x + D / 2, y: shapePts[0].y }]);
      return;
    }
    if (tool === "rect" && shapePts.length === 1) {
      const q = rectCorner(shapePts[0], cur);
      if (!q || (v(0) === null && v(1) === null)) { setMessage({ text: "Type X [Tab] Y (mm), e.g. 200 [Tab] 100", bad: true }); return; }
      addShape("rect", [shapePts[0], q]);
      return;
    }
    if (tool === "polygon" && shapePts.length === 1) { addPolygon(shapePts[0], cur); return; }
    if (tool === "slot" && shapePts.length === 1) {
      const c2 = polar(shapePts[0], cur, dyn[0], dyn[2]);
      if (!c2 || v(0) === null) { setMessage({ text: "Type the distance between the centers", bad: true }); return; }
      const R = v(1);
      if (R && R > 0) { addSlot(shapePts[0], c2, R); return; }
      setShapePts([shapePts[0], c2]);
      resetDyn();
      setMessage({ text: SHAPES.slot.next[1] });
      return;
    }
    if (tool === "slot" && shapePts.length === 2) {
      const R = v(0);
      if (!R || R <= 0) { setMessage({ text: "Type the radius", bad: true }); return; }
      addSlot(shapePts[0], shapePts[1], R);
      return;
    }
    if (tool === "xline" && xPts.length === 1) {
      const A = v(0);
      if (A === null) { setMessage({ text: "Type the angle (degrees: + counter-clockwise, − clockwise)", bad: true }); return; }
      addAids([xlineAt(xPts[0], A)], "Aid line");
      resetDyn();
      setMessage({ text: `Aid line at ${num(A)}° added. Another through the same point, or Esc` });
      return;
    }
    if (tool === "offset" && offPick) {
      const D = v(0);
      if (!D || D <= 0) { setMessage({ text: "Type the distance (mm)", bad: true }); return; }
      doOffset(D, cur);
      return;
    }
    if ((tool === "fillet" || tool === "chamfer") && corner) {
      const a = v(0), b = v(1) ?? a;
      if (!a) { setMessage({ text: tool === "fillet" ? "Type the radius (mm)" : "Type the first distance (mm)", bad: true }); return; }
      const nid = newId(tool === "fillet" ? "ar" : "ln");
      const r = tool === "fillet" ? filletAt(drawing.entities, corner, a, nid) : chamferAt(drawing.entities, corner, corner.first, a, b!, nid);
      if (!r.ok) { setMessage({ text: r.message, bad: true }); return; }
      commit({ ...drawing, entities: r.entities.map((e) => (e.id === nid ? { ...e, drawn: true } : e)) }, tool === "fillet" ? "Radius" : "Chamfer");
      setSelected(null);
      setCorner(null);
      setMessage({ text: `${r.message}. Next corner, or Esc` });
    }
  };

  /** Offset the picked line / arc / circle (or aid line) by d, to the side of `toward`. */
  const doOffset = (d: number, toward: Pt | null) => {
    if (!offPick) return;
    if (offPick.aid && offPick.aid.kind === "xline") {
      const x = offPick.aid;
      const n = { x: -x.d.y, y: x.d.x };
      const side = toward && ((toward.x - x.p.x) * n.x + (toward.y - x.p.y) * n.y) < 0 ? -1 : 1;
      addAids([{ id: aidId(), kind: "xline", p: { x: x.p.x + n.x * d * side, y: x.p.y + n.y * d * side }, d: x.d }], "Offset aid line");
      setMessage({ text: `Aid line offset ${num(d)} mm. Click the next one, or Esc` });
      setOffPick(null);
      return;
    }
    const e = offPick.ent;
    if (!e) return;
    const sd = toward ? offsetSide(e, toward) : null;
    const made = offsetOf(e, d, sd?.side ?? 1, newId());
    if (!made) { setMessage({ text: "Too far inside: the circle or arc would vanish", bad: true }); return; }
    commit({ ...drawing, entities: [...drawing.entities, { ...made, drawn: true }] }, "Offset");
    setSelected(null);
    setOffPick(null);
    setMessage({ text: `Offset ${num(d)} mm. Click the next line, or Esc` });
  };

  const finishLine = () => {
    if (lineStart) setMessage({ text: "Line finished" });
    setLineStart(null);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+C copies the lines picked, Ctrl+V pastes them (not while typing: there the text is copied)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !document.querySelector(".dlg-backdrop")) {
        const t = e.target as HTMLElement | null;
        const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
        const k = e.key.toLowerCase();
        if (!typing && !annot && k === "c" && !tool) { e.preventDefault(); copyPicked(); return; }
        if (!typing && !annot && k === "v") { e.preventDefault(); startPaste(); return; }
        // no tool on: Ctrl+A picks every line (then Ctrl+C, Delete, a Manipulate tool, …)
        if (!typing && !annot && k === "a" && !tool && !paste) {
          e.preventDefault();
          const all = new Set(drawing.entities.map((x) => x.id));
          setPick(all);
          setMessage(all.size ? { text: pickText(all) } : null);
          return;
        }
      }
      if (e.key === "Escape" && paste && !document.querySelector(".dlg-backdrop")) { endPaste(); return; }
      // Delete: the lines picked are erased (not while typing: there it deletes text)
      if (e.key === "Delete" && !tool && pick.size && !annot && !document.querySelector(".dlg-backdrop")) {
        const t = e.target as HTMLElement | null;
        if (!(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) {
          e.preventDefault();
          // the lines and the dimensions picked
          const n = drawing.entities.filter((x) => pick.has(x.id)).length;
          const nd = aids.filter((x) => pick.has(`aid:${x.id}`)).length;
          commit({ ...drawing, entities: drawing.entities.filter((x) => !pick.has(x.id)), aids: aids.filter((x) => !pick.has(`aid:${x.id}`)) }, nd && !n ? (nd === 1 ? "Erase dimension" : "Erase dimensions") : "Delete");
          setPick(new Set());
          setHoverId(null);
          setSelected(null);
          const what = [n ? `${n} ${n === 1 ? "line" : "lines"}` : "", nd ? `${nd} ${nd === 1 ? "dimension" : "dimensions"}` : ""].filter(Boolean).join(" and ");
          setMessage({ text: `${what} deleted (Undo brings ${n + nd === 1 ? "it" : "them"} back)` });
          return;
        }
      }
      // Scale: Ctrl+A picks the whole part (not while typing in a field other than the scale box)
      if (tool === "scale" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !document.querySelector(".dlg-backdrop")) {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA") && !t.closest(".dyn-in")) return;
        e.preventDefault();
        // the box at the part's top-right corner
        pickForScale(drawing.entities.map((x) => x.id), false, { x: report.box.maxX, y: report.box.maxY });
        return;
      }
      // Rotate: Ctrl+A picks the whole part, Enter ends the picking
      if (tool && MANIP.has(tool) && rotStage === 0 && !document.querySelector(".dlg-backdrop")) {
        const t = e.target as HTMLElement | null;
        const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA");
        if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          const all = new Set(drawing.entities.map((x) => x.id));
          setRotSel(all);
          rotDone(all);
          return;
        }
        if (!typing && e.key === "Enter") { rotDone(); return; }
      }
      if (e.key === "Escape" && !tool && pick.size && !document.querySelector(".dlg-backdrop")) { setPick(new Set()); setMessage(null); return; }
      if (e.key !== "Escape" || !tool) return;
      // a pop-up on top gets the Esc, not the tool under it
      if (document.querySelector(".dlg-backdrop")) return;
      // Esc steps back: a line being drawn is finished, a half-done measurement starts again,
      // and otherwise the tool is put away (as clicking its button again)
      if (tool === "line" && lineStart) { finishLine(); return; }
      if (tool && SHAPES[tool] && shapePts.length) { setShapePts([]); resetDyn(); setMessage({ text: "Started again" }); return; }
      if (tool === "xline" && (xPts.length || xBase)) { setXPts([]); setXBase(null); resetDyn(); setMessage({ text: "Aid line finished" }); return; }
      if (tool === "offset" && offPick) { setOffPick(null); setMessage({ text: "Click a line, an arc or a circle" }); return; }
      if ((tool === "fillet" || tool === "chamfer") && corner) { setCorner(null); setMessage({ text: "Click a corner" }); return; }
      if (tool === "extend" && joinFirst) { setJoinFirst(null); setMessage({ text: "Started again" }); return; }
      if (firstPick) { setFirstPick(null); setMessage({ text: "Started again: click the first one" }); return; }
      if (tool === "scale" && scaleSel.size) { setScaleSel(new Set()); setMessage({ text: "Selection cleared" }); return; }
      if (MANIP.has(tool) && rotStage === 2) { setRotStage(1); setRotPivot(null); resetDyn(); setMessage({ text: manipNext(tool) }); return; }
      if (MANIP.has(tool) && rotStage === 1) { setRotStage(0); setMirAxis(null); setMirAsk(null); setMessage({ text: `${rotSel.size} picked. Click or window for more (Ctrl), Enter when done` }); return; }
      if (MANIP.has(tool) && rotSel.size) { setRotSel(new Set()); setMessage({ text: "Selection cleared" }); return; }
      onTool(tool);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Rotate: letting go of Ctrl ends the picking (Ctrl + clicks / windows pick more)
  useEffect(() => {
    if (!tool || !MANIP.has(tool) || rotStage !== 0 || !rotSel.size) return;
    const up = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") rotDone(); };
    window.addEventListener("keyup", up);
    return () => window.removeEventListener("keyup", up);
  });

  // Trim / Extend: what a click would do, shown while hovering.
  const [preview, setPreview] = useState<(EditResult & { ok: true }) | null>(null);
  const editAt = (id: string, p: Pt, shift: boolean): EditResult => {
    if (tool === "erase") return eraseAt(drawing.entities, id);
    if (tool === "alignH" || tool === "alignV") return alignAt(drawing.entities, id, tool === "alignH" ? "h" : "v", drawing.points);
    const extend = (tool === "extend") !== shift;   // Shift swaps trim and extend
    return extend ? extendAt(drawing.entities, id, p) : trimAt(drawing.entities, id, p);
  };
  const lineUnder = (clientX: number, clientY: number) =>
    (document.elementsFromPoint(clientX, clientY).find((el) => el instanceof SVGElement && el.dataset.id) as SVGElement | undefined)?.dataset.id;
  const toModel = (clientX: number, clientY: number, v: View): Pt => {
    const r = host.current!.getBoundingClientRect();
    return { x: (clientX - r.left - v.tx) / v.s, y: -(clientY - r.top - v.ty) / v.s };
  };
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback((b: Box) => {
    if (!size.w) return;
    const w = Math.max(size.w - PANEL_W - 2 * MARGIN, 80), h = Math.max(size.h - 2 * MARGIN, 80);
    const bw = Math.max(b.maxX - b.minX, 1), bh = Math.max(b.maxY - b.minY, 1);
    const s = Math.min(w / bw, h / bh);
    setView({
      s,
      tx: MARGIN + (w - bw * s) / 2 - b.minX * s,
      ty: MARGIN + (h - bh * s) / 2 + b.maxY * s,
    });
  }, [size.w, size.h]);

  // loose points count for "show everything", so stray points far away are not missed
  // an empty canvas (New part): 1000 × 700 mm, 0,0 at the lower left
  const empty = !drawing.entities.length && !(drawing.aids ?? []).length && !(drawing.points ?? []).length;
  const fitAll = useCallback(() => fit(empty ? { minX: 0, minY: 0, maxX: 1000, maxY: 700 }
    : (drawing.points ?? []).reduce((b, { p }) => union(b, { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }), report.box)),
    [fit, report.box, drawing.points, empty]);
  useEffect(() => { if (!view) fitAll(); }, [view, fitAll]);
  // a double click with the middle button: Fit, as the Fit button
  const middleDouble = useMiddleDouble(() => { setSelected(null); fitAll(); });

  // Wheel zooms around the cursor (non-passive so the page does not scroll).
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // over the Geometry check panel the wheel scrolls the panel, not the drawing
      if ((e.target as Element | null)?.closest?.(".gcheck, .canvas-ui")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.pow(1.0015, -e.deltaY);
      setView((v) => v && { s: v.s * k, tx: mx - (mx - v.tx) * k, ty: my - (my - v.ty) * k });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Only the middle button pans (the left and right ones click: the right one ends a line, a rotation's picking).
  // With no tool (picking) and with Trace / Open cut and the like, the left button clicks a line or drags a selection box:
  //   left to right = window (lines fully inside), right to left = crossing (lines touched).
  const drag = useRef<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; button: number } | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const local = (e: React.PointerEvent) => {
    const r = host.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    // a finger or a pen: the typing boxes dock out of the way of the next tap (a mouse: beside the point)
    if ((e.pointerType === "touch" || e.pointerType === "pen") !== touchInput) setTouchInput(e.pointerType === "touch" || e.pointerType === "pen");
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    if ((e.target as Element).closest(".gcheck, .canvas-ui, .dyn-in, .annot-ui")) return;
    if (middleDouble(e)) { e.preventDefault(); return; }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    // pasting: a left click places a copy, a right click stops (the middle button still pans)
    if (paste && view && e.button !== 1) {
      if (e.button === 0) placePaste(snapAt(e.clientX, e.clientY, view, null).p);
      else endPaste();
      return;
    }
    // no tool on: a grip of a line drawn here is dragged (lines from the file have none)
    if (e.button === 0 && !tool && view) {
      const gr = gripAt(drawing.entities.filter((x) => x.drawn), toModel(e.clientX, e.clientY, view), SNAP_PX / view.s);
      const orig = gr && drawing.entities.find((x) => x.id === gr.id);
      if (gr && orig) {
        setGrip({ ...gr, orig, now: orig });
        press.current = { x: e.clientX, y: e.clientY, button: 0 };
        return;
      }
    }
    // MARKINGS: a click picks the place (snapped), and the panel asks what goes there; a right click drops it
    if (tool === "markings" && view && e.button !== 1) {
      if (e.button === 2) { if (mark) { setMark(null); setMessage({ text: "Marking dropped" }); } return; }
      const prefs = loadMarkPrefs();
      setMark({ at: snapAt(e.clientX, e.clientY, view, null).p, step: 1, shape: mark?.shape ?? prefs.shape, text: "", size: prefs.size });
      return;
    }
    if (e.button === 0 && tool && (MARKING[tool] || tool === "hole" || tool === "commonCut" || tool === "annotate" || tool === "scale" || (MANIP.has(tool) && rotStage === 0))) {
      // Annotation: a press outside the box being typed in places it first
      if (tool === "annotate" && annot) placeAnnot();
      const p = local(e);
      setBox({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      return;
    }
    // no tool on: a drag picks with a window (left to right: lines fully inside; right to left: lines it touches);
    // the middle button pans
    if (e.button === 0 && !tool) {
      const p = local(e);
      setBox({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      press.current = { x: e.clientX, y: e.clientY, button: 0 };
      return;
    }
    // only the middle button pans: the left and right ones click for the tool (dragged, they do nothing)
    if (e.button === 1) drag.current = { x: e.clientX, y: e.clientY };
    press.current = { x: e.clientX, y: e.clientY, button: e.button };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (grip && view) {
      // the grip follows the pointer; points snap (not to the line itself), an end also horizontal / vertical
      const p = toModel(e.clientX, e.clientY, view);
      const others = drawing.entities.filter((x) => x.id !== grip.id);
      const o0 = grip.orig;
      const from = o0.kind === "line" && (grip.g === "a" || grip.g === "b") ? (grip.g === "a" ? o0.b : o0.a) : null;
      const sn = findSnap(p, SNAP_PX / view.s, others, aids, snapSet, from);
      const o = !sn && from && snapSet.has("ortho") ? orthoSnap(from, p) : null;
      const q = sn?.p ?? o?.p ?? p;
      setCursor({ p: q, snapped: !!(sn || o), kind: sn?.kind ?? (o ? "ortho" : undefined), dir: o?.dir });
      setGrip({ ...grip, now: dragGrip(o0, grip.g, grip.p, q) });
      return;
    }
    if (box) { const p = local(e); setBox((b) => b && { ...b, x1: p.x, y1: p.y }); return; }
    if (paste && view && !drag.current) { setCursor(snapAt(e.clientX, e.clientY, view, null)); return; }
    const d = drag.current;
    if (!d) {
      {
        // a circle or an arc under the pointer: its centre shows (where it is in the view; no zooming to it)
        let c: Pt | null = null;
        if (view) {
          const m = toModel(e.clientX, e.clientY, view), tol = 6 / view.s;
          let best = tol;
          for (const en of drawing.entities) {
            if (en.kind !== "arc" && en.kind !== "circle") continue;
            const dx = m.x - en.c.x, dy = m.y - en.c.y, d = Math.abs(Math.hypot(dx, dy) - en.r);
            if (d > best) continue;
            if (en.kind === "arc") {
              const a = (((Math.atan2(dy, dx) * 180) / Math.PI - en.start) % 360 + 360) % 360, sw = ((en.end - en.start) % 360 + 360) % 360 || 360;
              if (a > sw + (tol / en.r) * (180 / Math.PI)) continue;
            }
            best = d; c = en.c;
          }
        }
        setHoverCenter((o) => (o === c || (o && c && o.x === c.x && o.y === c.y) ? o : c));
      }
      if (!tool) {
        // a line drawn here under the pointer shows its grips
        const id = lineUnder(e.clientX, e.clientY);
        const en = id && !id.startsWith("aid:") ? drawing.entities.find((x) => x.id === id) : undefined;
        setHoverId(en?.drawn ? en.id : null);
        return;
      }
      if ((tool === "fillet" || tool === "chamfer") && view) { setCornerHover(corner ? null : cornerAt(drawing.entities, toModel(e.clientX, e.clientY, view), SNAP_PX / view.s)?.at ?? null); return; }
      if ((tool && DRAWING_TOOLS.has(tool) || tool === "dimension" || (tool === "markings" && !mark)) && view) { setCursor(snapAt(e.clientX, e.clientY, view, tool === "markings" ? null : undefined)); return; }
      if (tool === "mirror" && rotStage === 1) { if (!mirAsk) setMirAxis(axisUnder(e.clientX, e.clientY)); return; }
      if ((tool === "rotate" || tool === "move" || tool === "patternL" || tool === "patternC") && rotStage > 0 && view) { setCursor(snapAt(e.clientX, e.clientY, view, (tool === "move" || tool === "patternL") && rotStage === 2 ? rotPivot : null)); return; }
      // hover with Trim / Extend: preview the result
      if (tool && EDITING[tool] && view) {
        if (tool === "extend" && (e.ctrlKey || joinFirst)) { setPreview(null); return; }
        const id = lineUnder(e.clientX, e.clientY);
        if (id?.startsWith("aid:")) { setPreview(null); return; }
        const r = id ? editAt(id, toModel(e.clientX, e.clientY, view), e.shiftKey) : null;
        setPreview(r && r.ok ? r : null);
        if (r && !r.ok) setMessage({ text: r.message, bad: true }); else if (message?.bad) setMessage(null);
      }
      return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    drag.current = { x: e.clientX, y: e.clientY };
    setView((v) => v && { ...v, tx: v.tx + dx, ty: v.ty + dy });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    drag.current = null;
    const pr = press.current;
    press.current = null;
    const isClick = !!pr && hypot(e.clientX - pr.x, e.clientY - pr.y) <= 4;
    if (grip) {
      const g = grip;
      setGrip(null);
      setCursor(null);
      if (!isClick && g.now && g.now !== g.orig) {
        const n = g.now;
        const what = n.kind === "line" ? (g.g === "mid" ? "Move line" : "Stretch line") : g.g === "c" ? `Move ${n.kind}` : g.g === "r" ? "Radius" : "Lengthen arc";
        commit({ ...drawing, entities: drawing.entities.map((x) => (x.id === g.id ? n : x)) }, what);
        setSelected(null);
        setMessage({ text: n.kind === "line" ? `Line ${fmtMm(hypot(n.b.x - n.a.x, n.b.y - n.a.y))}` : n.kind === "circle" ? `Circle Ø ${num(2 * n.r)} mm` : n.kind === "arc" ? `Arc R ${num(n.r)} mm` : what });
        return;
      }
      // a click on a grip picks its line
      const next = new Set([g.id]);
      setPick(next);
      setMessage({ text: pickText(next) });
      return;
    }
    if (!tool && pr?.button === 0 && box && !isClick && view) {
      const b = box;
      setBox(null);
      const ids = [...idsInBox(b, view, drawing.entities), ...dimsInBox(b, view, aids)];
      const more = e.ctrlKey || e.metaKey;
      const next = new Set<string>(more ? [...pick, ...ids] : ids);
      setPick(next);
      setMessage(next.size ? { text: pickText(next) } : { text: b.x1 < b.x0 ? "No line touches the box" : "No line is fully inside the box" });
      return;
    }
    if (isClick && !tool && pr!.button === 0) {
      setBox(null);
      const id = lineUnder(e.clientX, e.clientY);
      // a line, or a dimension (its line or its number)
      const en = id && !id.startsWith("aid:") ? drawing.entities.find((x) => x.id === id) : undefined;
      const dim = id?.startsWith("aid:") && aids.some((x) => `aid:${x.id}` === id && x.kind === "dim") ? id : undefined;
      const key = en?.id ?? dim;
      if (!key) { if (pick.size) { setPick(new Set()); setMessage(null); } return; }
      const more = e.ctrlKey || e.metaKey;
      const next = new Set<string>(more ? pick : []);
      if (more && pick.has(key)) next.delete(key); else next.add(key);
      setPick(next);
      setMessage(next.size ? { text: pickText(next) } : null);
      return;
    }
    if (isClick && (tool === "mirror" || tool === "move") && view && (rotStage > 0 || pr!.button === 2)) {
      if (rotStage === 0) { rotDone(); return; }                 // right click ends the picking
      if (pr!.button !== 0) return;
      if (tool === "mirror") {
        const ax = axisUnder(e.clientX, e.clientY);
        if (mirAsk) { setMirAsk(null); return; }                 // a click beside the box: back to the axis
        if (!ax) { setMessage({ text: "Click a straight line or an aid line as the mirror axis", bad: true }); return; }
        setMirAxis(ax);
        setMirAsk({ ax, x: e.clientX, y: e.clientY });
        return;
      }
      const sn = snapAt(e.clientX, e.clientY, view, rotStage === 2 ? rotPivot : null);
      if (rotStage === 1) {
        setRotPivot(sn.p);
        setRotStage(2);
        resetDyn();
        setMessage({ text: "Move by hand and click where it goes, or type distance [Tab] angle + Enter (0° = to the right)" });
        return;
      }
      const to = moveTarget(sn.p);
      if (to) applyMove(to);
      return;
    }
    if (isClick && (tool === "patternL" || tool === "patternC") && view && (rotStage > 0 || pr!.button === 2)) {
      if (rotStage === 0) { rotDone(); return; }                 // right click ends the picking
      if (pr!.button !== 0) return;
      const sn = snapAt(e.clientX, e.clientY, view, tool === "patternL" && rotStage === 2 ? rotPivot : null);
      if (rotStage === 1) {
        setRotPivot(sn.p);
        setRotStage(2);
        resetDyn();
        setMessage({ text: tool === "patternC" ? "Type the count (in all, the original included) + Enter; [Tab] an angle to spread them over less than a full circle" : "Type count [Tab] distance [Tab] angle + Enter (0° = to the right), or click where the next one goes" });
        return;
      }
      applyPattern(sn.p);
      return;
    }
    if (isClick && tool === "rotate" && view && (rotStage > 0 || pr!.button === 2)) {
      if (rotStage === 0) { rotDone(); return; }                 // right click ends the picking
      if (pr!.button !== 0) return;
      const sn = snapAt(e.clientX, e.clientY, view, null);
      if (rotStage === 1) {
        setRotPivot(sn.p);
        setRotStage(2);
        resetDyn();
        setMessage({ text: "Turn by hand (0° = to the right) and click, or type the angle + Enter: + counterclockwise, − clockwise" });
        return;
      }
      const A = typed(dyn[0] ?? "") ?? (rotPivot ? handAngle(rotPivot, sn.p, sn.snapped) : null);
      if (A === null) { setMessage({ text: "Click away from the point turned around", bad: true }); return; }
      applyRotate(A);
      return;
    }
    if (isClick && tool === "line" && view) {
      if (pr!.button === 2) { finishLine(); return; }        // right click ends the line
      if (pr!.button !== 0) return;
      const at = snapAt(e.clientX, e.clientY, view);
      if (!lineStart) { setLineStart(at.p); resetDyn(); setMessage({ text: "Now click the end point, or type length [Tab] angle + Enter" }); return; }
      const p = polar(lineStart, at.p, dyn[0], dyn[1]) ?? at.p;
      addLineTo(p);
      return;
    }
    if (isClick && tool && SHAPES[tool] && view) {
      if (pr!.button === 2) { if (shapePts.length) { setShapePts([]); resetDyn(); setMessage({ text: "Started again" }); } return; }
      if (pr!.button !== 0) return;
      const sn = snapAt(e.clientX, e.clientY, view).p;
      // what is typed holds the point (a rectangle's X / Y, a slot's distance / angle)
      const at = tool === "rect" && shapePts.length === 1 ? rectCorner(shapePts[0], sn) ?? sn
        : tool === "slot" && shapePts.length === 1 ? polar(shapePts[0], sn, dyn[0], dyn[2]) ?? sn : sn;
      if (tool === "slot" && shapePts.length === 1 && typed(dyn[1] ?? "")) { addSlot(shapePts[0], at, typed(dyn[1] ?? "")!); return; }
      if (tool === "slot" && shapePts.length === 2 && typed(dyn[0] ?? "")) { addSlot(shapePts[0], shapePts[1], typed(dyn[0] ?? "")!); return; }
      if (tool === "circle" && shapePts.length === 1 && typed(dyn[0] ?? "")) { applyDyn(); return; }
      if (tool === "polygon" && shapePts.length === 1) { addPolygon(shapePts[0], sn); return; }
      const pts = [...shapePts, at];
      if (pts.length > 1 && hypot(at.x - pts[pts.length - 2].x, at.y - pts[pts.length - 2].y) < 1e-6) return;
      resetDyn();
      const need = tool === "arc" || tool === "slot" ? 3 : 2;
      if (tool === "polygon") { setShapePts(pts); setDynIdx(1); setMessage({ text: POLY_NEXT[polyMode(polyNLast())] }); return; }
      if (pts.length < need) { setShapePts(pts); setMessage({ text: SHAPES[tool].next[pts.length - 1] }); return; }
      addShape(tool, pts);
      return;
    }
    if (isClick && pr!.button === 0 && tool === "xline" && view) {
      const sn = snapAt(e.clientX, e.clientY, view);
      const hitId = lineUnder(e.clientX, e.clientY);
      const lineOf = (id: string | undefined): { a: Pt; b: Pt } | null => {
        if (!id) return null;
        if (id.startsWith("aid:")) { const a = aids.find((x) => `aid:${x.id}` === id); return a?.kind === "xline" ? { a: a.p, b: { x: a.p.x + a.d.x, y: a.p.y + a.d.y } } : a?.kind === "cline" ? { a: a.a, b: a.b } : null; }
        const en = drawing.entities.find((x) => x.id === id);
        return en?.kind === "line" ? { a: en.a, b: en.b } : null;
      };
      // Ctrl: half way between a line and a point (or a parallel line)
      if (e.ctrlKey || xBase) {
        if (!xBase) {
          const l = lineOf(hitId);
          if (!l) { setMessage({ text: "Ctrl + click a straight line (or an aid line) first", bad: true }); return; }
          setXBase(l); setXPts([]);
          setMessage({ text: "Now click a point or a parallel line: the aid line goes half way between" });
          return;
        }
        const l2 = sn.snapped ? null : lineOf(hitId);
        let to = sn.p;
        if (l2) {
          // a parallel line: the point of it nearest the click
          const d = { x: l2.b.x - l2.a.x, y: l2.b.y - l2.a.y }, L = hypot(d.x, d.y) || 1;
          const t = ((sn.p.x - l2.a.x) * d.x + (sn.p.y - l2.a.y) * d.y) / (L * L);
          to = { x: l2.a.x + d.x * t, y: l2.a.y + d.y * t };
        }
        const x = xlineMiddle(xBase.a, xBase.b, to);
        setXBase(null);
        if (!x) return;
        addAids([x], "Aid line");
        setMessage({ text: "Aid line half way added. Ctrl + click a line for another, or Esc" });
        return;
      }
      if (!xPts.length) { setXPts([sn.p]); resetDyn(); setMessage({ text: "Now click a point it goes through, or type its angle + Enter" }); return; }
      const x = typed(dyn[0] ?? "") !== null ? xlineAt(xPts[0], typed(dyn[0] ?? "")!) : xlineThrough(xPts[0], sn.p);
      if (!x) return;
      addAids([x], "Aid line");
      resetDyn();
      setMessage({ text: "Aid line added. Another through the same point, or Esc" });
      return;
    }
    if (isClick && pr!.button === 0 && tool === "offset" && view) {
      if (!offPick) {
        const id = lineUnder(e.clientX, e.clientY);
        if (id?.startsWith("aid:")) {
          const a = aids.find((x) => `aid:${x.id}` === id);
          if (a?.kind === "xline") { setOffPick({ aid: a }); resetDyn(); setMessage({ text: "Now click the side (points snap), or type the distance + Enter" }); }
          else setMessage({ text: "Only aid lines can be offset among the aids", bad: true });
          return;
        }
        const en = id ? drawing.entities.find((x) => x.id === id) : undefined;
        if (!en || en.kind === "spline") { setMessage({ text: "Click a line, an arc, a circle or an aid line", bad: true }); return; }
        setOffPick({ ent: en });
        setMessage({ text: "Now click the side (points snap), or type the distance + Enter" });
        return;
      }
      const sn = snapAt(e.clientX, e.clientY, view);
      const D = typed(dyn[0] ?? "");
      if (D && D > 0) { doOffset(D, sn.p); return; }
      // through the point clicked
      const x = offPick.aid?.kind === "xline" ? offPick.aid : null;
      const d = x ? Math.abs((sn.p.x - x.p.x) * -x.d.y + (sn.p.y - x.p.y) * x.d.x) : offPick.ent ? offsetSide(offPick.ent, sn.p)?.d ?? 0 : 0;
      if (d < 1e-6) { setMessage({ text: "Click beside it (on the side to offset to)", bad: true }); return; }
      doOffset(d, sn.p);
      return;
    }
    if (isClick && pr!.button === 0 && (tool === "fillet" || tool === "chamfer") && view) {
      const p = toModel(e.clientX, e.clientY, view);
      const c = cornerAt(drawing.entities, p, SNAP_PX / view.s);
      if (!c) { setMessage({ text: "Click a corner where exactly two straight lines meet", bad: true }); return; }
      // chamfer: the first distance goes on the line nearer the click
      const dir = (id: string) => { const l = drawing.entities.find((x) => x.id === id) as Extract<Entity, { kind: "line" }>; const far = hypot(l.a.x - c.at.x, l.a.y - c.at.y) < hypot(l.b.x - c.at.x, l.b.y - c.at.y) ? l.b : l.a; const L = hypot(far.x - c.at.x, far.y - c.at.y) || 1; return { x: (far.x - c.at.x) / L, y: (far.y - c.at.y) / L }; };
      const v = { x: p.x - c.at.x, y: p.y - c.at.y };
      const d0 = dir(c.ids[0]), d1 = dir(c.ids[1]);
      const first = v.x * d0.x + v.y * d0.y >= v.x * d1.x + v.y * d1.y ? c.ids[0] : c.ids[1];
      setCorner({ ...c, first });
      setCornerHover(null);
      if (typed(dyn[0] ?? "")) { setMessage({ text: "Enter to apply the value typed, or type another" }); return; }
      setMessage({ text: tool === "fillet" ? "Type the radius + Enter" : "Type distance 1 [Tab] distance 2 + Enter" });
      return;
    }
    if (isClick && pr!.button === 0 && tool === "extend" && view && (e.ctrlKey || joinFirst)) {
      const id = lineUnder(e.clientX, e.clientY);
      const p = toModel(e.clientX, e.clientY, view);
      const en = id ? drawing.entities.find((x) => x.id === id) : undefined;
      if (!en || en.kind !== "line") { setMessage({ text: "Ctrl + click a straight line", bad: true }); return; }
      if (!joinFirst) { setJoinFirst({ id: en.id, p }); setPreview(null); setMessage({ text: "Now click the second line" }); return; }
      const r = joinLines(drawing.entities, joinFirst.id, joinFirst.p, en.id, p);
      setJoinFirst(null);
      if (!r.ok) { setMessage({ text: r.message, bad: true }); return; }
      commit({ ...drawing, entities: r.entities }, "Join lines");
      setSelected(null);
      setMessage({ text: r.message });
      return;
    }
    if (isClick && pr!.button === 0 && tool === "erase") {
      const id = lineUnder(e.clientX, e.clientY);
      if (id?.startsWith("aid:")) {
        const a = aids.find((x) => `aid:${x.id}` === id);
        commit({ ...drawing, aids: aids.filter((x) => `aid:${x.id}` !== id) }, a?.kind === "dim" ? "Erase dimension" : "Erase aid line");
        setMessage({ text: a?.kind === "dim" ? "Dimension erased" : "Aid line erased" });
        return;
      }
    }
    if (pr && pr.button === 0 && tool === "sweep" && isClick) {
      const id = lineUnder(e.clientX, e.clientY);
      if (id && sweptIds.has(id)) {
        const next = new Set(keep);
        if (next.has(id)) next.delete(id); else next.add(id);
        setKeep(next);
        setMessage({ text: next.has(id) ? "Kept: this line stays" : "This line will be swept" });
      }
      return;
    }
    if (pr && pr.button === 0 && tool && MEASURING[tool] && view && isClick) {
      measureClick(e.clientX, e.clientY, view);
      return;
    }
    if (pr && pr.button === 0 && tool && EDITING[tool] && view && isClick) {
      const id = lineUnder(e.clientX, e.clientY);
      if (!id || id.startsWith("aid:")) return;
      const r = editAt(id, toModel(e.clientX, e.clientY, view), e.shiftKey);
      if (r.ok) {
        commit({ ...drawing, entities: r.entities, points: r.points ?? drawing.points }, IMPORT_TOOLS.find((t) => t.id === tool)?.label ?? "Edit");
        setSelected(null);
        setPreview(null);
        if (tool === "alignH" || tool === "alignV") setView(null);   // the part turned: fit it again
      }
      setMessage({ text: r.message, bad: !r.ok });
      return;
    }
    const b = box;
    setBox(null);
    if (tool === "annotate" && b && view) {
      const r = host.current!.getBoundingClientRect();
      const m = (x: number, y: number) => toModel(x + r.left, y + r.top, view);
      let p = m(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1)), q = m(Math.max(b.x0, b.x1), Math.max(b.y0, b.y1));
      // a click (no box dragged): a box for about 12 letters from there
      if (hypot(b.x1 - b.x0, b.y1 - b.y0) <= 4) q = { x: p.x + Math.max(annotCap * 12, 120 / view.s), y: p.y - annotCap * 1.9 };
      setAnnot({ minX: p.x, maxX: q.x, minY: q.y, maxY: p.y, text: "" });
      setMessage({ text: "Type the text; drag the frame to move the box, its handles to resize it; click outside or OK to place it, Esc to drop it" });
      return;
    }
    if (tool === "hole" && b && view) {
      if (hypot(b.x1 - b.x0, b.y1 - b.y0) > 4) { holeBox(b, view); return; }
      const id = lineUnder(e.clientX, e.clientY);
      if (id) holeAt(id);
      return;
    }
    if (tool && MANIP.has(tool) && rotStage === 0 && b && view) {
      const win = hypot(b.x1 - b.x0, b.y1 - b.y0) > 4;
      const hit = win ? null : lineUnder(e.clientX, e.clientY);
      const ids = win ? idsInBox(b, view, drawing.entities) : hit && !hit.startsWith("aid:") ? [hit] : [];
      if (!ids.length) { if (win) setMessage({ text: b.x1 < b.x0 ? "No line touches the box" : "No line is fully inside the box" }); return; }
      pickForRotate(ids, e.ctrlKey || e.metaKey);
      return;
    }
    if (tool === "scale" && b && view) {
      if (hypot(b.x1 - b.x0, b.y1 - b.y0) > 4) {
        const ids = idsInBox(b, view, drawing.entities);
        if (!ids.length) setMessage({ text: b.x1 < b.x0 ? "No line touches the box" : "No line is fully inside the box" });
        else pickForScale(ids, true, toModel(e.clientX, e.clientY, view));
        return;
      }
      const id = lineUnder(e.clientX, e.clientY);
      if (id) pickForScale([id], true, toModel(e.clientX, e.clientY, view));
      return;
    }
    if (tool === "commonCut" && b && view) {
      if (hypot(b.x1 - b.x0, b.y1 - b.y0) > 4) { commonBox(b, view); return; }
      const id = lineUnder(e.clientX, e.clientY);
      if (id) commonAt(id);
      return;
    }
    const mark = tool ? MARKING[tool] : undefined;
    if (!b || !mark || !view) return;
    if (hypot(b.x1 - b.x0, b.y1 - b.y0) > 4) { markBox(b, mark.role, view); return; }
    // a click: the line under the pointer
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof SVGElement && el.dataset.id);
    const id = (hit as SVGElement | undefined)?.dataset.id;
    if (id) markLine(id, mark.role);
  };

  // Hole: a closed cutting contour cut slowly. Marked contour by contour; again unmarks.
  const closedContours = useMemo(() => report.contours.filter((c) => c.closed), [report]);
  const toggleHoles = (contours: { entityIds: string[] }[]) => {
    const ids = new Set(contours.flatMap((c) => c.entityIds));
    const all = drawing.entities.filter((e) => ids.has(e.id)).every((e) => e.slow);
    const g = keepMarkRules(drawing.entities, drawing.entities.map((e) => (ids.has(e.id) ? { ...e, slow: all ? undefined : true } : e)));
    const why = g.outer ? "the outer contour can't be a hole, it is always plain cut" : "";
    if (!g.changed) { setMessage({ text: why ? `Not marked: ${why}` : "Nothing to change", bad: !!why }); return; }
    commit({ ...drawing, entities: g.entities }, all ? "Unmark hole" : "Mark hole");
    setSelected(null);
    // count contours that really changed (the outer one may have been held back)
    const changedIds = new Set(g.entities.filter((e, i) => e !== drawing.entities[i]).map((e) => e.id));
    const n = contours.filter((c) => c.entityIds.some((id) => changedIds.has(id))).length;
    const text = all ? `${n} ${n === 1 ? "hole" : "holes"} unmarked` : `${n} ${n === 1 ? "contour" : "contours"} → hole (cut slowly)`;
    setMessage({ text: why ? `${text}; ${why}` : text, bad: !!why });
  };
  const holeAt = (id: string) => {
    const e = drawing.entities.find((x) => x.id === id);
    if (!e) return;
    if (roleOf(e) !== "cut") { setMessage({ text: "Only cutting contours can be holes (this line is tracing or open cut)", bad: true }); return; }
    const c = closedContours.find((x) => x.entityIds.includes(id));
    if (!c) { setMessage({ text: "This contour is not closed: close it first (see Geometry check)", bad: true }); return; }
    toggleHoles([c]);
  };
  const holeBox = (b: { x0: number; y0: number; x1: number; y1: number }, v: View) => {
    const toMm = (x: number, y: number): Pt => ({ x: (x - v.tx) / v.s, y: -(y - v.ty) / v.s });
    const a = toMm(Math.min(b.x0, b.x1), Math.max(b.y0, b.y1)), c = toMm(Math.max(b.x0, b.x1), Math.min(b.y0, b.y1));
    const rect = { minX: a.x, minY: a.y, maxX: c.x, maxY: c.y };
    const crossing = b.x1 < b.x0;
    const byId = new Map(drawing.entities.map((e) => [e.id, e]));
    const hit = closedContours.filter((ct) => {
      const pts = ct.entityIds.flatMap((id) => pointsAlong(byId.get(id)!));
      return crossing ? touchesRect(pts, rect) : pts.every((p) => inRect(p, rect));
    });
    if (!hit.length) { setMessage({ text: crossing ? "No closed contour touches the box" : "No closed contour is fully inside the box" }); return; }
    toggleHoles(hit);
  };

  // Common cut (the part's tick box): every straight line of the outline; this tool leaves lines out of
  // it, line by line; again takes them back.
  const commonTicked = !!(nestRules?.commonCut ?? properties?.commonCut);
  const commonOk = useMemo(() => commonCutOk(drawing.entities), [drawing.entities]);
  const toggleCommon = (ids: string[]) => {
    const set = new Set(ids);
    const all = drawing.entities.filter((e) => set.has(e.id)).every((e) => e.noCommon);
    commit({ ...drawing, entities: drawing.entities.map((e) => (set.has(e.id) ? { ...e, common: undefined, noCommon: all ? undefined : true } : e)) }, all ? "Back to common cut" : "Leave out of common cut");
    setSelected(null);
    const n = set.size, lines = `${n} ${n === 1 ? "line" : "lines"}`;
    setMessage({ text: (all ? `${lines} back to common cut` : `${lines} left out of common cut (cut on their own)`) + (commonTicked ? "" : ". Common cut is not ticked for this part (Properties): no line is shared until it is") });
  };
  const commonAt = (id: string) => {
    const e = drawing.entities.find((x) => x.id === id);
    if (!e) return;
    if (roleOf(e) !== "cut") { setMessage({ text: "Only cutting lines are common cut (this line is tracing or open cut)", bad: true }); return; }
    if (e.kind !== "line") { setMessage({ text: "Only straight lines are common cut", bad: true }); return; }
    if (!commonOk.has(id)) { setMessage({ text: "Only the outline's lines are common cut (holes are not; an outline that is not closed: see Geometry check)", bad: true }); return; }
    toggleCommon([id]);
  };
  const commonBox = (b: { x0: number; y0: number; x1: number; y1: number }, v: View) => {
    const toMm = (x: number, y: number): Pt => ({ x: (x - v.tx) / v.s, y: -(y - v.ty) / v.s });
    const a = toMm(Math.min(b.x0, b.x1), Math.max(b.y0, b.y1)), c = toMm(Math.max(b.x0, b.x1), Math.min(b.y0, b.y1));
    const rect = { minX: a.x, minY: a.y, maxX: c.x, maxY: c.y };
    const crossing = b.x1 < b.x0;
    const ids = drawing.entities.filter((e) => {
      if (!commonOk.has(e.id)) return false;
      const pts = pointsAlong(e);
      return crossing ? touchesRect(pts, rect) : pts.every((p) => inRect(p, rect));
    }).map((e) => e.id);
    if (!ids.length) { setMessage({ text: `No straight line of the outline is ${crossing ? "touching" : "fully inside"} the box` }); return; }
    toggleCommon(ids);
  };

  // Color lines: a pop-up with every color in the part and the operation its lines get
  const [colouring, setColouring] = useState(false);

  // Lines in a selection box get the role; when they all have it already, they go back to cutting.
  const markBox = (b: { x0: number; y0: number; x1: number; y1: number }, role: Role, v: View) => {
    const toMm = (x: number, y: number): Pt => ({ x: (x - v.tx) / v.s, y: -(y - v.ty) / v.s });
    const a = toMm(Math.min(b.x0, b.x1), Math.max(b.y0, b.y1)), c = toMm(Math.max(b.x0, b.x1), Math.min(b.y0, b.y1));
    const rect = { minX: a.x, minY: a.y, maxX: c.x, maxY: c.y };
    const crossing = b.x1 < b.x0;
    const ids = new Set(drawing.entities.filter((e) => {
      const pts = pointsAlong(e);
      return crossing ? touchesRect(pts, rect) : pts.every((p) => inRect(p, rect));
    }).map((e) => e.id));
    if (!ids.size) { setMessage({ text: crossing ? "No line touches the box" : "No line is fully inside the box" }); return; }
    const all = drawing.entities.filter((e) => ids.has(e.id)).every((e) => roleOf(e) === role);
    const next = all ? "cut" : role;
    const g = keepMarkRules(drawing.entities, drawing.entities.map((e) => (ids.has(e.id) ? { ...e, role: next } : e)));
    const why = markRulesText(g.outer, g.closed);
    if (!g.changed) { setMessage({ text: why ? `Not marked: ${why}` : `Already ${ROLE_LABEL[next].toLowerCase()}`, bad: !!why }); return; }
    commit({ ...drawing, entities: g.entities }, `${next === "cut" ? "Unmark" : "Mark"} ${role === "trace" ? "tracing" : "open cut"}`);
    setSelected(null);
    const text = `${g.changed} ${g.changed === 1 ? "line" : "lines"} → ${ROLE_LABEL[next].toLowerCase()}`;
    setMessage({ text: why ? `${text}; ${why}` : text, bad: !!why });
  };

  // Marks the clicked line; clicking a marked line again makes it a cutting line again.
  const markLine = (id: string, role: Role) => {
    const line = drawing.entities.find((e) => e.id === id);
    if (!line) return;
    const next = roleOf(line) === role ? "cut" : role;
    const g = keepMarkRules(drawing.entities, drawing.entities.map((e) => (e.id === id ? { ...e, role: next } : e)));
    if (!g.changed) { setMessage({ text: `Not marked: ${g.outer ? "the outer contour is always plain cut" : "a closed contour can't be open cut"}`, bad: true }); return; }
    commit({ ...drawing, entities: g.entities }, `${next === "cut" ? "Unmark" : "Mark"} ${role === "trace" ? "tracing" : "open cut"}`);
    setSelected(null);
    setMessage({ text: next === "cut" ? "1 line unmarked (cutting)" : `1 line → ${ROLE_LABEL[next].toLowerCase()}` });
  };

  // Sweep: lines on top of other lines (0.1 mm), lines outside the part outline and loose points,
  // highlighted together; click a line to keep it, Delete removes the rest in one step.
  const swept = useMemo(() => {
    const ids = (c: CheckId) => report.checks.find((x) => x.id === c)?.entityIds ?? [];
    return { doubles: ids("doubles"), outside: ids("separate"), points: (drawing.points ?? []).map((x) => x.id) };
  }, [report, drawing.points]);
  const sweptIds = useMemo(() => new Set([...swept.doubles, ...swept.outside]), [swept]);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const sweepCount = sweptIds.size - [...keep].filter((id) => sweptIds.has(id)).length + swept.points.length;
  const sweepNow = () => {
    const drop = new Set([...sweptIds].filter((id) => !keep.has(id)));
    const n = drop.size + swept.points.length;
    commit({ ...drawing, entities: drawing.entities.filter((e) => !drop.has(e.id)), points: [] }, "Sweep");
    setTool(null);
    setKeep(new Set());
    setSelected(null);
    setMessage({ text: `Swept: ${n} ${n === 1 ? "item" : "items"} removed` });
  };

  const onTool = (id: string) => {
    setPaste(null);
    // Rotate, Mirror, Move, Scale and the patterns with lines picked first (no tool on): those are what the
    // tool works on, so it goes straight on to its next step (dimensions picked with them are left out)
    const preIds = (MANIP.has(id) || id === "scale") && tool !== id ? [...pick].filter((k) => !k.startsWith("aid:")) : [];
    const prePicked = preIds.length && MANIP.has(id) ? new Set(preIds) : null;
    const preScale = preIds.length && id === "scale" ? drawing.entities.filter((e) => preIds.includes(e.id)) : [];
    // drawing again: the part is checked again when CHECK is pressed
    if (manualCheck && (DRAWING_TOOLS.has(id) || id === "annotate")) setChecking(false);
    // another tool, or the same one again: the text being typed is placed
    if (annot) placeAnnot();
    // lines picked (no tool on), then Aid line: they become aid lines
    if (id === "xline" && !tool && pick.size) {
      const items = drawing.entities.filter((e) => pick.has(e.id));
      const made = items.flatMap((e) => { const a = toAid(e); return a ? [{ id: e.id, a }] : []; });
      if (!made.length) { setMessage({ text: "Splines cannot become aid lines", bad: true }); return; }
      const gone = new Set(made.map((m) => m.id));
      commit({ ...drawing, entities: drawing.entities.filter((e) => !gone.has(e.id)), aids: [...aids, ...made.map((m) => m.a)] }, "To aid lines");
      setPick(new Set());
      setHoverId(null);
      setSelected(null);
      const n = made.length;
      setMessage({ text: `${n === 1 ? "Turned into an aid line" : `${n} turned into aid lines`} (dashed): kept with the part, never cut. Erase removes ${n === 1 ? "it" : "them"}${n < items.length ? " (splines left as they are)" : ""}` });
      return;
    }
    if (id === "sweep" && tool !== "sweep" && sweptIds.size + swept.points.length === 0) {
      setTool(null);
      setMessage({ text: "Nothing to sweep: no lines on top of other lines, no lines outside the part, no loose points" });
      return;
    }
    if (id === "colourLines") { setTool(null); setMessage(null); setColouring(true); return; }
    // Check lines = the Geometry check panel: shows or hides it, with the result in the hint
    if (id === "checkLines") {
      setTool(null);
      if (manualCheck && !live) { runCheck(); return; }
      const open = !checkOpen;
      setCheckOpen(open);
      setMessage(open ? { text: problems ? `${problems} ${problems === 1 ? "problem" : "problems"} to fix: see Geometry check` : "All contours are closed: ready to process", bad: !!problems } : null);
      return;
    }
    if (id === "process") {
      setTool(null);
      if (manualCheck && !live) { setCheckOpen(true); setMessage({ text: "Press CHECK (Geometry check) first: a part drawn here is checked before it is processed", bad: true }); return; }
      if (problems) setMessage({ text: "Fix the red problems before processing", bad: true });
      else { setMessage(null); onProcess(); }
      return;
    }
    setMessage(null);
    setMark(null);
    setPreview(null);
    setLineStart(null);
    setShapePts([]);
    resetDyn();
    setCursor(null);
    setFirstPick(null);
    resetDyn();
    setXPts([]);
    setXBase(null);
    setOffPick(null);
    setCorner(null);
    setCornerHover(null);
    setJoinFirst(null);
    setKeep(new Set());
    setScaleSel(new Set());
    setScaleAt(null);
    setScaleText("");
    setRotSel(new Set());
    setRotStage(0);
    setRotPivot(null);
    setMirAxis(null);
    setMirAsk(null);
    setPick(new Set());
    setHoverId(null);
    setGrip(null);
    setTool((t) => (t === id ? null : id));
    if (prePicked) {
      setRotSel(prePicked);
      setRotStage(1);
      const imported = drawing.entities.some((e) => !e.drawn && prePicked.has(e.id));
      setMessage({ text: imported && id !== "rotate" && !PATTERN.has(id) ? `${manipNext(id)}. The lines from the file go together: the whole part` : manipNext(id) });
    }
    if (preScale.length) {
      // the typing box opens at the upper right corner of what was picked
      const b = preScale.map(boxOf).reduce(union);
      setScaleSel(new Set(preScale.map((e) => e.id)));
      setScaleAt({ x: b.maxX, y: b.maxY });
    }
  };

  const check = report.checks.find((c) => c.id === selected) ?? null;
  const flagged = useMemo(() => new Set(live ? report.checks.flatMap((c) => c.entityIds) : []), [report, live]);
  const highlighted = useMemo(() => new Set(check?.entityIds ?? []), [check]);

  const choose = (id: CheckId) => {
    const c = report.checks.find((x) => x.id === id)!;
    if (c.count === 0 || selected === id) { setSelected(null); fitAll(); return; }
    setSelected(id);
    // zoom to what the check found
    const b = drawing.entities.filter((e) => c.entityIds.includes(e.id)).map(boxOf).reduce(union);
    const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.35 + 5;
    fit({ minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad });
  };

  const toScreen = (p: Pt, v: View) => ({ x: p.x * v.s + v.tx, y: -p.y * v.s + v.ty });
  // Every problem blocks processing, splines too (To polyline makes them lines and arcs).
  const problems = report.checks.filter((c) => c.count > 0).length;
  /** CHECK: the part drawn here is checked now, and stays checked while its problems are fixed. */
  const runCheck = () => {
    setChecking(true);
    setCheckOpen(true);
    setSelected(null);
    setMessage(problems ? { text: `${problems} ${problems === 1 ? "problem" : "problems"} to fix: see Geometry check`, bad: true } : { text: "All contours are closed: ready to process" });
  };

  // Loose ends of open contours, sorted into "line past a corner", "gap" and "loose end", with fixes.
  const issues = useMemo(() => (live ? diagnoseEnds(drawing.entities,
    report.checks.filter((c) => c.id === "insideOpen" || c.id === "outsideOpen").flatMap((c) => c.points)) : []), [drawing, report, live]);
  const [hoverIssue, setHoverIssue] = useState<number | null>(null);
  const [checkOpen, setCheckOpen] = useState(true);
  const fixIssue = (i: EndIssue) => {
    const r = i.fix?.(drawing.entities);
    if (!r) return;
    const label = i.kind === "overshoot" ? "Trim past corner" : i.kind === "gap" ? "Close gap" : i.kind === "stray" ? "Erase stray line"
      : i.kind === "looseLine" ? "Erase loose line" : "Fix loose end";
    if (r.ok) { commit({ ...drawing, entities: r.entities }, label); setSelected(null); }
    setMessage({ text: r.message, bad: !r.ok });
  };
  // Double / tiny lines and lines outside the outline: removed in one step (Undo brings them back)
  const removeCheck = (id: CheckId, ids: string[]) => {
    const drop = new Set(ids);
    commit({ ...drawing, entities: drawing.entities.filter((e) => !drop.has(e.id)) }, id === "doubles" ? "Remove double lines" : id === "islands" ? "Remove contours in a hole" : id === "fullArcs" ? "Remove full arcs" : "Remove lines outside");
    setSelected(null);
    setMessage({ text: `${ids.length} ${ids.length === 1 ? "line" : "lines"} removed` });
  };
  const makeCut = (ids: string[]) => {
    const set = new Set(ids);
    commit({ ...drawing, entities: drawing.entities.map((e) => (set.has(e.id) ? { ...e, role: "cut" as Role, slow: undefined } : e)) }, "Make cut");
    setSelected(null);
    setMessage({ text: `${ids.length} ${ids.length === 1 ? "line" : "lines"} → cutting` });
  };
  const toPolylines = (ids: string[]) => {
    // the tolerance as Settings → Rules → Import rules has it now
    const tol = splineTolOf(loadRules());
    const r = splinesToPolylines(drawing.entities, new Set(ids), tol);
    if (!r.changed) { setMessage({ text: "The splines could not be changed", bad: true }); return; }
    commit({ ...drawing, entities: r.entities }, "Splines to polylines");
    setSelected(null);
    setMessage({ text: `${r.changed} ${r.changed === 1 ? "spline" : "splines"} → polyline (lines and arcs within ${tol} mm)` });
  };
  const SMALL_MM = 1;
  const small = issues.filter((i) => i.fix && i.size <= SMALL_MM);
  // fixes one at a time, re-checking in between, so each fix sees the result of the one before
  const fixSmall = () => {
    let ents = drawing.entities;
    let n = 0;
    for (let round = 0; round < 50; round++) {
      const r = checkGeometry(ents);
      const next = diagnoseEnds(ents, r.checks.filter((c) => c.id === "insideOpen" || c.id === "outsideOpen").flatMap((c) => c.points))
        .find((i) => i.fix && i.size <= SMALL_MM);
      if (!next) break;
      const res = next.fix!(ents);
      if (!res.ok) break;
      ents = res.entities;
      n++;
    }
    if (n) { commit({ ...drawing, entities: ents }, "Fix all under 1 mm"); setSelected(null); }
    setMessage({ text: n ? `Fixed ${n} ${n === 1 ? "end" : "ends"} under ${SMALL_MM} mm` : "Nothing small to fix" });
  };
  const toolLabel = IMPORT_TOOLS.find((t) => t.id === tool)?.label;
  const hint = message?.text ?? (tool ? MARKING[tool]?.hint ?? EDITING[tool]?.hint ?? MEASURING[tool]?.hint ?? (tool === "line" ? LINE_HINT : SHAPES[tool] ? SHAPES[tool].hint : tool === "xline" ? XLINE_HINT : tool === "offset" ? OFFSET_HINT : tool === "fillet" ? FILLET_HINT : tool === "chamfer" ? CHAMFER_HINT : tool === "sweep" ? SWEEP_HINT : tool === "hole" ? HOLE_HINT : tool === "commonCut" ? COMMON_HINT : tool === "annotate" ? ANNOT_HINT : tool === "markings" ? MARK_HINT : tool === "patternL" ? PATTERN_L_HINT : tool === "patternC" ? PATTERN_C_HINT : tool === "scale" ? SCALE_HINT : tool === "rotate" ? ROTATE_HINT : tool === "mirror" ? MIRROR_HINT : tool === "move" ? MOVE_HINT : "not built yet") : null);
  const bw = report.box.maxX - report.box.minX, bh = report.box.maxY - report.box.minY;

  // Grid follows the drawing: 10 mm dots, 100 mm when zoomed far out.
  const grid = view ? (view.s * 10 >= 8 ? view.s * 10 : view.s * 100) : 20;

  // the keys (and pies) start the same tools as the strip, with the same reasons when one is blocked
  const stripBlocked: Record<string, string> | undefined = !drawing.entities.length ? { process: "draw the part first" }
    : problems ? { process: "fix the geometry problems first (Geometry check)" } : undefined;
  const importCommands: Record<string, CommandHandler> = { "everywhere.fit": { run: () => { setSelected(null); fitAll(); } } };
  for (const c of COMMANDS) {
    if (c.tab !== "import" || !c.strip) continue;
    const t = c.strip.tool;
    importCommands[c.id] = { run: () => onTool(t), why: () => stripBlocked?.[t] ?? null };
  }
  useCommands(importCommands);

  return (
    <div className="import">
      <ImportToolStrip active={tool} onTool={onTool} lit={{ checkLines: checkOpen }} blocked={stripBlocked} />
      <div
        ref={host}
        className={`canvas${!tool ? " is-picking" : ""}${tool && (MARKING[tool] || EDITING[tool] || MEASURING[tool] || DRAWING_TOOLS.has(tool) || tool === "sweep" || tool === "hole" || tool === "commonCut" || tool === "annotate" || tool === "markings" || tool === "scale" || MANIP.has(tool)) ? " is-marking" : ""}`}
        onPointerLeave={() => { setPreview(null); setCursor(null); setHoverCenter(null); }}
        style={view ? { backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${view.tx % grid}px ${view.ty % grid}px` } : undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={(e) => { if (!(e.target as Element).closest(".gcheck, .canvas-ui, .dyn-in")) { setSelected(null); fitAll(); } }}
      >
        {view && (
          <svg className={`drawing${processed ? " is-processed" : ""}`} width={size.w} height={size.h} aria-label={`Drawing ${drawing.fileName}`}>
            <g transform={`matrix(${view.s} 0 0 ${-view.s} ${view.tx} ${view.ty})`}>
              {/* lines with a problem: a red glow underneath, so the line keeps its own color on top */}
              {drawing.entities.filter((e) => flagged.has(e.id)).map((e) => (
                <path key={`glow-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="ent-glow" />
              ))}
              {/* each line in the color of what it does (cut / trace / open cut), however it got that:
                  from the color rules, a layer, or marked by hand - not the drawing's own color */}
              {drawing.entities.map((e) => (
                <path key={e.id} d={pathOf(e)} vectorEffect="non-scaling-stroke"
                  className={`ent role-${roleOf(e)}${e.slow ? " is-slow" : ""}${commonOk.has(e.id) && roleOf(e) === "cut" ? (e.noCommon ? (commonTicked || tool === "commonCut" ? " is-nocommon" : "") : commonTicked ? " is-common" : "") : ""}${flagged.has(e.id) ? " is-flagged" : ""}${highlighted.has(e.id) ? " is-hl" : ""}${e.kind === "spline" ? " is-spline" : ""}`} />
              ))}
              {/* wide invisible strokes so thin lines are easy to click */}
              {preview?.removed.map((e) => <path key={`rm-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="pv-remove" />)}
              {preview?.added.map((e) => <path key={`ad-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="pv-add" />)}
              {firstPick && firstPick.kind !== "point" && (() => {
                const e = drawing.entities.find((x) => x.id === firstPick.id);
                return e ? <path d={pathOf(e)} vectorEffect="non-scaling-stroke" className="meas-pick" /> : null;
              })()}
              {tool === "sweep" && drawing.entities.filter((e) => sweptIds.has(e.id)).map((e) => (
                <path key={`sw-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className={keep.has(e.id) ? "sweep-keep" : "sweep-hl"} />
              ))}
              {!tool && drawing.entities.filter((e) => pick.has(e.id)).map((e) => (
                <path key={`pk-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="scale-sel" />
              ))}
              {!tool && aids.filter((a) => a.kind === "dim" && pick.has(`aid:${a.id}`)).map((a) => {
                const d = aidPath(a, view, size);
                return d ? <path key={`pkd-${a.id}`} d={d} vectorEffect="non-scaling-stroke" className="scale-sel" /> : null;
              })}
              {grip?.now && <path d={pathOf(grip.now)} vectorEffect="non-scaling-stroke" className="pv-add" />}
              {tool && MANIP.has(tool) && rotItems.map((e) => (
                <path key={`ro-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="scale-sel" />
              ))}
              {/* Mirror: the axis under the pointer and the mirror image */}
              {tool === "mirror" && rotStage === 1 && mirAxis && (() => {
                const en = drawing.entities.find((x) => x.id === mirAxis.show);
                const ad = mirAxis.show.startsWith("aid:") ? aidPath(aids.find((x) => `aid:${x.id}` === mirAxis.show)!, view, size) : null;
                return (
                  <>
                    {en && <path d={pathOf(en)} vectorEffect="non-scaling-stroke" className="meas-pick" />}
                    {ad && <path d={ad} vectorEffect="non-scaling-stroke" className="meas-pick" />}
                    <path d={rotItems.map((e) => pathOf(mirrorEnt(e, mirAxis.p, mirAxis.d))).join(" ")} vectorEffect="non-scaling-stroke" className="pv-add" />
                  </>
                );
              })()}
              {/* Move: the items where they go */}
              {tool === "move" && rotStage === 2 && rotPivot && cur && (() => {
                const to = moveTarget(cur);
                return to ? <path d={rotItems.map((e) => pathOf(moveEnt(e, to.x - rotPivot.x, to.y - rotPivot.y))).join(" ")} vectorEffect="non-scaling-stroke" className="pv-add" /> : null;
              })()}
              {(tool === "patternL" || tool === "patternC") && rotStage === 2 && rotPivot && (() => {
                const cp = patternCopies(cur);
                return cp ? <path d={cp.flat().map((e) => pathOf(e)).join(" ")} vectorEffect="non-scaling-stroke" className="pv-add" /> : null;
              })()}
              {tool === "rotate" && rotStage === 2 && rotPivot && cursor && (() => {
                const A = typed(dyn[0] ?? "") ?? handAngle(rotPivot, cursor.p, cursor.snapped);
                return A === null ? null : rotItems.map((e) => <path key={`rp-${e.id}`} d={pathOf(rotateEnt(e, rotPivot, A))} vectorEffect="non-scaling-stroke" className="pv-add" />);
              })()}
              {tool === "scale" && scaleItems.map((e) => (
                <path key={`sc-${e.id}`} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="scale-sel" />
              ))}
              {(!tool || MARKING[tool] || EDITING[tool] || MEASURING[tool] || tool === "sweep" || tool === "hole" || tool === "commonCut" || tool === "scale" || MANIP.has(tool) || tool === "xline" || tool === "offset") && drawing.entities.map((e) => (
                <path key={`hit-${e.id}`} data-id={e.id} d={pathOf(e)} vectorEffect="non-scaling-stroke" className="ent-hit" />
              ))}
              {/* aid lines and dimensions: picked by Erase (and aid lines by Aid line / Offset; straight ones as Mirror's axis) */}
              {(!tool || tool === "erase" || tool === "xline" || tool === "offset" || (tool === "mirror" && rotStage === 1)) && aids.map((a) => {
                if (a.kind === "dim" && tool && tool !== "erase") return null;
                if (!tool && a.kind !== "dim") return null;
                if (tool === "mirror" && a.kind !== "xline" && a.kind !== "cline") return null;
                const d = aidPath(a, view, size, false, true);
                return d ? <path key={`hit-${a.id}`} data-id={`aid:${a.id}`} d={d} vectorEffect="non-scaling-stroke" className={`ent-hit${a.kind === "dim" ? " is-dim" : ""}`} /> : null;
              })}
              {/* aid lines (endless, dashed) and slot center lines: only on this canvas */}
              {aids.map((a) => {
                if (a.kind === "dim") return null;
                const d = aidPath(a, view, size);
                return d ? <path key={`aid-${a.id}`} d={d} vectorEffect="non-scaling-stroke" className={`aid-line is-${a.kind}${a.kind === "cline" && a.dash ? " is-dash" : ""}`} /> : null;
              })}
              {joinFirst && (() => { const en = drawing.entities.find((x) => x.id === joinFirst.id); return en ? <path d={pathOf(en)} vectorEffect="non-scaling-stroke" className="meas-pick" /> : null; })()}
              {offPick?.ent && <path d={pathOf(offPick.ent)} vectorEffect="non-scaling-stroke" className="meas-pick" />}
              {offPick?.aid && (() => { const d = aidPath(offPick.aid, view, size); return d ? <path d={d} vectorEffect="non-scaling-stroke" className="meas-pick" /> : null; })()}
              {/* Offset: where the copy goes */}
              {/* Paste: the copy at the pointer */}
              {paste && cur && <path d={paste.ents.map((x) => pathOf(moveEnt(x, cur.x - paste.base.x, cur.y - paste.base.y))).join(" ")} vectorEffect="non-scaling-stroke" className="pv-add" />}
              {tool === "offset" && offPick && cur && (() => {
                const D = typed(dyn[0] ?? "");
                if (offPick.aid?.kind === "xline") {
                  const x = offPick.aid, n = { x: -x.d.y, y: x.d.x };
                  const s0 = (cur.x - x.p.x) * n.x + (cur.y - x.p.y) * n.y;
                  const k = D ?? Math.abs(s0), side = s0 < 0 ? -1 : 1;
                  const d = aidPath({ ...x, p: { x: x.p.x + n.x * k * side, y: x.p.y + n.y * k * side } }, view, size);
                  return d ? <path d={d} vectorEffect="non-scaling-stroke" className="pv-add" /> : null;
                }
                const en = offPick.ent!;
                const sd = offsetSide(en, cur);
                const made = sd && offsetOf(en, D ?? sd.d, sd.side, "pv");
                return made ? <path d={pathOf(made)} vectorEffect="non-scaling-stroke" className="pv-add" /> : null;
              })()}
              {/* Radius / Chamfer: what the corner becomes with the value typed */}
              {(tool === "fillet" || tool === "chamfer") && corner && (() => {
                const a = typed(dyn[0] ?? ""), b = typed(dyn[1] ?? "") ?? a;
                if (!a) return null;
                const r = tool === "fillet" ? filletAt(drawing.entities, corner, a, "pv") : chamferAt(drawing.entities, corner, corner.first, a, b!, "pv");
                if (!r.ok) return null;
                const made = r.entities.find((x) => x.id === "pv");
                const changed = r.entities.filter((x) => x.id === corner.ids[0] || x.id === corner.ids[1]);
                return <>{[...changed, ...(made ? [made] : [])].map((x) => <path key={`cv-${x.id}`} d={pathOf(x)} vectorEffect="non-scaling-stroke" className="pv-add" />)}</>;
              })()}
            </g>
            {/* the centre of the circle or arc under the pointer */}
            {hoverCenter && (() => {
              const q = toScreen(hoverCenter, view);
              return (
                <g className="ctr-mark">
                  <path d={`M${q.x - 7} ${q.y}H${q.x + 7}M${q.x} ${q.y - 7}V${q.y + 7}`} />
                  <circle cx={q.x} cy={q.y} r={3.5} />
                </g>
              );
            })()}
            {issues.map((iss, i) => {
              // a gap is marked at both its ends, joined by a dashed line; everything else where it is
              const spots = (iss.ends ?? [iss.at]).map((p) => toScreen(p, view));
              const hover = hoverIssue === i;
              return (
                <g key={`iss-${i}`} className={`end-mark is-${iss.kind}${hover ? " is-hover" : ""}${tool ? " is-passive" : ""}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => fixIssue(iss)}
                  onMouseEnter={() => setHoverIssue(i)} onMouseLeave={() => setHoverIssue(null)}>
                  <title>{`${iss.label}${iss.size ? ` · ${fmtMm(iss.size)}` : ""}${iss.fix ? " · click to fix" : ""}`}</title>
                  {spots.length === 2 && <line x1={spots[0].x} y1={spots[0].y} x2={spots[1].x} y2={spots[1].y} className="end-gap" />}
                  {spots.map((sp, k) => (
                    <g key={k}>
                      <circle cx={sp.x} cy={sp.y} r={hover ? 11 : 8} />
                      <text x={sp.x} y={sp.y + 4} textAnchor="middle">{ISSUE_ICON[iss.kind]}</text>
                    </g>
                  ))}
                </g>
              );
            })}
            {(drawing.points ?? []).map(({ id, p }) => {
              const q = toScreen(p, view), k = tool === "sweep" ? 6 : 4;
              return (
                <g key={id} className={`pt-mark${tool === "sweep" ? " is-swept" : ""}`} pointerEvents="none">
                  {tool === "sweep" && <circle cx={q.x} cy={q.y} r={9} />}
                  <path d={`M${q.x - k} ${q.y - k}L${q.x + k} ${q.y + k}M${q.x - k} ${q.y + k}L${q.x + k} ${q.y - k}`} />
                </g>
              );
            })}
            {tool === "line" && cursor && (() => {
              const c = toScreen(cursor.p, view);
              const s0 = lineStart && toScreen(lineStart, view);
              const end = lineStart ? polar(lineStart, cursor.p, dyn[0], dyn[1]) ?? cursor.p : cursor.p;
              const e1 = toScreen(end, view);
              const len = lineStart ? hypot(end.x - lineStart.x, end.y - lineStart.y) : 0;
              const ang = lineStart ? dirAngle({ x: end.x - lineStart.x, y: end.y - lineStart.y }) : 0;
              return (
                <g className="line-draw" pointerEvents="none">
                  {s0 && <line x1={s0.x} y1={s0.y} x2={e1.x} y2={e1.y} className="line-rubber" />}
                  {s0 && <circle cx={s0.x} cy={s0.y} r={3.5} className="line-start" />}
                  <SnapMark c={c} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />
                  {s0 && len > 0 && <text x={e1.x + 12} y={e1.y - 10} className="line-len">{fmtMm(len)} · {num(ang)}°</text>}
                </g>
              );
            })()}
            {tool === "xline" && cursor && (() => {
              const c = toScreen(cursor.p, view);
              const A = typed(dyn[0] ?? "");
              const x = xPts.length ? (A !== null ? xlineAt(xPts[0], A) : xlineThrough(xPts[0], cursor.p)) : null;
              const d = x && aidPath(x, view, size, true);
              return (
                <g className="line-draw" pointerEvents="none">
                  {d && <path d={d} className="aid-line is-rubber" />}
                  {xPts[0] && (() => { const q = toScreen(xPts[0], view); return <circle cx={q.x} cy={q.y} r={3.5} className="line-start" />; })()}
                  <SnapMark c={c} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />
                </g>
              );
            })()}
            {!tool && (() => {
              // grips of the lines drawn here: picked or under the pointer (and the one dragged, where it goes)
              const ids = new Set([...pick, ...(hoverId ? [hoverId] : [])]);
              const shown = drawing.entities.filter((e) => e.drawn && ids.has(e.id) && e.id !== grip?.id);
              if (grip?.now) shown.push(grip.now);
              return (
                <g pointerEvents="none">
                  {shown.flatMap((e) => gripsOf(e).map((q, i) => { const c = toScreen(q.p, view); return <rect key={`gr-${e.id}-${i}`} x={c.x - 4.5} y={c.y - 4.5} width={9} height={9} className="grip" />; }))}
                  {grip && cursor && <SnapMark c={toScreen(cursor.p, view)} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />}
                </g>
              );
            })()}
            {tool === "move" && rotStage > 0 && cursor && (() => {
              const to = rotStage === 2 ? moveTarget(cursor.p) : null;
              const c = toScreen(to ?? cursor.p, view);
              const P = rotPivot && toScreen(rotPivot, view);
              return (
                <g className="line-draw" pointerEvents="none">
                  {P && <line x1={P.x} y1={P.y} x2={c.x} y2={c.y} className="line-rubber" />}
                  {P && <circle cx={P.x} cy={P.y} r={4.5} className="line-start" />}
                  <SnapMark c={toScreen(cursor.p, view)} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />
                  {to && rotPivot && <text x={c.x + 12} y={c.y - 10} className="line-len">{num(hypot(to.x - rotPivot.x, to.y - rotPivot.y))}</text>}
                </g>
              );
            })()}
            {(tool === "patternL" || tool === "patternC") && rotStage > 0 && (() => {
              const P = rotPivot && toScreen(rotPivot, view);
              const c = cursor && toScreen(cursor.p, view);
              return (
                <g className="line-draw" pointerEvents="none">
                  {P && c && tool === "patternL" && <line x1={P.x} y1={P.y} x2={c.x} y2={c.y} className="line-rubber" />}
                  {P && <circle cx={P.x} cy={P.y} r={4.5} className="line-start" />}
                  {cursor && c && <SnapMark c={c} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />}
                </g>
              );
            })()}
            {tool === "rotate" && rotStage > 0 && cursor && (() => {
              const c = toScreen(cursor.p, view);
              const P = rotPivot && toScreen(rotPivot, view);
              const A = rotPivot ? typed(dyn[0] ?? "") ?? handAngle(rotPivot, cursor.p, cursor.snapped) : null;
              const r = P ? Math.min(60, hypot(c.x - P.x, c.y - P.y)) : 0;
              const a = A !== null ? (A * Math.PI) / 180 : 0;
              return (
                <g className="line-draw" pointerEvents="none">
                  {P && <line x1={P.x} y1={P.y} x2={P.x + r} y2={P.y} className="line-rubber" />}
                  {P && A !== null && <line x1={P.x} y1={P.y} x2={P.x + cos(a) * Math.max(r, 40)} y2={P.y - sin(a) * Math.max(r, 40)} className="line-rubber" />}
                  {P && A !== null && r > 12 && <path d={`M${P.x + r * 0.6} ${P.y}A${r * 0.6} ${r * 0.6} 0 ${Math.abs(A) > 180 ? 1 : 0} ${A > 0 ? 0 : 1} ${P.x + cos(a) * r * 0.6} ${P.y - sin(a) * r * 0.6}`} className="line-rubber" />}
                  {P && <circle cx={P.x} cy={P.y} r={4.5} className="line-start" />}
                  <SnapMark c={c} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />
                  {P && A !== null && <text x={c.x + 12} y={c.y - 10} className="line-len">{num(A)}°</text>}
                </g>
              );
            })()}
            {(tool === "fillet" || tool === "chamfer") && (cornerHover || corner) && (() => {
              const q = toScreen((corner?.at ?? cornerHover)!, view);
              return <rect x={q.x - 7} y={q.y - 7} width={14} height={14} transform={`rotate(45 ${q.x} ${q.y})`} className={`corner-mark${corner ? " is-on" : ""}`} pointerEvents="none" />;
            })()}
            {paste && cursor && <SnapMark c={toScreen(cursor.p, view)} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />}
            {tool === "offset" && cursor && <SnapMark c={toScreen(cursor.p, view)} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />}
            {/* Offset: the distance next to the pointer, like the size of a rectangle being drawn */}
            {tool === "offset" && offPick && cur && cursor && (() => {
              const D = typed(dyn[0] ?? "");
              let d: number | null = null;
              if (offPick.aid?.kind === "xline") {
                const x = offPick.aid, n = { x: -x.d.y, y: x.d.x };
                d = D ?? Math.abs((cur.x - x.p.x) * n.x + (cur.y - x.p.y) * n.y);
              } else if (offPick.ent) d = D ?? offsetSide(offPick.ent, cur)?.d ?? null;
              if (d === null || !Number.isFinite(d)) return null;
              const c = toScreen(cursor.p, view);
              return <text x={c.x + 12} y={c.y - 10} className="line-len" pointerEvents="none">{num(d)}</text>;
            })()}
            {tool && SHAPES[tool] && cursor && (() => {
              const c = toScreen(cursor.p, view);
              const P = shapePts.map((p) => toScreen(p, view));
              let shape: React.ReactNode = null, label = "";
              if (tool === "circle" && P[0]) {
                const D = typed(dyn[0] ?? "");
                const rmm = D ? D / 2 : hypot(cursor.p.x - shapePts[0].x, cursor.p.y - shapePts[0].y);
                shape = <><circle cx={P[0].x} cy={P[0].y} r={rmm * view.s} className="line-rubber" /><line x1={P[0].x} y1={P[0].y} x2={c.x} y2={c.y} className="line-rubber is-thin" /></>;
                label = `Ø ${num(2 * rmm)}`;
              } else if (tool === "rect" && P[0]) {
                const q = rectCorner(shapePts[0], cursor.p) ?? cursor.p, Q = toScreen(q, view);
                shape = <rect x={Math.min(P[0].x, Q.x)} y={Math.min(P[0].y, Q.y)} width={Math.abs(Q.x - P[0].x)} height={Math.abs(Q.y - P[0].y)} className="line-rubber" />;
                label = `${num(q.x - shapePts[0].x)} × ${num(q.y - shapePts[0].y)}`;
              } else if (tool === "polygon" && P[0]) {
                const g = polygonAt(shapePts[0], cursor.p);
                if (typeof g !== "string") {
                  const Q = g.pts.map((q) => toScreen(q, view)), C = P[0];
                  const rpx = (g.mode === "flat" ? g.size / 2 / cos(Math.PI / g.n) : g.size / 2) * view.s;
                  // the size shown: across the flats (through the center), or the corner circle
                  const typedA = typed(dyn[2] ?? ""), dirA = typedA !== null ? (typedA * Math.PI) / 180 : atan2(cursor.p.y - shapePts[0].y, cursor.p.x - shapePts[0].x);
                  const h = (g.size / 2) * view.s, ux = cos(dirA), uy = -sin(dirA);
                  shape = <>
                    {g.mode === "flat"
                      ? <line x1={C.x - ux * h} y1={C.y - uy * h} x2={C.x + ux * h} y2={C.y + uy * h} className="aid-line is-rubber" />
                      : <><circle cx={C.x} cy={C.y} r={rpx} className="aid-line is-rubber" fill="none" /><line x1={C.x} y1={C.y} x2={C.x + ux * h} y2={C.y + uy * h} className="aid-line is-rubber" /></>}
                    <path d={`M${Q.map((q) => `${q.x} ${q.y}`).join("L")}Z`} className="line-rubber" />
                  </>;
                  label = g.mode === "flat" ? `${num(g.size)} across flats` : `Ø ${num(g.size)}`;
                }
              } else if (tool === "slot" && P[0]) {
                const c2 = shapePts[1] ?? polar(shapePts[0], cursor.p, dyn[0], dyn[2]) ?? cursor.p;
                const r = shapePts.length === 2 ? typed(dyn[0] ?? "") ?? slotRadius(shapePts[0], shapePts[1], cursor.p) : typed(dyn[1] ?? "");
                const A = toScreen(shapePts[0], view), B = toScreen(c2, view);
                if (r && r > 0) {
                  const sl = slotOf(shapePts[0], c2, r, () => "pv");
                  shape = <>{sl?.ents.map((x, i) => <path key={i} d={pathOf(x)} transform={`matrix(${view.s} 0 0 ${-view.s} ${view.tx} ${view.ty})`} vectorEffect="non-scaling-stroke" className="line-rubber" />)}
                    <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} className="aid-line is-rubber" /></>;
                  label = `${num(hypot(c2.x - shapePts[0].x, c2.y - shapePts[0].y))} · R ${num(r)}`;
                } else {
                  shape = <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} className="aid-line is-rubber" />;
                  label = `${num(hypot(c2.x - shapePts[0].x, c2.y - shapePts[0].y))} mm`;
                }
              } else if (tool === "arc" && P[0]) {
                const a = shapePts.length === 2 ? arcThrough(shapePts[0], shapePts[1], cursor.p) : null;
                if (a) {
                  const s0 = toScreen({ x: a.c.x + a.r * cos((a.start * Math.PI) / 180), y: a.c.y + a.r * sin((a.start * Math.PI) / 180) }, view);
                  const s1 = toScreen({ x: a.c.x + a.r * cos((a.end * Math.PI) / 180), y: a.c.y + a.r * sin((a.end * Math.PI) / 180) }, view);
                  const sweep = ((a.end - a.start) % 360 + 360) % 360;
                  // screen y points down: counter-clockwise in the drawing goes the other way on screen, which
                  // is SVG's negative direction (sweep flag 0; with 1 it bulged to the wrong side of its points)
                  shape = <path d={`M${s0.x} ${s0.y}A${a.r * view.s} ${a.r * view.s} 0 ${sweep > 180 ? 1 : 0} 0 ${s1.x} ${s1.y}`} className="line-rubber" />;
                  label = `R ${num(a.r)}`;
                } else shape = <line x1={P[P.length - 1].x} y1={P[P.length - 1].y} x2={c.x} y2={c.y} className="line-rubber is-thin" />;
              }
              return (
                <g className="line-draw" pointerEvents="none">
                  {shape}
                  {P.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={3.5} className="line-start" />)}
                  <SnapMark c={c} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />
                  {label && <text x={c.x + 12} y={c.y - 10} className="line-len">{label}</text>}
                </g>
              );
            })()}
            {(measures.length > 0 || (tool && MEASURING[tool])) && (
              <MeasureLayer measures={measures} picked={tool ? undefined : pick} toScreen={(p) => toScreen(p, view)}
                first={tool && MEASURING[tool] ? (firstPick?.kind === "point" ? toScreen(firstPick.p, view) : firstPick?.kind === "round" ? toScreen(firstPick.c, view) : null) : null}
                snap={null} />
            )}
            {tool === "dimension" && cursor?.snapped && <SnapMark c={toScreen(cursor.p, view)} kind={cursor.kind} />}
            {tool === "markings" && !mark && cursor && <SnapMark c={toScreen(cursor.p, view)} kind={cursor.snapped ? cursor.kind : undefined} dir={cursor.dir} />}
            {mark && tool === "markings" && (() => {
              // the marking as it will be: at the size picked last (step 3: the size under choice)
              const shape = MARKINGS.find((x) => x.id === mark.shape) ?? MARKINGS[0];
              const at = toScreen(mark.at, view);
              return (
                <g className="mark-preview">
                  {markingStrokes(shape, mark.at, mark.size, shape.id === NAME_MARK ? partName : mark.text).map((pl, i) => (
                    <polyline key={i} points={pl.map(([x, y]) => { const q = toScreen({ x, y }, view); return `${q.x},${q.y}`; }).join(" ")} />
                  ))}
                  <circle className="mark-at" cx={at.x} cy={at.y} r={3} />
                </g>
              );
            })()}
            {annot && tool === "annotate" && (() => {
              const rows = annotRows(annot.text, annotCap, annot.maxX - annot.minX);
              const bottom = annotBottom(annot, rows.length, annotCap);
              const tl = toScreen({ x: annot.minX, y: annot.maxY }, view), br = toScreen({ x: annot.maxX, y: bottom }, view);
              const last = rows.length - 1;
              const caret = toScreen({ x: annot.minX + ANNOT_PAD * annotCap + textWidth(rows[last], annotCap), y: annot.maxY - annotCap * (ANNOT_PAD + 1 + last * ANNOT_LEAD) }, view);
              return (
                <g className="annot">
                  <rect className="annot-box" x={tl.x} y={tl.y} width={br.x - tl.x} height={br.y - tl.y} />
                  {annotLines(annot, annotCap).map((pl, i) => (
                    <polyline key={i} className="annot-text" points={pl.map(([x, y]) => { const s = toScreen({ x, y }, view); return `${s.x},${s.y}`; }).join(" ")} />
                  ))}
                  <line className="annot-caret" x1={caret.x + 1} y1={caret.y} x2={caret.x + 1} y2={caret.y - annotCap * view.s} />
                </g>
              );
            })()}
            {box && (
              <rect className={`sel-box${box.x1 < box.x0 ? " is-crossing" : ""}`}
                x={Math.min(box.x0, box.x1)} y={Math.min(box.y0, box.y1)}
                width={Math.abs(box.x1 - box.x0)} height={Math.abs(box.y1 - box.y0)} />
            )}
          </svg>
        )}
        {/* Mirror: keep the original or delete it (at the pointer; the last answer first) */}
        {mirAsk && tool === "mirror" && (() => {
          const keepFirst = mirrorKeepLast();
          const key = (e: React.KeyboardEvent) => {
            const k = e.key.toLowerCase();
            if (k === "escape" || k === "k" || k === "d" || k === "enter") { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); }
            if (k === "escape") { setMirAsk(null); setMessage({ text: MIRROR_AXIS }); }
            if (k === "enter") (document.activeElement as HTMLElement | null)?.closest(".mir-ask button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            if (k === "k") applyMirror(mirAsk.ax, true);
            if (k === "d") applyMirror(mirAsk.ax, false);
          };
          const x = Math.min(mirAsk.x + 14, window.innerWidth - 230), y = Math.min(mirAsk.y + 14, window.innerHeight - 110);
          return (
            <div className="mir-ask" style={{ left: x, top: y }} role="dialog" aria-label="Mirror: the original" onKeyDown={key} onPointerDown={(e) => e.stopPropagation()}>
              <div className="mir-ask-t">The original</div>
              <button type="button" className={keepFirst ? "is-first" : ""} autoFocus={keepFirst} aria-label="Keep the original" onClick={() => applyMirror(mirAsk.ax, true)}><u>K</u>eep</button>
              <button type="button" className={keepFirst ? "" : "is-first"} autoFocus={!keepFirst} aria-label="Delete the original" onClick={() => applyMirror(mirAsk.ax, false)}><u>D</u>elete</button>
              <div className="mir-ask-n">Enter: the marked one · Esc: back</div>
            </div>
          );
        })()}

        {view && (() => {
          const f = dynFields(), at = dynAt();
          if (!f.length || !at) return null;
          const q = toScreen(at, view);
          return (
            <DynFields x={q.x} y={q.y} w={size.w} h={size.h} dock={touchInput} away={cursor ? toScreen(cursor.p, view) : undefined} fields={f} values={dyn} active={Math.min(dynIdx, f.length - 1)}
              clear={(() => { if (tool !== "polygon" || !shapePts.length || !cursor) return 0; const g = polygonAt(shapePts[0], cursor.p); return typeof g === "string" ? 0 : (g.mode === "flat" ? g.size / 2 / cos(Math.PI / g.n) : g.size / 2) * view.s + 8; })()}
              onKey={tool === "polygon" ? (k) => { const l = k.toLowerCase(); if (l === "f" || l === "c") { setPolyMode(l === "f" ? "flat" : "corner"); return true; } return false; } : undefined}
              onValues={setDyn} onActive={setDynIdx} onEnter={applyDyn}
              onEscape={() => {
                if (dyn.some((x) => x)) { resetDyn(); return; }
                window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
              }} />
          );
        })()}
        {tool === "markings" && view && mark && (() => {
          const q = toScreen(mark.at, view);
          const PW = 358, PH = mark.step === 1 ? 118 : 104;
          const top = q.y + 22 + PH > size.h - 4 ? Math.max(4, q.y - 22 - PH) : q.y + 22;
          // right of the place, else left of it; never under the Geometry check panel
          const hr = host.current?.getBoundingClientRect(), gr = host.current?.querySelector(".gcheck")?.getBoundingClientRect();
          const under = !!hr && !!gr && top < gr.bottom - hr.top + 4;
          const right = under ? gr!.left - hr!.left - 8 : size.w - 4;
          const left = q.x + 22 + PW <= right ? q.x + 22 : Math.max(4, Math.min(q.x - 22 - PW, right - PW));
          const keys = (e: React.KeyboardEvent) => {
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); markBack(); }
          };
          return (
            <div ref={markPanel} className="dyn-in mark-ui" style={{ left, top, width: PW }} onKeyDown={keys} onPointerDown={(e) => e.stopPropagation()}>
              <div className="mark-steps" aria-hidden="true">
                {["Marking", "Annotation", "Size"].map((t, i) => <span key={t} className={mark.step === i + 1 ? "is-on" : mark.step > i + 1 ? "is-done" : ""}>{i + 1}. {t}</span>)}
              </div>
              {mark.step === 1 && (
                <div className="mark-shapes" role="radiogroup" aria-label="Marking">
                  {MARKINGS.map((m, i) => (
                    <button key={m.id} type="button" role="radio" aria-checked={mark.shape === m.id} autoFocus={mark.shape === m.id}
                      className={mark.shape === m.id ? "is-on" : ""} title={`${m.label} (${i + 1})`}
                      onMouseEnter={() => setMark({ ...mark, shape: m.id })}
                      onKeyDown={(e) => {
                        const n = Number(e.key);
                        if (n >= 1 && n <= MARKINGS.length) { e.preventDefault(); setMark({ ...mark, shape: MARKINGS[n - 1].id, step: MARKINGS[n - 1].id === NAME_MARK ? 3 : 2 }); }
                        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                          e.preventDefault();
                          const k = (i + (e.key === "ArrowRight" ? 1 : MARKINGS.length - 1)) % MARKINGS.length;
                          setMark({ ...mark, shape: MARKINGS[k].id });
                          (e.currentTarget.parentElement?.children[k] as HTMLElement | undefined)?.focus();
                        }
                      }}
                      onClick={() => setMark({ ...mark, shape: m.id, step: m.id === NAME_MARK ? 3 : 2 })}>
                      {m.id === NAME_MARK
                        ? <span className="mark-name-btn" title={partName ? `The part's name: ${partName}` : "The part's name"}>PART<br />NAME</span>
                        : <svg viewBox="-0.1 -0.1 1.2 1.2" width="34" height="34" aria-hidden="true"><path d={markingIconPath(m)} /></svg>}
                    </button>
                  ))}
                </div>
              )}
              {mark.step === 2 && (
                <div className="mark-row">
                  <input ref={markText} className="field mark-text" autoFocus value={mark.text} placeholder="Annotation (optional), e.g. M8"
                    spellCheck={false} aria-label="Annotation beside the marking"
                    onChange={(e) => setMark({ ...mark, text: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setMark({ ...mark, step: 3 }); } }} />
                  <button type="button" className="btn btn-plain" onClick={() => setMark({ ...mark, step: 3 })}>Next</button>
                </div>
              )}
              {mark.step === 3 && (
                <div className="mark-sizes" role="radiogroup" aria-label="Size">
                  {MARK_SIZES.map((z) => (
                    <button key={z.id} type="button" role="radio" aria-checked={mark.size === z.id} autoFocus={mark.size === z.id}
                      className={mark.size === z.id ? "is-on" : ""} title={`${z.label}: ${z.k === 1 ? "as drawn" : z.k < 1 ? "half the size" : "twice the size"}; places the marking`}
                      onMouseEnter={() => setMark({ ...mark, size: z.id })} onFocus={() => setMark({ ...mark, size: z.id })}
                      onClick={() => placeMark(z.id)}>{z.label}</button>
                  ))}
                </div>
              )}
              <div className="mark-foot">
                {mark.step > 1 ? <button type="button" className="link" onClick={markBack}>Back</button> : <span>Click a marking (or 1 to {MARKINGS.length})</span>}
                <span>{mark.step === 3 ? "Click a size to place it" : mark.step === 2 ? "Enter: next" : ""} · Esc: {mark.step === 1 ? "drop" : "back"}</span>
              </div>
            </div>
          );
        })()}
        {tool === "annotate" && view && annot && (() => {
          const rows = annotRows(annot.text, annotCap, annot.maxX - annot.minX);
          const tl = toScreen({ x: annot.minX, y: annot.maxY }, view), br = toScreen({ x: annot.maxX, y: annotBottom(annot, rows.length, annotCap) }, view);
          return (
            <div className="annot-ui">
              <div className="annot-bar" style={{ left: tl.x, top: Math.max(4, tl.y - 46) }}>
                <label>Text height
                  <input type="text" inputMode="decimal" value={annotCapText} onChange={(e) => setCap(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); annotInput.current?.focus(); } if (e.key === "Escape") { e.stopPropagation(); setAnnot(null); setMessage({ text: "Annotation dropped" }); } }} />
                  mm</label>
                <button type="button" className="btn btn-primary" onClick={placeAnnot}>OK</button>
                <button type="button" className="btn" onClick={() => { setAnnot(null); setMessage({ text: "Annotation dropped" }); }}>Cancel</button>
              </div>
              {/* the frame moves the box; the handles at its corners and sides resize it (as in Paint) */}
              <div className="annot-frame" title="Drag to move the text box"
                style={{ left: tl.x - 7, top: tl.y - 7, width: br.x - tl.x + 14, height: br.y - tl.y + 14 }}
                onPointerDown={annotGrab("move", annotBottom(annot, rows.length, annotCap))} onPointerMove={annotMove} onPointerUp={annotDrop} />
              {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const).map((k) => (
                <span key={k} className={`annot-handle h-${k}`} title="Drag to resize the text box"
                  style={{ left: k.includes("w") ? tl.x : k.includes("e") ? br.x : (tl.x + br.x) / 2, top: k.includes("n") ? tl.y : k.includes("s") ? br.y : (tl.y + br.y) / 2 }}
                  onPointerDown={annotGrab(k, annotBottom(annot, rows.length, annotCap))} onPointerMove={annotMove} onPointerUp={annotDrop} />
              ))}
              {/* the typing goes here; what is typed shows in the annotation font in the box */}
              <textarea ref={annotInput} className="annot-input" autoFocus spellCheck={false} aria-label="Annotation text" value={annot.text}
                style={{ left: tl.x, top: tl.y, width: Math.max(8, br.x - tl.x), height: Math.max(8, br.y - tl.y) }}
                onChange={(e) => setAnnot({ ...annot, text: e.target.value.replace(/\t/g, " ") })}
                onBlur={(e) => { if (!e.relatedTarget) requestAnimationFrame(() => annotInput.current?.focus({ preventScroll: true })); }}
                onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setAnnot(null); setMessage({ text: "Annotation dropped" }); } }} />
            </div>
          );
        })()}
        {tool === "scale" && view && scaleAt && scaleItems.length > 0 && (() => {
          const one = scaleItems.length === 1 ? sizeOf(scaleItems[0]) : null;
          const q = toScreen(scaleAt, view);
          const label = scaleItems.length === drawing.entities.length ? "Whole part: scale factor"
            : one ? `${one.what[0].toUpperCase()}${one.what.slice(1)} ${num(one.mm)} mm` : `${scaleItems.length} items: scale factor`;
          return (
            <DynamicInput x={q.x} y={q.y} w={size.w} h={size.h} dock={touchInput} label={label} value={scaleText}
              placeholder={one ? `${num(one.mm)}mm or 2` : "2"}
              onChange={setScaleText} onEnter={applyScale}
              onEscape={() => { setScaleSel(new Set()); setScaleAt(null); setScaleText(""); setMessage({ text: "Selection cleared" }); }} />
          );
        })()}
        <aside className={`gcheck${checkOpen ? "" : " is-closed"}`} aria-label="Geometry check">
          <header className="gc-head">
            <span className="gc-head-icon" aria-hidden="true">{IMPORT_TOOLS.find((t) => t.id === "checkLines")?.icon}</span>
            <h2>Geometry check</h2>
            {live || !drawing.entities.length ? (
              <span className={`gc-pill ${problems ? "is-bad" : "is-ok"}`}>
                {!drawing.entities.length ? "Empty" : problems ? `${problems} to fix` : processed ? "Processed" : "Ready"}
              </span>
            ) : (
              <button type="button" className="gc-check-btn" onClick={runCheck}
                title="Check the part drawn here (a part being drawn is all open lines, so it is not checked while you draw); PROCESS needs it">CHECK</button>
            )}
            <button type="button" className="gc-toggle" onClick={() => setCheckOpen((o) => !o)}
              aria-expanded={checkOpen} title={checkOpen ? "Collapse" : "Expand"}>
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </header>
          {onSaveRemnant && (
            <div className="gc-save gc-rem">
              <button type="button" className="btn gc-save-btn" onClick={onSaveRemnant} disabled={!drawing.entities.length}
                title="Save this outline as a remnant (a remnant sketched here, or a damaged part whose good area can take smaller parts): it goes to the saved remnants">Save as remnant</button>
              <span>A sketched remnant or a damaged part: into the saved remnants.</span>
            </div>
          )}
          {onSaveToList && (
            <div className="gc-save">
              <button type="button" className="btn gc-save-btn" onClick={onSaveToList} disabled={!drawing.entities.length}
                title="Give the part a name and put it in the import list, to finish it later (problems and all)">Save to list</button>
              <span>{problems ? "Not finished? Name it and it waits in the list." : "Finished: PROCESS saves it."}</span>
            </div>
          )}
          {checkOpen && <div className="gc-body">
          {!live ? (
            <p className="gc-sum gc-manual">{drawing.entities.length ? <>Drawn here: not checked while you draw. Press <b>CHECK</b> when the part is finished; PROCESS needs it. Taking a drawing tool again puts the check away.</> : "Draw the part, then press CHECK."}</p>
          ) : <>
          <ul className="gc-checks">
            {report.checks.map((c) => (
              <li key={c.id}>
                <button className={`gc-row ${!c.count ? "is-ok" : "is-bad"}${selected === c.id ? " is-on" : ""}`}
                  onClick={() => choose(c.id)} disabled={c.count === 0}
                  title={!c.count ? "No problems" : c.id === "noOutline" ? "Every line is tracing or open cut: there is nothing to cut the part out. Mark its outline as cutting (Trace / Open cut again unmarks a line). Show on the drawing" : c.id === "splines" ? "Splines are not processed: To polyline changes them into lines and arcs (the machines cut lines and arcs), then the part can be processed. Show on the drawing" : c.id === "islands" ? "A closed contour inside a hole of the part (often a hole drawn over again, like a circle left in a slot). Remove it, or, if it is a piece to cut, import it as a part of its own. Show on the drawing" : c.id === "fullArcs" ? "An arc whose start and end are the same angle: it is read as a whole circle. Remove it if it is not one. Show on the drawing" : "Show on the drawing"}>
                  <span className="gc-mark" aria-hidden="true">{c.count ? "!" : "✓"}</span>
                  <span className="gc-label">{c.label}</span>
                  {c.count > 0 && <span className="gc-count">{c.count}</span>}
                </button>
                {c.count > 0 && (c.id === "outerNotCut" || c.id === "closedOpenCut") && (
                  <button type="button" className="gc-fix" onClick={() => makeCut(c.entityIds)}
                    title={c.id === "outerNotCut" ? "The outer contour is always plain cutting: make these lines cut" : "A closed contour is never open cut: make these lines cut"}>
                    Make cut
                  </button>
                )}
                {c.count > 0 && c.id === "splines" && (
                  <button type="button" className="gc-fix" onClick={() => toPolylines(c.entityIds)}
                    title={`Change the splines into polylines: lines and arcs that follow them within ${splineTolOf(loadRules())} mm (Settings → Rules → Import rules); they can then be trimmed, extended and measured`}>
                    To polyline
                  </button>
                )}
                {c.count > 0 && (c.id === "doubles" || c.id === "separate" || c.id === "islands" || c.id === "fullArcs") && (
                  <button type="button" className="gc-fix gc-remove" onClick={() => removeCheck(c.id, c.entityIds)}
                    title={c.id === "doubles" ? "Remove the double and tiny lines (one of each double stays)"
                      : c.id === "islands" ? "Remove the contours lying in a hole of the part (a piece in a hole is a part of its own: import it as one)"
                      : c.id === "fullArcs" ? "Remove the arcs with the same start and end"
                      : "Remove everything outside the part outline"}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {issues.length > 0 && (
            <div className="gc-ends">
              <h3 className="gc-sec">Loose ends</h3>
              <ul>
                {issues.map((iss, i) => (
                  <li key={i} className={`gc-end is-${iss.kind}${hoverIssue === i ? " is-hover" : ""}`}
                    onMouseEnter={() => setHoverIssue(i)} onMouseLeave={() => setHoverIssue(null)}>
                    <span className="gc-end-icon" aria-hidden="true">{ISSUE_ICON[iss.kind]}</span>
                    <span className="gc-end-label">{iss.label}{iss.size > 0 && <small> {fmtMm(iss.size)}</small>}</span>
                    {iss.fix
                      ? <button type="button" className="gc-fix" onClick={() => fixIssue(iss)}
                          title={iss.kind === "overshoot" ? "Trim the piece past the corner" : iss.kind === "stray" ? "Erase the line sticking out"
                            : iss.kind === "looseLine" ? "Erase this line (or mark it as tracing / open cut instead)" : "Close the gap"}>
                          {iss.kind === "overshoot" ? "Trim" : iss.kind === "stray" || iss.kind === "looseLine" ? "Erase" : "Close"}</button>
                      : <small className="gc-end-note">check by hand</small>}
                  </li>
                ))}
              </ul>
              {small.length > 0 && (
                <button type="button" className="btn gc-fix-all" onClick={fixSmall}>Fix all under {SMALL_MM} mm ({small.length})</button>
              )}
            </div>
          )}
          <p className={`gc-sum ${problems ? "is-bad" : "is-ok"}`}>
            {problems ? `Fix ${problems === 1 ? "this" : "these"} before processing.`
              : processed ? "Processed." : "All contours are closed: ready to process."}
          </p>
          </>}
          <h3 className="gc-sec">Lines</h3>
          <ul className="legend" aria-label="Line colors">
            <li><i className="sw sw-cut" />Cutting</li>
            <li title="Engraved, not cut through"><i className="sw sw-trace" />Tracing</li>
            <li title="Cut with no lead-in or lead-out, from one end"><i className="sw sw-open" />Open cut</li>
            <li title="Cutting contour cut at slower speed (Hole tool)"><i className="sw sw-hole" />Hole</li>
            <li title="Straight cutting line shared with a neighboring part (Common cut tool)"><i className="sw sw-common" />Common cut</li>
            <li title="A line with a problem keeps its color and gets a red glow"><i className="sw sw-bad" />Problem</li>
          </ul>
          <h3 className="gc-sec">Part</h3>
          <dl className="gc-facts">
            <dt>Material</dt><dd>{properties?.material ? `${properties.material}${properties.thicknessMm ? ` ${properties.thicknessMm} mm` : ""}` : "–"}</dd>
            <dt>Size</dt><dd>{fmt(bw)} × {fmt(bh)} mm</dd>
          </dl>
          {nestRules && onNestRules && (
            <>
              <h3 className="gc-sec">Nesting rules</h3>
              <div className="proc-chips gc-chips" role="group" aria-label="Nesting rules">
                {ROTATIONS.map((r) => (
                  <label key={r} className="chk chk-box">
                    <input type="checkbox" checked={nestRules.rotations.includes(r)}
                      onChange={(e) => onNestRules({
                        ...nestRules,
                        rotations: e.target.checked ? ROTATIONS.filter((x) => x === r || nestRules.rotations.includes(x)) : nestRules.rotations.filter((x) => x !== r),
                      })} />
                    {r}°
                  </label>
                ))}
                <label className={`chk chk-box${mirrorBlocked && !nestRules.mirror ? " is-blocked" : ""}`}
                  title={mirrorBlocked ? "Parts with tracing are not mirrored by default, so the engraving is not reversed (Settings → Rules → Import rules). Tick Mirror to let this part be mirrored all the same (this part only)" : undefined}>
                  <input type="checkbox" checked={nestRules.mirror}
                    onChange={(e) => onNestRules({ ...nestRules, mirror: e.target.checked })} />
                  Mirror
                </label>
                <label className="chk chk-box chk-filler" title={FILLER_TIP}>
                  <input type="checkbox" checked={nestRules.filler} onChange={(e) => onNestRules({ ...nestRules, filler: e.target.checked })} />
                  Filler
                </label>
                <label className="chk chk-box chk-common" title={COMMON_CUT_TIP}>
                  <input type="checkbox" checked={!!nestRules.commonCut} onChange={(e) => onNestRules({ ...nestRules, commonCut: e.target.checked })} />
                  Common cut
                </label>
              </div>
              <p className="gc-note">{mirrorBlocked ? (nestRules.mirror ? "Mirror ticked for this part although it has tracing. " : "No mirror: this part has tracing (tick Mirror to allow it for this part). ") : ""}{fromDatabase ? "This part's own rules (opened from the database); Process saves them back with it." : mirrorBlocked ? "The rest as Properties: applies to every part in the list." : "Same as Properties: applies to every part in the list."}</p>
            </>
          )}
          </div>}
        </aside>

        <div className="canvas-ui">
          {hint && (
            <span className={`tool-hint${message?.bad ? " is-bad" : ""}`}>
              {!message && toolLabel && <b>{toolLabel} · </b>}{hint}
            </span>
          )}
          {tool === "polygon" && (() => {
            const mode = polyMode(polyN() ?? polyNLast());
            return (
              <span className="poly-bar" role="radiogroup" aria-label="Polygon size" onMouseDown={(e) => e.preventDefault()}>
                <span className="poly-bar-l">Size</span>
                <span className="poly-bar-sw">
                  <button type="button" role="radio" aria-checked={mode === "flat"} className={mode === "flat" ? "is-on" : ""} onClick={() => setPolyMode("flat")} title="The size is the width across flats (F)">FLAT<small>across flats</small></button>
                  <button type="button" role="radio" aria-checked={mode === "corner"} className={mode === "corner" ? "is-on" : ""} onClick={() => setPolyMode("corner")} title="The size is the diameter of the circle through the corners (C)">CORNER<small>Ø corner circle</small></button>
                </span>
                <kbd className="poly-bar-k">F / C</kbd>
              </span>
            );
          })()}
          {tool === "sweep" && (
            <span className="sweep-bar">
              <span>
                {[swept.doubles.length && `${swept.doubles.length} on top of other lines`,
                  swept.outside.length && `${swept.outside.length} outside the part`,
                  swept.points.length && `${swept.points.length} loose ${swept.points.length === 1 ? "point" : "points"}`,
                  keep.size && `${keep.size} kept`].filter(Boolean).join(" · ")}
              </span>
              <button type="button" className="btn btn-plain" onClick={() => onTool("sweep")}>Cancel</button>
              <button type="button" className="btn btn-replace" onClick={sweepNow} disabled={sweepCount === 0}>Delete {sweepCount}</button>
            </span>
          )}
          <button className="btn btn-fit" onClick={() => { setSelected(null); fitAll(); }} title="Show the whole part (double-click)">Fit</button>
        </div>
      </div>
      {colouring && (
        <ColourLinesDialog entities={drawing.entities} onCancel={() => setColouring(false)}
          onApply={(byColour) => {
            setColouring(false);
            if (!byColour.size) return;
            const g = keepMarkRules(drawing.entities, applyColours(drawing.entities, byColour));
            const why = markRulesText(g.outer, g.closed);
            if (!g.changed) { setMessage({ text: why ? `Nothing changed: ${why}` : "Nothing changed", bad: !!why }); return; }
            commit({ ...drawing, entities: g.entities }, "Color lines");
            setSelected(null);
            const text = `${byColour.size} ${byColour.size === 1 ? "color" : "colors"} applied`;
            setMessage({ text: why ? `${text}; ${why}` : text, bad: !!why });
          }} />
      )}
    </div>
  );
}

type Rect = { minX: number; minY: number; maxX: number; maxY: number };

/** Lines in a selection box (screen pixels): left to right = fully inside, right to left = touching. */
function idsInBox(b: { x0: number; y0: number; x1: number; y1: number }, v: View, entities: Entity[]): string[] {
  const toMm = (x: number, y: number): Pt => ({ x: (x - v.tx) / v.s, y: -(y - v.ty) / v.s });
  const a = toMm(Math.min(b.x0, b.x1), Math.max(b.y0, b.y1)), c = toMm(Math.max(b.x0, b.x1), Math.min(b.y0, b.y1));
  const rect = { minX: a.x, minY: a.y, maxX: c.x, maxY: c.y };
  const crossing = b.x1 < b.x0;
  return entities.filter((e) => { const pts = pointsAlong(e); return crossing ? touchesRect(pts, rect) : pts.every((p) => inRect(p, rect)); }).map((e) => e.id);
}
/** The dimensions in a box (as idsInBox: left to right wholly inside, right to left any of it), as `aid:` ids. */
function dimsInBox(b: { x0: number; y0: number; x1: number; y1: number }, v: View, aids: Aid[]): string[] {
  const toMm = (x: number, y: number): Pt => ({ x: (x - v.tx) / v.s, y: -(y - v.ty) / v.s });
  const a = toMm(Math.min(b.x0, b.x1), Math.max(b.y0, b.y1)), c = toMm(Math.max(b.x0, b.x1), Math.min(b.y0, b.y1));
  const rect = { minX: a.x, minY: a.y, maxX: c.x, maxY: c.y };
  const crossing = b.x1 < b.x0;
  return aids.flatMap((x) => {
    if (x.kind !== "dim") return [];
    const m = x.m;
    const pts = m.kind === "distance" ? [m.from, m.to] : m.kind === "diameter" ? [m.a, m.b] : m.kind === "radius" ? [m.c, m.to]
      : m.kind === "arclen" ? arcPoints(m, 0, 8) : [m.at];
    return (crossing ? touchesRect(pts, rect) : pts.every((p) => inRect(p, rect))) ? [`aid:${x.id}`] : [];
  });
}
const inRect = (p: Pt, r: Rect) => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;

/** Does a polyline touch the rectangle: a point inside, or a segment crossing one of its edges? */
function touchesRect(pts: Pt[], r: Rect): boolean {
  if (pts.some((p) => inRect(p, r))) return true;
  const edges: [Pt, Pt][] = [
    [{ x: r.minX, y: r.minY }, { x: r.maxX, y: r.minY }], [{ x: r.maxX, y: r.minY }, { x: r.maxX, y: r.maxY }],
    [{ x: r.maxX, y: r.maxY }, { x: r.minX, y: r.maxY }], [{ x: r.minX, y: r.maxY }, { x: r.minX, y: r.minY }],
  ];
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const meet = (p1: Pt, p2: Pt, q1: Pt, q2: Pt) =>
    cross(p1, p2, q1) * cross(p1, p2, q2) <= 0 && cross(q1, q2, p1) * cross(q1, q2, p2) <= 0;
  return pts.slice(1).some((p, i) => edges.some(([a, b]) => meet(pts[i], p, a, b)));
}

const ROLE_LABEL: Record<Role, string> = { cut: "Cutting", trace: "Tracing", openCut: "Open cut" };

const fmtMm = (n: number) => `${n < 10 ? n.toFixed(2) : n.toFixed(1)} mm`;

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-GB");

/** Measured value as text: up to 2 decimals. */
const num = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 });
const measureLabel = (m: Measure) =>
  m.kind === "distance" ? `${num(m.value)} mm` : m.kind === "radius" ? `R ${num(m.r)}` : m.kind === "diameter" ? `Ø ${num(m.d)}`
    : m.kind === "arclen" ? `${num(m.len)} mm` : `${num(m.deg)}°`;
const measureText = (m: Measure) =>
  m.kind === "distance" ? `Dimension ${num(m.value)} mm (${m.note})` : m.kind === "radius" ? `Radius ${num(m.r)} mm`
    : m.kind === "diameter" ? `Diameter ${num(m.d)} mm` : m.kind === "arclen" ? `Arc length ${num(m.len)} mm (R ${num(m.r)}, ${num(m.end - m.start)}°)`
    : `Angle ${num(m.deg)}°`;

/** A length along a contour's line is drawn this far off it (screen pixels). */
const DIM_OFF = 20;

/** Dimensions drawn over the part, in screen pixels (y down). */
function MeasureLayer({ measures, picked, toScreen, first, snap }: {
  measures: (Measure & { aidId?: string })[]; picked?: Set<string>; toScreen: (p: Pt) => { x: number; y: number };
  first: { x: number; y: number } | null; snap: { x: number; y: number } | null;
}) {
  // text along a line, never upside down, a little above it; moved along the line when another label is there
  const used: { x: number; y: number }[] = [];
  // `away`: the side (screen) the dimension was set off to: its number goes on that side of the line
  const along = (a: { x: number; y: number }, b: { x: number; y: number }, text: string, key: string, away?: { x: number; y: number }) => {
    let deg = atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (deg > 90) deg -= 180; if (deg < -90) deg += 180;
    const r = (deg * Math.PI) / 180;
    const below = !!away && away.x * sin(r) - away.y * cos(r) < 0;   // the text's "up" is (sin, -cos) on screen
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const free = [0.5, 0.3, 0.7, 0.2, 0.8].map(at).find((q) => used.every((u) => hypot(u.x - q.x, u.y - q.y) > 74)) ?? at(0.5);
    used.push(free);
    const mx = free.x, my = free.y;
    return <text key={key} className="meas-text" transform={`translate(${mx} ${my}) rotate(${deg}) translate(0 ${below ? 20 : -9})`} textAnchor="middle">{text}</text>;
  };
  const dashed = (ext: [Pt, Pt][], key: string) => ext.map(([p, q], i) => {
    const a = toScreen(p), b = toScreen(q);
    return <line key={`${key}-x${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="meas-ext" />;
  });
  return (
    <g className="meas" pointerEvents="none">
      <defs>
        <marker id="meas-arrow" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path d="M0 1.5 10 5 0 8.5z" className="meas-head" />
        </marker>
      </defs>
      {measures.map((m0, i) => <g key={`m${i}`} className={m0.aidId && picked?.has(`aid:${m0.aidId}`) ? "is-picked" : undefined}>{(() => {
        const m: Measure = m0;
        const k = `m${i}`;
        if (m.kind === "distance" && m.side) {
          // along a contour's line: set off from it, with extension lines from the measured points
          const a0 = toScreen(m.from), b0 = toScreen(m.to), n = { x: m.side.x, y: -m.side.y };
          const at = (p: { x: number; y: number }, d: number) => ({ x: p.x + n.x * d, y: p.y + n.y * d });
          const a = at(a0, DIM_OFF), b = at(b0, DIM_OFF);
          return (
            <g key={k}>
              {dashed(m.ext, k)}
              {[a0, b0].map((p, j) => { const p1 = at(p, 3), p2 = at(p, DIM_OFF + 4); return <line key={`${k}w${j}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className="meas-wit" />; })}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="meas-line" markerStart="url(#meas-arrow)" markerEnd="url(#meas-arrow)" />
              {along(a, b, measureLabel(m), `${k}t`, n)}
            </g>
          );
        }
        if (m.kind === "distance" || m.kind === "diameter") {
          const a = toScreen(m.kind === "distance" ? m.from : m.a), b = toScreen(m.kind === "distance" ? m.to : m.b);
          return (
            <g key={k}>
              {m.kind === "distance" && dashed(m.ext, k)}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="meas-line" markerStart="url(#meas-arrow)" markerEnd="url(#meas-arrow)" />
              {along(a, b, measureLabel(m), `${k}t`)}
            </g>
          );
        }
        if (m.kind === "radius") {
          const c = toScreen(m.c), b = toScreen(m.to);
          return (
            <g key={k}>
              <path d={`M${c.x - 5} ${c.y}H${c.x + 5}M${c.x} ${c.y - 5}V${c.y + 5}`} className="meas-ext" />
              <line x1={c.x} y1={c.y} x2={b.x} y2={b.y} className="meas-line" markerEnd="url(#meas-arrow)" />
              {along(c, b, measureLabel(m), `${k}t`)}
            </g>
          );
        }
        if (m.kind === "arclen") {
          // beside the arc, DIM_OFF px outside it, with extension lines from its ends; the number over the middle,
          // under the arc length sign (a small arc)
          const c = toScreen(m.c), r = Math.hypot(toScreen({ x: m.c.x + m.r, y: m.c.y }).x - c.x, toScreen({ x: m.c.x + m.r, y: m.c.y }).y - c.y);
          const on = (deg: number, d: number) => { const a = (deg * Math.PI) / 180; return { x: c.x + (r + d) * cos(a), y: c.y - (r + d) * sin(a) }; };
          const R = r + DIM_OFF, a = on(m.start, DIM_OFF), b = on(m.end, DIM_OFF);
          const large = m.end - m.start > 180 ? 1 : 0;
          const t = on((m.start + m.end) / 2, DIM_OFF + 20);
          return (
            <g key={k}>
              {[m.start, m.end].map((deg, j) => { const p1 = on(deg, 3), p2 = on(deg, DIM_OFF + 4); return <line key={`${k}w${j}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className="meas-wit" />; })}
              <path d={`M${a.x} ${a.y}A${R} ${R} 0 ${large} 0 ${b.x} ${b.y}`} className="meas-line" fill="none" markerStart="url(#meas-arrow)" markerEnd="url(#meas-arrow)" />
              <text x={t.x} y={t.y + 7} className="meas-text" textAnchor="middle">{measureLabel(m)}</text>
              <path d={`M${t.x - 10} ${t.y - 17}A12 12 0 0 1 ${t.x + 10} ${t.y - 17}`} className="meas-line" fill="none" />
            </g>
          );
        }
        // angle: arc at the crossing between the two arms (screen y is down, so flip y)
        const at = toScreen(m.at), R = 42;
        const p1 = { x: at.x + m.u1.x * R, y: at.y - m.u1.y * R }, p2 = { x: at.x + m.u2.x * R, y: at.y - m.u2.y * R };
        const sweep = m.u1.x * m.u2.y - m.u1.y * m.u2.x > 0 ? 0 : 1;   // counter-clockwise in the drawing = 0 on screen
        const bis = { x: m.u1.x + m.u2.x, y: m.u1.y + m.u2.y };
        const bl = hypot(bis.x, bis.y) || 1;
        const tx = at.x + (bis.x / bl) * (R + 22), ty = at.y - (bis.y / bl) * (R + 22) + 7;
        return (
          <g key={k}>
            {dashed(m.ext, k)}
            <line x1={at.x} y1={at.y} x2={at.x + m.u1.x * (R + 8)} y2={at.y - m.u1.y * (R + 8)} className="meas-ext" />
            <line x1={at.x} y1={at.y} x2={at.x + m.u2.x * (R + 8)} y2={at.y - m.u2.y * (R + 8)} className="meas-ext" />
            <path d={`M${p1.x} ${p1.y}A${R} ${R} 0 0 ${sweep} ${p2.x} ${p2.y}`} className="meas-line" fill="none"
              markerStart="url(#meas-arrow)" markerEnd="url(#meas-arrow)" />
            <text x={tx} y={ty} className="meas-text" textAnchor="middle">{measureLabel(m)}</text>
          </g>
        );
      })()}</g>)}
      {first && <circle cx={first.x} cy={first.y} r={4.5} className="meas-first" />}
      {snap && <rect x={snap.x - 7} y={snap.y - 7} width={14} height={14} className="snap-mark" />}
    </g>
  );
}

const ISSUE_ICON: Record<EndIssue["kind"], string> = { overshoot: "✂", gap: "↔", stray: "✕", looseLine: "✕", loose: "?" };

/**
 * An aid as a path: an endless aid line clipped to what the canvas shows, a center line, or (for picking
 * with Erase) a dimension's line. In drawing mm (inside the view's transform), or screen pixels.
 */
function aidPath(a: Aid, v: View, size: { w: number; h: number }, screen = false, label = false): string | null {
  const f = (n: number) => +n.toFixed(4);
  const out = (p: Pt, q: Pt) => {
    if (!screen) return `M${f(p.x)} ${f(p.y)}L${f(q.x)} ${f(q.y)}`;
    const P = { x: p.x * v.s + v.tx, y: -p.y * v.s + v.ty }, Q = { x: q.x * v.s + v.tx, y: -q.y * v.s + v.ty };
    return `M${f(P.x)} ${f(P.y)}L${f(Q.x)} ${f(Q.y)}`;
  };
  if (a.kind === "xline") {
    const pad = 50 / v.s;
    const box = { minX: -v.tx / v.s - pad, maxX: (size.w - v.tx) / v.s + pad, minY: (v.ty - size.h) / v.s - pad, maxY: v.ty / v.s + pad };
    const c = clipLine(a.p, a.d, box);
    return c ? out(c[0], c[1]) : null;
  }
  if (a.kind === "cline") return out(a.a, a.b);
  if (a.kind === "carc") return pathOf(carcEnt(a));
  const m = a.m;
  // a dimension's line; for picking (`label`) also a line through its number, a little above it on screen
  const dimLine = (p: Pt, q: Pt, side?: Pt) => {
    if (side) { const d = DIM_OFF / v.s; p = { x: p.x + side.x * d, y: p.y + side.y * d }; q = { x: q.x + side.x * d, y: q.y + side.y * d }; }
    if (!label) return out(p, q);
    let deg = atan2(-(q.y - p.y), q.x - p.x) * 180 / Math.PI;
    if (deg > 90) deg -= 180; if (deg < -90) deg += 180;
    const r = (deg * Math.PI) / 180;
    // the number: above the line on screen, or below it when the dimension was set off downwards
    const k = (side && side.x * sin(r) + side.y * cos(r) < 0 ? -14 : 17) / v.s, o = { x: sin(r) * k, y: cos(r) * k };
    return `${out(p, q)}${out({ x: p.x + o.x, y: p.y + o.y }, { x: q.x + o.x, y: q.y + o.y })}`;
  };
  if (m.kind === "distance") return dimLine(m.from, m.to, m.side);
  if (m.kind === "diameter") return dimLine(m.a, m.b);
  if (m.kind === "radius") return dimLine(m.c, m.to);
  if (m.kind === "arclen") {
    // its arc (DIM_OFF px outside the measured one), and for picking also a ring through its number
    const pts = arcPoints(m, DIM_OFF / v.s);
    const more = label ? arcPoints(m, (DIM_OFF + 20) / v.s) : [];
    const poly = (q: Pt[]) => q.slice(1).map((p, i) => out(q[i], p)).join("");
    return poly(pts) + (more.length ? poly(more) : "");
  }
  // an angle: its two arms near the crossing (42 px), and out to its number between them
  const k = 42 / v.s, bx = m.u1.x + m.u2.x, by = m.u1.y + m.u2.y, bl = hypot(bx, by) || 1, kb = 70 / v.s;
  return `${out(m.at, { x: m.at.x + m.u1.x * k, y: m.at.y + m.u1.y * k })}${out(m.at, { x: m.at.x + m.u2.x * k, y: m.at.y + m.u2.y * k })}${out(m.at, { x: m.at.x + (bx / bl) * kb, y: m.at.y + (by / bl) * kb })}`;
}

/** Where a point snaps, and to what (AutoCAD-like marks); a cross when it does not snap. */
function SnapMark({ c, kind, dir }: { c: { x: number; y: number }; kind?: SnapKind; dir?: "h" | "v" }) {
  const { x, y } = c;
  // horizontal / vertical: a dashed guide through the pointer
  if (kind === "ortho") return (
    <g className="snap-glyph is-ortho" pointerEvents="none">
      <path d={`M${x - 8} ${y}H${x + 8}M${x} ${y - 8}V${y + 8}`} className="line-cross" />
      <path d={dir === "v" ? `M${x} ${y - 70}V${y + 70}` : `M${x - 70} ${y}H${x + 70}`} className="snap-guide" />
      <text x={x + 12} y={y + 20} className="snap-label">{dir === "v" ? "V" : "H"}</text>
    </g>
  );
  if (!kind) return <path d={`M${x - 8} ${y}H${x + 8}M${x} ${y - 8}V${y + 8}`} className="line-cross" pointerEvents="none" />;
  const k = 7;
  const glyph = kind === "end" ? <rect x={x - k} y={y - k} width={2 * k} height={2 * k} />
    : kind === "mid" ? <path d={`M${x} ${y - k - 1}L${x + k + 1} ${y + k}H${x - k - 1}Z`} />
    : kind === "center" ? <circle cx={x} cy={y} r={k} />
    : kind === "quadrant" ? <path d={`M${x} ${y - k - 1}L${x + k + 1} ${y}L${x} ${y + k + 1}L${x - k - 1} ${y}Z`} />
    : kind === "intersection" ? <path d={`M${x - k} ${y - k}L${x + k} ${y + k}M${x - k} ${y + k}L${x + k} ${y - k}`} />
    : kind === "perpendicular" ? <path d={`M${x - k} ${y - k}V${y + k}H${x + k}M${x - k} ${y}H${x}V${y + k}`} />
    : kind === "nearest" ? <path d={`M${x - k} ${y - k}H${x + k}L${x - k} ${y + k}H${x + k}Z`} />
    : <><circle cx={x} cy={y} r={k - 1} /><path d={`M${x - k - 3} ${y - k + 1}H${x + k + 3}`} /></>;
  return (
    <g className={`snap-glyph is-${kind}`} pointerEvents="none">
      {glyph}
      <text x={x + 12} y={y + 20} className="snap-label">{SNAP_LABEL[kind]}</text>
    </g>
  );
}
