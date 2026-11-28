// The same numbers in every browser (QA R3-02). Math.sin, cos, asin, acos and atan2 are not exact, and each
// JavaScript engine has its own: Chrome / Edge (V8) and Safari (JavaScriptCore) may give results a last bit
// apart. A cut path decides on exact comparisons (which of two lead starts is nearer: a tie on a part turned
// 45°) and the NC program is rounded to 0.001 mm, so one last bit could move a pierce 3 mm or change a digit.
//
// These are fdlibm's (the netlib C library V8's own come from), written out with +, −, ×, ÷ and √ only: those
// are exact, the same in every engine. So every browser gets what Chrome and Edge got before, to the last bit.
// hypot too (V8 scales and sums with a Kahan sum, JavaScriptCore does not).

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
// the high word (sign, exponent, top of the mantissa) and the low word of a double
const HI = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 1 : 0, LO = 1 - HI;
const hiOf = (x: number) => { f64[0] = x; return u32[HI] | 0; };
const loOf = (x: number) => { f64[0] = x; return u32[LO] >>> 0; };
const withLo0 = (x: number) => { f64[0] = x; u32[LO] = 0; return f64[0]; };
const words = (hi: number, lo: number) => { u32[HI] = hi >>> 0; u32[LO] = lo >>> 0; return f64[0]; };

/** √(Σ v²) as V8 works it out: scaled by the largest, a Kahan sum (JavaScriptCore's differs in the last bit). */
export function hypot(...v: number[]): number {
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
    comp = (pre - sum) - summand;
    sum = pre;
  }
  return Math.sqrt(sum) * max;
}

// ------------------------------------------------------------------ sin, cos

const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
  S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;

function kSin(x: number, y: number, iy: number): number {
  const ix = hiOf(x) & 0x7fffffff;
  if (ix < 0x3e400000 && Math.trunc(x) === 0) return x;
  const z = x * x, v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
  C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

function kCos(x: number, y: number): number {
  const ix = hiOf(x) & 0x7fffffff;
  if (ix < 0x3e400000 && Math.trunc(x) === 0) return 1;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3fe90000 ? 0.28125 : words(ix - 0x00200000, 0);
  const iz = 0.5 * z - qx, a = 1 - qx;
  return a - (iz - (z * r - x * y));
}

const NPIO2_HW = [
  0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb, 0x401f6a7a, 0x4022d97c, 0x4025fdbb, 0x402921fb, 0x402c463a, 0x402f6a7a, 0x4031475c,
  0x4032d97c, 0x40346b9c, 0x4035fdbb, 0x40378fdb, 0x403921fb, 0x403ab41b, 0x403c463a, 0x403dd85a, 0x403f6a7a, 0x40407e4c, 0x4041475c,
  0x4042106c, 0x4042d97c, 0x4043a28c, 0x40446b9c, 0x404534ac, 0x4045fdbb, 0x4046c6cb, 0x40478fdb, 0x404858eb, 0x404921fb,
];
const INVPIO2 = 6.36619772367581382433e-01, PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11,
  PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21, PIO2_3 = 2.02226624871116645580e-21,
  PIO2_3T = 8.47842766036889956997e-32;

/** x reduced to y0 + y1 in [-π/4, π/4] and the quadrant n (x = n·π/2 + y); null: |x| too big for this (over 2^19·π/2). */
function remPio2(x: number): [number, number, number] | null {
  const hx = hiOf(x), ix = hx & 0x7fffffff;
  if (ix <= 0x3fe921fb) return [0, x, 0];
  if (ix < 0x4002d97c) {
    if (hx > 0) {
      let z = x - PIO2_1;
      if (ix !== 0x3ff921fb) { const y0 = z - PIO2_1T; return [1, y0, (z - y0) - PIO2_1T]; }
      z -= PIO2_2;
      const y0 = z - PIO2_2T;
      return [1, y0, (z - y0) - PIO2_2T];
    }
    let z = x + PIO2_1;
    if (ix !== 0x3ff921fb) { const y0 = z + PIO2_1T; return [-1, y0, (z - y0) + PIO2_1T]; }
    z += PIO2_2;
    const y0 = z + PIO2_2T;
    return [-1, y0, (z - y0) + PIO2_2T];
  }
  if (ix > 0x413921fb) return null;
  let t = Math.abs(x);
  const n = Math.trunc(t * INVPIO2 + 0.5), fn = n;
  let r = t - fn * PIO2_1, w = fn * PIO2_1T, y0: number;
  if (n < 32 && ix !== NPIO2_HW[n - 1]) y0 = r - w;
  else {
    const j = ix >> 20;
    y0 = r - w;
    let i = j - ((hiOf(y0) >>> 20) & 0x7ff);
    if (i > 16) {
      t = r; w = fn * PIO2_2; r = t - w; w = fn * PIO2_2T - ((t - r) - w);
      y0 = r - w;
      i = j - ((hiOf(y0) >>> 20) & 0x7ff);
      if (i > 49) { t = r; w = fn * PIO2_3; r = t - w; w = fn * PIO2_3T - ((t - r) - w); y0 = r - w; }
    }
  }
  const y1 = (r - y0) - w;
  return hx < 0 ? [-n, -y0, -y1] : [n, y0, y1];
}

export function sin(x: number): number {
  const ix = hiOf(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kSin(x, 0, 0);
  if (ix >= 0x7ff00000) return x - x;
  const red = remPio2(x);
  if (!red) return Math.sin(x);
  const [n, a, b] = red;
  switch (n & 3) {
    case 0: return kSin(a, b, 1);
    case 1: return kCos(a, b);
    case 2: return -kSin(a, b, 1);
    default: return -kCos(a, b);
  }
}

export function cos(x: number): number {
  const ix = hiOf(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kCos(x, 0);
  if (ix >= 0x7ff00000) return x - x;
  const red = remPio2(x);
  if (!red) return Math.cos(x);
  const [n, a, b] = red;
  switch (n & 3) {
    case 0: return kCos(a, b);
    case 1: return -kSin(a, b, 1);
    case 2: return -kCos(a, b);
    default: return kSin(a, b, 1);
  }
}

// ------------------------------------------------------------------ atan, atan2

const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
];

function atan(x: number): number {
  const hx = hiOf(x), ix = hx & 0x7fffffff;
  let id: number;
  if (ix >= 0x44100000) {
    if (ix > 0x7ff00000 || (ix === 0x7ff00000 && loOf(x) !== 0)) return x + x;
    return hx > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3];
  }
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e400000) return x;
    id = -1;
  } else {
    x = Math.abs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) { id = 0; x = (2 * x - 1) / (2 + x); }
      else { id = 1; x = (x - 1) / (x + 1); }
    } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); }
    else { id = 3; x = -1 / x; }
  }
  const z = x * x, w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATANHI[id] - ((x * (s1 + s2) - ATANLO[id]) - x);
  return hx < 0 ? -r : r;
}

