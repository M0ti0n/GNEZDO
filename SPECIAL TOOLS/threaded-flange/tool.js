// Threaded flange: a fitting of the HVAC Fittings workbench as a GNEZDO special tool.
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
    T: () => tool2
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
  var seg = (a, b, m) => m ? { a, b, m } : { a, b };
  function circleThrough(a, b, c) {
    const [ax, ay] = a, [bx, by] = b, [cx, cy] = c;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    return { c: [ux, uy], r: hypot(ax - ux, ay - uy) };
  }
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
      const P2 = (p) => ({ x: p[0] + dx, y: p[1] + dy });
      const out = [];
      let n = 0;
      const id = () => `${prefix}${++n}`;
      const norm = (x) => (x % 360 + 360) % 360;
      for (const it of this.items) {
        const role = it.role;
        if (it.c) {
          out.push({ id: id(), kind: "circle", c: P2(it.c[0]), r: it.c[1], role });
          continue;
        }
        const s = it.s;
        const a = P2(s.a), b2 = P2(s.b);
        const ci = s.m && circleThrough(s.a, s.m, s.b);
        if (!s.m || !ci) {
          if (hypot(b2.x - a.x, b2.y - a.y) > 1e-9) out.push({ id: id(), kind: "line", a, b: b2, role });
          continue;
        }
        const deg = (p) => atan2(p[1] - ci.c[1], p[0] - ci.c[0]) * 180 / Math.PI;
        const left = (s.m[0] - s.a[0]) * (s.b[1] - s.m[1]) - (s.m[1] - s.a[1]) * (s.b[0] - s.m[0]) > 0;
        out.push({ id: id(), kind: "arc", c: P2(ci.c), r: ci.r, start: norm(deg(left ? s.a : s.b)), end: norm(deg(left ? s.b : s.a)), role });
      }
      return { entities: out, w: b.x1 - b.x0, h: b.y1 - b.y0 };
    }
  };
  var SLOT_LENGTH = 25;
  var MIN_WEB = 1;
  var MIN_DIVIDE_A = 100;
  var START = 90;
  var ROWS = [
    [80, 111, 25, 9, 4, 5, "M6", 4, 8],
    [100, 131, 25, 9, 4, 5, "M6", 4, 8],
    [120, 151, 25, 9, 6, 5, "M6", 6, 8],
    [140, 170, 25, 9, 6, 5, "M6", 6, 8],
    [150, 180, 25, 9, 6, 5, "M6", 6, 8],
    [160, 190, 25, 9, 6, 5, "M6", 6, 8],
    [170, 200, 25, 9, 6, 5, "M6", 6, 8],
    [180, 210, 25, 9, 6, 5, "M6", 6, 8],
    [200, 230, 25, 9, 6, 5, "M6", 6, 8],
    [210, 240, 30, 9, 6, 5, "M6", 6, 8],
    [220, 255, 30, 9, 6, 5, "M6", 6, 8],
    [240, 275, 30, 9, 6, 5, "M6", 6, 8],
    [250, 285, 30, 9, 6, 5, "M6", 6, 8],
    [260, 295, 30, 9, 6, 5, "M6", 6, 8],
    [270, 305, 30, 9, 6, 5, "M6", 6, 8],
    [280, 315, 30, 9, 6, 5, "M6", 6, 8],
    [300, 335, 30, 9, 6, 5, "M6", 6, 8],
    [320, 355, 30, 9, 8, 5, "M6", 8, 8],
    [330, 365, 30, 9, 8, 5, "M6", 8, 8],
    [340, 375, 30, 9, 8, 5, "M6", 8, 8],
    [360, 395, 30, 9, 8, 5, "M6", 8, 8],
    [370, 405, 30, 9, 8, 5, "M6", 8, 8],
    [380, 415, 30, 9, 8, 5, "M6", 8, 8],
    [400, 435, 30, 11, 10, 8, "M8", 10, 10],
    [420, 455, 30, 11, 10, 8, "M8", 10, 10],
    [440, 475, 30, 11, 10, 8, "M8", 10, 10],
    [450, 485, 30, 11, 10, 8, "M8", 10, 10],
    [470, 505, 30, 11, 10, 8, "M8", 10, 10],
    [480, 515, 30, 11, 10, 8, "M8", 10, 10],
    [500, 535, 30, 11, 10, 8, "M8", 10, 10],
    [520, 555, 30, 11, 10, 8, "M8", 10, 10],
    [530, 565, 30, 11, 12, 8, "M8", 12, 10],
    [540, 575, 30, 11, 12, 8, "M8", 12, 10],
    [550, 585, 30, 11, 12, 8, "M8", 12, 10],
    [570, 605, 30, 11, 12, 8, "M8", 12, 10],
    [600, 635, 30, 11, 12, 8, "M8", 12, 10],
    [620, 655, 30, 11, 12, 8, "M8", 12, 10],
    [650, 685, 30, 11, 15, 8, "M8", 12, 10],
    [670, 705, 30, 11, 15, 8, "M8", 12, 10],
    [720, 755, 30, 11, 15, 8, "M8", 12, 10],
    [750, 795, 40, 11, 16, 8, "M10", 16, 15],
    [780, 825, 40, 11, 16, 8, "M10", 16, 15],
    [800, 845, 40, 11, 16, 8, "M10", 16, 15],
    [820, 865, 40, 11, 16, 8, "M10", 16, 15]
  ];
  var FLANGE_SIZES = ROWS.map((r) => r[0]);
  var THREADS = {
    M3: [3, 2.5],
    M4: [4, 3.3],
    M5: [5, 4.2],
    M6: [6, 5],
    M8: [8, 6.8],
    M10: [10, 8.5],
    M12: [12, 10.2],
    M16: [16, 14]
  };
  function rowFor(a) {
    const exact = ROWS.find((r2) => Math.abs(r2[0] - a) < 1e-9);
    const r = exact ?? [...ROWS].reverse().find((q) => q[0] < a) ?? ROWS[0];
    return { r, b: exact ? r[1] : a + (r[1] - r[0]), exact: !!exact };
  }
  function flangeFor(a, keep) {
    const { r, b } = rowFor(a);
    return { a, b, e: r[2], m: r[3], l: keep?.l ?? SLOT_LENGTH, n: r[4], t: r[5], whole: keep?.whole ?? true, divided: keep?.divided ?? false };
  }
  function threadFlangeFor(a, keep) {
    const { r, b } = rowFor(a);
    return { a, b, e: r[2], m: r[6], n: r[7], t: r[8], mark: keep?.mark ?? 10, whole: keep?.whole ?? true, divided: keep?.divided ?? false };
  }
  var FLANGE_DEFAULTS = flangeFor(400);
  var THREAD_FLANGE_DEFAULTS = threadFlangeFor(400);
  var canDivide = (a, n) => a > MIN_DIVIDE_A + 1e-9 && n >= 3;
  function threadSize(m) {
    const k = m.trim().toUpperCase();
    if (THREADS[k]) return { d: THREADS[k][0], drill: THREADS[k][1] };
    const d = Number(k.replace(/^M/, "").replace(",", "."));
    return d > 0 ? { d, drill: Math.round(d * 0.84 * 10) / 10 } : null;
  }
  var slotHalf = (b, l) => Math.asin(Math.min(1, l / 2 / (b / 2)));
  function common(v) {
    const e = [];
    if (!(v.a > 0)) e.push("A must be greater than 0");
    if (!(v.e > 0)) e.push("E must be greater than 0");
    if (!(v.n >= 1) || !Number.isInteger(v.n)) e.push("N: a whole number, 1 or more");
    if (!v.whole && !v.divided) e.push("Pick at least one: Whole, Divided");
    if (v.divided && v.a > 0 && v.n >= 1 && !canDivide(v.a, v.n)) e.push("Only flanges over A 100 with 3 holes or more are divided");
    return e;
  }
  function flangeProblems(v) {
    const e = common(v);
    if (!(v.m > 0)) e.push("M must be greater than 0");
    if (!(v.l > 0)) e.push("L must be greater than 0");
    else if (!(v.b > v.l)) e.push(`B is too small for a ${v.l} mm slot`);
    if (e.length) return e;
    const rb = v.b / 2, w = v.m / 2;
    if (rb - w < v.a / 2 + MIN_WEB) e.push("The slots cut into the inner edge: B - M must be larger than A");
    if (rb + w > v.a / 2 + v.e - MIN_WEB) e.push("The slots cut into the outer edge: B + M must be smaller than D = A + 2E");
    const half = slotHalf(v.b, v.l) + Math.asin(Math.min(1, w / (rb - w)));
    if (v.n > 1 && 2 * half + MIN_WEB / rb >= 2 * Math.PI / v.n) e.push(`${v.n} slots do not fit on the B circle: use fewer`);
    if (v.divided && clearance(v.n, v.b, v.l / 2 + w) < 0) e.push("A cut runs through a slot: change N");
    return e;
  }
  function threadFlangeProblems(v) {
    const e = common(v);
    if (!(v.mark > 0)) e.push("The X mark size must be greater than 0");
    const ts = threadSize(v.m);
    if (!ts) e.push(`Unknown thread ${v.m}: use M6, M8, M10, ...`);
    if (e.length || !ts) return e;
    const rb = v.b / 2, r = ts.d / 2;
    if (rb - r < v.a / 2 + MIN_WEB) e.push(`The ${v.m} holes cut into the inner edge: B - ${ts.d} must be larger than A`);
    if (rb + r > v.a / 2 + v.e - MIN_WEB) e.push(`The ${v.m} holes cut into the outer edge: B + ${ts.d} must be smaller than D = A + 2E`);
    if (v.n > 1 && 2 * rb * Math.sin(Math.PI / v.n) < ts.d + MIN_WEB) e.push(`${v.n} ${v.m} holes do not fit on the B circle: use fewer`);
    if (v.divided && clearance(v.n, v.b, v.mark / 2) < 0) e.push("A cut runs through an X mark: change N");
    return e;
  }
  var firstCut = (n) => START + 180 / n;
  var holesBetween = (n, a0, a1) => {
    const out = [];
    for (let k = 0; k < n; k++) {
      const rel = ((START + 360 / n * k - a0) % 360 + 360) % 360;
      if (rel > 1e-9 && rel < a1 - a0 - 1e-9) out.push(k);
    }
    return out;
  };
  function plan(n) {
    const c0 = firstCut(n);
    if (n % 3 === 0) return [{ key: "S", label: "section", qty: 3, a0: c0, a1: c0 + 120, holes: holesBetween(n, c0, c0 + 120) }];
    return [
      { key: "SA", label: "section A", qty: 2, a0: c0, a1: c0 + 120, holes: holesBetween(n, c0, c0 + 120) },
      { key: "SB", label: "section B", qty: 1, a0: c0 + 120, a1: c0 + 240, holes: holesBetween(n, c0 + 120, c0 + 240) }
    ];
  }
  function clearance(n, b, halfExtent) {
    const c0 = firstCut(n);
    let worst = Infinity;
    for (const c of [c0, c0 + 120, c0 + 240]) for (let k = 0; k < n; k++) {
      const d = Math.abs(((c - (START + 360 / n * k) + 180) % 360 + 360) % 360 - 180);
      worst = Math.min(worst, d * Math.PI / 180 * (b / 2) - halfExtent);
    }
    return worst;
  }
  var P = (r, deg) => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180)];
  var arcRun = (r, a0, a1) => {
    const k = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90));
    return Array.from({ length: k }, (_, i) => seg(P(r, a0 + (a1 - a0) * i / k), P(r, a0 + (a1 - a0) * (i + 1) / k), P(r, a0 + (a1 - a0) * (i + 0.5) / k)));
  };
  var sector = (rIn, rOut, a0, a1) => [...arcRun(rOut, a0, a1), seg(P(rOut, a1), P(rIn, a1)), ...arcRun(rIn, a1, a0), seg(P(rIn, a0), P(rOut, a0))];
  function slot(b, m, l, deg) {
    const rb = b / 2, w = m / 2, h = slotHalf(b, l) * 180 / Math.PI, a0 = deg - h, a1 = deg + h;
    const cap = (aEnd, out) => {
      const [ex, ey] = P(rb, aEnd), r = aEnd * Math.PI / 180, rx = Math.cos(r), ry = Math.sin(r), tx = -ry * out, ty = rx * out;
      return seg([ex + rx * w, ey + ry * w], [ex - rx * w, ey - ry * w], [ex + tx * w, ey + ty * w]);
    };
    const c0 = cap(a0, -1);
    return [seg(P(rb + w, a0), P(rb + w, a1), P(rb + w, deg)), cap(a1, 1), seg(P(rb - w, a1), P(rb - w, a0), P(rb - w, deg)), seg(c0.b, c0.a, c0.m)];
  }
  function xMark(b, size, deg) {
    const [hx, hy] = P(b / 2, deg), arm = size / 2, phi = deg * Math.PI / 180;
    return [Math.PI / 4, -Math.PI / 4].map((d) => {
      const ux = Math.cos(phi + d), uy = Math.sin(phi + d);
      return [[hx - ux * arm, hy - uy * arm], [hx + ux * arm, hy + uy * arm]];
    });
  }
  function ring(v, hole) {
    const rIn = v.a / 2, rOut = v.a / 2 + v.e, out = [];
    const hDeg = (k) => START + 360 / v.n * k;
    if (v.whole) {
      const L = new Lines().circle([0, 0], rOut).circle([0, 0], rIn);
      for (let k = 0; k < v.n; k++) hole(L, hDeg(k), (p) => p);
      out.push({ key: "W", label: "whole", qty: 1, lines: L });
    }
    if (v.divided && canDivide(v.a, v.n)) for (const s of plan(v.n)) {
      const rot = (90 - (s.a0 + s.a1) / 2) * Math.PI / 180, co = Math.cos(rot), sn = Math.sin(rot);
      const tr = ([x, y]) => [x * co - y * sn, x * sn + y * co];
      const L = new Lines().segs(sector(rIn, rOut, s.a0, s.a1).map((q) => seg(tr(q.a), tr(q.b), q.m && tr(q.m))));
      for (const k of s.holes) hole(L, hDeg(k), tr);
      out.push({ key: s.key, label: s.label, qty: s.qty, lines: L });
    }
    return out;
  }
  function flangePieces(v) {
    return ring(v, (L, deg, tr) => L.segs(slot(v.b, v.m, v.l, deg).map((q) => seg(tr(q.a), tr(q.b), q.m && tr(q.m)))));
  }
  function threadFlangePieces(v) {
    return ring(v, (L, deg, tr) => L.marks(xMark(v.b, v.mark, deg).map(([a, b]) => [tr(a), tr(b)])));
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
  var values = (v) => {
    const std = flangeFor(v.a, v);
    return v.table ? std : { ...std, b: v.b, m: v.m, e: v.e, n: v.n };
  };
  var sizeNote = "From the table: B, E, N (and the slot width or thread) for A from the standard sizes, A80 … A820 (an A between two sizes: as the smaller one). Untick to enter them.";
  var pieceFields = (what) => [
    { key: "whole", type: "check", label: "Combined", title: "The whole ring in one piece", group: "Pieces", default: true },
    {
      key: "divided",
      type: "check",
      label: "Divided (3 × 120°)",
      title: `Three 120° sections, the first cut midway between the top ${what} and the next`,
      group: "Pieces",
      default: false,
      note: `Only flanges over A 100 with 3 ${what}s or more are divided.`
    }
  ];
  var tool = {
    manifest: {
      id: "flange",
      name: "Flange",
      countLabel: "Flanges",
      description: "A flat ring with N arc slots (L long, 25 mm by default) on the B circle, sizes from the standard table; whole or in three 120° sections. From the HVAC Fittings workbench.",
      fields: [
        { key: "table", type: "check", label: "Sizes from the table", group: "Size", default: true, note: sizeNote },
        { key: "a", type: "number", label: "A", title: "A: inner (nominal) diameter", unit: "mm", default: 400, min: 0, at: [36, 60], color: "blue" },
        { key: "b", type: "number", label: "B", title: "B: diameter the slots lie on (not from the table)", unit: "mm", default: 435, min: 0, at: [78.8, 15.3], color: "green" },
        { key: "m", type: "number", label: "M", title: "M: slot width (not from the table)", unit: "mm", default: 11, min: 0, at: [76, 55.5], color: "purple" },
        { key: "l", type: "number", label: "L", title: "L: slot length, between the end-hole centers", unit: "mm", default: SLOT_LENGTH, min: 0, at: [84, 27.3], color: "orange" },
        { key: "e", type: "number", label: "E", title: "E: ring width (not from the table)", unit: "mm", default: 30, min: 0, at: [86, 79.6], color: "brown" },
        { key: "n", type: "int", label: "N", title: "N: number of slots (not from the table)", unit: "slots", default: 10, min: 0, at: [85.3, 91.4], color: "dark" },
        ...pieceFields("slot")
      ],
      note: "D = A + 2E. The parts' label says the thickness the table recommends."
    },
    problems: (v) => flangeProblems(values(v)),
    title: (v) => `FL A${g(v.a)}`,
    parts: (v, gz) => {
      const f = values(v);
      return toParts(flangePieces(f), gz, (p) => `${p.label}, D ${g(f.a + 2 * f.e)}, T ${g(f.t)} recommended`);
    }
  };
  var values2 = (v) => {
    const std = threadFlangeFor(v.a, v);
    return v.table ? std : { ...std, b: v.b, m: v.m, e: v.e, n: v.n };
  };
  var tool2 = {
    manifest: {
      id: "threaded-flange",
      name: "Threaded flange",
      countLabel: "Flanges",
      description: "A flat ring whose N holes on the B circle are drilled and tapped after cutting (X marks, tracing), sizes from its own table. From the HVAC Fittings workbench.",
      fields: [
        { key: "table", type: "check", label: "Sizes from the table", group: "Size", default: true, note: sizeNote },
        {
          key: "m",
          type: "choice",
          label: "Thread",
          title: "M: thread (not from the table)",
          group: "Size",
          default: "M8",
          options: Object.keys(THREADS).map((m) => ({ value: m, label: m }))
        },
        { key: "a", type: "number", label: "A", title: "A: inner (nominal) diameter", unit: "mm", default: 400, min: 0, at: [36, 60], color: "blue" },
        { key: "b", type: "number", label: "B", title: "B: diameter the holes lie on (not from the table)", unit: "mm", default: 435, min: 0, at: [78.8, 15.3], color: "green" },
        { key: "e", type: "number", label: "E", title: "E: ring width (not from the table)", unit: "mm", default: 30, min: 0, at: [86, 79.6], color: "brown" },
        { key: "n", type: "int", label: "N", title: "N: number of holes (not from the table)", unit: "holes", default: 10, min: 0, at: [85.3, 91.4], color: "dark" },
        { key: "mark", type: "number", label: "X mark size", unit: "mm", group: "Marks", default: 10, min: 1, note: "Only the ring is cut; the holes are drilled and tapped after cutting." },
        ...pieceFields("hole")
      ],
      note: "D = A + 2E. The parts' label says the thread's tap drill and the thickness the table recommends."
    },
    problems: (v) => threadFlangeProblems(values2(v)),
    title: (v) => `TFL A${g(v.a)} ${values2(v).m}`,
    parts: (v, gz) => {
      const f = values2(v), ts = threadSize(f.m);
      return toParts(threadFlangePieces(f), gz, (p) => `${p.label}, ${f.m} drill ${ts ? g(ts.drill) : "?"}, T ${g(f.t)} recommended`);
    }
  };
  return __toCommonJS(stdin_exports);
})();

function problems(v) { return FIT.T.problems(v); }
function title(v) { return FIT.T.title(v); }
function parts(v, gz) { return FIT.T.parts(v, gz); }
