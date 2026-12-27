/**
 * STEP test files made on the fly (no binary fixtures): a w × h × t plate as one solid, in mm, inches or feet,
 * written the way CAD programs often write them (the millimetre unit first, the inch or foot built from it), with a name
 * that may hold STEP escapes such as \X2\0161\X0\ (š).
 */
export type StepUnit = "mm" | "INCH" | "FOOT" | "M";

const SCALE: Record<StepUnit, number> = { mm: 1, INCH: 25.4, FOOT: 304.8, M: 1000 };

export function plateStep(o: { name?: string; unit?: StepUnit; w?: number; h?: number; t?: number; noContext?: boolean; bodies?: number } = {}): string {
  const unit = o.unit ?? "mm";
  const s = SCALE[unit];
  const W = (o.w ?? 100) / s, H = (o.h ?? 50) / s, T = (o.t ?? 4) / s;
  const L: string[] = [];
  let n = 0;
  const e = (x: string) => { n++; L.push(`#${n}=${x};`); return n; };
  const breps: number[] = [];
  for (let body = 0; body < (o.bodies ?? 1); body++) {
  const dx = body * W * 2;
  const P: [number, number, number][] = [[dx, 0, 0], [dx + W, 0, 0], [dx + W, H, 0], [dx, H, 0], [dx, 0, T], [dx + W, 0, T], [dx + W, H, T], [dx, H, T]];
  const pts = P.map(([x, y, z]) => e(`CARTESIAN_POINT('',(${x},${y},${z}))`));
  const vs = pts.map((p) => e(`VERTEX_POINT('',#${p})`));
  const edges = new Map<string, number>();
  const edge = (a: number, b: number): [number, boolean] => {
    if (edges.has(`${a},${b}`)) return [edges.get(`${a},${b}`)!, true];
    if (edges.has(`${b},${a}`)) return [edges.get(`${b},${a}`)!, false];
    const d = [0, 1, 2].map((k) => P[b][k] - P[a][k]);
    const l = Math.hypot(...d);
    const dr = e(`DIRECTION('',(${d.map((v) => v / l).join(",")}))`);
    const vec = e(`VECTOR('',#${dr},${l})`);
    const ln = e(`LINE('',#${pts[a]},#${vec})`);
    const ec = e(`EDGE_CURVE('',#${vs[a]},#${vs[b]},#${ln},.T.)`);
    edges.set(`${a},${b}`, ec);
    return [ec, true];
  };
  const faces: [number[], [number, number, number]][] = [
    [[0, 3, 2, 1], [0, 0, -1]], [[4, 5, 6, 7], [0, 0, 1]], [[0, 1, 5, 4], [0, -1, 0]],
    [[1, 2, 6, 5], [1, 0, 0]], [[2, 3, 7, 6], [0, 1, 0]], [[3, 0, 4, 7], [-1, 0, 0]],
  ];
  const fs = faces.map(([loop, nr]) => {
    const oes = loop.map((_, i) => { const [ec, same] = edge(loop[i], loop[(i + 1) % 4]); return e(`ORIENTED_EDGE('',*,*,#${ec},${same ? ".T." : ".F."})`); });
    const el = e(`EDGE_LOOP('',(${oes.map((x) => `#${x}`).join(",")}))`);
    const fb = e(`FACE_OUTER_BOUND('',#${el},.T.)`);
    const z = e(`DIRECTION('',(${nr.join(",")}))`);
    const x = e(nr[0] === 0 ? "DIRECTION('',(1.,0.,0.))" : "DIRECTION('',(0.,1.,0.))");
    const ax = e(`AXIS2_PLACEMENT_3D('',#${pts[loop[0]]},#${z},#${x})`);
    const pl = e(`PLANE('',#${ax})`);
    return e(`ADVANCED_FACE('',(#${fb}),#${pl},.T.)`);
  });
  const sh = e(`CLOSED_SHELL('',(${fs.map((f) => `#${f}`).join(",")}))`);
  breps.push(e(`MANIFOLD_SOLID_BREP('${o.name ?? "Plate"}',#${sh})`));
  }
  const mm = e("(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))");
  let lu = mm;
  if (unit === "M") lu = e("(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.))");
  else if (unit !== "mm") {
    const mwu = e(`LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(${s}),#${mm})`);
    const dim = e("DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.)");
    lu = e(`(CONVERSION_BASED_UNIT('${unit}',#${mwu}) LENGTH_UNIT() NAMED_UNIT(#${dim}))`);
  }
  const rad = e("(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))");
  const sr = e("(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())");
  if (!o.noContext) {
    const ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lu},#${rad},#${sr})) REPRESENTATION_CONTEXT('',''))`);
    e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${breps.map((b) => `#${b}`).join(",")}),#${ctx})`);
  }
  return ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION((''),'2;1');", "FILE_NAME('t','',(''),(''),'','','');", "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));", "ENDSEC;", "DATA;", ...L, "ENDSEC;", "END-ISO-10303-21;", ""].join("\n");
}

/** As a file for Playwright's setInputFiles. */
export const stepFile = (fileName: string, text: string) => ({ name: fileName, mimeType: "application/step", buffer: Buffer.from(text, "latin1") });

/** "Plošča" as STEP writes it in two ways. */
export const PLOSCA_X2 = "Plo\\X2\\0161\\X0\\\\X2\\010D\\X0\\a";
export const PLOSCA_S = "Plo\\PB\\\\S\\9\\S\\ha";
