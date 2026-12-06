"""Common cut blocks: copies of one part joined along their marked common edges, before the nest.

A part's common edges are straight lines of its outline the user marked in the importer (Common
cut tool). Two copies are joined when one copy's marked edge lies on the other's, `kerf` apart
(the shared line is cut once, down the middle). The block is then nested like any part with the
normal part gap, and split back into its copies afterwards (solution.expand).

Ways to join copies of one part:
  shift  two marked edges facing opposite ways, of the same length (a strip's two long sides):
         the next copy is the same part moved across, so a row of any length can be made;
         two shifts that are not parallel give a grid (a rectangle marked on all four sides)
  turn   one marked edge: the second copy turned 180 degrees about the edge's middle (a pair)
  chain  two marked edges a turn each: every other copy turned 180 degrees, sharing one edge and then
         the other (trapezoids, triangles), so a row of any length can be made
A join is kept only when the copies keep the part gap everywhere except along the shared edge.

Block sizes: `share` of the largest block that fits a sheet (1: as big as fits; 0.5: half; ...);
copies left over make one smaller block, a single leftover copy is nested on its own.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from . import geom
from .geom import Xf

MIN_EDGE = 10.0      # shorter marked edges are ignored [mm]
SAME = 0.5           # edges this close in length and position are the same [mm]


@dataclass
class Join:
    kind: str                     # shift | turn | chain
    xf: Xf                        # a copy -> its neighbour
    length: float                 # length of the shared line [mm] (chain: both lines)
    step: Xf | None = None        # chain: a copy -> the next one the same way round (a shift)


def _unit(a, b):
    d = np.subtract(b, a, dtype=float)
    L = float(np.hypot(*d))
    return d / L if L > 0 else d, L


def _outward(outer: np.ndarray, a, b) -> np.ndarray | None:
    """Unit normal of segment a-b pointing out of the outline (None: not on the outside)."""
    d, L = _unit(a, b)
    if L <= 0:
        return None
    n = np.array([d[1], -d[0]])
    m = (np.asarray(a, float) + np.asarray(b, float)) / 2
    eps = 0.3
    out_a = not geom.point_in_polygon(*(m + n * eps), outer)
    out_b = not geom.point_in_polygon(*(m - n * eps), outer)
    if out_a and not out_b:
        return n
    if out_b and not out_a:
        return -n
    return None   # both sides empty or full: a window edge, a slit, or not on the outline


def _samples(contour: np.ndarray, step: float = 2.0) -> np.ndarray:
    pts = []
    n = len(contour)
    for i in range(n):
        a, b = contour[i], contour[(i + 1) % n]
        L = float(np.hypot(*(b - a)))
        k = max(1, int(math.ceil(L / step)))
        for j in range(k):
            pts.append(a + (b - a) * (j / k))
    return np.array(pts) if pts else np.zeros((0, 2))


def _pt_seg_dist(pts: np.ndarray, a, b) -> np.ndarray:
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a
    L2 = float(d @ d) or 1e-18
    t = np.clip(((pts - a) @ d) / L2, 0, 1)
    return np.hypot(*(pts - (a + t[:, None] * d)).T)


def _pt_contour_dist(pts: np.ndarray, contour: np.ndarray, chunk: int = 2000) -> np.ndarray:
    out = np.full(len(pts), np.inf)
    s0, s1 = contour, np.roll(contour, -1, axis=0)
    d = s1 - s0
    L2 = np.einsum("ij,ij->i", d, d)
    L2[L2 == 0] = 1e-18
    for i in range(0, len(pts), chunk):
        p = pts[i:i + chunk]
        w = p[:, None, :] - s0[None, :, :]
        t = np.clip(np.einsum("nmj,mj->nm", w, d) / L2[None, :], 0, 1)
        proj = s0[None, :, :] + t[..., None] * d[None, :, :]
        out[i:i + chunk] = np.sqrt(((p[:, None, :] - proj) ** 2).sum(-1)).min(1)
    return out


def _place(poly: geom.PolyShape, xf: Xf) -> geom.PolyShape:
    def f(c):
        return np.array([xf.apply(x, y) for x, y in c])
    return geom.PolyShape(f(poly.outer), [f(h) for h in poly.holes])


def clear_of(a: geom.PolyShape, b: geom.PolyShape, gap: float, shared=None, only_overlap: bool = False) -> bool:
    """Do two placed copies keep the part gap (and never overlap), except near the shared line?"""
    for p, q in ((a, b), (b, a)):
        pts = np.vstack([_samples(c) for c in p.contours()])
        if shared is not None:
            # the shared line and what is within the gap of it (the corners next to it)
            pts = pts[_pt_seg_dist(pts, *shared) > gap + 0.05]
        if not len(pts):
            continue
        # a copy's points inside the other (a few: an overlap shows on many)
        if any(geom.point_in_material(x, y, q) for x, y in pts[:: max(1, len(pts) // 400)]):
            return False
        if only_overlap:
            continue
        d = min(float(_pt_contour_dist(pts, c).min()) for c in q.contours())
        if d < gap - 0.05:
            return False
    return True


def _slant(j) -> float:
    """How far a join's step (a chain's, else its shift) runs off x or y: 0 along an axis, 0.707 at 45°."""
    t = j.step if j.kind == "chain" and j.step is not None else j.xf
    L = math.hypot(t.x, t.y) or 1.0
    return min(abs(t.x), abs(t.y)) / L


def _marked(poly: geom.PolyShape, edges: list) -> list:
    """The marked edges on the part's outside: (a, b, outward normal, length)."""
    marked = []
    for e in edges:
        a, b = (float(e[0]), float(e[1])), (float(e[2]), float(e[3]))
        _, L = _unit(a, b)
        n = _outward(poly.outer, a, b) if L >= MIN_EDGE else None
        if n is not None:
            marked.append((np.array(a), np.array(b), n, L))
    return marked


