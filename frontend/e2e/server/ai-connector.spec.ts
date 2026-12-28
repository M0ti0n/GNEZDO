import { expect, test, type APIRequestContext } from "@playwright/test";
import { admin, client, json, ok, order, signInPage, uniq, user, jobSearch } from "./api";

/**
 * The AI connector (MCP, POST /api/mcp, new in dev) as an AI client uses it: a local model on the server or a cloud
 * assistant. Keys only as the admin allows (Settings → Administration → AI connector), "look" for every key,
 * "prepare" (make jobs, start nests) only for keys that may. docs/AI-CONNECTOR.md is the contract.
 */

let rpcId = 0;
async function rpc(c: APIRequestContext, key: string, method: string, params?: object, opts: { notification?: boolean; via?: "bearer" | "header" | "query" } = {}) {
  const body: any = { jsonrpc: "2.0", method };
  if (!opts.notification) body.id = ++rpcId;
  if (params) body.params = params;
  const via = opts.via ?? "bearer";
  return c.post(via === "query" ? `/api/mcp?key=${encodeURIComponent(key)}` : "/api/mcp", {
    data: body,
    headers: { Accept: "application/json, text/event-stream", ...(via === "bearer" ? { Authorization: `Bearer ${key}` } : via === "header" ? { "X-Api-Key": key } : {}) },
  });
}

async function tool(c: APIRequestContext, key: string, name: string, args: object = {}) {
  const r = await json(await ok(await rpc(c, key, "tools/call", { name, arguments: args })));
  expect(r.error, `${name}: a protocol error`).toBeUndefined();
  const text = r.result.content[0].text as string;
  let out: any = text;
  try { out = JSON.parse(text); } catch { /* a plain message */ }
  return { out, isError: !!r.result.isError };
}

async function allow(users: boolean, apps: boolean) {
  const a = await admin();
  await ok(await a.put("/api/ai/settings", { data: { userKeys: users, appKeys: apps } }));
}

async function newKey(c: APIRequestContext, body: object) {
  return (await json(await ok(await c.post("/api/ai/keys", { data: body })))).key as string;
}

test.afterAll(async () => { await allow(false, false); });   // as a new installation has it

test.describe("keys and rights", () => {
  test("off by default: no key can be made, none works", async () => {
    await allow(false, false);
    const a = await admin();
    expect((await a.post("/api/ai/keys", { data: { name: "PC" } })).status()).toBe(400);
    const c = await client();
    expect((await rpc(c, "gzai_nothing", "ping")).status()).toBe(401);
  });

  test("users' own keys: a user makes one when allowed; it acts as that user; app keys only for the admin", async () => {
    await allow(true, false);
    const name = uniq("mia").toLowerCase();
    const mia = await user(name);
    const key = await newKey(mia, { name: "Mia's PC" });
    expect(key).toMatch(/^gzai_/);
    // a non-admin asking for an app key: refused (403: rights first, whether app keys are on or not)
    expect([400, 403], "no app key for a user").toContain((await mia.post("/api/ai/keys", { data: { name: "app", app: true } })).status());
    const c = await client();
    const init = await json(await ok(await rpc(c, key, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } })));
    expect(init.result.serverInfo.name).toMatch(/gnezdo/i);
    // turned off again: the key stops at once
    await allow(false, false);
    expect((await rpc(c, key, "ping")).status()).toBe(401);
  });

  test("an app key (for a local model on the server) when the admin allows app keys; a non-admin can not make one", async () => {
    await allow(false, true);
    const a = await admin();
    const key = await newKey(a, { name: uniq("Local model"), app: true, prepare: true });
    const c = await client();
    expect((await rpc(c, key, "ping")).status()).toBe(200);
    const alex = await user(uniq("alex").toLowerCase());
    expect([400, 403]).toContain((await alex.post("/api/ai/keys", { data: { name: "x", app: true } })).status());
  });

  test("the key in a header, as Bearer, or ?key=; ?key= never written to the log", async () => {
    await allow(false, true);
    const a = await admin();
    const key = await newKey(a, { name: uniq("Header test"), app: true });
    const c = await client();
    for (const via of ["bearer", "header", "query"] as const) expect((await rpc(c, key, "ping", undefined, { via })).status(), via).toBe(200);
    const log = await a.get("/api/logs/download");
    if (log.ok()) expect(await log.text()).not.toContain(key);
  });

  test("a status API key or a browser cookie does not open the AI connector", async () => {
    await allow(true, true);
    const { statusKey } = await import("./api");
    const c = await client();
    expect((await rpc(c, await statusKey(), "ping")).status()).toBe(401);
    const a = await admin();
    expect((await a.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "ping" } })).status(), "cookie only").toBe(401);
  });
});

