import { expect, test } from "@playwright/test";
import { admin, json, ok, order, parts, project, statusKey, uniq, withKey } from "./api";

/**
 * The status API (/api/v1) as the other apps use it: the BOM app checks an order's drawings against GNEZDO, the overview app follows
 * where each part stands. Read-only keys; docs/STATUS-API.md is the contract these tests hold GNEZDO to.
 */

test.describe("keys", () => {
  test("no key, a wrong key, a removed key: 401; a good key in either header: 200", async () => {
    const none = await withKey("");
    expect((await none.get("/api/v1")).status()).toBe(401);
    expect((await (await withKey("gz_not_a_real_key")).get("/api/v1")).status()).toBe(401);
    expect((await (await withKey("gzcut_not_real")).get("/api/v1")).status()).toBe(401);
    const name = uniq("Overview app");
    const key = await statusKey(name);
    expect(key).toMatch(/^gz_/);
    expect((await (await withKey(key)).get("/api/v1")).status()).toBe(200);
    expect((await (await withKey(key, "bearer")).get("/api/v1")).status()).toBe(200);

    // listed by name and prefix, never the whole key
    const a = await admin();
    const list = await json<any[]>(await a.get("/api/apikeys"));
    const row = list.find((k) => k.name === name);
    expect(row, "the key is listed").toBeTruthy();
    expect(JSON.stringify(list)).not.toContain(key);
    expect(key.startsWith(row.prefix)).toBe(true);

    await ok(await a.delete(`/api/apikeys/${row.id}`), 204);
    expect((await (await withKey(key)).get("/api/v1")).status(), "a removed key stops at once").toBe(401);
  });

  test("a status key opens nothing else: not the app's own API, not the AI connector", async () => {
    const k = await withKey(await statusKey());
    for (const path of ["/api/parts", "/api/jobs", "/api/settings/machines", "/api/users", "/api/apikeys"]) {
      expect((await k.get(path)).status(), path).toBe(401);
    }
    expect((await k.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "ping" } })).status()).toBe(401);
  });

  test("a read-only key may not mark a sheet (403), even with a good file name", async () => {
    const o = await order();
    const k = await withKey(await statusKey());
    expect((await k.put("/api/v1/sheets/state", { data: { file: o.files[0], state: "cut" } })).status()).toBe(403);
  });

  test("a user who is not an admin can not make or list keys", async () => {
    const { user } = await import("./api");
    const alex = await user(uniq("alex").toLowerCase());
    expect((await alex.post("/api/apikeys", { data: { name: "mine" } })).status()).toBe(403);
    expect([403, 401]).toContain((await alex.get("/api/apikeys")).status());
  });
});

