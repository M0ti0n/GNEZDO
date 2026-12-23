"""The fittings' diagram.svg (300 x 220, GNEZDO style), drawn from code.

    python "SPECIAL TOOLS/fittings-src/make_diagrams.py"

Every value box sits ON its own dimension line (like CAD dimension text): the line's arrows show on both sides
of the box. Where a dimension is too short for its box, the box sits just outside with a leader.
Writes SPECIAL TOOLS/<tool>/diagram.svg and prints each field's "at" (in %): put those in tool-*.ts, then
run build.mjs.
"""
import math
import os
import re

INK = "#1b2a30"
FILL = "#e7f1f8"
FILL2 = "#f1e6f8"      # end sections, branch
PAPER = "#fbfdfd"      # the diagram's background (holes)
AXIS = "#7b8c92"
COL = {"blue": "#1e8db5", "green": "#4c9a2a", "purple": "#8a4fb3", "brown": "#a8683a",
       "red": "#c2412d", "dark": "#1b2a30", "orange": "#e98a15"}
FONT = 'font-family="Barlow, Arial, sans-serif"'
OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class D:
    def __init__(self):
        self.o = []
        self.at = {}

    def add(self, s):
        self.o.append(s)

    def path(self, d, stroke=INK, w=1.6, fill="none", dash=None, extra=""):
        da = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{w}"{da} stroke-linejoin="round"{extra}/>')

    def poly(self, pts, stroke=INK, w=1.6, fill="none", close=True, dash=None):
        d = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in pts) + (" Z" if close else "")
        self.path(d, stroke, w, fill, dash)

    def line(self, p, q, stroke=INK, w=1.6, dash=None):
        self.path(f"M{p[0]:.1f} {p[1]:.1f} L{q[0]:.1f} {q[1]:.1f}", stroke, w, dash=dash)

    def axis(self, p, q):
        self.line(p, q, AXIS, 0.8, "8 3 2 3")

    def ext(self, p, q, color):
        self.line(p, q, color, 0.8)

    def text(self, x, y, s, color=AXIS, anchor="start", size=10):
        self.add(f'<text x="{x}" y="{y}" {FONT} font-size="{size}" fill="{color}" text-anchor="{anchor}">{s}</text>')

    def arrow(self, tip, frm, color, size=7):
        dx, dy = tip[0] - frm[0], tip[1] - frm[1]
        L = math.hypot(dx, dy) or 1
        ux, uy = dx / L, dy / L
        bx, by = tip[0] - ux * size, tip[1] - uy * size
        nx, ny = -uy * size * 0.36, ux * size * 0.36
        self.add(f'<path d="M{tip[0]:.1f} {tip[1]:.1f} L{bx + nx:.1f} {by + ny:.1f} L{bx - nx:.1f} {by - ny:.1f} Z" fill="{color}"/>')

    def dim(self, key, p, q, color, box=None, w=1.4):
        """A dimension line p-q with arrows at both ends; the value box on its middle (or at `box`)."""
        c = COL[color]
        self.line(p, q, c, w)
        self.arrow(p, q, c)
        self.arrow(q, p, c)
        self.at[key] = box or ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)

    def leader(self, key, pts, color, box, arrow=True):
        """A leader from the box to what it names (an arrow at the far end)."""
        c = COL[color]
        self.poly(pts, c, 1.2, close=False)
        if arrow:
            self.arrow(pts[-1], pts[-2], c, 6)
        self.at[key] = box

    def arc(self, c, r, a0, a1, stroke, w=1.4, dash=None):
        """Arc around c from angle a0 to a1 (degrees, screen: 0 = +x, 90 = up)."""
        p = (c[0] + r * math.cos(math.radians(a0)), c[1] - r * math.sin(math.radians(a0)))
        q = (c[0] + r * math.cos(math.radians(a1)), c[1] - r * math.sin(math.radians(a1)))
        large = 1 if abs(a1 - a0) > 180 else 0
        sweep = 0 if a1 > a0 else 1
        da = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<path d="M{p[0]:.1f} {p[1]:.1f} A{r} {r} 0 {large} {sweep} {q[0]:.1f} {q[1]:.1f}" fill="none" stroke="{stroke}" stroke-width="{w}"{da}/>')
        return p, q

    def svg(self):
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 220">' + "".join(self.o) + "</svg>\n"