const PI = 3.1415926535897931160e+00, PI_LO = 1.2246467991473531772e-16, PI_O_2 = 1.5707963267948965580e+00, PI_O_4 = 7.8539816339744827900e-01;

export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return x + y;
  const hx = hiOf(x), lx = loOf(x), ix = hx & 0x7fffffff;
  const hy = hiOf(y), ly = loOf(y), iy = hy & 0x7fffffff;
  if (hx === 0x3ff00000 && lx === 0) return atan(y);
  let m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) === 0) {
    if (m < 2) return y;
    return m === 2 ? PI : -PI;
  }
  if ((ix | lx) === 0) return hy < 0 ? -PI_O_2 : PI_O_2;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) return [PI_O_4, -PI_O_4, 3 * PI_O_4, -3 * PI_O_4][m];
    return [0, -0, PI, -PI][m];
  }
  if (iy === 0x7ff00000) return hy < 0 ? -PI_O_2 : PI_O_2;
  const k = (iy - ix) >> 20;
  let z: number;
  if (k > 60) { z = PI_O_2 + 0.5 * PI_LO; m &= 1; }
  else if (hx < 0 && k < -60) z = 0;
  else z = atan(Math.abs(y / x));
  switch (m) {
    case 0: return z;
    case 1: return -z;
    case 2: return PI - (z - PI_LO);
    default: return (z - PI_LO) - PI;
  }
}

// ------------------------------------------------------------------ asin, acos

const PIO2_HI = 1.57079632679489655800e+00, PIO2_LO = 6.12323399573676603587e-17, PIO4_HI = 7.85398163397448278999e-01;
const PS0 = 1.66666666666666657415e-01, PS1 = -3.25565818622400915405e-01, PS2 = 2.01212532134862925881e-01,
  PS3 = -4.00555345006794114027e-02, PS4 = 7.91534994289814532176e-04, PS5 = 3.47933107596021167570e-05,
  QS1 = -2.40339491173441421878e+00, QS2 = 2.02094576023350569471e+00, QS3 = -6.88283971605453293030e-01,
  QS4 = 7.70381505559019352791e-02;
const pOf = (z: number) => z * (PS0 + z * (PS1 + z * (PS2 + z * (PS3 + z * (PS4 + z * PS5)))));
const qOf = (z: number) => 1 + z * (QS1 + z * (QS2 + z * (QS3 + z * QS4)));

export function acos(x: number): number {
  const hx = hiOf(x), ix = hx & 0x7fffffff;
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | loOf(x)) === 0) return hx > 0 ? 0 : PI + 2 * PIO2_LO;
    return NaN;
  }
  if (ix < 0x3fe00000) {
    if (ix <= 0x3c600000) return PIO2_HI + PIO2_LO;
    const z = x * x, r = pOf(z) / qOf(z);
    return PIO2_HI - (x - (PIO2_LO - x * r));
  }
  if (hx < 0) {
    const z = (1 + x) * 0.5, p = pOf(z), q = qOf(z), s = Math.sqrt(z), r = p / q;
    const w = r * s - PIO2_LO;
    return PI - 2 * (s + w);
  }
  const z = (1 - x) * 0.5, s = Math.sqrt(z), df = withLo0(s);
  const c = (z - df * df) / (s + df);
  const r = pOf(z) / qOf(z), w = r * s + c;
  return 2 * (df + w);
}

export function asin(x: number): number {
  const hx = hiOf(x), ix = hx & 0x7fffffff;
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | loOf(x)) === 0) return x * PIO2_HI + x * PIO2_LO;
    return NaN;
  }
  if (ix < 0x3fe00000) {
    if (ix < 0x3e400000) return x;
    const t = x * x, w = pOf(t) / qOf(t);
    return x + x * w;
  }
  const w0 = 1 - Math.abs(x), t = w0 * 0.5, p = pOf(t), q = qOf(t), s = Math.sqrt(t);
  let r: number;
  if (ix >= 0x3fef3333) r = PIO2_HI - (2 * (s + s * (p / q)) - PIO2_LO);
  else {
    const w = withLo0(s), c = (t - w * w) / (s + w);
    const pp = 2 * s * (p / q) - (PIO2_LO - 2 * c), qq = PIO4_HI - 2 * w;
    r = PIO4_HI - (pp - qq);
  }
  return hx > 0 ? r : -r;
}
