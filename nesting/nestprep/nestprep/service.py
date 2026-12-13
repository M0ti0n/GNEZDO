"""The nesting run GNEZDO starts: `nestprep_cli.py run request.json RUNDIR`.

request.json (written by GNEZDO from the job tab):
  {"mode": "fast" | "thorough" | "custom",
   "minutes": 15 | null,            custom: nest time; null = until stopped
   "stopAfterMinutes": 5 | null,    custom: stop when nothing better for this long
   "partGapMm": 5, "edgeGapMm": 5,
   "blockMarginPct": 10,            Rules -> Nesting rules: how much a block's box may grow (missing: 10)
   "blocks": true | false,          blocks before the nest (Custom only; Fast and Thorough never)
   "lastSheet": "box" | "x" | "y",  Rules -> Nesting rules: the last sheet's parts into the smallest box at
                                    the machine's 0,0 (missing: box), or as short as can be along X / Y
   "searchGrowth": 1.5,             Rules -> Nesting rules: search step, each tree search round this many
                                    times wider than the last (1.2-2.0; missing: 1.5)
   "thoroughMinutes": 3,            Rules -> Nesting rules -> Thorough: time (2, 3 or 4 min)
   "thoroughCleanupPct": 45,        Rules -> Thorough: cleanup, its share of those minutes for the post-pass
   "cleanupPct": 35,                Rules -> Nesting rules: Custom's share of the minutes for the post-pass
                                    (10-60; missing: 35)
   "secondNest": true,              Rules -> Nesting rules -> Second nest: Auto (two nests with 8+ threads); left out: one
   "fastCleanup": false,            Rules -> Nesting rules: Fast gets the tail too (+10 s at most)
   "cleanupSideBySide": true,       Rules -> Nesting rules: the cleanup's re-nesting tries side by side
                                    (missing: only on a PC with 8+ threads)
   "fixedSheets": [...],            continuing a solution: its sheets with the parts on them, which stay
                                    where they are; the parts above (the ones still missing) go into the
                                    free space of these first, then onto new stock sheets. Each:
                                    {"index", "id", "material", "thicknessMm", "lengthMm", "widthMm",
                                     "outline"?, "trims", "partGapMm"?, "kerfMm"?,
                                     "parts": [{"path", "x", "y", "angle", "mirror"}]}  (sheet frame, y down)
   "commonCut": true | false,       parts with common cut edges are joined into blocks
                                    along them before the nest (commoncut.py); Custom: a few block sizes and no
                                    blocks are tried first (a quarter of the time), the best is nested
   "parts":  [{"id", "name", "path", "qty", "rotations": [90], "mirror", "material", "thicknessMm",
               "commonEdges"?: [[x1, y1, x2, y2], ...]}],   marked common cut lines, in the path's frame
   "sheets": [{"id", "material", "thicknessMm", "lengthMm", "widthMm", "qty": 3 | null, "source",
               "priority": 1 (optional: used up first, 1 then 2 ...)}]}

`path` is the part's outline as on its thumbnail: closed loops "M x y L x y ... Z", outline and
holes, y down, origin at the top-left corner. Parts are nested on sheets of the same material and
thickness; each such group is nested on its own, groups side by side.

RUNDIR gets
  progress.json  {"state": running | done | stopped | error, "stage", "seconds", "groups": [...]}
                 rewritten as the run goes on; groups[i]: {material, thicknessMm, stage, sheets?, waste?}
  result.json    when finished: sheets with placed parts, nested count per part, skipped parts
A file named `stop` in RUNDIR ends the run: every group keeps its best layout so far.
"""
from __future__ import annotations

import dataclasses
import json
import math
import os
import re
import threading
import time
import traceback
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from . import geom
from .holefill import Options, PrePass
from .job import NestError, run_job
from .solution import expand, metrics, validate

MODES = {"fast": "quick", "thorough": "thorough", "custom": "custom"}