test.describe("the overview app: where an order's parts stand", () => {
  test("GET /api/v1/projects/{code}: every part, split into drawing / position / pieces, with jobs and sheets", async () => {
    const o = await order();
    const k = await withKey(await statusKey());
    const b = await json(await ok(await k.get(`/api/v1/projects/${encodeURIComponent(o.code)}`)));
    expect(b.project.code).toBe(o.code);
    expect(b.parts).toHaveLength(3);
    const p1 = b.parts.find((p: any) => p.name === o.names[0]);
    expect(p1).toMatchObject({ drawing: o.drawing, position: "P1", piecesPerDrawing: 2, qty: 2, nested: 2, sent: 2, status: "sent" });
    const line = p1.jobs.find((j: any) => j.id === o.jobId);
    expect(line.sheets[0]).toMatchObject({ sheet: 1, file: o.files[0], pieces: 2, isCut: false });
    expect(line.sheets[0].seconds, "Post process keeps the cutting time (new in dev)").toBe(3600);
    expect(line.sheets[0].isCutting).toBe(false);
    // the mirrored part keeps its own drawing number
    expect(b.parts.find((p: any) => p.name === o.names[2]).drawing).toBe(`${o.drawing}ZR`);
  });

  test("GET /api/v1/projects: every project once, sorted, also one with a name after the order's number (new in dev)", async () => {
    const o = await order();
    const named = await project(`${o.code} Machine ${Math.random().toString(36).slice(2, 5).toUpperCase()}`);   // "N26-0879 MACHINE 1": the order's number, then a name
    await parts(named, [{ name: `8${Date.now() % 1000}-33-44_P1_1kos`, qty: 1 }]);
    const k = await withKey(await statusKey());
    const b = await json(await ok(await k.get("/api/v1/projects")));
    const codes: string[] = b.projects.map((p: any) => p.code);
    expect(new Set(codes).size, "no project twice").toBe(codes.length);
    const sorted = [...codes].sort((x, y) => x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : x < y ? -1 : x > y ? 1 : 0);
    expect(codes, "sorted by code").toEqual(sorted);
    // both projects of the order are there, each with as many parts as its own page
    for (const code of [o.code, named]) {
      const row = b.projects.find((p: any) => p.code === code);
      expect(row, code).toBeTruthy();
      const page = await json(await k.get(`/api/v1/projects/${encodeURIComponent(code)}`));
      expect(row.parts, code).toBe(page.parts.length);
    }
    expect(codes.filter((c) => c.startsWith(o.code)).length, "found by the order's number alone").toBeGreaterThanOrEqual(2);
    expect((await (await withKey("")).get("/api/v1/projects")).status(), "no key: 401").toBe(401);
  });

  test("the statuses step by step: imported → inJob → nested → partlySent → sent → partlyCut → cut", async () => {
    const a = await admin();
    const k = await withKey(await statusKey());
    const code = await project(uniq("STEPS"));
    const [id] = await parts(code, [{ name: `9${Date.now() % 1000}-11-22_P1_4kos`, qty: 4 }]);
    const status = async () => (await json(await k.get(`/api/v1/projects/${encodeURIComponent(code)}`))).parts[0];
    expect((await status()).status).toBe("imported");

    const { job, nestOf, sent } = await import("./api");
    const jobId = await job(uniq("STEPS"), [[id, 4]]);
    expect((await status()).status).toBe("inJob");

    // two sheets of 2: nested (saved again with its nest)
    const was = await json(await a.get(`/api/jobs/${jobId}`));
    await ok(await a.put(`/api/jobs/${jobId}`, {
      data: { name: was.name, machine: "laser", parts: [{ partId: id, qty: 4, qtyMax: 4, no: 1 }], stock: [], nest: nestOf([[id, id], [id, id]]), modifiedBy: "E2E", baseModifiedAt: was.modifiedAt },
    }));
    expect((await status()).status).toBe("nested");

    await ok(await sent(jobId, [{ sheet: 1, file: `ST${jobId}_1.CNC`, parts: { [id]: 2 } }], { all: false }));
    expect((await status())).toMatchObject({ status: "partlySent", sent: 2 });
    await ok(await sent(jobId, [{ sheet: 2, file: `ST${jobId}_2.CNC`, parts: { [id]: 2 } }], { all: false }));
    expect((await status())).toMatchObject({ status: "sent", sent: 4 });

    await ok(await a.put(`/api/jobs/${jobId}/sheets/1/cut`, { data: { cut: true, by: "E2E" } }));
    expect((await status())).toMatchObject({ status: "partlyCut", cut: 2 });
    await ok(await a.put(`/api/jobs/${jobId}/sheets/2/cut`, { data: { cut: true, by: "E2E" } }));
    expect((await status())).toMatchObject({ status: "cut", cut: 4 });

    // undone: back to sent
    await ok(await a.put(`/api/jobs/${jobId}/cut`, { data: { cut: false } }));
    expect((await status())).toMatchObject({ status: "sent", cut: 0 });
  });

  test("post processing the same sheets again replaces their record (not added twice)", async () => {
    const o = await order();
    const { sent } = await import("./api");
    await ok(await sent(o.jobId, [
      { sheet: 1, file: o.files[0], parts: { [o.ids[0]]: 2, [o.ids[1]]: 1 } },
      { sheet: 2, file: o.files[1], parts: { [o.ids[2]]: 2 } },
    ]));
    const k = await withKey(await statusKey());
    const b = await json(await k.get(`/api/v1/projects/${encodeURIComponent(o.code)}`));
    expect(b.parts.find((p: any) => p.name === o.names[0]).sent).toBe(2);
  });

  test("an unknown project: 404; odd codes do not break it", async () => {
    const k = await withKey(await statusKey());
    expect((await k.get("/api/v1/projects/NO-SUCH-PROJECT-1")).status()).toBe(404);
    for (const code of ["%20", "a/b", "' OR 1=1 --", "😀", "x".repeat(500), "..%2F..%2Fetc%2Fpasswd"]) {
      const r = await k.get(`/api/v1/projects/${encodeURIComponent(code)}`);
      expect([400, 404], `code ${code.slice(0, 30)}`).toContain(r.status());
    }
  });
});

