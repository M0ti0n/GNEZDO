import { expect, test } from "@playwright/test";
import { admin, client, json, nestDone, nestRequest, ok, order, otherComputer, signInPage, uniq, user } from "./api";

/** Jobs and nests on the server: the nesting engine, saving, one tab per job, two people at once, Download NC. */

test.describe("the nesting engine", () => {
  test("a fast nest places every part, without overlaps", async () => {
    const a = await admin();
    const st = await json(await a.get("/api/nest/status"));
    expect(st.available, "the engine is installed").toBe(true);
    const run = await json(await ok(await a.post("/api/nest", { data: nestRequest() }), [200, 202]));
    const done = await nestDone(a, run.id);
    expect(done.state, done.error).toBe("done");
    expect(done.result.valid).toBe(true);
    expect(Object.values(done.result.nested as Record<string, number>).reduce((s, n) => s + n, 0)).toBe(10);
  });

  test("new in dev: no stock given → unlimited sheets are added; limited stock → what does not fit is left out and said", async () => {
    const a = await admin();
    const lots = await nestDone(a, (await json(await ok(await a.post("/api/nest", { data: nestRequest({ qty: 60 }) }), [200, 202]))).id);
    expect(lots.state).toBe("done");
    expect(lots.result.sheets.length).toBeGreaterThan(1);
    const short = await nestDone(a, (await json(await ok(await a.post("/api/nest", { data: nestRequest({ qty: 60, sheetQty: 1 }) }), [200, 202]))).id);
    expect(short.state).toBe("done");
    const placed = Object.values(short.result.nested as Record<string, number>).reduce((s, n) => s + n, 0);
    expect(placed).toBeLessThan(64);
  });

  test("a part bigger than every sheet: done with it left out, or a clear message; never a hang", async () => {
    const a = await admin();
    const run = await json(await a.post("/api/nest", { data: nestRequest({ partW: 5000, qty: 1 }) }));
    if (!run.id) { expect(JSON.stringify(run)).toMatch(/big|fit|sheet/i); return; }
    const done = await nestDone(a, run.id, 120);
    expect(["done", "failed"]).toContain(done.state);
  });

  test("stop a thorough nest: it ends, and the next one still runs", async () => {
    const a = await admin();
    const run = await json(await ok(await a.post("/api/nest", { data: nestRequest({ mode: "thorough", qty: 40 }) }), [200, 202]));
    await new Promise((r) => setTimeout(r, 3000));
    await ok(await a.post(`/api/nest/${run.id}/stop`));
    const stopped = await nestDone(a, run.id, 60);
    expect(["done", "stopped", "failed"]).toContain(stopped.state);
    const next = await nestDone(a, (await json(await a.post("/api/nest", { data: nestRequest() }))).id);
    expect(next.state).toBe("done");
  });

  test("broken nest requests: no parts, no sheets, a bad path, zero sizes, negative gaps — 4xx or a failed run, never a 500", async () => {
    const a = await admin();
    const base = nestRequest();
    for (const data of [
      { ...base, parts: [] }, { ...base, sheets: [] }, { ...base, parts: [{ ...base.parts[0], path: "not a path" }] },
      { ...base, sheets: [{ ...base.sheets[0], lengthMm: 0, widthMm: 0 }] }, { ...base, partGapMm: -5 }, { ...base, mode: "turbo" }, {},
    ]) {
      const r = await a.post("/api/nest", { data });
      expect(r.status(), JSON.stringify(data).slice(0, 60)).toBeLessThan(500);
      if (r.ok()) { const d = await nestDone(a, (await json(r)).id, 60); expect(["done", "failed"]).toContain(d.state); }
    }
  });

  test("three people nest at once: every run ends", async () => {
    const people = await Promise.all([admin(), user(uniq("n1").toLowerCase()), user(uniq("n2").toLowerCase())]);
    const runs = await Promise.all(people.map(async (c) => ({ c, id: (await json(await c.post("/api/nest", { data: nestRequest() }))).id })));
    const ends = await Promise.all(runs.map(({ c, id }) => nestDone(c, id, 400)));
    expect(ends.map((e) => e.state)).toEqual(["done", "done", "done"]);
  });
});