def pol(c, r, a):
    return (c[0] + r * math.cos(math.radians(a)), c[1] - r * math.sin(math.radians(a)))


# ---------------------------------------------------------------- segmented elbow
def elbow():
    d = D()
    C = (226.0, 186.0)          # bend center
    R, H = 118.0, 30.0           # centerline radius, half diameter (px)
    n = 3
    th = 90.0 / (n + 1)
    # sections between mitre angles, phi from "left of C" (0) to "above C" (90)
    cuts = [0, th / 2] + [th / 2 + th * (k + 1) for k in range(n)] + [90]

    def P(phi, r):          # phi: 0 = left of C, 90 = above C
        return (C[0] - r * math.cos(math.radians(phi)), C[1] - r * math.sin(math.radians(phi)))

    for i in range(len(cuts) - 1):
        a0, a1 = cuts[i], cuts[i + 1]
        m = (a0 + a1) / 2
        pts = [P(a0, (R - H) / math.cos(math.radians(a0 - m))), P(a0, (R + H) / math.cos(math.radians(a0 - m))),
               P(a1, (R + H) / math.cos(math.radians(a1 - m))), P(a1, (R - H) / math.cos(math.radians(a1 - m)))]
        end = i in (0, len(cuts) - 2)
        d.poly(pts, fill=FILL2 if end else FILL)
    # centre lines and centerline arc
    d.axis((C[0] - R - H - 14, C[1]), (C[0] + 12, C[1]))
    d.axis((C[0], C[1] + 12), (C[0], C[1] - R - H - 12))
    pts = [P(a, R) for a in [i * 1.5 for i in range(61)]]
    d.poly(pts, AXIS, 0.8, close=False, dash="8 3 2 3")
    # end section labels
    e1 = P(th / 4, R)
    e2 = P(90 - th / 4, R)
    d.text(e1[0] - 2, e1[1] + 4, "E", COL["purple"], "middle", 11)
    d.text(e2[0] + 1, e2[1] + 4, "E", COL["purple"], "middle", 11)
    d.text(8, 214, "E = ½ middle section", AXIS)
    # R: along the horizontal axis, below
    y = 204
    d.ext(P(0, R), (P(0, R)[0], y + 5), COL["green"])
    d.ext((C[0], C[1] + 12), (C[0], y + 5), COL["green"])
    d.dim("r", (P(0, R)[0], y), (C[0], y), "green")
    # D: across the outlet end (vertical), right of it
    top, bot = P(90, R + H), P(90, R - H)
    x = 262
    d.ext(top, (x + 5, top[1]), COL["blue"])
    d.ext(bot, (x + 5, bot[1]), COL["blue"])
    d.dim("d", (x, top[1]), (x, bot[1]), "blue")
    # A: angle arc at the centre
    p, q = d.arc(C, 44, 180, 90, COL["purple"])
    d.arrow(p, (p[0], p[1] - 5), COL["purple"])
    d.arrow(q, (q[0] - 5, q[1]), COL["purple"])
    d.at["a"] = pol(C, 44, 135)
    # N: leaders to the middle sections
    box = (40.0, 34.0)
    for k in range(n):
        m = th / 2 + th * k + th / 2
        tip = P(m, R + H * 0.25)
        d.line((box[0] + 22, box[1] + 10), tip, COL["brown"], 1.1)
        d.arrow(tip, (box[0] + 22, box[1] + 10), COL["brown"], 6)
    d.at["n"] = box
    return d


