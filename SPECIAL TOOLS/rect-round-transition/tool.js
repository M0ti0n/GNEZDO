// Rect. → round: a fitting of the HVAC Fittings workbench as a GNEZDO special tool.
// Made by SPECIAL TOOLS/fittings-src/build.mjs from the fitting's source there: change it there, not here.

var FIT = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // <stdin>
  var stdin_exports = {};
  __export(stdin_exports, {
    T: () => tool
  });
  var f64 = new Float64Array(1);
  var u32 = new Uint32Array(f64.buffer);
  var HI = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 1 : 0;
  var LO = 1 - HI;
  var hiOf = (x) => {
    f64[0] = x;
    return u32[HI] | 0;
  };
  var loOf = (x) => {
    f64[0] = x;
    return u32[LO] >>> 0;
  };
  var words = (hi, lo) => {
    u32[HI] = hi >>> 0;
    u32[LO] = lo >>> 0;
    return f64[0];
  };
  function hypot(...v) {
    let max = 0, nan = false;
    for (const x of v) {
      if (Number.isNaN(x)) nan = true;
      else if (Math.abs(x) > max) max = Math.abs(x);
    }
    if (max === Infinity) return Infinity;
    if (nan) return NaN;
    if (max === 0) return 0;
    let sum = 0, comp = 0;
    for (const x of v) {
      const n = Math.abs(x) / max;
      const summand = n * n - comp;
      const pre = sum + summand;
      comp = pre - sum - summand;
      sum = pre;
    }
    return Math.sqrt(sum) * max;
  }
  var S1 = -0.16666666666666632;
  var S2 = 0.00833333333332249;
  var S3 = -1984126982985795e-19;
  var S4 = 27557313707070068e-22;
  var S5 = -25050760253406863e-24;
  var S6 = 158969099521155e-24;
  function kSin(x, y, iy) {
    const ix = hiOf(x) & 2147483647;
    if (ix < 1044381696 && Math.trunc(x) === 0) return x;
    const z = x * x, v = z * x;
    const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    if (iy === 0) return x + v * (S1 + z * r);
    return x - (z * (0.5 * y - v * r) - y - v * S1);
  }
  var C1 = 0.0416666666666666;
  var C2 = -0.001388888888887411;
  var C3 = 2480158728947673e-20;
  var C4 = -27557314351390663e-23;
  var C5 = 2087572321298175e-24;
  var C6 = -11359647557788195e-27;
  function kCos(x, y) {
    const ix = hiOf(x) & 2147483647;
    if (ix < 1044381696 && Math.trunc(x) === 0) return 1;
    const z = x * x;
    const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
    if (ix < 1070805811) return 1 - (0.5 * z - (z * r - x * y));
    const qx = ix > 1072234496 ? 0.28125 : words(ix - 2097152, 0);
    const iz = 0.5 * z - qx, a = 1 - qx;
    return a - (iz - (z * r - x * y));
  }
  var NPIO2_HW = [
    1073291771,
    1074340347,
    1074977148,
    1075388923,
    1075800698,
    1076025724,
    1076231611,
    1076437499,
    1076643386,
    1076849274,
    1076971356,
    1077074300,
    1077177244,
    1077280187,
    1077383131,
    1077486075,
    1077589019,
    1077691962,
    1077794906,
    1077897850,
    1077968460,
    1078019932,
    1078071404,
    1078122876,
    1078174348,
    1078225820,
    1078277292,
    1078328763,
    1078380235,
    1078431707,
    1078483179,
    1078534651
  ];
  var INVPIO2 = 0.6366197723675814;
  var PIO2_1 = 1.5707963267341256;
  var PIO2_1T = 6077100506506192e-26;
  var PIO2_2 = 6077100506303966e-26;
  var PIO2_2T = 20222662487959506e-37;
  var PIO2_3 = 20222662487111665e-37;
  var PIO2_3T = 84784276603689e-45;
  function remPio2(x) {
    const hx = hiOf(x), ix = hx & 2147483647;
    if (ix <= 1072243195) return [0, x, 0];
    if (ix < 1073928572) {
      if (hx > 0) {
        let z2 = x - PIO2_1;
        if (ix !== 1073291771) {
          const y04 = z2 - PIO2_1T;
          return [1, y04, z2 - y04 - PIO2_1T];
        }
        z2 -= PIO2_2;
        const y03 = z2 - PIO2_2T;
        return [1, y03, z2 - y03 - PIO2_2T];
      }
      let z = x + PIO2_1;
      if (ix !== 1073291771) {
        const y03 = z + PIO2_1T;
        return [-1, y03, z - y03 + PIO2_1T];
      }
      z += PIO2_2;
      const y02 = z + PIO2_2T;
      return [-1, y02, z - y02 + PIO2_2T];
    }
    if (ix > 1094263291) return null;
    let t = Math.abs(x);
    const n = Math.trunc(t * INVPIO2 + 0.5), fn = n;
    let r = t - fn * PIO2_1, w = fn * PIO2_1T, y0;
    if (n < 32 && ix !== NPIO2_HW[n - 1]) y0 = r - w;
    else {
      const j = ix >> 20;
      y0 = r - w;
      let i = j - (hiOf(y0) >>> 20 & 2047);
      if (i > 16) {
        t = r;
        w = fn * PIO2_2;
        r = t - w;
        w = fn * PIO2_2T - (t - r - w);
        y0 = r - w;
        i = j - (hiOf(y0) >>> 20 & 2047);
        if (i > 49) {
          t = r;
          w = fn * PIO2_3;
          r = t - w;
          w = fn * PIO2_3T - (t - r - w);
          y0 = r - w;
        }
      }
    }
    const y1 = r - y0 - w;
    return hx < 0 ? [-n, -y0, -y1] : [n, y0, y1];
  }
  function sin(x) {
    const ix = hiOf(x) & 2147483647;
    if (ix <= 1072243195) return kSin(x, 0, 0);
    if (ix >= 2146435072) return x - x;
    const red = remPio2(x);
    if (!red) return Math.sin(x);
    const [n, a, b] = red;
    switch (n & 3) {
      case 0:
        return kSin(a, b, 1);
      case 1:
        return kCos(a, b);
      case 2:
        return -kSin(a, b, 1);
      default:
        return -kCos(a, b);
    }
  }
  function cos(x) {
    const ix = hiOf(x) & 2147483647;
    if (ix <= 1072243195) return kCos(x, 0);
    if (ix >= 2146435072) return x - x;
    const red = remPio2(x);
    if (!red) return Math.cos(x);
    const [n, a, b] = red;
    switch (n & 3) {
      case 0:
        return kCos(a, b);
      case 1:
        return -kSin(a, b, 1);
      case 2:
        return -kCos(a, b);
      default:
        return kSin(a, b, 1);
    }
  }
  var ATANHI = [0.4636476090008061, 0.7853981633974483, 0.982793723247329, 1.5707963267948966];
  var ATANLO = [22698777452961687e-33, 3061616997868383e-32, 13903311031230998e-33, 6123233995736766e-32];
  var AT = [
    0.3333333333333293,
    -0.19999999999876483,
    0.14285714272503466,
    -0.11111110405462356,
    0.09090887133436507,
    -0.0769187620504483,
    0.06661073137387531,
    -0.058335701337905735,
    0.049768779946159324,
    -0.036531572744216916,
    0.016285820115365782
  ];
  function atan(x) {
    const hx = hiOf(x), ix = hx & 2147483647;
    let id;
    if (ix >= 1141899264) {
      if (ix > 2146435072 || ix === 2146435072 && loOf(x) !== 0) return x + x;
      return hx > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3];
    }
    if (ix < 1071382528) {
      if (ix < 1044381696) return x;
      id = -1;
    } else {
      x = Math.abs(x);
      if (ix < 1072889856) {
        if (ix < 1072037888) {
          id = 0;
          x = (2 * x - 1) / (2 + x);
        } else {
          id = 1;
          x = (x - 1) / (x + 1);
        }
      } else if (ix < 1073971200) {
        id = 2;
        x = (x - 1.5) / (1 + 1.5 * x);
      } else {
        id = 3;
        x = -1 / x;
      }
    }
    const z = x * x, w = z * z;
    const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
    const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
    if (id < 0) return x - x * (s1 + s2);
    const r = ATANHI[id] - (x * (s1 + s2) - ATANLO[id] - x);
    return hx < 0 ? -r : r;
  }
  var PI = 3.141592653589793;
  var PI_LO = 12246467991473532e-32;
  var PI_O_2 = 1.5707963267948966;
  var PI_O_4 = 0.7853981633974483;
  function atan2(y, x) {
    if (Number.isNaN(x) || Number.isNaN(y)) return x + y;
    const hx = hiOf(x), lx = loOf(x), ix = hx & 2147483647;
    const hy = hiOf(y), ly = loOf(y), iy = hy & 2147483647;
    if (hx === 1072693248 && lx === 0) return atan(y);
    let m = hy >> 31 & 1 | hx >> 30 & 2;
    if ((iy | ly) === 0) {
      if (m < 2) return y;
      return m === 2 ? PI : -PI;
    }
    if ((ix | lx) === 0) return hy < 0 ? -PI_O_2 : PI_O_2;
    if (ix === 2146435072) {
      if (iy === 2146435072) return [PI_O_4, -PI_O_4, 3 * PI_O_4, -3 * PI_O_4][m];
      return [0, -0, PI, -PI][m];
    }
    if (iy === 2146435072) return hy < 0 ? -PI_O_2 : PI_O_2;
    const k = iy - ix >> 20;
    let z;
    if (k > 60) {
      z = PI_O_2 + 0.5 * PI_LO;
      m &= 1;
    } else if (hx < 0 && k < -60) z = 0;
    else z = atan(Math.abs(y / x));
    switch (m) {
      case 0:
        return z;
      case 1:
        return -z;
      case 2:
        return PI - (z - PI_LO);
      default:
        return z - PI_LO - PI;
    }
  }
  var TOL = 0.01;
  var seg = (a, b, m) => m ? { a, b, m } : { a, b };
  var rev = (s) => seg(s.b, s.a, s.m);
  var mapSeg = (s, f) => seg(f(s.a), f(s.b), s.m && f(s.m));
  function circleThrough(a, b, c) {
    const [ax, ay] = a, [bx, by] = b, [cx, cy] = c;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    return { c: [ux, uy], r: hypot(ax - ux, ay - uy) };
  }
  var lineDev = (a, b, p) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = hypot(dx, dy);
    return L === 0 ? hypot(p[0] - a[0], p[1] - a[1]) : Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / L;
  };
  function sweepOf(s, c) {
    const ang = (p) => atan2(p[1] - c[1], p[0] - c[0]);
    const a0 = ang(s.a), am = ang(s.m), a1 = ang(s.b);
    const TAU = 2 * Math.PI, md = (x) => (x % TAU + TAU) % TAU;
    const ccw = md(a1 - a0);
    return md(am - a0) <= ccw ? ccw : -md(a0 - a1);
  }
  function sample(s, n = 16) {
    if (!s.m) return [s.a, s.b];
    const ci = circleThrough(s.a, s.m, s.b);
    if (!ci) return [s.a, s.b];
    const a0 = atan2(s.a[1] - ci.c[1], s.a[0] - ci.c[0]), sw = sweepOf(s, ci.c);
    return Array.from({ length: n + 1 }, (_, i) => [ci.c[0] + ci.r * cos(a0 + sw * i / n), ci.c[1] + ci.r * sin(a0 + sw * i / n)]);
  }
  function fitPoints(pts, tol = TOL) {
    const out = [];
    const devLine = (i, j) => {
      let w = 0;
      for (let k = i + 1; k < j; k++) w = Math.max(w, lineDev(pts[i], pts[j], pts[k]));
      return w;
    };
    const rec = (i, j) => {
      if (j - i < 2 || devLine(i, j) <= tol) {
        out.push(seg(pts[i], pts[j]));
        return;
      }
      const m = i + j >> 1;
      const ci = circleThrough(pts[i], pts[m], pts[j]);
      if (ci && ci.r < 1e3 * hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1])) {
        let w = 0;
        for (let k = i + 1; k < j; k++) w = Math.max(w, Math.abs(hypot(pts[k][0] - ci.c[0], pts[k][1] - ci.c[1]) - ci.r));
        if (w <= tol) {
          out.push(seg(pts[i], pts[j], pts[m]));
          return;
        }
      }
      if (j - i === 2) {
        out.push(seg(pts[i], pts[m]), seg(pts[m], pts[j]));
        return;
      }
      rec(i, m);
      rec(m, j);
    };
    rec(0, pts.length - 1);
    return out;
  }
  function marksOnLine(p0, p1, length = 15, gap = 2, ends = "both") {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = hypot(dx, dy);
    if (L <= 2 * gap + 0.5) return [];
    const at = (t) => [p0[0] + dx / L * t, p0[1] + dy / L * t];
    if (ends === "end") return [[at(Math.max(gap, L - gap - length)), at(L - gap)]];
    if (2 * (gap + length) >= L) return [[at(gap), at(L - gap)]];
    return [[at(gap), at(gap + length)], [at(L - gap - length), at(L - gap)]];
  }
  var Lines = class {
    constructor() {
      __publicField(this, "items", []);
    }
    segs(list, role = "cut") {
      for (const s of list) this.items.push({ s, role });
      return this;
    }
    circle(c, r, role = "cut") {
      this.items.push({ c: [c, r], role });
      return this;
    }
    marks(list, role = "trace") {
      return this.segs(list.map(([a, b]) => seg(a, b)), role);
    }
    /** Its size (arcs and circles included). */
    box() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const take = (x, y) => {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      };
      for (const it of this.items) {
        if (it.c) {
          const [[cx, cy], r] = it.c;
          take(cx - r, cy - r);
          take(cx + r, cy + r);
        } else for (const [x, y] of sample(it.s, 12)) take(x, y);
      }
      return { x0, y0, x1, y1 };
    }
    build(prefix) {
      const b = this.box(), dx = -b.x0, dy = -b.y0;
      const P = (p) => ({ x: p[0] + dx, y: p[1] + dy });
      const out = [];
      let n = 0;
      const id = () => `${prefix}${++n}`;
      const norm = (x) => (x % 360 + 360) % 360;
      for (const it of this.items) {
        const role = it.role;
        if (it.c) {
          out.push({ id: id(), kind: "circle", c: P(it.c[0]), r: it.c[1], role });
          continue;
        }
        const s = it.s;
        const a = P(s.a), b2 = P(s.b);
        const ci = s.m && circleThrough(s.a, s.m, s.b);
        if (!s.m || !ci) {
          if (hypot(b2.x - a.x, b2.y - a.y) > 1e-9) out.push({ id: id(), kind: "line", a, b: b2, role });
          continue;
        }
        const deg = (p) => atan2(p[1] - ci.c[1], p[0] - ci.c[0]) * 180 / Math.PI;
        const left = (s.m[0] - s.a[0]) * (s.b[1] - s.m[1]) - (s.m[1] - s.a[1]) * (s.b[0] - s.m[0]) > 0;
        out.push({ id: id(), kind: "arc", c: P(ci.c), r: ci.r, start: norm(deg(left ? s.a : s.b)), end: norm(deg(left ? s.b : s.a)), role });
      }
      return { entities: out, w: b.x1 - b.x0, h: b.y1 - b.y0 };
    }
  };
  function transitionProblems(v) {
    const e = [];
    if (!(v.d > 0)) e.push("D must be greater than 0");
    if (!(v.h > 0)) e.push("H must be greater than 0");
    for (const [k, l] of [["a", "A"], ["b", "B"], ["e", "E"], ["f", "F"]])
      if (!(v[k] > 0)) e.push(`${l} must be greater than 0 (the round's center inside the rectangle, seen from above)`);
    if (!(v.n >= 1) || !Number.isInteger(v.n)) e.push("N must be a whole number, 1 or more");
    if (!v.combined && !v.short && !v.long) e.push("Pick at least one: Combined, Short side, Long side");
    return e;
  }
  var SB = 0;
  var SE = 1;
  var SA = 2;
  var SF = 3;
  var NAME = ["B", "E", "A", "F"];
  var SUB = 128;
  var d3 = (u, w) => Math.hypot(u[0] - w[0], u[1] - w[1], u[2] - w[2]);
  var cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  function third(P, Q, dP, dQ, orient) {
    const dx = Q[0] - P[0], dy = Q[1] - P[1], d = Math.hypot(dx, dy);
    const a = (dP * dP - dQ * dQ + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(dP * dP - a * a, 0));
    const bx = P[0] + a * dx / d, by = P[1] + a * dy / d;
    const c1 = [bx - h * dy / d, by + h * dx / d], c2 = [bx + h * dy / d, by - h * dx / d];
    return orient(c1) >= orient(c2) ? c1 : c2;
  }
  var Strip = class {
    constructor(b3, t3) {
      __publicField(this, "b3", b3);
      __publicField(this, "t3", t3);
      __publicField(this, "b2", [0, 0]);
      __publicField(this, "t2");
      __publicField(this, "bottom");
      __publicField(this, "top");
      this.t2 = [0, d3(b3, t3)];
      this.bottom = [this.b2];
      this.top = [this.t2];
    }
    place(n3) {
      const b2 = this.b2, t2 = this.t2;
      return third(b2, t2, d3(this.b3, n3), d3(this.t3, n3), (X) => cross(b2, X, t2));
    }
    addBottom(n3) {
      this.b2 = this.place(n3);
      this.b3 = n3;
      this.bottom.push(this.b2);
    }
    addTop(n3) {
      this.t2 = this.place(n3);
      this.t3 = n3;
      this.top.push(this.t2);
    }
  };
  function transitionPieces(v) {
    const N = v.n, sub = Math.max(1, Math.ceil(SUB / N)), steps = N * sub;
    const R = v.d / 2;
    const corner = (s) => s === SB ? [v.b, v.e, 0] : s === SE ? [-v.a, v.e, 0] : s === SA ? [-v.a, -v.f, 0] : [v.b, -v.f, 0];
    const round = (th) => [R * Math.cos(th), R * Math.sin(th), v.h];
    const longerAB = v.a + v.b >= v.e + v.f;
    const marks = (L, folds) => {
      if (v.folds) for (const [a, b] of folds) L.marks(marksOnLine(a, b, v.markLen, v.markGap, "end"));
    };
    const finish = (st, fans, folds, turn) => {
      let c = [];
      for (let j = 0; j + 1 < st.bottom.length; j++) c.push(seg(st.bottom[j], st.bottom[j + 1]));
      c.push(seg(st.bottom[st.bottom.length - 1], st.top[st.top.length - 1]));
      const roundSegs = fans.flatMap(([i0, i1]) => fitPoints(st.top.slice(i0, i1 + 1)));
      c.push(...[...roundSegs].reverse().map(rev));
      c.push(seg(st.top[0], st.bottom[0]));
      let fl = folds;
      if (turn) {
        const [x0, y0] = st.bottom[0], [x1, y1] = st.bottom[st.bottom.length - 1];
        const ang = -Math.atan2(y1 - y0, x1 - x0), co = Math.cos(ang), sn = Math.sin(ang);
        const tr = (q) => {
          const x = q[0] - x0, y = q[1] - y0;
          return [x * co - y * sn, x * sn + y * co];
        };
        c = c.map((s) => mapSeg(s, tr));
        fl = folds.map(([a, b]) => [tr(a), tr(b)]);
      }
      const L = new Lines().segs(c);
      marks(L, fl);
      return L;
    };
    const out = [];
    if (v.combined) {
      const seam = longerAB ? v.e >= v.f ? SE : SF : v.b >= v.a ? SB : SA;
      const th0 = seam * Math.PI / 2;
      const foot = seam === SB ? [v.b, 0, 0] : seam === SE ? [0, v.e, 0] : seam === SA ? [-v.a, 0, 0] : [0, -v.f, 0];
      const st = new Strip(foot, round(th0));
      const folds = [], fans = [];
      for (let j = 0; j < 4; j++) {
        const side = (seam + j) % 4;
        st.addBottom(corner(side));
        const start = st.top.length - 1;
        folds.push([st.b2, st.t2]);
        for (let k = 1; k <= steps; k++) {
          st.addTop(round(th0 + (j * steps + k) * (Math.PI / 2) / steps));
          if (k % sub === 0) folds.push([st.b2, st.t2]);
        }
        fans.push([start, st.top.length - 1]);
      }
      st.addBottom(foot);
      out.push({ key: "C", label: "combined", qty: 1, lines: finish(st, fans, folds, false) });
    }
    const shortSides = longerAB ? [SA, SB] : [SE, SF], longSides = longerAB ? [SE, SF] : [SA, SB];
    const same = (s) => s.includes(SA) ? Math.abs(v.a - v.b) < 1e-9 : Math.abs(v.e - v.f) < 1e-9;
    if (v.short) {
      const make = (side) => {
        const th = side * Math.PI / 2;
        const st = new Strip(corner((side + 3) % 4), round(th - Math.PI / 2));
        const folds = [], fans = [];
        for (let k = 1; k <= steps; k++) {
          st.addTop(round(th - Math.PI / 2 + k * (Math.PI / 2) / steps));
          if (k % sub === 0) folds.push([st.b2, st.t2]);
        }
        fans.push([0, st.top.length - 1]);
        st.addBottom(corner(side));
        folds.push([st.b2, st.t2]);
        const start = st.top.length - 1;
        for (let k = 1; k <= steps; k++) {
          st.addTop(round(th + k * (Math.PI / 2) / steps));
          if (k % sub === 0 && k < steps) folds.push([st.b2, st.t2]);
        }
        fans.push([start, st.top.length - 1]);
        return finish(st, fans, folds, true);
      };
      if (same(shortSides)) out.push({ key: "S", label: "short side", qty: 2, lines: make(shortSides[0]) });
      else shortSides.forEach((s, i) => out.push({ key: `S${i + 1}`, label: `short side ${NAME[s]}`, qty: 1, lines: make(s) }));
    }
    if (v.long) {
      const make = (side) => {
        const st = new Strip(corner((side + 3) % 4), round(side * Math.PI / 2));
        st.addBottom(corner(side));
        return finish(st, [], [], true);
      };
      if (same(longSides)) out.push({ key: "L", label: "long side", qty: 2, lines: make(longSides[0]) });
      else longSides.forEach((s, i) => out.push({ key: `L${i + 1}`, label: `long side ${NAME[s]}`, qty: 1, lines: make(s) }));
    }
    return out;
  }
  var SUFFIX = { C: "", W: "", R: "", F: "", SA: "A", SB: "B" };
  function toParts(pieces, gz, label = (p) => p.label) {
    return pieces.map((p) => {
      const part = gz.part(label(p), p.qty, p.key);
      part.suffix = SUFFIX[p.key] ?? p.key;
      for (const e of p.lines.build(`${p.key}-`).entities) {
        const role = e.role ?? "cut";
        if (e.kind === "line") part.line(e.a.x, e.a.y, e.b.x, e.b.y, role);
        else if (e.kind === "arc") part.arc(e.c.x, e.c.y, e.r, e.start, e.end, role);
        else if (e.kind === "circle") part.circle(e.c.x, e.c.y, e.r, role);
        else throw new Error(`A ${e.kind} in ${p.label}: not drawn`);
      }
      return part;
    });
  }
  var g = (x) => String(Math.round(x * 100) / 100);
  var values = (v) => ({ ...v, markGap: 2 });
  var tool = {
    manifest: {
      id: "rect-round-transition",
      name: "Rect. → round",
      countLabel: "Fittings",
      description: "A transition from a rectangle to a round, the round anywhere over the rectangle (A, B, E, F from its center). From the HVAC Fittings workbench.",
      fields: [
        { key: "a", type: "number", label: "A", title: "A: rectangle edge left of the round's center", unit: "mm", default: 300, min: 0, at: [22.3, 80], color: "blue" },
        { key: "b", type: "number", label: "B", title: "B: rectangle edge right of the round's center", unit: "mm", default: 200, min: 0, at: [52.7, 80], color: "green" },
        { key: "e", type: "number", label: "E", title: "E: rectangle edge above the round's center", unit: "mm", default: 150, min: 0, at: [16, 25], color: "purple" },
        { key: "f", type: "number", label: "F", title: "F: rectangle edge below the round's center", unit: "mm", default: 250, min: 0, at: [16, 53.2], color: "brown" },
        { key: "d", type: "number", label: "D", title: "D: diameter of the round end", unit: "mm", default: 400, min: 0, at: [40, 37.3], color: "red" },
        { key: "h", type: "number", label: "H", title: "H: height", unit: "mm", default: 300, min: 0, at: [84, 43.6], color: "dark" },
        { key: "combined", type: "check", label: "Combined", title: "The whole transition in one piece", group: "Pieces", default: true },
        { key: "short", type: "check", label: "Short side", title: "Short side: its triangle and the two corner fans (half the round)", group: "Pieces", default: false },
        { key: "long", type: "check", label: "Long side", title: "Long side: the flat triangle", group: "Pieces", default: false },
        {
          key: "n",
          type: "int",
          label: "Sections per quarter of the round",
          group: "Pieces",
          default: 4,
          min: 1,
          note: "Seam on the longer side, straight down from the round. Short side: its triangle and the two corner fans (half the round); long side: the flat triangle."
        },
        { key: "folds", type: "check", label: "Fold marks at the round edge", title: "Fold marks: tracing lines", group: "Fold marks", default: true },
        { key: "markLen", type: "number", label: "Mark length", unit: "mm", group: "Fold marks", default: 15, min: 0.5 }
      ]
    },
    problems: (v) => transitionProblems(values(v)),
    title: (v) => `TR ${g(v.a + v.b)}x${g(v.e + v.f)}-D${g(v.d)}`,
    parts: (v, gz) => toParts(transitionPieces(values(v)), gz)
  };
  return __toCommonJS(stdin_exports);
})();

function problems(v) { return FIT.T.problems(v); }
function title(v) { return FIT.T.title(v); }
function parts(v, gz) { return FIT.T.parts(v, gz); }