test.describe("the BOM app: an order's BOM checked against GNEZDO", () => {
  test("found, missing, short, notInList; the mirrored ZR drawing found by itself", async () => {
    const o = await order();
    const k = await withKey(await statusKey());
    const b = await json(await ok(await k.post(`/api/v1/projects/${encodeURIComponent(o.code)}/check`, {
      data: { drawings: [
        { drawing: o.drawing, position: "P1", needed: 6 },          // 2 sent: 4 short
        { drawing: o.drawing, position: "P2" },                      // no needed: no short
        { drawing: `${o.drawing}ZR`, position: "P1", needed: 2 },    // its own part
        { drawing: "0000-00-00", needed: 1 },                        // never imported
      ] },
    })));
    expect(b.projectFound).toBe(true);
    const [p1, p2, zr, missing] = b.items;
    expect(p1).toMatchObject({ status: "sent", sent: 2, short: 4 });
    expect(p2.short).toBeNull();
    expect(zr.mergedWithBase ?? null).toBeNull();
    expect(zr.sent).toBe(2);
    expect(missing).toMatchObject({ status: "missing", inJobs: 0, sent: 0 });
    expect(b.notInList).toEqual([]);
  });

  test("a drawing line without a position answers for every position; parts nobody asked about are notInList", async () => {
    const o = await order();
    const k = await withKey(await statusKey());
    const b = await json(await k.post(`/api/v1/projects/${encodeURIComponent(o.code)}/check`, { data: { drawings: [{ drawing: o.drawing }] } }));
    expect(b.items[0].parts.map((p: any) => p.name).sort()).toEqual([o.names[0], o.names[1]].sort());
    expect(b.notInList).toEqual([o.names[2]]);
  });

  test("a ZR drawing with no part of its own is looked for under its base drawing (mergedWithBase)", async () => {
    const code = await project(uniq("ZR"));
    const d = `7${Date.now() % 1000}-33-44`;
    await parts(code, [{ name: `${d}_P1_2kos` }]);
    const k = await withKey(await statusKey());
    const b = await json(await k.post(`/api/v1/projects/${encodeURIComponent(code)}/check`, { data: { drawings: [{ drawing: `${d}ZR`, position: "P1", needed: 2 }] } }));
    expect(b.items[0].mergedWithBase).toBeTruthy();
    expect(b.items[0].status).not.toBe("missing");
  });

  test("an unknown project: every line missing, projectFound false", async () => {
    const k = await withKey(await statusKey());
    const b = await json(await ok(await k.post("/api/v1/projects/NO-SUCH-9/check", { data: { drawings: [{ drawing: "1-2-3", needed: 1 }] } })));
    expect(b.projectFound).toBe(false);
    expect(b.items[0].status).toBe("missing");
  });

  test("what a BOM app might send by mistake: empty, null, huge, odd names, a wrong shape", async () => {
    const o = await order();
    const k = await withKey(await statusKey());
    const url = `/api/v1/projects/${encodeURIComponent(o.code)}/check`;
    for (const data of [
      {}, { drawings: [] }, { drawings: null }, { drawings: [{}] }, { drawings: [{ drawing: "" }] },
      { drawings: [{ drawing: o.drawing, needed: -3 }] }, { drawings: [{ drawing: o.drawing, needed: 1e12 }] },
      { drawings: [{ drawing: o.drawing.toLowerCase(), position: "p1" }] },     // case
      { drawings: [{ drawing: ` ${o.drawing} `, position: " P1 " }] },           // spaces
      { drawings: Array.from({ length: 2000 }, (_, i) => ({ drawing: `9999-99-${i}`, needed: 1 })) },
      { drawings: "not a list" }, { drawings: [{ drawing: 123 }] },
    ]) {
      const r = await k.post(url, { data });
      expect(r.status(), JSON.stringify(data).slice(0, 80)).toBeLessThan(500);
    }
    // lower case and spaces still find it (or a clear 400): say which in the report
    const lc = await json(await k.post(url, { data: { drawings: [{ drawing: o.drawing.toLowerCase(), position: "p1" }] } }));
    test.info().annotations.push({ type: "case", description: `drawing in lower case → ${lc?.items?.[0]?.status}` });
  });
});
