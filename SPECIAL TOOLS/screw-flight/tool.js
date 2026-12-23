// Screw flight: a fitting of the HVAC Fittings workbench as a GNEZDO special tool.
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
  function screwProblems(v) {
    const e = [];
    if (!(v.id > 0)) e.push("ID must be greater than 0");
    if (!(v.od > v.id)) e.push("OD must be larger than ID");
    if (!(v.p > 0)) e.push("P must be greater than 0");
    if (!(v.l > 0)) e.push("L must be greater than 0");
    if (!(v.gap >= 0)) e.push("The gap cannot be negative");
    if (!e.length) {
      const r = screwResult(v);
      if (v.gap >= 2 * r.ri) e.push(`The gap is larger than the blank's inside (${(2 * r.ri).toFixed(1)} mm)`);
    }
    return e;
  }
  function screwResult(v) {
    const li = Math.hypot(Math.PI * v.id, v.p), lo = Math.hypot(Math.PI * v.od, v.p);
    const h = (v.od - v.id) / 2, ri = h * li / (lo - li), ro = ri + h;
    const calc = li / ri * 180 / Math.PI;
    let gapAngle = 2 * Math.asin(Math.min(1, v.gap / 2 / ri)) * 180 / Math.PI, blank = 360 - gapAngle, warning;
    if (blank < calc) {
      warning = `The calculated blank (${calc.toFixed(2)}°) is more than 360° less the gap: it is not extended and the gap is smaller`;
      blank = calc;
      gapAngle = 360 - calc;
    }
    const turns = v.l / v.p;
    return { li, lo, h, ri, ro, calc, gapAngle, blank, gapOuter: 2 * ro * Math.sin(gapAngle * Math.PI / 180 / 2), pieces: Math.max(1, Math.ceil(turns - 1e-9)), turns, warning };
  }
  function screwPieces(v) {
    const r = screwResult(v);
    const P = (rad, deg) => [rad * Math.cos(deg * Math.PI / 180), rad * Math.sin(deg * Math.PI / 180)];
    const a0 = 270 + r.gapAngle / 2, a1 = a0 + r.blank, k = Math.max(1, Math.ceil(r.blank / 90)), span = r.blank;
    const outer = [], inner = [];
    for (let i = 0; i < k; i++) {
      outer.push(seg(P(r.ro, a0 + span * i / k), P(r.ro, a0 + span * (i + 1) / k), P(r.ro, a0 + span * (i + 0.5) / k)));
      inner.push(seg(P(r.ri, a1 - span * i / k), P(r.ri, a1 - span * (i + 1) / k), P(r.ri, a1 - span * (i + 0.5) / k)));
    }
    const L = new Lines().segs([...outer, seg(P(r.ro, a1), P(r.ri, a1)), ...inner, seg(P(r.ri, a0), P(r.ro, a0))]);
    return [{ key: "F", label: "flight", qty: r.pieces, lines: L }];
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
  var tool = {
    manifest: {
      id: "screw-flight",
      name: "Screw flight",
      countLabel: "Screws",
      description: "The blank of one pitch of a screw flight (an annular ring with a gap); L / P of them for the screw. From the HVAC Fittings workbench.",
      fields: [
        { key: "od", type: "number", label: "OD", title: "OD: outer diameter of the flight", unit: "mm", default: 315, min: 0, at: [10, 28.2], color: "blue" },
        { key: "id", type: "number", label: "ID", title: "ID: inner diameter of the flight (the shaft)", unit: "mm", default: 101.6, min: 0, at: [83.3, 8.6], color: "purple" },
        { key: "p", type: "number", label: "P", title: "P: pitch", unit: "mm", default: 300, min: 0, at: [49.2, 57.3], color: "green" },
        { key: "l", type: "number", label: "L", title: "L: screw length", unit: "mm", default: 1e3, min: 0, at: [45, 70], color: "brown" },
        { key: "gap", type: "number", label: "Gap", title: "Gap between the cut ends at the inner edge", unit: "mm", default: 6, min: 0, at: [68, 80.9], color: "orange" }
      ],
      note: "The blank is extended past the calculated angle until the cut ends are Gap apart at the inner edge. The part's label gives the blank's angle and radii; pieces = L / P, up."
    },
    problems: screwProblems,
    title: (v) => `SF OD${g(v.od)} ID${g(v.id)} P${g(v.p)}`,
    parts: (v, gz) => {
      const r = screwResult(v);
      return toParts(screwPieces(v), gz, (p) => `${p.label}, ${r.blank.toFixed(1)}°${r.warning ? " (not extended)" : ""}, Ri ${g(r.ri)}, Ro ${g(r.ro)}`);
    }
  };
  return __toCommonJS(stdin_exports);
})();

function problems(v) { return FIT.T.problems(v); }
function title(v) { return FIT.T.title(v); }
function parts(v, gz) { return FIT.T.parts(v, gz); }