# ---------------------------------------------------------------- rectangle to round
def transition():
    d = D()
    d.text(14, 14, "from above", AXIS)
    x0, x1, y0, y1 = 14.0, 196.0, 28.0, 152.0
    O = (120.0, 82.0)             # the round's centre: A = 106, B = 76, E = 54, F = 70
    r = 42.0
    d.poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], fill=FILL)
    # triangulation hints (corners to the round)
    for cx, cy in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
        a = math.atan2(cy - O[1], cx - O[0])
        d.line((cx, cy), (O[0] + r * math.cos(a), O[1] + r * math.sin(a)), AXIS, 0.7, "3 3")
    d.add(f'<circle cx="{O[0]}" cy="{O[1]}" r="{r}" fill="#fff" stroke="{INK}" stroke-width="1.6"/>')
    d.axis((x0 - 6, O[1]), (x1 + 6, O[1]))
    d.axis((O[0], y0 - 6), (O[0], y1 + 30))
    # A and B below the rectangle
    y = 176
    for xx in (x0, x1):
        d.ext((xx, y1 + 3), (xx, y + 5), COL["blue"] if xx == x0 else COL["green"])
    d.dim("a", (x0, y), (O[0], y), "blue")
    d.dim("b", (O[0], y), (x1, y), "green")
    # E and F left of the round, inside the rectangle
    x = 48
    d.dim("e", (x, y0), (x, O[1]), "purple")
    d.dim("f", (x, O[1]), (x, y1), "brown")
    # D: diagonal across the round, box on the centre
    a = math.radians(-38)
    p = (O[0] - r * math.cos(a), O[1] - r * math.sin(a))
    q = (O[0] + r * math.cos(a), O[1] + r * math.sin(a))
    d.dim("d", p, q, "red")
    # side view
    d.text(212, 14, "side", AXIS)
    st, sb, ty, by = (228.0, 268.0), (212.0, 292.0), 40.0, 152.0
    d.poly([(st[0], ty), (st[1], ty), (sb[1], by), (sb[0], by)], fill=FILL)
    d.axis((248, ty - 8), (248, by + 8))
    d.dim("h", (252, ty), (252, by), "dark", box=(252, 96))
    return d


# ---------------------------------------------------------------- branch reducer
def branch():
    d = D()
    bot_y, top_y = 176.0, 32.0
    cx = 186.0
    tl, tr = cx - 40, cx + 40          # D1 = 80
    bl, br = cx - 64, cx + 64          # D2 = 128

    def left_x(y):
        return bl + (tl - bl) * (bot_y - y) / (bot_y - top_y)

    h2 = 72.0
    M = (left_x(bot_y - h2), bot_y - h2)
    A = 30.0
    u = (-math.cos(math.radians(A)), -math.sin(math.radians(A)))   # along the branch, outwards
    nrm = (-u[1], u[0])
    L, r3 = 88.0, 25.0
    E = (M[0] + L * u[0], M[1] + L * u[1])
    c1 = (E[0] + r3 * nrm[0], E[1] + r3 * nrm[1])
    c2 = (E[0] - r3 * nrm[0], E[1] - r3 * nrm[1])

    def to_edge(p):                    # along -u from p to the reducer's left side
        lo, hi = 0.0, 300.0
        for _ in range(60):
            t = (lo + hi) / 2
            x, y = p[0] - u[0] * t, p[1] - u[1] * t
            if x < left_x(y):
                lo = t
            else:
                hi = t
        t = (lo + hi) / 2
        return (p[0] - u[0] * t, p[1] - u[1] * t)

    k1, k2 = to_edge(c1), to_edge(c2)
    d.poly([(tl, top_y), (tr, top_y), (br, bot_y), (bl, bot_y)], fill=FILL)
    d.poly([c1, c2, k2, k1], fill=FILL2)
    d.axis((cx, top_y - 10), (cx, bot_y + 8))
    # branch axis, on into the reducer
    far = (M[0] - u[0] * 58, M[1] - u[1] * 58)
    d.axis((E[0] + u[0] * 10, E[1] + u[1] * 10), far)
    # D1, D2
    for xx in (tl, tr):
        d.ext((xx, top_y - 3), (xx, 9), COL["blue"])
    d.dim("d1", (tl, 14), (tr, 14), "blue")
    for xx in (bl, br):
        d.ext((xx, bot_y + 3), (xx, 205), COL["green"])
    d.dim("d2", (bl, 200), (br, 200), "green")
    # H1 on the right
    x = 272
    d.ext((tr + 3, top_y), (x + 5, top_y), COL["purple"])
    d.ext((br + 3, bot_y), (x + 5, bot_y), COL["purple"])
    d.dim("h1", (x, top_y), (x, bot_y), "purple")
    # H2 inside the reducer, from the bottom to the branch axis
    x = 160
    d.ext(M, (x + 6, M[1]), COL["brown"])
    d.dim("h2", (x, M[1]), (x, bot_y), "brown", box=(x, 150))
    # A: the angle at M, on the reducer side (opposite angle), horizontal reference
    d.axis((M[0] - 6, M[1]), (M[0] + 62, M[1]))
    p, q = d.arc(M, 50, 0, -A, COL["red"])
    d.arrow(p, (p[0], p[1] - 5), COL["red"])
    d.arrow(q, (q[0] + 4 * math.sin(math.radians(A)), q[1] - 4 * math.cos(math.radians(A))), COL["red"])
    d.at["a"] = pol(M, 50, -A / 2)
    # L along the branch axis
    d.dim("l", E, M, "green")
    # D3 across the branch end, outside it
    off = 30.0
    p1 = (c1[0] + u[0] * off, c1[1] + u[1] * off)
    p2 = (c2[0] + u[0] * off, c2[1] + u[1] * off)
    d.ext((c1[0] + u[0] * 3, c1[1] + u[1] * 3), (p1[0] + u[0] * 5, p1[1] + u[1] * 5), COL["blue"])
    d.ext((c2[0] + u[0] * 3, c2[1] + u[1] * 3), (p2[0] + u[0] * 5, p2[1] + u[1] * 5), COL["blue"])
    d.dim("d3", p1, p2, "blue")
    hi, lo = (p1, p2) if p1[1] < p2[1] else (p2, p1)
    v = (hi[0] - lo[0], hi[1] - lo[1]); lv = math.hypot(*v); v = (v[0] / lv, v[1] / lv)
    tail = (hi[0] + v[0] * 10, hi[1] + v[1] * 10)
    d.line(hi, tail, COL["blue"], 1.0)
    d.line(tail, (tail[0] + 14, tail[1]), COL["blue"], 1.0)
    d.at["d3"] = (tail[0] + 14 + 27, tail[1])
    return d


