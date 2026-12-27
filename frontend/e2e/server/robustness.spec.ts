import { expect, test } from "@playwright/test";
import { admin, client, json, ok, order, partBody, project, uniq } from "./api";

/**
 * Unintended use of the API: what a buggy app, a curious person or a broken network sends. Nothing here should give
 * a 500, a hang, someone else's data, or a file outside GNEZDO's folders. A 4xx with a message is right.
 */

const BAD_TEXT = ["", " ", "' OR '1'='1", "\"; DROP TABLE Parts; --", "<script>alert(1)</script>", "../../../../etc/passwd", "..\\..\\windows\\win.ini",
  "%00", "\u0000", "😀🔥", "Plošča ŽĆČ đ", "x".repeat(20_000), "${7*7}", "{{7*7}}", "NaN", "-1", "1e309"];

test("searches with odd text: parts, projects, jobs, remnants, facets", async () => {
  const a = await admin();
  for (const t of BAD_TEXT) {
    const q = encodeURIComponent(t);
    for (const path of [`/api/parts?text=${q}`, `/api/projects?text=${q}`, `/api/jobs?text=${q}`, `/api/remnants?text=${q}`, `/api/projects/browse?text=${q}`, `/api/parts/facets?text=${q}`]) {
      const r = await a.get(path);
      expect(r.status(), `${path.slice(0, 40)}`).toBeLessThan(500);
    }
  }
});

test("ids that are not ids: words, negative, huge, another's", async () => {
  const a = await admin();
  for (const id of ["abc", "-1", "0", "99999999999999", "1.5", "1;2", "%20"]) {
    for (const path of [`/api/parts/${id}`, `/api/parts/${id}/geometry`, `/api/parts/${id}/history`, `/api/jobs/${id}`, `/api/jobs/${id}/parts`, `/api/jobs/${id}/sent`, `/api/jobs/${id}/nc`, `/api/nest/${id}`]) {
      const r = await a.get(path);
      expect(r.status(), path).toBeLessThan(500);
    }
  }
});

test("saving parts with broken data: no outline, negative sizes, a huge geometry, an unsaved project, odd names", async () => {
  const code = await project(uniq("BAD"));
  const a = await admin();
  const good = partBody(uniq("GOOD"), code);
  for (const p of [
    { ...good, outlinePath: "" }, { ...good, widthMm: -10, heightMm: -5 }, { ...good, thicknessMm: 0 }, { ...good, thicknessMm: -3 },
    { ...good, geometry: "not json" }, { ...good, geometry: JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ kind: "line", a: { x: i, y: 0 }, b: { x: i + 1, y: 0 } }))) },
    { ...good, project: "NEVER-SAVED-PROJECT" }, { ...good, name: "" }, { ...good, name: "a/b\\c:d*e?f" }, { ...good, material: "" }, { ...good, rotations: [45, 400, -90] },
  ]) {
    const r = await a.post("/api/parts", { data: { parts: [p], source: "e2e", importedBy: "E2E" } });
    expect(r.status(), JSON.stringify(p).slice(0, 80)).toBeLessThan(500);
  }
});

test("the same part saved twice without replace: reported as existing, not doubled", async () => {
  const code = await project(uniq("DUP"));
  const a = await admin();
  const p = partBody(uniq("DUP"), code);
  await ok(await a.post("/api/parts", { data: { parts: [p], source: "e2e" } }));
  const again = await json(await ok(await a.post("/api/parts", { data: { parts: [p], source: "e2e" } })));
  test.info().annotations.push({ type: "again", description: JSON.stringify(again).slice(0, 200) });
  const list = await json<any[]>(await a.get(`/api/parts?project=${encodeURIComponent(code)}`));
  expect(list.filter((x) => x.name === p.name).length).toBeLessThanOrEqual(1);
});

test("jobs with broken bodies: no parts, unknown parts, qty 0 / negative / huge, a nest that is not one", async () => {
  const o = await order();
  const a = await admin();
  const base = { name: uniq("BADJOB"), machine: "laser", stock: [], modifiedBy: "E2E" };
  for (const data of [
    { ...base, parts: [] }, { ...base, parts: [{ partId: "999999999", qty: 1 }] }, { ...base, parts: [{ partId: o.ids[0], qty: 0 }] },
    { ...base, parts: [{ partId: o.ids[0], qty: -5 }] }, { ...base, parts: [{ partId: o.ids[0], qty: 2_000_000_000 }] },
    { ...base, parts: [{ partId: o.ids[0], qty: 1 }], nest: "a string" }, { ...base, parts: [{ partId: o.ids[0], qty: 1 }], nest: { solutions: "x" } },
    { ...base, parts: [{ partId: o.ids[0], qty: 1 }], machine: "no-such-machine" }, { ...base, name: undefined, parts: [{ partId: o.ids[0], qty: 1 }] },
  ]) {
    const r = await a.post("/api/jobs", { data });
    expect(r.status(), JSON.stringify(data).slice(0, 80)).toBeLessThan(500);
  }
});

