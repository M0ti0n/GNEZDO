import { expect, request, type APIRequestContext, type APIResponse, type Browser, type Page } from "@playwright/test";

/**
 * Shared steps of the server tests: signing in (API and browser), users, keys, and seeding the data the other
 * apps look at (a project, parts, a saved job with a nest, sheets post processed). Everything a test makes has
 * the run id in its name, so runs on the same database do not meet.
 */
export const SERVER = (process.env.E2E_SERVER ?? "http://localhost:8080").replace(/\/$/, "");
/** The admin's password: set on the first run when the installation still has the default Admin without one. */
export const ADMIN_PW = process.env.E2E_ADMIN_PASSWORD ?? "e2e-admin-pass-1";
export const RUN = (process.env.E2E_RUN ?? Date.now().toString(36)).toUpperCase();

/** A name unique to this run. */
export const uniq = (what: string) => `${what}-${RUN}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

/** A context of its own, like another browser: cookies are its own. */
export async function client(headers: Record<string, string> = {}): Promise<APIRequestContext> {
  return request.newContext({ baseURL: SERVER, extraHTTPHeaders: { "X-Gnezdo-Browser": "e2e", ...headers } });
}

export async function json<T = any>(r: APIResponse): Promise<T> {
  const t = await r.text();
  try { return (t ? JSON.parse(t) : null) as T; } catch { throw new Error(`not JSON (${r.status()} ${r.url()}): ${t.slice(0, 300)}`); }
}

/** Fails with the answer's body in the message (more use than a bare status). */
export async function ok(r: APIResponse, status?: number | number[]) {
  const want = status === undefined ? null : Array.isArray(status) ? status : [status];
  if (want ? want.includes(r.status()) : r.ok()) return r;
  throw new Error(`${new URL(r.url()).pathname} → ${r.status()} (wanted ${want ?? "2xx"}): ${(await r.text()).slice(0, 400)}`);
}

let adminReady: Promise<void> | null = null;

/** Signs in as Admin; on a new installation (Admin without a password) gives Admin ADMIN_PW first. */
export async function admin(): Promise<APIRequestContext> {
  const c = await client();
  adminReady ??= (async () => {
    const st = await json(await c.get("/api/auth/state"));
    if (st?.required === false) return;   // a server without sign-in (desktop-like): nothing to set
    if (st?.defaultAdmin) {
      await ok(await c.post("/api/auth/signin", { data: { name: "Admin", password: "" } }));
      await ok(await c.post("/api/auth/password", { data: { current: "", password: ADMIN_PW } }));
    }
  })();
  await adminReady;
  const r = await c.post("/api/auth/signin", { data: { name: "Admin", password: ADMIN_PW } });
  if (r.status() === 401) throw new Error("Admin's password is not E2E_ADMIN_PASSWORD: set it to this server's, or use a new database");
  await ok(r);
  return c;
}

/** A user (made by the admin when missing) signed in in a context of their own. */
export async function user(name: string, opts: { password?: string; isAdmin?: boolean } = {}): Promise<APIRequestContext> {
  const a = await admin();
  const made = await a.post("/api/users", { data: { name, password: opts.password ?? "", isAdmin: !!opts.isAdmin } });
  expect([200, 201, 409]).toContain(made.status());
  const c = await client();
  await ok(await c.post("/api/auth/signin", { data: { name, password: opts.password ?? "" } }));
  return c;
}

/** A status API key (gz_…, or gzcut_… when it may mark sheets). */
export async function statusKey(name = uniq("App"), markCut = false): Promise<string> {
  const a = await admin();
  const b = await json(await ok(await a.post("/api/apikeys", { data: { name, markCut } })));
  return b.key as string;
}

/** A context that calls with that key only (no cookie). */
export async function withKey(key: string, how: "header" | "bearer" = "header"): Promise<APIRequestContext> {
  return request.newContext({ baseURL: SERVER, extraHTTPHeaders: how === "header" ? { "X-Api-Key": key } : { Authorization: `Bearer ${key}` } });
}

// ------------------------------------------------------------------ data

export async function project(code = uniq("E2E"), name = "E2E project", customer = "Test customer") {
  const a = await admin();
  const r = await a.post("/api/projects", { data: { code, name, customer } });
  expect([200, 201, 409]).toContain(r.status());
  return code;
}

/** A rectangle w × h with an optional hole, as Import 2D saves a part. */
export function partBody(name: string, proj: string, o: { material?: string; t?: number; w?: number; h?: number; hole?: boolean; qty?: number } = {}) {
  const w = o.w ?? 200, h = o.h ?? 100;
  const outline = `M0 0L${w} 0L${w} ${h}L0 ${h}Z`;
  const geometry = [
    { kind: "line", a: { x: 0, y: 0 }, b: { x: w, y: 0 } }, { kind: "line", a: { x: w, y: 0 }, b: { x: w, y: h } },
    { kind: "line", a: { x: w, y: h }, b: { x: 0, y: h } }, { kind: "line", a: { x: 0, y: h }, b: { x: 0, y: 0 } },
    ...(o.hole ? [{ kind: "circle", c: { x: w / 2, y: h / 2 }, r: Math.min(w, h) / 6 }] : []),
  ];
  return {
    // rotations are the steps nesting may turn the part by (180, 90, 45, 30 or 5), not angles
    name, project: proj, description: "", material: o.material ?? "S235", thicknessMm: o.t ?? 5, rotations: [90], mirror: false,
    widthMm: w, heightMm: h, areaMm2: w * h, outlinePath: outline, engraved: false, geometry: JSON.stringify(geometry), sourceFile: `${name}.dxf`, filler: false,
    replace: false, qty: o.qty ?? 0,
  };
}

/** Saves parts; returns their ids in the same order. */
export async function parts(proj: string, list: { name: string; material?: string; t?: number; w?: number; h?: number; hole?: boolean; qty?: number }[]): Promise<string[]> {
  const a = await admin();
  const r = await ok(await a.post("/api/parts", { data: { parts: list.map((p) => partBody(p.name, proj, p)), source: "e2e", importedBy: "E2E" } }));
  return (await json<{ id: string }[]>(r)).map((p) => String(p.id));
}

/** A nest of the given sheets, each with these part ids (one piece each) placed side by side. */
export function nestOf(sheets: string[][], o: { cutNumber?: number } = {}) {
  return {
    selected: "s1",
    solutions: [{
      id: "s1",
      result: {
        sheets: sheets.map((ids) => ({
          lengthMm: 3000, widthMm: 1500, ...(o.cutNumber ? { cutNumber: o.cutNumber } : {}),
          parts: ids.map((partId, i) => ({ partId, x: 10 + i * 220, y: 10, rotation: 0 })),
        })),
        nested: sheets.flat().reduce<Record<string, number>>((m, id) => ((m[id] = (m[id] ?? 0) + 1), m), {}),
      },
    }],
  };
}

/** Saves a job; returns its id. */
export async function job(name: string, partQty: [string, number][], nest?: object, machine = "laser"): Promise<string> {
  const a = await admin();
  const r = await ok(await a.post("/api/jobs", {
    data: { name, machine, parts: partQty.map(([partId, qty], i) => ({ partId, qty, qtyMax: qty, no: i + 1 })), stock: [], nest: nest ?? null, modifiedBy: "E2E" },
  }), 201);
  return String((await json(r)).id);
}

/** What POST PROCESS records: each sheet's NC file and pieces. */
export async function sent(jobId: string, sheets: { sheet: number; file: string; parts: Record<string, number>; seconds?: number }[], o: { all?: boolean; machine?: string } = {}) {
  const a = await admin();
  return a.post(`/api/jobs/${jobId}/sent`, { data: { machine: o.machine ?? "laser", all: o.all ?? true, sheets } });
}

/**
 * A whole order as the BOM, overview and tablet apps see it: a project, three parts named like drawings, a job with two sheets,
 * both post processed (files <JOB>_1.CNC and <JOB>_2.CNC, one hour each).
 */
export async function order() {
  const code = await project(uniq("N26"));
  const d = `${RUN.slice(-4)}-${Math.floor(Math.random() * 90 + 10)}-01`;
  const names = [`${d}_P1_2kos`, `${d}_P2_1kos`, `${d}ZR_P1_2kos`];
  const ids = await parts(code, names.map((name, i) => ({ name, w: 200 - i * 20, h: 100, qty: [2, 1, 2][i] })));
  const jobName = uniq("J");
  const jobId = await job(jobName, [[ids[0], 2], [ids[1], 1], [ids[2], 2]], nestOf([[ids[0], ids[0], ids[1]], [ids[2], ids[2]]]));
  const files = [`${jobName}_1.CNC`, `${jobName}_2.CNC`];
  await ok(await sent(jobId, [
    { sheet: 1, file: files[0], parts: { [ids[0]]: 2, [ids[1]]: 1 }, seconds: 3600 },
    { sheet: 2, file: files[1], parts: { [ids[2]]: 2 }, seconds: 3600 },
  ]));
  return { code, drawing: d, names, ids, jobId, jobName, files };
}

// ------------------------------------------------------------------ the browser

/** Signs in on the sign-in page (when the server asks for it). */
export async function signInPage(page: Page, name = "Admin", password = ADMIN_PW) {
  await admin();   // the password is set
  await page.goto("/");
  // wait for the page itself: the sign-in form or, already signed in, the app
  const h = page.getByRole("heading", { name: "Sign in" });
  const rail = page.locator("button.rail-btn").first();
  await expect(h.or(rail)).toBeVisible({ timeout: 30_000 });
  if (await h.isVisible()) {
    await page.locator("input:not([type=password])").first().fill(name);
    if (password) await page.locator("input[type=password]").first().fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await expect(page.locator("button.rail-btn").first()).toBeVisible({ timeout: 20_000 });
}

/** Job search's box (its placeholder is "Job name"). */
export const jobSearch = (page: Page) => page.getByPlaceholder("Job name").first();

/** Opens a job by name through Job search (a sample job may be off Home's recent list after many test jobs). */
export async function openJobByName(page: Page, name: string) {
  await page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
  await jobSearch(page).fill(name);
  await page.getByText(name, { exact: true }).first().dblclick();
  await page.waitForTimeout(1000);
}

/** A second person at another computer: a browser context of their own, signed in. */
export async function otherComputer(browser: Browser, name: string) {
  await user(name);
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  await signInPage(page, name, "");
  return { ctx, page };
}

/** Polls a nest run until it ends. */
export async function nestDone(c: APIRequestContext, id: string, seconds = 300) {
  const t0 = Date.now();
  let run = await json(await c.get(`/api/nest/${id}`));
  while (["queued", "running"].includes(run.state) && Date.now() - t0 < seconds * 1000) {
    await new Promise((r) => setTimeout(r, 2000));
    run = await json(await c.get(`/api/nest/${id}`));
  }
  return run;
}

/** A small nest request (as the job page sends it). */
export function nestRequest(o: { mode?: "fast" | "thorough"; qty?: number; sheetQty?: number | null; partW?: number } = {}) {
  return {
    mode: o.mode ?? "fast", minutes: null, partGapMm: 5, edgeGapMm: 5,
    parts: [
      { id: "a", name: "A", rotations: [0, 90, 180, 270], mirror: false, path: `M0 0 L${o.partW ?? 400} 0 L${o.partW ?? 400} 200 L0 200Z`, qty: o.qty ?? 6, material: "S235", thicknessMm: 10 },
      { id: "b", name: "B", rotations: [0, 90], mirror: false, path: "M0 0 L300 0 L300 300 L150 120 L0 300Z", qty: 4, material: "S235", thicknessMm: 10 },
    ],
    sheets: [{ id: "s1", material: "S235", thicknessMm: 10, lengthMm: 2000, widthMm: 1000, qty: o.sheetQty ?? null, source: "stock", trims: { xMinus: 5, xPlus: 5, yMinus: 5, yPlus: 5 }, partGapMm: 5 }],
  };
}