# -- part outlines -------------------------------------------------------------
def path_loops(path: str) -> list[list[tuple[float, float]]]:
    """Closed loops of an SVG path made of M, L and Z (what GNEZDO stores for thumbnails)."""
    loops, cur = [], []
    for cmd, args in re.findall(r"([MLZmlz])([^MLZmlz]*)", path):
        nums = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?", args)]
        if cmd in "Mm":
            if len(cur) > 2:
                loops.append(cur)
            cur = [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
        elif cmd in "Ll":
            cur += [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
        else:
            if len(cur) > 2:
                loops.append(cur)
            cur = []
    if len(cur) > 2:
        loops.append(cur)
    # drop a repeated closing point and zero-length steps
    out = []
    for lp in loops:
        q = [p for i, p in enumerate(lp) if i == 0 or math.dist(p, lp[i - 1]) > 1e-6]
        if len(q) > 2 and math.dist(q[0], q[-1]) <= 1e-6:
            q.pop()
        if len(q) > 2:
            out.append(q)
    return out


def clean_loop(lp, tol: float = 0.01) -> list[tuple[float, float]]:
    """A loop without repeated points (consecutive, or the first repeated at the end): the engine
    refuses a shape with a zero-length edge ("invalid input shape"). DXF outlines often have one where
    the last line ends on the first, or two points made equal by rounding."""
    q: list[tuple[float, float]] = []
    for p in lp:
        p = (float(p[0]), float(p[1]))
        if not q or math.dist(p, q[-1]) > tol:
            q.append(p)
    while len(q) > 2 and math.dist(q[0], q[-1]) <= tol:
        q.pop()
    return q if len(q) > 2 else []


def _area(lp) -> float:
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(lp, lp[1:] + lp[:1])) / 2


def _inside(pt, lp) -> bool:
    x, y = pt
    c = False
    for (x1, y1), (x2, y2) in zip(lp, lp[1:] + lp[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def _elements(lp) -> list[dict]:
    return [{"type": "LineSegment", "start": {"x": a[0], "y": a[1]}, "end": {"x": b[0], "y": b[1]}}
            for a, b in zip(lp, lp[1:] + lp[:1])]


def origin_flips(origin: str) -> tuple[int, int]:
    """The engine packs towards its 0,0 (the top-left corner as the sheet is drawn). For another
    corner the job is nested flipped and the layout flipped back: (-1 = flip) along x, along y."""
    o = str(origin or "top-left")
    return (-1 if o.endswith("right") else 1, -1 if o.startswith("bottom") else 1)


def path_shape(path: str, flips: tuple[int, int] = (1, 1)) -> tuple[dict, tuple[float, float]]:
    """PackingSolver shape of a part: the largest loop is the outline, loops directly inside
    it are holes (a loop inside a hole is a piece that drops out; it is not nested).
    With flips the part is mirrored into the engine's frame and moved back to x, y >= 0;
    the second value is that shift, needed to map the placement back."""
    sx, sy = flips
    loops = [[(sx * x, sy * y) for x, y in lp] for lp in path_loops(path)]
    shift = (0.0, 0.0)
    if loops and (sx, sy) != (1, 1):
        shift = (-min(x for lp in loops for x, _ in lp), -min(y for lp in loops for _, y in lp))
        loops = [[(x + shift[0], y + shift[1]) for x, y in lp] for lp in loops]
    return _shape(loops), shift


def _shape(loops) -> dict:
    if not loops:
        raise ValueError("no closed outline")
    loops = sorted(loops, key=lambda lp: -abs(_area(lp)))
    outer, rest = loops[0], loops[1:]
    holes = []
    for i, lp in enumerate(rest):
        if not _inside(lp[0], outer):
            continue
        # inside another, bigger hole: an island, not a hole of the part
        if any(_inside(lp[0], h) for h in rest[:i] if _inside(h[0], outer)):
            continue
        holes.append(lp)
    if _area(outer) < 0:
        outer = outer[::-1]
    shape = {"type": "general", "elements": _elements(outer)}
    if holes:
        shape["holes"] = [{"type": "general", "elements": _elements(h if _area(h) > 0 else h[::-1])} for h in holes]
    return shape


def rotations(steps) -> list[dict]:
    """Allowed angles from rotation steps: [90] -> 0, 90, 180, 270; [] -> 0 only."""
    angles = {0.0}
    for s in steps or []:
        s = float(s)
        if s > 0:
            angles |= {round(k * s % 360, 6) for k in range(int(math.ceil(360 / s)))}
    return [{"start": a, "end": a} for a in sorted(angles)]


def sheet_bin(s: dict, edge: float, flips: tuple[int, int] = (1, 1)) -> dict:
    """PackingSolver bin of a stock sheet, in the engine's frame (flipped to the origin corner).

    A plain sheet is the area inside its trims: X- / Y- are the gaps at the machine's 0,0 in X / Y,
    which in the engine's frame is its own 0,0, so the trims need no flipping. A shaped sheet
    (outline from a DXF, y down) is its outline with its holes as defects, kept the largest trim away."""
    L, W = float(s["lengthMm"]), float(s["widthMm"])
    t = s.get("trims") or {}
    tx0, tx1 = float(t.get("xMinus", edge)), float(t.get("xPlus", edge))
    ty0, ty1 = float(t.get("yMinus", edge)), float(t.get("yPlus", edge))
    loops = s.get("outline") or []
    if not loops:
        x0, y0, x1, y1 = tx0, ty0, L - tx1, W - ty1
        if x1 <= x0 or y1 <= y0:
            raise ValueError("the trims leave no room on the sheet")
        return {"type": "general", "elements": _elements([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]),
                "item_bin_minimum_spacing": 0.0}
    sx, sy = flips
    loops = [q for q in (clean_loop(lp) for lp in loops) if q]
    if not loops:
        raise ValueError("the sheet's outline has no area")
    fl = [[((L - x) if sx < 0 else x, (W - y) if sy < 0 else y) for x, y in lp] for lp in loops]
    pos = lambda lp: lp if _area(lp) > 0 else lp[::-1]
    b = {"type": "general", "elements": _elements(pos(fl[0])), "item_bin_minimum_spacing": max(tx0, tx1, ty0, ty1)}
    if len(fl) > 1:
        # a hole in the sheet is an edge too: the parts keep the same distance from it
        b["defects"] = [{"type": "general", "elements": _elements(pos(lp)), "item_defect_minimum_spacing": b["item_bin_minimum_spacing"]}
                        for lp in fl[1:]]
    return b


def placed_loops(path: str, x: float, y: float, angle: float, mirror: bool) -> list[list[tuple[float, float]]]:
    """A part's loops where GNEZDO shows it on a sheet (y down): mirrored in x, turned, moved."""
    r = math.radians(float(angle))
    c, s_ = math.cos(r), math.sin(r)
    out = []
    for lp in path_loops(path):
        q = []
        for px, py in lp:
            px = -px if mirror else px
            q.append((px * c - py * s_ + float(x), px * s_ + py * c + float(y)))
        out.append(q)
    return out


def fixed_bin(s: dict, edge: float, flips: tuple[int, int], gap: float) -> dict:
    """A sheet of a solution being continued: its bin, with the parts already on it as obstacles."""
    b = sheet_bin(s, edge, flips)
    L, W = float(s["lengthMm"]), float(s["widthMm"])
    sx, sy = flips
    defects = list(b.get("defects", []))
    for p in s.get("parts", []):
        try:
            loops = placed_loops(p.get("path", ""), p.get("x", 0), p.get("y", 0), p.get("angle", 0), bool(p.get("mirror")))
            loops = [[((L - x) if sx < 0 else x, (W - y) if sy < 0 else y) for x, y in lp] for lp in loops]
            sh = _shape(loops)
        except (ValueError, KeyError):
            continue
        d = {"type": "general", "elements": sh["elements"], "item_defect_minimum_spacing": gap}
        if sh.get("holes"):
            d["holes"] = sh["holes"]
        defects.append(d)
    if defects:
        b["defects"] = defects
    return b


def _rect(L: float, W: float) -> dict:
    return {"type": "general", "elements": _elements([(0, 0), (L, 0), (L, W), (0, W)])}


# -- groups --------------------------------------------------------------------
def _prio(s: dict) -> int | None:
    """A stock sheet's priority (Work parts -> Stock): 1 first; None: not set."""
    p = s.get("priority")
    return int(p) if isinstance(p, (int, float)) and not isinstance(p, bool) and 1 <= p <= 99 else None


def _key(material, thickness) -> tuple:
    return (str(material or "").strip().lower(), round(float(thickness or 0), 3))


def build_groups(req: dict) -> tuple[list[dict], list[dict]]:
    """Instances per material and thickness; parts that cannot be nested are listed with why."""
    gap = float(req.get("partGapMm", 5))
    flips = origin_flips(req.get("origin"))
    edge = float(req.get("edgeGapMm", 5))
    skipped, by_key = [], {}
    for p in req.get("parts", []):
        if int(p.get("qty") or 0) <= 0:
            continue
        by_key.setdefault(_key(p.get("material"), p.get("thicknessMm")), []).append(p)
    groups = []
    for key, parts in by_key.items():
        sheets = [s for s in req.get("sheets", []) if _key(s.get("material"), s.get("thicknessMm")) == key
                  and float(s.get("lengthMm") or 0) > 0 and float(s.get("widthMm") or 0) > 0
                  and (s.get("qty") is None or int(s["qty"]) > 0)]
        # continuing a solution: its sheets of this material, with what is on them
        fixed = [s for s in req.get("fixedSheets") or [] if _key(s.get("material"), s.get("thicknessMm")) == key
                 and float(s.get("lengthMm") or 0) > 0 and float(s.get("widthMm") or 0) > 0]
        label = f"{parts[0].get('material', '')} {parts[0].get('thicknessMm', '')} mm"
        if not sheets and not fixed:
            skipped += [{"partId": p["id"], "reason": f"No stock sheet for {label}"} for p in parts]
            continue
        items, ids, shifts, common = [], [], [], {}
        use_common = bool(req.get("commonCut"))
        sx, sy = flips
        for p in parts:
            try:
                shape, shift = path_shape(p.get("path", ""), flips)
            except ValueError:
                skipped.append({"partId": p["id"], "reason": "No closed outline"})
                continue
            items.append({"shapes": [shape], "copies": int(p["qty"]),
                          "allowed_rotations": rotations(p.get("rotations")),
                          "allow_mirroring": bool(p.get("mirror"))})
            if use_common and p.get("commonEdges"):
                # into the engine's frame, as the outline (flipped to the origin corner, moved by shift)
                common[len(items) - 1] = [[sx * e[0] + shift[0], sy * e[1] + shift[1], sx * e[2] + shift[0], sy * e[3] + shift[1]]
                                          for e in p["commonEdges"] if len(e) == 4]
            ids.append(p["id"])
            shifts.append(shift)
        if not items:
            continue
        pieces = sum(it["copies"] for it in items)
        limited = all(s.get("qty") is not None for s in sheets)
        # Work parts -> Stock -> Priority: the sheets to use up first (1, then 2 ...; none: after those). A
        # knapsack run (limited stock) fills the bins in their order; otherwise a lower cost per area makes
        # the solver take them first (each priority ten times cheaper than the next). Known: when the priority
        # sheets cannot take everything and one other sheet alone can, that one sheet is cheaper and wins
        sheets = sorted(sheets, key=lambda s: (_prio(s) is None, _prio(s) or 0))
        levels = sorted({p for p in (_prio(s) for s in sheets) if p is not None})
        bins = []
        for s in sheets:
            L, W = float(s["lengthMm"]), float(s["widthMm"])
            b = {**sheet_bin(s, edge, flips), "copies": int(s["qty"]) if s.get("qty") is not None else pieces}
            if not limited:
                # remnants first: they cost less than a new sheet of the same size
                f = 0.5 if s.get("source") == "remnant" else 1.0
                if _prio(s) is not None:
                    f *= 10.0 ** -(len(levels) - levels.index(_prio(s)))
                b["cost"] = L * W * f
            bins.append(b)
        # one part gap per nest: the largest any of the group's sheets asks for
        group_gap = max([float(s["partGapMm"]) for s in sheets + fixed if s.get("partGapMm") is not None] or [gap])
        # the sheets being continued go first: a knapsack run (limited stock) has no costs and fills the
        # bins in their order, so after them it would open a new stock sheet with room left on these
        fbins, fsheets = [], []
        for s in fixed:
            L, W = float(s["lengthMm"]), float(s["widthMm"])
            try:
                b = {**fixed_bin(s, edge, flips, group_gap), "copies": 1}
            except ValueError:
                continue
            if not limited:
                b["cost"] = L * W * 1e-9     # already being cut: filled before any new sheet (prioritized ones too)
            fbins.append(b)
            fsheets.append({**s, "_fixed": int(s.get("index", 0)), "qty": 1})
        bins, sheets = fbins + bins, fsheets + sheets
        if limited:
            # not enough sheets for everything maybe: as many parts as fit (by area)
            for it in items:
                it["profit"] = abs(_area(path_loops_outer(it)))
        inst = {"objective": "knapsack" if limited else "variable-sized-bin-packing",
                "parameters": {"item_item_minimum_spacing": group_gap},
                "bin_types": bins, "item_types": items}
        # common cut: the shared line is cut down the middle, the copies a kerf apart
        kerf = max([float(s["kerfMm"]) for s in sheets if s.get("kerfMm")] or [0.0])
        groups.append({"common": common, "kerf": kerf,
                       "label": label, "material": parts[0].get("material", ""),
                       "thicknessMm": parts[0].get("thicknessMm"), "instance": inst,
                       "partIds": ids, "sheets": sheets, "flips": flips, "shifts": shifts})
    return groups, skipped


def path_loops_outer(item: dict):
    return [(e["start"]["x"], e["start"]["y"]) for e in item["shapes"][0]["elements"]]


# -- the run -------------------------------------------------------------------
class Run:
    def __init__(self, req: dict, rundir: str, binary: str, workers: int | None = None):
        self.req, self.dir, self.bin = req, rundir, binary
        self.t0 = time.perf_counter()
        self.lock = threading.Lock()
        self.groups, self.skipped = build_groups(req)
        self.status = [{"material": g["material"], "thicknessMm": g["thicknessMm"], "stage": "waiting"}
                       for g in self.groups]
        cpu = os.cpu_count() or 2
        self.parallel = workers or max(1, min(len(self.groups), cpu // 4 or 1))
        self.state = "running"
        self.best: dict[int, list] = {}  # group -> its best sheets so far (best.json)
        os.makedirs(rundir, exist_ok=True)

    def last_goal(self) -> str:
        g = self.req.get("lastSheet")
        return g if g in ("box", "x", "y") else "box"

    def stop_requested(self) -> bool:
        return os.path.exists(os.path.join(self.dir, "stop"))

    def write(self, name: str, obj: dict):
        p = os.path.join(self.dir, name)
        with open(p + ".tmp", "w") as f:
            json.dump(obj, f)
        # Windows: the replace fails while GNEZDO happens to be reading the file; try again
        for i in range(20):
            try:
                os.replace(p + ".tmp", p)
                return
            except PermissionError:
                time.sleep(0.05 * (i + 1))

    def progress(self, stage: str = ""):
        with self.lock:
            self.write("progress.json", {"state": self.state, "stage": stage,
                                         "seconds": round(time.perf_counter() - self.t0, 1),
                                         "groups": self.status})

    def sheets_of(self, i: int, placed: list[dict]) -> list[dict]:
        """Sheets as GNEZDO shows them: placements of the original parts (outline as sent), in the
        sheet's own frame (the flips for the origin corner undone)."""
        g = self.groups[i]
        sx, sy = g.get("flips", (1, 1))
        out = []
        for sh in placed:
            s = g["sheets"][sh["bin_type"]]
            L, W = float(s["lengthMm"]), float(s["widthMm"])
            parts = []
            for p in sh["parts"]:
                xf = p["xf"]
                a, m, x, y = xf.angle, xf.mirror, xf.x, xf.y
                if (sx, sy) != (1, 1):
                    # engine frame point: R(a) M (S q + c) + t; sheet frame: S (that) + offset
                    cx, cy = g["shifts"][p["orig_type"]]
                    u = -cx if m else cx
                    r = math.radians(a)
                    vx, vy = u * math.cos(r) - cy * math.sin(r), u * math.sin(r) + cy * math.cos(r)
                    x = sx * (vx + x) + (L if sx < 0 else 0.0)
                    y = sy * (vy + y) + (W if sy < 0 else 0.0)
                    if sx * sy < 0:
                        a = (-a) % 360.0  # one flip turns the rotation the other way
                parts.append({"partId": g["partIds"][p["orig_type"]], "x": round(x, 3), "y": round(y, 3),
                              "angle": round(a, 6), "mirror": m})
            sheet = {"sheetId": s.get("id"), "lengthMm": L, "widthMm": W,
                     "material": g["material"], "thicknessMm": g["thicknessMm"], "parts": parts}
            if s.get("_fixed") is not None:
                # a sheet of the solution being continued: only the parts added to it
                sheet["fixedIndex"] = s["_fixed"]
            if s.get("outline"):
                sheet["outline"] = s["outline"]
            # the sheet's own gaps go with it, so it can be changed on its own later
            for k in ("trims", "partGapMm", "kerfMm"):
                if s.get(k) is not None:
                    sheet[k] = s[k]
            out.append(sheet)
        return out

    def write_best(self, i: int, sheets: list[dict]):
        """The best layout so far of every group, for viewing while the run goes on."""
        with self.lock:
            self.best[i] = sheets
            allsheets = [sh for k in sorted(self.best) for sh in self.best[k]]
            self.write("best.json", {"sheets": allsheets})

    def group(self, i: int) -> dict:
        g = self.groups[i]
        mode = self.req.get("mode", "fast")
        level = MODES.get(mode, "quick")
        t_group = time.perf_counter()

        def on_progress(d):
            with self.lock:
                d = dict(d)
                layout = d.pop("layout", None)
                if "seconds" in d:
                    d["bestAt"] = d.pop("seconds")  # when the best layout so far was found
                self.status[i].update({k: v for k, v in d.items() if v is not None})
            if layout:
                self.write_best(i, self.sheets_of(i, layout))
            self.progress()
        stop_after = self.req.get("stopAfterMinutes")
        # PackingSolver runs ~2 threads itself: about one solver process per two CPU threads (an i3
        # with 4 threads: 2; 16 threads: 8). More only made every process slower and its answers worse.
        workers = max(2, (os.cpu_count() or 2) // 2 // self.parallel)
        # Thorough/Custom: two nests side by side (job.VARIANTS) when this group has 8+ CPU threads
        # of its own: each nest's PackingSolver uses about 3, so both fit next to each other (a
        # 16-thread server: 2; a 4-thread PC: 1, as before)
        # Rules -> Second nest: Off (default): one nest; the cleanup then gets the threads of both (tail_threads)
        own = (os.cpu_count() or 2) // self.parallel
        two = own >= 8
        variants = 2 if two and self.req.get("secondNest") is True else 1
        tail_threads = own * 2 if two and variants == 1 else own
        growth = self.req.get("searchGrowth")
        growth = float(growth) if isinstance(growth, (int, float)) and 1.2 <= growth <= 2.0 else None
        share = self.req.get("cleanupPct")
        share = float(share) / 100.0 if isinstance(share, (int, float)) and 10 <= share <= 60 else 0.35
        tmin = self.req.get("thoroughMinutes")
        tmin = float(tmin) if tmin in (2, 3, 4) else 3.0
        tshare = self.req.get("thoroughCleanupPct")
        tshare = float(tshare) / 100.0 if isinstance(tshare, (int, float)) and 10 <= tshare <= 60 else 0.45
        side = self.req.get("cleanupSideBySide")
        side = side if isinstance(side, bool) else None
        fast_tail = self.req.get("fastCleanup") is True
        try:
            margin = self.req.get("blockMarginPct")
            opts = Options(workers=workers, verbose=False)
            if isinstance(margin, (int, float)) and 0 <= margin <= 50:
                opts.block_margin = margin / 100.0
            if isinstance(self.req.get("blocks"), bool):
                opts.blocks = self.req["blocks"]
            minutes = self.req.get("minutes")
            common = None
            if g.get("common"):
                # Custom: a short trial of each block size first; Fast / Thorough: the biggest blocks
                common, minutes = self.common_trials(i, opts, minutes, on_progress, try_sizes=level == "custom")
                if common["share"] > 0:
                    opts = dataclasses.replace(opts, common={"edges": g["common"], "kerf": g["kerf"], "share": common["share"]})
            tried = common.pop("_job", None) if common else None
            if tried is not None and self.stop_requested():
                # stopped during the trials: the best trial is the layout kept
                job = tried
            else:
                try:
                    job = run_job(g["instance"], self.bin, level, opts,
                                  os.path.join(self.dir, f"group{i + 1}"), quiet=True,
                                  minutes=minutes, stop_after=stop_after * 60 if stop_after else None,
                                  should_stop=self.stop_requested, on_progress=on_progress, variants=variants,
                                  growth=growth, last_goal=self.last_goal(), post_share=share, tail_parallel=side, fast_tail=fast_tail,
                                  thorough_minutes=tmin, thorough_share=tshare,
                                  tail_threads=tail_threads)
                except NestError:
                    if not opts.common or self.stop_requested():
                        raise
                    # no layout with the blocks: the parts are nested without them (and the result says so)
                    common.update(share=0.0, note="No layout was found with the common cut blocks: nested without them")
                    opts = dataclasses.replace(opts, common=None)
                    left = None if minutes is None else max(0.5, minutes - (time.perf_counter() - t_group) / 60.0)
                    job = run_job(g["instance"], self.bin, level, opts,
                                  os.path.join(self.dir, f"group{i + 1}-plain"), quiet=True,
                                  minutes=left, stop_after=stop_after * 60 if stop_after else None,
                                  should_stop=self.stop_requested, on_progress=on_progress, variants=variants,
                                  growth=growth, last_goal=self.last_goal(), post_share=share, tail_parallel=side, fast_tail=fast_tail,
                                  thorough_minutes=tmin, thorough_share=tshare,
                                  tail_threads=tail_threads)
        except NestError as e:
            with self.lock:
                self.status[i].update(stage="error", error=str(e))
            self.progress()
            return {"error": str(e), "partIds": g["partIds"]}
        inst = job["instance"]

        def checked(job):
            """The layout, and it validated (a knapsack run may leave parts out: what was placed),
            against the gap asked for."""
            placed = expand(job["solution"], job["mapping"])
            counts = Counter(p["orig_type"] for sh in placed for p in sh["parts"])
            check = json.loads(json.dumps(inst))
            for t, it in enumerate(check["item_types"]):
                it["copies"] = counts[t]
            return placed, counts, check, validate(check, placed)
        placed, counts, check, v = checked(job)
        # PackingSolver keeps the gap between parts short for some shapes, the way they lie (a U-shaped
        # part by ~2.5 mm of 12): nested again with the gap made bigger by what it was short (and a
        # little more), up to twice; the layout is still checked against the gap asked for
        gap = float(inst.get("parameters", {}).get("item_item_minimum_spacing", 0.0))
        tries = 0
        while not v["ok"] and tries < 2 and gap > 0 and not job["stopped"] and not self.stop_requested() \
                and all(e.split(": ", 1)[-1].startswith("spacing ") for e in v["errors"]) and math.isfinite(v["min_gap"]):
            tries += 1
            extra = (gap - v["min_gap"]) * tries + 0.5
            wider = json.loads(json.dumps(g["instance"]))
            wider.setdefault("parameters", {})["item_item_minimum_spacing"] = gap + extra
            for b in wider.get("bin_types", []):
                for d in b.get("defects", []):
                    # the parts already on a sheet (Continue): as far from them
                    if abs(float(d.get("item_defect_minimum_spacing", -1)) - gap) < 1e-6:
                        d["item_defect_minimum_spacing"] = gap + extra
            with self.lock:
                self.status[i].update(stage="nest", note=f"parts too close: nesting again with {gap + extra:.1f} mm")
            self.progress()
            # a Custom nest of so many minutes: the nest again gets what is left of them (QA 1.0.2: a 1 min
            # nest ran 2:41, each try again a whole minute), at least half a minute
            again_min = minutes if minutes is None or level != "custom" else max(0.5, minutes - (time.perf_counter() - t_group) / 60.0)
            again = run_job(wider, self.bin, level, opts, os.path.join(self.dir, f"group{i + 1}-gap{tries}"), quiet=True,
                            minutes=again_min, stop_after=stop_after * 60 if stop_after else None,
                            should_stop=self.stop_requested, on_progress=on_progress, variants=variants,
                            growth=growth, last_goal=self.last_goal(), post_share=share, tail_parallel=side, fast_tail=fast_tail,
                                  thorough_minutes=tmin, thorough_share=tshare,
                                  tail_threads=tail_threads)
            p2, c2, ch2, v2 = checked(again)
            # taken if it is valid and nests as many parts (more sheets are fine: the parts fit)
            if v2["ok"] and sum(c2.values()) >= sum(counts.values()):
                job, placed, counts, check, v = again, p2, c2, ch2, v2
                job.setdefault("steps", []).append({"step": "gap", "seconds": 0.0, "moved": 0, "gapMm": round(gap + extra, 2)})
        m = metrics(check, placed) if placed else {}
        sheets = self.sheets_of(i, placed)
        self.write_best(i, sheets)
        with self.lock:
            self.status[i].update(stage="done", sheets=len(sheets), stopped=job["stopped"])
        self.progress()
        if common is not None:
            st = (job["mapping"].get("stats") or {})
            common.update(blocks=int(st.get("common_blocks", 0)), sharedLines=int(st.get("common_lines", 0)), sheets=len(sheets))
        return {"commonCut": common, "sheets": sheets, "valid": v["ok"], "errors": v["errors"][:10],
                "sheetEquivalents": m.get("sheet_equivalents"),
                "lastBox": [m["last_sheet_xmax"], m["last_sheet_ymax"]] if m else None, "seconds": job["seconds"], "steps": job["steps"],
                "bestAt": job.get("bestAt"),
                "tooBig": [{"partId": g["partIds"][n], "reason": f"Bigger than every stock sheet ({t})"}
                           for n, t in job["skipped"]],
                "counts": {g["partIds"][t]: c for t, c in counts.items()}}

    # -- common cut: block sizes tried first -------------------------------------------------
    SHARES = (1.0, 0.5, 0.25)

    def common_trials(self, i: int, opts: Options, minutes, on_progress, try_sizes: bool = True) -> tuple[dict, float | None]:
        """Which common cut block size to nest with: a short nest of each (and of none) within a
        quarter of the time: the most parts placed (limited sheets), then the fewest sheets, then the
        shortest last sheet wins. One block size only: no trials. Returns the choice (for the result;
        its "_job": the best trial's nest, used when the run is stopped during the trials) and the
        minutes left for the nest."""
        g = self.groups[i]
        t0 = time.perf_counter()
        base = {"edges": g["common"], "kerf": g["kerf"]}
        pre = PrePass(g["instance"], self.bin, dataclasses.replace(opts, common={**base, "share": 1.0}, verbose=False))
        plans, seen = [], set()
        for sh in self.SHARES:
            plan = pre.common_plan(sh)
            key = tuple((pid, tuple(bl)) for pid, _, bl in plan)
            if plan and key not in seen:
                seen.add(key)
                plans.append(sh)
        if not plans:
            return {"share": 0.0, "note": "No part has common cut edges that join (straight, facing, same length)"}, minutes
        if len(plans) == 1 or not try_sizes:
            return {"share": plans[0], "trials": []}, minutes
        total = 90.0 if minutes is None else max(30.0, 0.25 * minutes * 60.0)
        options = plans + [0.0]
        # at least 15 s a trial: blocks of many parts take PackingSolver a while to start; in a few seconds
        # their trials found nothing (QA 1.0.2: 4 trials of 7.5 s in a 2 min nest, so no blocks at all)
        each = max(15.0, total / len(options))
        trials, failed = [], []
        for sh in options:
            if self.stop_requested():
                break
            with self.lock:
                self.status[i].update(stage=f"common cut: trying {'no blocks' if sh == 0 else f'blocks {round(sh * 100)} %'}")
            self.progress()
            o = dataclasses.replace(opts, common={**base, "share": sh} if sh > 0 else None)
            try:
                r = run_job(g["instance"], self.bin, "trial", o, os.path.join(self.dir, f"group{i + 1}", f"trial{len(trials) + 1}"),
                            quiet=True, should_stop=self.stop_requested, budget=each, last_goal=self.last_goal())
            except NestError:
                failed.append(sh)
                continue
            placed = expand(r["solution"], r["mapping"])
            m = metrics(r["instance"], placed)
            trials.append({"share": sh, "sheets": m["sheets"], "equiv": m["sheet_equivalents"],
                           "placed": sum(len(s["parts"]) for s in placed), "_job": r})
        spent = (time.perf_counter() - t0) / 60.0
        left = None if minutes is None else max(0.5, minutes - spent)
        shown = [{k: v for k, v in t.items() if k != "_job"} for t in trials] + [{"share": sh, "failed": True} for sh in failed]
        if not any(t["share"] > 0 for t in trials):
            # no trial with blocks found a layout in its short time: that says nothing against them; common
            # cut was asked for, so the nest goes with the biggest blocks (and without, if that fails too)
            return {"share": plans[0], "trials": shown}, left
        # common cut was asked for: blocks win unless the nest without them places more or takes fewer sheets
        best = min(trials, key=lambda t: (-t["placed"], t["sheets"], t["share"] == 0, t["equiv"], -t["share"]))
        return {"share": best["share"], "trials": shown, "_job": best["_job"]}, left

    def run(self) -> dict:
        self.progress("start")
        with ThreadPoolExecutor(max_workers=self.parallel) as ex:
            results = list(ex.map(self.group, range(len(self.groups))))
        nested = Counter()
        sheets, skipped, errors, valid = [], list(self.skipped), [], True
        for g, r in zip(self.groups, results):
            if "error" in r:
                errors.append(f"{g['label']}: {r['error']}")
                continue
            sheets += r["sheets"]
            skipped += r["tooBig"]
            nested.update(r["counts"])
            valid &= r["valid"]
            errors += [f"{g['label']}: {e}" for e in r["errors"]]
        self.state = "stopped" if self.stop_requested() else "done"
        # when the last group's nest found its best layout (job clock): if that was long before the
        # end, more time would not have helped; near the end, it might have
        at = [r["bestAt"] for r in results if isinstance(r.get("bestAt"), (int, float))]
        result = {"state": self.state, "seconds": round(time.perf_counter() - self.t0, 1),
                  "bestAt": max(at) if at else None,
                  "sheets": sheets, "nested": dict(nested), "skipped": skipped,
                  "valid": valid, "errors": errors,
                  "commonCut": [dict(material=g["material"], thicknessMm=g["thicknessMm"], **r["commonCut"])
                                for g, r in zip(self.groups, results) if r.get("commonCut")] or None,
                  "groups": [{"material": g["material"], "thicknessMm": g["thicknessMm"],
                              **{k: r.get(k) for k in ("sheetEquivalents", "lastBox", "seconds", "valid", "error", "steps", "bestAt")}}
                             for g, r in zip(self.groups, results)]}
        self.write("result.json", result)
        self.progress("finished")
        return result


def run(request_path: str, rundir: str, binary: str) -> int:
    with open(request_path) as f:
        req = json.load(f)
    try:
        r = Run(req, rundir, binary)
        if not r.groups:
            r.state = "error"
            r.write("result.json", {"state": "error", "sheets": [], "nested": {}, "skipped": r.skipped,
                                    "errors": ["Nothing to nest: " + ("; ".join(sorted({s["reason"] for s in r.skipped}))
                                                                      or "no part has a quantity")]})
            r.progress("finished")
            return 2
        r.run()
        return 0
    except Exception as e:  # anything unexpected: written down for GNEZDO to show
        os.makedirs(rundir, exist_ok=True)
        with open(os.path.join(rundir, "result.json"), "w") as f:
            json.dump({"state": "error", "sheets": [], "nested": {}, "skipped": [],
                       "errors": [f"{type(e).__name__}: {e}"], "trace": traceback.format_exc()}, f)
        with open(os.path.join(rundir, "progress.json"), "w") as f:
            json.dump({"state": "error", "stage": "finished", "groups": []}, f)
        return 1