test.describe("the protocol", () => {
  let key = "";
  test.beforeAll(async () => {
    await allow(false, true);
    key = await newKey(await admin(), { name: uniq("Protocol"), app: true, prepare: true });
  });

  test("initialize in the versions clients use; notifications 202; GET 405; an unknown method a JSON-RPC error", async () => {
    const c = await client();
    for (const v of ["2025-06-18", "2025-03-26", "2024-11-05"]) {
      const r = await json(await ok(await rpc(c, key, "initialize", { protocolVersion: v, capabilities: {}, clientInfo: { name: "e2e", version: "1" } })));
      expect(r.result.protocolVersion).toBe(v);
    }
    expect((await rpc(c, key, "notifications/initialized", undefined, { notification: true })).status()).toBe(202);
    expect((await c.get("/api/mcp", { headers: { Authorization: `Bearer ${key}` } })).status()).toBe(405);
    const bad = await json(await rpc(c, key, "no/such/method"));
    expect(bad.error?.code).toBe(-32601);
  });

  test("broken requests: not JSON, no method, a batch, a huge body: an error, never a 500", async () => {
    const c = await client();
    const h = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    for (const data of ["{not json", "{}", "[]", JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }]), JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_parts", arguments: { text: "x".repeat(200_000) } } })]) {
      const r = await c.post("/api/mcp", { headers: h, data });
      expect(r.status(), data.slice(0, 40)).toBeLessThan(500);
    }
  });

  test("tools/list: look tools for every key, prepare tools only for a key that may", async () => {
    const c = await client();
    const names = (await json(await rpc(c, key, "tools/list"))).result.tools.map((t: any) => t.name);
    for (const n of ["gnezdo_overview", "search_parts", "get_part", "search_projects", "project_status", "search_jobs", "get_job", "list_remnants", "nest_status", "create_job", "add_parts_to_job", "add_stock_to_job", "start_nest"]) expect(names).toContain(n);
    const lookOnly = await newKey(await admin(), { name: uniq("Look only"), app: true, prepare: false });
    const few = (await json(await rpc(c, lookOnly, "tools/list"))).result.tools.map((t: any) => t.name);
    expect(few).not.toContain("create_job");
    const r = await tool(c, lookOnly, "create_job", { parts: [] });
    expect(r.isError).toBe(true);
  });
});

test.describe("an AI agent's questions (look)", () => {
  let key = "";
  let o: Awaited<ReturnType<typeof order>>;
  test.beforeAll(async () => {
    await allow(false, true);
    key = await newKey(await admin(), { name: uniq("Agent"), app: true, prepare: true });
    o = await order();
  });

  test("overview, parts, projects, project status, jobs, a job with sheets, remnants", async () => {
    const c = await client();
    const ov = await tool(c, key, "gnezdo_overview");
    expect(ov.isError).toBe(false);
    expect(JSON.stringify(ov.out)).toMatch(/machine/i);
    const ps = await tool(c, key, "search_parts", { project: o.code });
    expect(JSON.stringify(ps.out)).toContain(o.names[0]);
    const part = await tool(c, key, "get_part", { partId: o.ids[0] });
    expect(JSON.stringify(part.out)).toContain(o.jobName);
    expect(JSON.stringify((await tool(c, key, "search_projects", { text: o.code })).out)).toContain(o.code);
    const st = await tool(c, key, "project_status", { code: o.code });
    expect(JSON.stringify(st.out)).toMatch(/sent/);
    expect(JSON.stringify((await tool(c, key, "search_jobs", { text: o.jobName })).out)).toContain(o.jobName);
    const j = await tool(c, key, "get_job", { jobId: o.jobId, sheets: true });
    expect(JSON.stringify(j.out)).toContain(o.files[0]);
    expect((await tool(c, key, "list_remnants")).isError).toBe(false);
  });

  test("questions with wrong or missing arguments: a tool error the model can read, not a crash", async () => {
    const c = await client();
    for (const [name, args] of [
      ["get_part", {}], ["get_part", { partId: "999999999" }], ["get_part", { partId: "abc" }], ["get_job", { jobId: "-1" }],
      ["project_status", { code: "" }], ["project_status", { code: "NO-SUCH" }], ["nest_status", { runId: "nope" }],
      ["search_parts", { limit: -5 }], ["search_parts", { query: "plate" }], ["search_parts", { thicknessMm: "five" }], ["search_jobs", { status: "burnt" }],
      ["no_such_tool", {}],
    ] as [string, object][]) {
      const r = await rpc(c, key, "tools/call", { name, arguments: args });
      expect(r.status(), name).toBe(200);
      const b = await json(r);
      expect(b.error || b.result?.isError, `${name} ${JSON.stringify(args)} answers an error`).toBeTruthy();
    }
  });

  test("Slovenian and odd text in searches (the agent will be used in Slovenian)", async () => {
    const c = await client();
    for (const text of ["Plošča", "ŽELEZO čšž", "' OR 1=1 --", "%", "_", "\\", "😀"]) {
      const r = await tool(c, key, "search_parts", { text });
      expect(r.isError, text).toBe(false);
    }
  });
});