def joins(poly: geom.PolyShape, edges: list, kerf: float, gap: float) -> list[Join]:
    """Ways to join two copies of the part along its marked edges (part frame), best first."""
    marked = _marked(poly, edges)
    out: list[Join] = []
    seen = []
    # shifts: two edges facing opposite ways, same length, lined up across the part
    for i, (a1, b1, n1, L1) in enumerate(marked):
        for j, (a2, b2, n2, L2) in enumerate(marked):
            if i == j or abs(L1 - L2) > SAME or float(n1 @ n2) > -0.999:
                continue
            m1, m2 = (a1 + b1) / 2, (a2 + b2) / 2
            t = m1 - m2 + n1 * kerf
            # the moved edge must lie on the first one (not only parallel to it)
            d1, _ = _unit(a1, b1)
            if abs(float((m2 + t - m1) @ d1)) > SAME:
                continue
            if any(np.allclose(t, s, atol=0.01) or np.allclose(t, -s, atol=0.01) for s in seen):
                continue
            xf = Xf(0.0, False, float(t[0]), float(t[1]))
            if clear_of(poly, _place(poly, xf), gap, shared=(a1, b1)) and \
               clear_of(poly, _place(poly, Xf(0.0, False, float(2 * t[0]), float(2 * t[1]))), gap):
                seen.append(t)
                out.append(Join("shift", xf, L1))
    # turns: one edge, the second copy turned 180 degrees about its middle (pairs only)
    for a, b, n, L in marked:
        m = (a + b) / 2
        xf = Xf(180.0, False, float(2 * m[0] + n[0] * kerf), float(2 * m[1] + n[1] * kerf))
        if clear_of(poly, _place(poly, xf), gap, shared=(a, b)):
            out.append(Join("turn", xf, L))
    # chains: two edges, a turn about each; the copy after next is the first one shifted
    turns = [(a, b, n, L) for a, b, n, L in marked
             if any(j.kind == "turn" and abs(j.xf.x - (a[0] + b[0] + n[0] * kerf)) < 1e-6
                    and abs(j.xf.y - (a[1] + b[1] + n[1] * kerf)) < 1e-6 for j in out)]
    for i, (a1, b1, n1, L1) in enumerate(turns):
        for j, (a2, b2, n2, L2) in enumerate(turns):
            if i == j:
                continue
            m1, m2 = (a1 + b1) / 2, (a2 + b2) / 2
            T0 = 2 * (m1 - m2) + (n1 - n2) * kerf
            # the turned copy may slide along the first line (it still shares it): by as much as makes the
            # copies the same way round stack straight across the second line, not stepping sideways a
            # little each time (a right triangle turned about its long side: the kerf there moves the
            # turned copy 0.14 mm sideways per square)
            d1, _ = _unit(a1, b1)
            d2, _ = _unit(a2, b2)
            slides = [0.0]
            if abs(float(d1 @ d2)) > 0.1:
                sl = -float(T0 @ d2) / float(d1 @ d2)
                if 1e-4 < abs(sl) <= min(2.0, L1 / 4):
                    slides.insert(0, sl)
            for sl in slides:
                T = T0 + sl * d1
                if float(np.hypot(*T)) < 1.0:
                    continue
                t1 = Xf(180.0, False, float(2 * m1[0] + n1[0] * kerf + sl * d1[0]), float(2 * m1[1] + n1[1] * kerf + sl * d1[1]))
                step = Xf(0.0, False, float(T[0]), float(T[1]))
                # copies that do not share a line keep the gap: the next one the same way round (it may touch
                # the first at the end of the first shared line, as triangles in a row do at their base
                # corners), and the turned one after it
                if (sl == 0 or clear_of(poly, _place(poly, t1), gap, shared=(a1, b1))) and \
                   clear_of(poly, _place(poly, step), gap, shared=(a1, b1)) and \
                   clear_of(poly, _place(poly, Xf(180.0, False, t1.x + step.x, t1.y + step.y)), gap):
                    out.append(Join("chain", t1, L1 + L2, step))
                    break
    # the longest lines first; of lines as long (0.5 mm), the join that runs along x or y (rows square to the
    # sheet: a hexagon's rows across, not up a slant)
    out.sort(key=lambda j: ({"shift": 0, "chain": 1}.get(j.kind, 2), -j.length))
    groups: list[list[Join]] = []
    for j in out:
        if groups and groups[-1][0].kind == j.kind and groups[-1][0].length - j.length <= 0.5:
            groups[-1].append(j)
        else:
            groups.append([j])
    return [j for g in groups for j in sorted(g, key=_slant)]


