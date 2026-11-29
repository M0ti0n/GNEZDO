// The 3D Extractor's view drawn with a depth buffer: every face (a round face: each strip of it) is filled
// pixel by pixel where it is nearer than what is there already, so a face always hides what is behind it.
// Drawing whole faces farthest first (by their middle) got the order wrong where a big face and a small one
// overlap (a long flange and a short side face, a tube's wall and its end): edges and faces behind showed
// through. Edges are drawn where they are seen (hidden ones: left out, or dashed in wireframe).

/** A point on the screen: x, y [px] and its depth (bigger: farther). */
export type SP = [number, number, number];

export interface ZView {
  /** its size [its own pixels]; k: its pixels to a screen point (the screen's pixel ratio: sharp edges) */
  w: number; h: number; k: number;
  /** each piece's depth change per pixel (how far a pixel's middle may be from a point on it) */
  grad: number[];
  /** depth per pixel (Infinity: nothing) */
  z: Float32Array;
  /** which piece is seen per pixel (-1: none) */
  id: Int32Array;
  /** the color per pixel (RGBA) */
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** A view of the screen's w × h points at k pixels a point (an old one of that size: cleared and used again). */
export function newZView(w0: number, h0: number, k: number, old?: ZView | null): ZView {
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k)), n = w * h;
  if (old && old.w === w && old.h === h) { old.z.fill(Infinity); old.id.fill(-1); old.rgba.fill(0); old.grad = []; old.k = k; return old; }
  const z = new Float32Array(n); z.fill(Infinity);
  const id = new Int32Array(n); id.fill(-1);
  return { w, h, k, grad: [], z, id, rgba: new Uint8ClampedArray(n * 4) };
}

/**
 * A flat piece filled (its loops, even-odd: holes stay open) where it is nearer than what is there. Its depth
 * is its plane through its points (a strip of a round face is nearly flat); seen edge-on: not filled (its
 * edges show it). rgb null: depth and id only (wireframe).
 */
// scratch for the rows' crossings (grown as needed, used again on every piece: no garbage on each drawing)
let cnt = new Int32Array(1024), at0 = new Int32Array(1025), xsBuf = new Float64Array(4096);

export function fillPiece(v: ZView, loops: SP[][], id: number, rgb: [number, number, number] | null): void {
  const k = v.k;
  let np = 0;
  for (const lp of loops) np += lp.length;
  if (np < 3) return;
  // the plane z = A x + B y + C (in the buffer's pixels): Newell's normal of the outline and the points' middle
  let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0, y0 = Infinity, y1 = -Infinity;
  for (const lp of loops) for (let i = 0; i < lp.length; i++) {
    const a = lp[i], b = lp[(i + 1) % lp.length];
    const ax = a[0] * k, ay = a[1] * k, bx = b[0] * k, by = b[1] * k;
    nx += (ay - by) * (a[2] + b[2]); ny += (a[2] - b[2]) * (ax + bx); nz += (ax - bx) * (ay + by);
    cx += ax; cy += ay; cz += a[2];
    if (ay < y0) y0 = ay;
    if (ay > y1) y1 = ay;
  }
  cx /= np; cy /= np; cz /= np;
  // edge-on (or nearly): a sliver of no area on the screen
  const nl = Math.hypot(nx, ny, nz) || 1;
  if (Math.abs(nz) / nl < 1e-3) return;
  const A = -nx / nz, B = -ny / nz;
  v.grad[id] = Math.hypot(A, B);
  const r0 = Math.max(0, Math.ceil(y0 - 0.5)), r1 = Math.min(v.h - 1, Math.floor(y1 - 0.5));
  if (r1 < r0) return;
  const nr = r1 - r0 + 1;
  if (cnt.length < nr) { cnt = new Int32Array(nr * 2); at0 = new Int32Array(nr * 2 + 1); }
  cnt.fill(0, 0, nr);
  // each edge's crossings put on the rows it crosses (rows whose middle r + 0.5 lies in [low y, high y)):
  // counted first, then placed, each row's crossings side by side
  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      at0[0] = 0;
      for (let r = 0; r < nr; r++) at0[r + 1] = at0[r] + cnt[r];
      if (xsBuf.length < at0[nr]) xsBuf = new Float64Array(at0[nr] * 2);
      cnt.fill(0, 0, nr);
    }
    for (const lp of loops) for (let i = 0; i < lp.length; i++) {
      const a = lp[i], b = lp[(i + 1) % lp.length];
      const ay = a[1] * k, by = b[1] * k;
      if (ay === by) continue;
      const lx = (ay < by ? a[0] : b[0]) * k, ly = Math.min(ay, by), hx = (ay < by ? b[0] : a[0]) * k, hy = Math.max(ay, by);
      const ra = Math.max(r0, Math.ceil(ly - 0.5)), rb = Math.min(r1, Math.ceil(hy - 0.5) - 1);
      if (pass === 0) { for (let r = ra; r <= rb; r++) cnt[r - r0]++; continue; }
      const dx = (hx - lx) / (hy - ly);
      for (let r = ra; r <= rb; r++) xsBuf[at0[r - r0] + cnt[r - r0]++] = lx + (r + 0.5 - ly) * dx;
    }
  }
  const W = v.w, Z = v.z, ID = v.id, RGBA = v.rgba, xs = xsBuf;
  for (let r = r0; r <= r1; r++) {
    const s0 = at0[r - r0], s1 = at0[r - r0 + 1];
    if (s1 - s0 < 2) continue;
    // sorted in place (a row has a few crossings)
    for (let p = s0 + 1; p < s1; p++) { const x = xs[p]; let q = p - 1; while (q >= s0 && xs[q] > x) { xs[q + 1] = xs[q]; q--; } xs[q + 1] = x; }
    const rowZ = cz + B * (r + 0.5 - cy);
    for (let m = s0; m + 1 < s1; m += 2) {
      const c0 = Math.max(0, Math.ceil(xs[m] - 0.5)), c1 = Math.min(W - 1, Math.floor(xs[m + 1] - 0.5));
      let zz = rowZ + A * (c0 + 0.5 - cx);
      for (let c = c0, o1 = r * W + c0; c <= c1; c++, o1++, zz += A) {
        if (zz >= Z[o1]) continue;
        Z[o1] = zz; ID[o1] = id;
        const o = o1 * 4;
        if (rgb) { RGBA[o] = rgb[0]; RGBA[o + 1] = rgb[1]; RGBA[o + 2] = rgb[2]; RGBA[o + 3] = 255; }
        else RGBA[o + 3] = 0;
      }
    }
  }
}