# ---------------------------------------------------------------- flanges
def ring(d, O, ro, ri, rb, n, slots):
    d.add(f'<circle cx="{O[0]}" cy="{O[1]}" r="{ro}" fill="{FILL}" stroke="{INK}" stroke-width="1.6"/>')
    d.add(f'<circle cx="{O[0]}" cy="{O[1]}" r="{ri}" fill="{PAPER}" stroke="{INK}" stroke-width="1.6"/>')
    d.add(f'<circle cx="{O[0]}" cy="{O[1]}" r="{rb}" fill="none" stroke="{AXIS}" stroke-width=".8" stroke-dasharray="8 3 2 3"/>')
    d.axis((O[0] - ro - 8, O[1]), (O[0] + ro + 8, O[1]))
    d.axis((O[0], O[1] - ro - 8), (O[0], O[1] + ro + 8))
    out = []
    for k in range(n):
        a = 90 - 360.0 * k / n + 360.0 / n / 2       # the first slot / hole half a step from the top
        out.append(a)
        if slots:
            half = 6.0
            p = pol(O, rb, a + half)
            q = pol(O, rb, a - half)
            path = f"M{p[0]:.1f} {p[1]:.1f} A{rb} {rb} 0 0 1 {q[0]:.1f} {q[1]:.1f}"
            d.add(f'<path d="{path}" fill="none" stroke="{INK}" stroke-width="8.6" stroke-linecap="round"/>')
            d.add(f'<path d="{path}" fill="none" stroke="{PAPER}" stroke-width="5.4" stroke-linecap="round"/>')
        else:
            c = pol(O, rb, a)
            s = 4.6
            d.line((c[0] - s, c[1] - s), (c[0] + s, c[1] + s), COL["red"], 1.8)
            d.line((c[0] - s, c[1] + s), (c[0] + s, c[1] - s), COL["red"], 1.8)
    return out