test.describe("saving jobs", () => {
  test("two people save the same job: the second, with an older copy, is told (409) and may force", async () => {
    const o = await order();
    const a = await admin(), b = await user(uniq("bea").toLowerCase());
    const was = await json(await a.get(`/api/jobs/${o.jobId}`));
    const body = (by: string) => ({ name: was.name, machine: "laser", parts: [{ partId: o.ids[0], qty: 3, qtyMax: 3, no: 1 }], stock: [], nest: null, modifiedBy: by, baseModifiedAt: was.modifiedAt });
    await ok(await a.put(`/api/jobs/${o.jobId}`, { data: body("Admin") }));
    const late = await b.put(`/api/jobs/${o.jobId}`, { data: body("Bea") });
    expect(late.status()).toBe(409);
    await ok(await b.put(`/api/jobs/${o.jobId}`, { data: { ...body("Bea"), force: true } }));
  });

  test("a job is open in one tab at a time: the second tab is refused and told by whom", async () => {
    const o = await order();
    const a = await client({ "X-Gnezdo-Page": "tab-a" }), b = await client({ "X-Gnezdo-Page": "tab-b" });
    const { ADMIN_PW } = await import("./api");
    await ok(await a.post("/api/auth/signin", { data: { name: "Admin", password: ADMIN_PW } }));
    await ok(await b.post("/api/auth/signin", { data: { name: "Admin", password: ADMIN_PW } }));
    await ok(await a.post(`/api/jobs/${o.jobId}/open`));
    const second = await b.post(`/api/jobs/${o.jobId}/open`);
    expect(second.status()).toBeGreaterThanOrEqual(400);
    expect(await second.text()).toMatch(/close it there/i);
    await a.post(`/api/jobs/${o.jobId}/close`);
    await ok(await b.post(`/api/jobs/${o.jobId}/open`));
    expect((await a.post("/api/jobs/999999999/open")).status()).toBe(404);
    expect((await (await admin()).post(`/api/jobs/${o.jobId}/open`)).status(), "no page id").toBe(400);
  });

  test("the second computer opening a job someone has open sees who has it (UI)", async ({ page, browser }) => {
    const o = await order();
    await signInPage(page);
    await page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
    await page.getByPlaceholder(/search/i).first().fill(o.jobName);
    await page.getByText(o.jobName).first().dblclick();
    await page.waitForTimeout(1500);
    const other = await otherComputer(browser, uniq("eva").toLowerCase());
    await other.page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
    await other.page.getByPlaceholder(/search/i).first().fill(o.jobName);
    await other.page.getByText(o.jobName).first().dblclick();
    await expect(other.page.getByText(/Admin|open/i).first()).toBeVisible();
    await other.ctx.close();
  });

  test("Jobs → ⋯ → Download NC: a zip of the job's programs as sent (new in dev)", async () => {
    const o = await order();
    const a = await admin();
    const r = await a.get(`/api/jobs/${o.jobId}/nc`);
    test.info().annotations.push({ type: "Download NC", description: `${r.status()} ${r.headers()["content-type"]} (seeded sends have no files on disk: 404 / an empty zip is expected here; a job post processed in the UI must give a zip)` });
    expect(r.status()).toBeLessThan(500);
  });

  test("job names a person might type: long, Slovenian, slashes, dots, only spaces", async () => {
    const o = await order();
    const a = await admin();
    for (const name of ["Plošča čšž ŽĆĐ", "x".repeat(300), "a/b\\c", "..", "   ", "<b>bold</b>", "CON", "job?*:|"]) {
      const r = await a.post("/api/jobs", { data: { name, machine: "laser", parts: [{ partId: o.ids[0], qty: 1, qtyMax: 1, no: 1 }], stock: [], nest: null, modifiedBy: "E2E" } });
      expect(r.status(), name.slice(0, 30)).toBeLessThan(500);
      if (r.ok()) {
        const b = await json(r);
        test.info().annotations.push({ type: "name", description: `${JSON.stringify(name.slice(0, 20))} → saved as ${JSON.stringify(b.name)}; job file: ${b.jobFile ?? b.jobFileError ?? "-"}` });
      }
    }
  });
});

test.describe("parts between people (offers)", () => {
  test("Mia sees Fab's open job, sends him parts with a note; Fab accepts; Mia is told once", async () => {
    const o = await order();
    const fabName = uniq("fab").toLowerCase(), miaName = uniq("mia").toLowerCase();
    await user(fabName); await user(miaName);
    const fab = await client({ "X-Gnezdo-Page": `fab-${Date.now()}` }), mia = await client({ "X-Gnezdo-Page": `mia-${Date.now()}` });
    await ok(await fab.post("/api/auth/signin", { data: { name: fabName, password: "" } }));
    await ok(await mia.post("/api/auth/signin", { data: { name: miaName, password: "" } }));
    await ok(await fab.post(`/api/jobs/${o.jobId}/open`));
    const open = await json<any[]>(await mia.get("/api/jobs/open"));
    const row = open.find((j) => String(j.id) === o.jobId);
    expect(row?.user?.toLowerCase()).toBe(fabName);
    expect((await json<any[]>(await fab.get("/api/jobs/open"))).some((j) => String(j.id) === o.jobId), "not his own").toBe(false);

    await ok(await mia.post("/api/offers", { data: { jobId: Number(o.jobId), parts: [{ partId: o.ids[1], qty: 3 }], note: "for the frame" } }));
    const inbox = await json(await fab.get("/api/offers"));
    const offer = inbox.incoming[0];
    expect(offer).toMatchObject({ note: "for the frame" });
    expect(offer.parts[0].qty).toBe(3);
    expect((await mia.post(`/api/offers/${offer.id}/answer`, { data: { accept: true } })).status(), "only Fab answers").toBe(404);
    await ok(await fab.post(`/api/offers/${offer.id}/answer`, { data: { accept: true } }));
    expect((await json(await mia.get("/api/offers"))).answers.length).toBe(1);
    expect((await json(await mia.get("/api/offers"))).answers.length, "told once").toBe(0);
  });

  test("offers that should not go: to a closed job, no parts, qty 0, a part that does not exist", async () => {
    const o = await order();
    const mia = await client({ "X-Gnezdo-Page": `mia2-${Date.now()}` });
    const name = uniq("mia").toLowerCase();
    await user(name);
    await ok(await mia.post("/api/auth/signin", { data: { name, password: "" } }));
    for (const data of [
      { jobId: Number(o.jobId), parts: [{ partId: o.ids[0], qty: 1 }] },          // nobody has it open
      { jobId: Number(o.jobId), parts: [] }, { jobId: Number(o.jobId), parts: [{ partId: o.ids[0], qty: 0 }] },
      { jobId: 999999999, parts: [{ partId: o.ids[0], qty: 1 }] }, { jobId: Number(o.jobId), parts: [{ partId: "999999999", qty: 1 }] },
    ]) {
      const r = await mia.post("/api/offers", { data });
      expect(r.status(), JSON.stringify(data).slice(0, 70)).toBeGreaterThanOrEqual(400);
      expect(r.status()).toBeLessThan(500);
    }
  });
});
