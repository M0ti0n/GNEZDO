// Segmented elbow: a fitting of the HVAC Fittings workbench as a GNEZDO special tool.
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
  var MIN_SPAN = 1e-3;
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
  function fit(f, x0, x1, tol = TOL, checks = 8) {
    const out = [];
    const rec = (a, b, depth) => {
      const pa = [a, f(a)], pb = [b, f(b)];
      const m = 0.5 * (a + b), pm = [m, f(m)];
      const probes = [];
      for (let k = 1; k <= checks; k++) {
        const x = a + (b - a) * k / (checks + 1);
        probes.push([x, f(x)]);
      }
      if (Math.max(...[...probes, pm].map((p) => lineDev(pa, pb, p))) <= tol) {
        out.push(seg(pa, pb));
        return;
      }
      let ci = circleThrough(pa, pm, pb);
      if (ci && ci.r > 1e3 * hypot(pb[0] - pa[0], pb[1] - pa[1])) ci = null;
      if (ci) {
        const s = seg(pa, pb, pm);
        if (Math.max(...sample(s, checks * 2).map(([x, y]) => Math.abs(y - f(x)))) <= tol) {
          out.push(s);
          return;
        }
      }
      if (b - a < MIN_SPAN || depth > 40) {
        out.push(ci ? seg(pa, pb, pm) : seg(pa, pb));
        return;
      }
      rec(a, m, depth + 1);
      rec(m, b, depth + 1);
    };
    rec(x0, x1, 0);
    return out;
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
  function elbowProblems(v) {
    const e = [];
    if (!(v.d > 0)) e.push("D must be greater than 0");
    if (!(v.a > 0 && v.a < 180)) e.push("A must be between 0 and 180°");
    if (!(v.n >= 0) || !Number.isInteger(v.n)) e.push("N must be a whole number, 0 or more");
    if (!(v.r >= v.d / 2)) e.push("R must be at least D / 2 (or the throat folds over itself)");
    if (!(v.markLen > 0) || !(v.markGap >= 0)) e.push("Fold marks: length above 0, gap 0 or more");
    if (!(v.folds >= 0) || !Number.isInteger(v.folds)) e.push("Fold lines: a whole number, 0 or more");
    return e;
  }
  function elbowBasics(v) {
    const theta = v.a / (v.n + 1);
    const t = Math.tan(theta * Math.PI / 180 / 2);
    return { theta, t, width: Math.PI * v.d };
  }
  function foldMarks(x, y0, y1, v) {
    const g2 = v.markGap, L = v.markLen;
    if (y0 + g2 + L >= y1 - g2 - L) return y1 - y0 <= 2 * g2 + 0.5 ? [] : [[[x, y0 + g2], [x, y1 - g2]]];
    return [[[x, y0 + g2], [x, y0 + g2 + L]], [[x, y1 - g2 - L], [x, y1 - g2]]];
  }
  function elbowPieces(v) {
    const { t, width } = elbowBasics(v);
    const rr = v.d / 2;
    const h = (x) => (v.r + rr * Math.cos(Math.PI / 2 + x / rr)) * t;
    const hTurned = (x) => (v.r - rr * Math.cos(Math.PI / 2 + x / rr)) * t;
    const foldXs = v.folds > 0 ? Array.from({ length: v.folds }, (_, i) => width / v.folds * (i + 0.5)) : [];
    const top = fit(h, 0, width);
    const t0 = top[0].a, t1 = top[top.length - 1].b;
    const down = (s) => mapSeg(s, ([x, y]) => [x, -y]);
    if (v.stacked) {
      const Rt = v.r * t, H = 2 * Rt * (v.n + 1);
      const L = new Lines();
      L.segs([seg([0, 0], [width, 0]), seg([width, 0], [width, H]), seg([width, H], [0, H]), seg([0, H], [0, 0])]);
      const cutAt = (k) => (x) => 2 * Rt * k + (k % 2 === 0 ? h(x) : hTurned(x));
      const cuts = Array.from({ length: v.n + 1 }, (_, k) => cutAt(k));
      for (const c of cuts) L.segs(fit(c, 0, width), "openCut");
      const edges = [() => 0, ...cuts, () => H];
      for (let s = 0; s + 1 < edges.length; s++) for (const x of foldXs) L.marks(foldMarks(x, edges[s](x), edges[s + 1](x), v));
      return [{ key: "S", label: "stacked", qty: 1, lines: L }];
    }
    const mid = new Lines();
    mid.segs([...top, seg(t1, [t1[0], -t1[1]]), ...top.map(down).reverse().map(rev), seg([t0[0], -t0[1]], t0)]);
    for (const x of foldXs) mid.marks(foldMarks(x, -h(x), h(x), v));
    const end = new Lines();
    end.segs([seg([0, 0], [width, 0]), seg([width, 0], t1), ...[...top].reverse().map(rev), seg(t0, [0, 0])]);
    for (const x of foldXs) end.marks(foldMarks(x, 0, h(x), v));
    const out = [];
    if (v.n > 0) out.push({ key: "M", label: "middle", qty: v.n, lines: mid });
    out.push({ key: "E", label: "end", qty: 2, lines: end });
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
  var foldFields = () => [
    { key: "foldsOn", type: "check", label: "Fold marks", title: "Fold marks: tracing lines on the fold lines", group: "Fold marks", default: true },
    { key: "folds", type: "int", label: "Around", title: "How many fold lines around", unit: "lines", group: "Fold marks", default: 24, min: 1 },
    { key: "markLen", type: "number", label: "Mark length", unit: "mm", group: "Fold marks", default: 15, min: 0.5 },
    { key: "markGap", type: "number", label: "In from the edge", unit: "mm", group: "Fold marks", default: 2, min: 0 }
  ];
  var values = (v) => ({ d: v.d, r: v.r, a: v.a, n: v.n, folds: v.foldsOn ? v.folds : 0, markLen: v.markLen, markGap: v.markGap, stacked: v.pieces === "stacked" });
  var tool = {
    manifest: {
      id: "segmented-elbow",
      name: "Segmented elbow",
      countLabel: "Elbows",
      description: "A round elbow of N middle sections and two end sections (half as wide), seam at the side. From the HVAC Fittings workbench.",
      fields: [
        { key: "d", type: "number", label: "D", title: "D: diameter (neutral)", unit: "mm", default: 300, min: 0, at: [87.3, 30.9], color: "blue" },
        { key: "r", type: "number", label: "R", title: "R: centerline radius", unit: "mm", default: 450, min: 0, at: [55.7, 92.7], color: "green" },
        { key: "a", type: "number", label: "A", title: "A: elbow angle", unit: "°", default: 90, min: 0, at: [65, 70.4], color: "purple" },
        { key: "n", type: "int", label: "N", title: "N: middle sections", unit: "middle", default: 3, min: 0, at: [13.3, 15.5], color: "brown" },
        {
          key: "pieces",
          type: "choice",
          label: "Pieces",
          group: "Pieces",
          default: "separate",
          options: [{ value: "separate", label: "Separate sections" }, { value: "stacked", label: "Stacked in one rectangle" }],
          note: "Seam always at the side, so the sections fit together; stacked, open cuts separate them (every other section turned round)."
        },
        ...foldFields()
      ]
    },
    problems: (v) => elbowProblems(values(v)),
    title: (v) => `ELBOW D${g(v.d)} A${g(v.a)}`,
    parts: (v, gz) => toParts(elbowPieces(values(v)), gz)
  };
  return __toCommonJS(stdin_exports);
})();

function problems(v) { return FIT.T.problems(v); }
function title(v) { return FIT.T.title(v); }
function parts(v, gz) { return FIT.T.parts(v, gz); }