def flange(threaded=False):
    d = D()
    O = (108.0, 110.0)
    ro, ri, rb = 92.0, 56.0, 74.0
    angles = ring(d, O, ro, ri, rb, 8, not threaded)
    # A across the hole
    d.dim("a", (O[0] - ri, O[1]), (O[0] + ri, O[1]), "blue", box=(O[0], O[1] + 22))
    # B: bolt-circle diameter at 45 deg, box outside top right
    p, q = pol(O, rb, 225), pol(O, rb, 45)
    knee = pol(O, ro + 16, 45)
    c = COL["green"]
    d.line(p, knee, c, 1.4)
    d.arrow(p, q, c)
    d.arrow(q, p, c)
    d.line(knee, (knee[0] + 26, knee[1]), c, 1.4)
    d.at["b"] = (knee[0] + 26 + 26, knee[1])
    # E: ring width, radial at -20 deg, box outside right on the leader
    e0, e1 = pol(O, ri, -45), pol(O, ro, -45)
    c = COL["brown"]
    d.line(e0, e1, c, 1.4)
    d.arrow(e0, e1, c)
    d.arrow(e1, e0, c)
    d.line(e1, (232, e1[1]), c, 1.0)
    d.at["e"] = (258, e1[1])
    # N: leader to a slot / hole
    tip = pol(O, rb + (6 if not threaded else 7), angles[4] if not threaded else angles[4])
    d.leader("n", [(228, 201), (204, 201), tip], "dark", (256, 201))
    if not threaded:
        # M: an enlarged slot beside the ring, its width dimensioned, linked to one slot of the ring
        sa = angles[2]                                   # the slot at 22.5 deg (right, above the axis)
        sc = pol(O, rb, sa)
        d.add(f'<circle cx="{sc[0]:.1f}" cy="{sc[1]:.1f}" r="11" fill="none" stroke="{AXIS}" stroke-width=".9" stroke-dasharray="3 2"/>')
        fx0, fy0, fx1, fy1 = 210.0, 52.0, 298.0, 136.0
        d.line((sc[0] + 11, sc[1]), (fx0, sc[1]), AXIS, 0.9, "3 2")
        d.add(f'<rect x="{fx0}" y="{fy0}" width="{fx1 - fx0}" height="{fy1 - fy0}" rx="6" fill="{FILL}" stroke="{AXIS}" stroke-width=".9" stroke-dasharray="3 2"/>')
        cy_, c0, c1, r = 90.0, 228.0, 280.0, 12.0           # hole centers 25 mm apart, width M
        d.add(f'<path d="M{c0} {cy_ - r} L{c1} {cy_ - r} A{r} {r} 0 0 1 {c1} {cy_ + r} L{c0} {cy_ + r} A{r} {r} 0 0 1 {c0} {cy_ - r} Z" '
              f'fill="{PAPER}" stroke="{INK}" stroke-width="1.6"/>')
        d.axis((c0 - r - 6, cy_), (c1 + r + 6, cy_))
        for x in (c0, c1):
            d.add(f'<circle cx="{x}" cy="{cy_}" r="1.6" fill="{INK}"/>')
            d.line((x, cy_ - 4), (x, 59), AXIS, 0.7)
        # the fixed 25 mm between the end-hole centers (not a value: grey)
        d.line((c0, 63), (c1, 63), AXIS, 0.9)
        d.arrow((c0, 63), (c1, 63), AXIS, 5)
        d.arrow((c1, 63), (c0, 63), AXIS, 5)
        d.add(f'<rect x="{(c0 + c1) / 2 - 8}" y="57" width="16" height="11" fill="{FILL}"/>')
        d.text((c0 + c1) / 2, 66, "25", AXIS, "middle", 9)
        # M across the slot: arrows from outside, the box under it
        c = COL["purple"]
        x = 246.0
        d.line((x, 68), (x, cy_ - r), c, 1.4)
        d.arrow((x, cy_ - r), (x, 63), c)
        d.line((x, cy_ + r), (x, 112), c, 1.4)
        d.arrow((x, cy_ + r), (x, 112), c)
        d.at["m"] = (x, 122)
    # the three first cuts (Divided)
    for k in range(3):
        a = 90 - 360.0 / 8 / 2 * 0 - 120 * k
        p, q = pol(O, ri + 2, a), pol(O, ro + 10, a)
        d.line(p, q, COL["red"], 1.2, "5 3")
    d.text(296, 12, "- - -  Divided: 3 × 120°", COL["red"], "end")
    d.text(4, 214, "D = A + 2E", AXIS)
    return d