test("post process reports that do not fit the job: unknown sheet, unknown part, negative pieces, no file", async () => {
  const o = await order();
  const a = await admin();
  for (const sheets of [
    [{ sheet: 99, file: "X_99.CNC", parts: { [o.ids[0]]: 1 } }], [{ sheet: 1, file: "X_1.CNC", parts: { "999999999": 1 } }],
    [{ sheet: 1, file: "X_1.CNC", parts: { [o.ids[0]]: -4 } }], [{ sheet: 1, file: "", parts: {} }], [{ sheet: 0, file: "X_0.CNC", parts: {} }],
  ]) {
    const r = await a.post(`/api/jobs/${o.jobId}/sent`, { data: { machine: "laser", all: false, sheets } });
    expect(r.status(), JSON.stringify(sheets).slice(0, 80)).toBeLessThan(500);
  }
});

test("machine folders: a file name that leaves the folder is refused", async () => {
  const a = await admin();
  for (const name of ["../../etc/passwd", "..\\..\\x", "/etc/passwd", "C:\\x.nc", "a\u0000b.nc"]) {
    expect((await a.get(`/api/machines/laser/nc/exists?name=${encodeURIComponent(name)}`)).status(), name).toBeLessThan(500);
    const w = await a.post("/api/machines/laser/nc", { data: { name, content: "G0 X0 Y0" } });
    expect([400, 403, 404, 422], `write ${name}`).toContain(w.status());
  }
  expect((await a.get("/api/machines/../../etc/files")).status()).toBeLessThan(500);
});

test("not JSON, the wrong content type, an empty body, a 10 MB body", async () => {
  const a = await admin();
  for (const [path, method] of [["/api/jobs", "post"], ["/api/parts", "post"], ["/api/nest", "post"], ["/api/settings/machines", "put"]] as const) {
    for (const body of ["{not json", "", "null", "[]", "x".repeat(10 * 1024 * 1024)]) {
      const r = await (a as any)[method](path, { headers: { "Content-Type": "application/json" }, data: body });
      expect(r.status(), `${method} ${path} ${body.slice(0, 10)}`).toBeLessThan(500);
    }
    const xml = await (a as any)[method](path, { headers: { "Content-Type": "text/xml" }, data: "<a/>" });
    expect(xml.status()).toBeLessThan(500);
  }
});

test("50 requests at once from one person, and 5 saves of one job at once: all answered, the job intact", async () => {
  const o = await order();
  const a = await admin();
  const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => a.get(i % 2 ? "/api/parts?take=50" : `/api/jobs/${o.jobId}`)));
  expect(rs.every((r) => r.status() < 500)).toBe(true);
  const was = await json(await a.get(`/api/jobs/${o.jobId}`));
  const saves = await Promise.all(Array.from({ length: 5 }, (_, i) => a.put(`/api/jobs/${o.jobId}`, {
    data: { name: was.name, machine: "laser", parts: [{ partId: o.ids[0], qty: i + 1, qtyMax: i + 1, no: 1 }], stock: [], nest: null, modifiedBy: `E2E ${i}`, baseModifiedAt: was.modifiedAt },
  })));
  const codes = saves.map((r) => r.status());
  test.info().annotations.push({ type: "5 saves", description: codes.join(", ") });
  expect(codes.filter((c) => c === 200).length, "one wins, the rest are told").toBe(1);
  expect(codes.every((c) => c < 500)).toBe(true);
  expect((await a.get(`/api/jobs/${o.jobId}`)).status()).toBe(200);
});

test("the page itself: unknown paths give the app (or 404), never a server error page with details", async () => {
  const c = await client();
  for (const path of ["/does-not-exist", "/api/does-not-exist", "/.env", "/appsettings.json", "/web.config", "/.git/config", "/api/../appsettings.json"]) {
    const r = await c.get(path);
    expect(r.status(), path).toBeLessThan(500);
    const t = await r.text();
    expect(t, path).not.toMatch(/ConnectionStrings|Password=|at Gnezdo\.|StackTrace/i);
  }
});