/** Is a point at this depth (a screen point) seen? Hidden where the face seen at that pixel, and at each pixel
 *  around it, is nearer by more than the depth it changes over a pixel and a half there (the face an edge
 *  bounds is not in front of it). An edge on the outline, a pixel or less from the face in front (a sheet's
 *  thickness seen nearly edge-on: its far edge), is seen: it lies on the outline, not behind the face. */
export function seenAt(v: ZView, x: number, y: number, z: number, eps: number): boolean {
  const c = Math.floor(x * v.k), r = Math.floor(y * v.k);
  const W = v.w, H = v.h, Z = v.z, ID = v.id, G = v.grad;
  if (r < 1 || c < 1 || r >= H - 1 || c >= W - 1) return true;
  const z0 = z - eps;
  let at = r * W + c, id = ID[at];
  if (id < 0 || Z[at] >= z0 - 1.5 * G[id]) return true;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    at = (r + dr) * W + c + dc; id = ID[at];
    if (id < 0 || Z[at] >= z0 - 1.5 * G[id]) return true;
  }
  return false;
}

/** Where a line is drawn: a canvas path (moveTo, lineTo). */
export interface Pen { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void }

// scratch for a line's checks (used again on every line: no garbage on each drawing)
let sx = new Float64Array(1024), sy = new Float64Array(1024), ss = new Uint8Array(1024);

/**
 * A polyline on the screen traced into its seen runs (seen) and its hidden ones (hidden; null: left out),
 * checked about every pixel and a half along it. A run of fewer than three checks takes its neighbors' side:
 * where a face is seen nearly edge-on (a sheet's thickness), its far edge is a pixel or less from its near
 * one and came out every other pixel (dotted); and an edge is not left with a gap where it meets a face.
 */
export function traceSeen(v: ZView, pts: SP[], eps: number, seen: Pen | null, hidden: Pen | null): void {
  if (pts.length < 2) return;
  // the checks: the points along it (the polyline's own points among them, marked 2|seen)
  let m = 0;
  const put = (x: number, y: number, st: number) => {
    if (m === sx.length) {
      const nx = new Float64Array(m * 2), ny = new Float64Array(m * 2), ns = new Uint8Array(m * 2);
      nx.set(sx); ny.set(sy); ns.set(ss); sx = nx; sy = ny; ss = ns;
    }
    sx[m] = x; sy[m] = y; ss[m++] = st;
  };
  const a0 = pts[0];
  put(a0[0], a0[1], 2 | (seenAt(v, a0[0], a0[1], a0[2], eps) ? 1 : 0));
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const n = Math.max(1, Math.ceil((Math.hypot(dx, dy) * v.k) / 1.5));
    for (let j = 1; j <= n; j++) {
      const t = j / n, x = a[0] + dx * t, y = a[1] + dy * t;
      put(x, y, (j === n ? 2 : 0) | (seenAt(v, x, y, a[2] + dz * t, eps) ? 1 : 0));
    }
  }
  // short runs: their neighbors' side (the one before; the first: the one after)
  if (m > 3) {
    let r0 = 0;
    let prev = -1;
    for (let i = 1; i <= m; i++) {
      if (i < m && (ss[i] & 1) === (ss[r0] & 1)) continue;
      if (i - r0 < 3) {
        const side = prev >= 0 ? prev : i < m ? ss[i] & 1 : -1;
        if (side >= 0) for (let q = r0; q < i; q++) ss[q] = (ss[q] & 2) | side;
      }
      prev = ss[i - 1] & 1;
      r0 = i;
    }
  }
  let cur = ss[0] & 1;
  (cur ? seen : hidden)?.moveTo(sx[0], sy[0]);
  for (let i = 1; i < m; i++) {
    const now = ss[i] & 1;
    if (now !== cur) {
      // changed between the last check and this one: halfway
      const x = (sx[i - 1] + sx[i]) / 2, y = (sy[i - 1] + sy[i]) / 2;
      (cur ? seen : hidden)?.lineTo(x, y);
      cur = now;
      (cur ? seen : hidden)?.moveTo(x, y);
    }
    if (ss[i] & 2) (cur ? seen : hidden)?.lineTo(sx[i], sy[i]);
  }
}