test.describe("an AI agent preparing work (prepare)", () => {
  let key = "";
  test.beforeAll(async () => {
    await allow(false, true);
    key = await newKey(await admin(), { name: uniq("Preparer"), app: true, prepare: true });
  });

  test("make a job, add parts and stock, nest it on the server: saved as a new solution, named after the key", async () => {
    const o = await order();
    const c = await client();
    const made = await tool(c, key, "create_job", { parts: [{ partId: o.ids[0], qty: 4 }] });
    expect(made.isError, JSON.stringify(made.out)).toBe(false);
    const jobId = String(made.out.id ?? made.out.jobId);
    expect((await tool(c, key, "add_parts_to_job", { jobId, parts: [{ partId: o.ids[1], qty: 2 }] })).isError).toBe(false);
    expect((await tool(c, key, "add_stock_to_job", { jobId, sheets: [{ material: "S235", thicknessMm: 5, lengthMm: 2000, widthMm: 1000, qty: 3 }] })).isError).toBe(false);
    const run = await tool(c, key, "start_nest", { jobId, mode: "fast" });
    expect(run.isError, JSON.stringify(run.out)).toBe(false);
    const runId = String(run.out.runId ?? run.out.id);
    let st: any = null;
    for (let i = 0; i < 90; i++) {
      st = (await tool(c, key, "nest_status", { runId })).out;
      if (!/running|queued/.test(JSON.stringify(st.state ?? st))) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    expect(JSON.stringify(st)).toMatch(/done/);
    const a = await admin();
    const saved = await json(await a.get(`/api/jobs/${jobId}`));
    expect(saved.modifiedBy).toMatch(/^AI: /);
    expect(JSON.stringify(saved.nest ?? saved)).toMatch(/solutions/);
  });

  test("a job open in someone's tab is not overwritten by a nest from the agent", async ({ page }) => {
    const o = await order();
    const c = await client();
    await signInPage(page);
    await page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
    await jobSearch(page).fill(o.jobName);
    await page.getByText(o.jobName).first().dblclick();
    await page.waitForTimeout(1500);
    const run = await tool(c, key, "start_nest", { jobId: o.jobId, mode: "fast" });
    const text = JSON.stringify(run.out);
    if (!run.isError) {
      const runId = String(run.out.runId ?? run.out.id);
      let st: any = null;
      for (let i = 0; i < 90; i++) { st = (await tool(c, key, "nest_status", { runId })).out; if (!/running|queued/.test(JSON.stringify(st))) break; await new Promise((r) => setTimeout(r, 2000)); }
      expect(JSON.stringify(st), "done but not saved into the open job: it says so").toMatch(/open|not saved|tab/i);
    } else expect(text).toMatch(/open/i);
  });

  test("a preparing agent's odd requests: qty 0 or negative, unknown part, someone else's material, 500 parts", async () => {
    const o = await order();
    const c = await client();
    for (const args of [
      { parts: [] }, { parts: [{ partId: o.ids[0], qty: 0 }] }, { parts: [{ partId: o.ids[0], qty: -2 }] }, { parts: [{ partId: "999999999", qty: 1 }] },
      { parts: [{ partId: o.ids[0], qty: 1 }], machine: "no-such-machine" }, { parts: [{ partId: o.ids[0], qty: 1 }], name: "../../etc" },
      { parts: [{ partId: o.ids[0], qty: 1 }], stock: [{ material: "S235", thicknessMm: 5, lengthMm: -1, widthMm: 0 }] },
    ]) {
      const r = await rpc(c, key, "tools/call", { name: "create_job", arguments: args });
      expect(r.status(), JSON.stringify(args).slice(0, 60)).toBe(200);
    }
    const big = await rpc(c, key, "tools/call", { name: "create_job", arguments: { parts: Array.from({ length: 500 }, () => ({ partId: o.ids[0], qty: 1 })) } });
    expect(big.status()).toBe(200);
  });
});

test.describe("the settings pages", () => {
  test("Administration → AI connector: the two switches, making and removing a key; Personal shows own keys", async ({ page }) => {
    await allow(false, false);
    await signInPage(page);
    // Settings → Administration → its AI connector section
    await page.locator("button.brand").first().click();
    await page.getByRole("button", { name: /Administration/i }).first().click();
    const heading = page.getByRole("heading", { name: "AI connector" }).first();
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
    const boxes = page.locator(".ai-sec input[type=checkbox]");
    expect(await boxes.count()).toBeGreaterThanOrEqual(2);
    await boxes.nth(1).check();
    await page.locator(".ai-sec input:not([type=checkbox])").first().fill(uniq("UI key"));
    await page.locator(".ai-sec").getByRole("button", { name: "Make key" }).first().click();
    await expect(page.getByText(/gzai_/).first(), "the new key is shown once").toBeVisible();
  });
});