@dataclass
class Layout:
    """How copies of one part are joined: a row (one shift), a grid (two shifts), a chain (every other
    copy turned; `across`: chains side by side, sharing lines too) or a turned pair."""
    kind: str                       # row | grid | chain | pair
    steps: list                     # the joins used
    across: Xf | None = None        # chain: a chain -> the next one beside it (None: chains stand alone)
    zig: int = 0                    # grid: every other row steps back by this many first shifts (hexagons
                                    # stand upright, not leaning); 0: each row moves on by the second shift

    @property
    def two_way(self) -> bool:
        """Blocks of a x b (not only a row)."""
        return self.kind == "grid" or (self.kind == "chain" and self.across is not None)

    def offsets(self, a: int, b: int = 1) -> list[Xf]:
        """Transforms of the copies of an a (x b) block, in the first copy's frame."""
        if self.kind == "pair":
            return [Xf(), self.steps[0].xf]
        if self.kind == "chain":
            t1, T = self.steps[0].xf, self.steps[0].step
            S = self.across or Xf()
            return [Xf(180.0, False, t1.x + (i // 2) * T.x + j * S.x, t1.y + (i // 2) * T.y + j * S.y) if i % 2
                    else Xf(0.0, False, (i // 2) * T.x + j * S.x, (i // 2) * T.y + j * S.y)
                    for j in range(b if self.across else 1) for i in range(a)]
        t1 = self.steps[0].xf
        t2 = self.steps[1].xf if self.kind == "grid" else Xf()
        out = []
        for j in range(b):
            back = self.zig * (j // 2) if self.kind == "grid" else 0
            out += [Xf(0.0, False, (i + back) * t1.x + j * t2.x, (i + back) * t1.y + j * t2.y) for i in range(a)]
        return out

    def shared_lines(self, a: int, b: int = 1) -> int:
        if self.kind == "pair":
            return 1
        if self.kind == "chain":
            return (a - 1) * (b if self.across else 1) + ((b - 1) * max(1, a // 2) if self.across else 0)
        return (a - 1) * b + (a * (b - 1) if self.kind == "grid" else 0)


def _edges_at(marked: list, xf: Xf) -> list:
    """Marked edges (a, b, outward normal, length) of a copy placed by xf."""
    r = Xf(xf.angle, xf.mirror, 0.0, 0.0)
    return [(np.array(xf.apply(*a)), np.array(xf.apply(*b)), np.array(r.apply(*n)), L) for a, b, n, L in marked]


def _facing(e, f) -> tuple[float, float] | None:
    """Two edges facing each other: (separation along e's normal, overlap along e) or None."""
    a1, b1, n1, L1 = e
    a2, b2, n2, _ = f
    if float(n1 @ n2) > -0.9995:
        return None
    d = (b1 - a1) / L1
    sep = float((a2 - a1) @ n1)
    fa, fb = float((a2 - a1) @ d), float((b2 - a1) @ d)
    return sep, min(L1, max(fa, fb)) - max(0.0, min(fa, fb))


def _overlap_any(poly: geom.PolyShape, A: list, B: list) -> bool:
    """Copies at these transforms: does any overlap another? Touching is fine."""
    pa = [_place(poly, xf) for xf in A]
    pb = [_place(poly, xf) for xf in B]

    def box(p):
        return p.outer[:, 0].min(), p.outer[:, 1].min(), p.outer[:, 0].max(), p.outer[:, 1].max()
    for p in pa:
        bp = box(p)
        for q in pb:
            bq = box(q)
            if bp[0] > bq[2] or bq[0] > bp[2] or bp[1] > bq[3] or bq[1] > bp[3]:
                continue
            if not clear_of(p, q, 0.0, only_overlap=True):
                return True
    return False


def _chain_across(poly: geom.PolyShape, marked: list, kerf: float, lay: Layout) -> Xf | None:
    """The shift that puts a chain beside another, sharing lines with it (None: none). Edges of a copy and
    of its turned neighbour facing the other way, the same length, a kerf apart. When those lines run
    along the chain, the chain beside slides along them to stand square to the first (columns side by
    side, not stepping up)."""
    T = np.array([lay.steps[0].step.x, lay.steps[0].step.y])
    TT = float(T @ T)
    E = _edges_at(marked, Xf()) + _edges_at(marked, lay.steps[0].xf)
    col = lay.offsets(6)

    def shifted(xfs, S):
        return [Xf(x.angle, x.mirror, x.x + float(S[0]), x.y + float(S[1])) for x in xfs]
    tried, best = [], None
    for e1 in E:
        for e2 in E:
            a1, b1, n1, L1 = e1
            a2, b2, n2, L2 = e2
            if abs(L1 - L2) > SAME or float(n1 @ n2) > -0.999:
                continue
            d1 = (b1 - a1) / L1
            S = (a1 + b1 - a2 - b2) / 2 + n1 * kerf
            if abs(float(d1[0] * T[1] - d1[1] * T[0])) / math.sqrt(TT) < 0.02:
                S = S - float(S @ T) / TT * T
            if abs(float(S[0] * T[1] - S[1] * T[0])) < 1e-3 * math.sqrt(TT) or float(np.hypot(*S)) < 1.0:
                continue
            if any(np.allclose(S, t, atol=0.01) or np.allclose(S, -t, atol=0.01) for t in tried):
                continue
            tried.append(S)
            right = shifted(col, S)
            A = [e for xf in col for e in _edges_at(marked, xf)]
            B = [e for xf in right for e in _edges_at(marked, xf)]
            shared = 0.0
            for e in A:
                for f in B:
                    r = _facing(e, f)
                    if r and r[1] >= 1.0 and abs(r[0] - kerf) < 0.02:
                        shared += r[1]
            if shared < L1:
                continue
            if _overlap_any(poly, col, right) or _overlap_any(poly, col, shifted(col, 2 * S)):
                continue
            if best is None or shared > best[1] + 0.5:
                best = (S, shared)
    return Xf(0.0, False, float(best[0][0]), float(best[0][1])) if best is not None else None


def _block_rect(poly: geom.PolyShape, xfs: list) -> float:
    """The smallest rectangle (at any angle) around copies of the part at these transforms: its area."""
    pts = np.vstack([np.array([xf.apply(x, y) for x, y in poly.outer]) for xf in xfs])
    n = len(poly.outer)
    best = float("inf")
    angles = set()
    for k in range(len(xfs)):
        for i in range(n):
            a, b = pts[k * n + i], pts[k * n + (i + 1) % n]
            if float(np.hypot(*(b - a))) > 0.5:
                angles.add(round(float(np.arctan2(b[1] - a[1], b[0] - a[0])) % np.pi, 3))
    for t in angles or {0.0}:
        c, s = np.cos(t), np.sin(t)
        u = pts[:, 0] * c + pts[:, 1] * s
        v = -pts[:, 0] * s + pts[:, 1] * c
        best = min(best, float((u.max() - u.min()) * (v.max() - v.min())))
    return best


def layout_of(poly: geom.PolyShape, edges: list, kerf: float, gap: float) -> Layout | None:
    js = joins(poly, edges, kerf, gap)
    shifts = [j for j in js if j.kind == "shift"]
    if shifts:
        s1 = shifts[0]
        for s2 in shifts[1:]:
            cross = s1.xf.x * s2.xf.y - s1.xf.y * s2.xf.x
            if abs(cross) < 1e-6:
                continue
            # the corner neighbours of a grid only touch at a point: they must not overlap
            ok = all(clear_of(poly, _place(poly, Xf(0.0, False, s1.xf.x + k * s2.xf.x, s1.xf.y + k * s2.xf.y)),
                              gap, only_overlap=True) for k in (1, -1))
            if ok:
                lay = Layout("grid", [s1, s2])
                # hexagons (and the like): the second shift goes half a copy along the rows, so a grid of
                # them leans (a parallelogram); when the rows can also join half a copy the other way (a
                # third shift), every other row steps back: the block stands upright (stepped sides)
                t1, t2 = np.array([s1.xf.x, s1.xf.y]), np.array([s2.xf.x, s2.xf.y])
                p = float(t2 @ t1) / float(t1 @ t1)
                if abs(abs(2 * p) - 1) < 0.02:
                    c = -round(2 * p)
                    t3 = t2 + c * t1
                    if any(np.allclose([j.xf.x, j.xf.y], t3, atol=0.05) or np.allclose([j.xf.x, j.xf.y], -t3, atol=0.05) for j in shifts):
                        lay.zig = c
                return lay
        return Layout("row", [s1])
    # the tightest chain (a block of 4 in the smallest rectangle), not the longest lines: a trapezoid with
    # every line marked chains along its slanted sides rather than stacking on its long and short sides
    chains = [Layout("chain", [j]) for j in js if j.kind == "chain"]
    if chains:
        # the tightest; of chains as tight (0.5 %), the one that runs along x or y (equilateral triangles in
        # rows across the sheet, not up a slant)
        rects = [(_block_rect(poly, l.offsets(4)), l) for l in chains]
        least = min(r for r, _ in rects)
        lay = min((l for r, l in rects if r <= least * 1.005), key=lambda l: _slant(l.steps[0]))
        # chains side by side, sharing lines too: a grid of chains
        lay.across = _chain_across(poly, _marked(poly, edges), kerf, lay)
        return lay
    turns = [j for j in js if j.kind == "turn"]
    if not turns:
        return None
    return min((Layout("pair", [j]) for j in turns), key=lambda l: _block_rect(poly, l.offsets(2)))