# ---------------------------------------------------------------- screw flight
def screw():
    d = D()
    cy = 62.0
    Ro, Ri = 42.0, 13.0
    X0, X1 = 64.0, 206.0          # the flight (L)
    P = 74.0
    ph = 0.12
    # shaft
    d.add(f'<rect x="{X0 - 10}" y="{cy - Ri}" width="{X1 - X0 + 22}" height="{2 * Ri}" fill="{FILL}" stroke="{INK}" stroke-width="1.4"/>')
    d.axis((X0 - 18, cy), (X1 + 22, cy))

    def y(x, r, sh=0.0):
        return cy - r * math.sin(2 * math.pi * ((x - X0 + sh) / P + ph))

    xs = [X0 + (X1 - X0) * i / 240 for i in range(241)]
    d.poly([(x, y(x, Ri)) for x in xs], INK, 0.8, close=False)
    d.poly([(x, y(x, Ro, -2.4)) for x in xs], INK, 0.9, close=False)
    d.poly([(x, y(x, Ro)) for x in xs], INK, 1.8, close=False)
    for x in (X0, X1):
        d.line((x, y(x, Ri)), (x, y(x, Ro)), INK, 1.4)
    # OD on the left
    x = 30
    d.ext((X0 - 4, cy - Ro), (x - 5, cy - Ro), COL["blue"])
    d.ext((X0 - 4, cy + Ro), (x - 5, cy + Ro), COL["blue"])
    d.dim("od", (x, cy - Ro), (x, cy + Ro), "blue")
    # ID on the right, at the shaft end: arrows from outside, box above
    x = 250
    d.ext((X1 + 14, cy - Ri), (x + 5, cy - Ri), COL["purple"])
    d.ext((X1 + 14, cy + Ri), (x + 5, cy + Ri), COL["purple"])
    d.dim("id", (x, cy - Ri - 20), (x, cy - Ri), "purple", box=(x, cy - Ri - 30))
    d.line((x, cy + Ri), (x, cy + Ri + 16), COL["purple"], 1.4)
    d.arrow((x, cy + Ri), (x, cy + Ri + 10), COL["purple"])
    # P between two lowest points
    tr = []
    k = 0
    while True:
        xx = X0 + (0.75 + k - ph) * P
        if xx > X1:
            break
        if xx >= X0:
            tr.append(xx)
        k += 1
    yp = 126
    for xx in tr[:2]:
        d.ext((xx, cy + Ro + 3), (xx, yp + 5), COL["green"])
    d.dim("p", (tr[0], yp), (tr[1], yp), "green")
    # L
    yl = 154
    d.ext((X0, cy + 24), (X0, yl + 5), COL["brown"])
    d.ext((X1, y(X1, Ro) + 3), (X1, yl + 5), COL["brown"])
    d.dim("l", (X0, yl), (X1, yl), "brown")
    # the blank, bottom right, its gap to the left
    B = (264.0, 178.0)
    ro, ri = 31.0, 9.0
    po, pi = pol(B, ro, 180 - 4), pol(B, ri, 180 - 14)
    qo, qi = pol(B, ro, 180 + 4), pol(B, ri, 180 + 14)
    d.add(f'<path d="M{pi[0]:.1f} {pi[1]:.1f} L{po[0]:.1f} {po[1]:.1f} A{ro} {ro} 0 1 1 {qo[0]:.1f} {qo[1]:.1f} '
          f'L{qi[0]:.1f} {qi[1]:.1f} A{ri} {ri} 0 1 0 {pi[0]:.1f} {pi[1]:.1f} Z" fill="#fde7c8" stroke="{INK}" stroke-width="1.4"/>')
    d.text(264, 218, "the blank", AXIS, "middle")
    # Gap: between the cut ends at the inner edge, box to the left on a leader
    c = COL["orange"]
    d.line(pi, qi, c, 1.8)
    mid = ((pi[0] + qi[0]) / 2, (pi[1] + qi[1]) / 2)
    d.line(mid, (226, B[1]), c, 1.0)
    d.at["gap"] = (204, B[1])
    return d


TOOLS = {"segmented-elbow": elbow, "rect-round-transition": transition, "branch-reducer": branch,
         "flange": flange, "threaded-flange": lambda: flange(True), "screw-flight": screw}

if __name__ == "__main__":
    for tid, fn in TOOLS.items():
        g = fn()
        os.makedirs(os.path.join(OUT, tid), exist_ok=True)
        svg = re.sub(r"(\d+\.\d)\d+", r"\1", g.svg())
        open(os.path.join(OUT, tid, "diagram.svg"), "w").write(svg)
        print(tid)
        for k, (x, y) in g.at.items():
            print(f"  {k}: at: [{round(x / 3, 1):g}, {round(y / 2.2, 1):g}]")
