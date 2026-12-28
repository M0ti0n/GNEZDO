import { expect, test } from "@playwright/test";
import { admin, json, nestOf, ok, order, sent, signInPage, statusKey, uniq, withKey, jobSearch } from "./api";

/**
 * The operators' tablet app at the machines: PUT /api/v1/sheets/state with a key that may mark sheets.
 * New in dev: "cutting" locks a sheet (it may not be changed, post processed again, renumbered or deleted),
 * the cutting time (seconds) comes from Post process, and the job page refuses a save that would change it.
 */

async function tablet() {
  const key = await statusKey(uniq("Tablet app"), true);
  expect(key).toMatch(/^gzcut_/);
  return withKey(key);
}

const state = (k: Awaited<ReturnType<typeof withKey>>, data: object) => k.put("/api/v1/sheets/state", { data });

test.describe("marking sheets", () => {
  test("cutting → cut → waiting, with who and when; the job is cut when every sheet is", async () => {
    const o = await order();
    const k = await tablet();
    const a = await admin();

    const begun = await json(await ok(await state(k, { file: o.files[0], state: "cutting", by: "Operator 1" })));
    expect(begun).toMatchObject({ job: o.jobId, sheet: 1, isCut: false, seconds: 3600 });
    expect(begun.startedBy).toMatch(/^Operator 1 \(.+\)$/);   // the key's app name in brackets
    expect(begun.startedAt).toBeTruthy();

    const cut1 = await json(await ok(await state(k, { file: o.files[0], state: "cut", by: "Operator 1" })));
    expect(cut1.isCut).toBe(true);
    expect((await json(await a.get(`/api/jobs/${o.jobId}`))).status, "one sheet of two: not cut yet").not.toBe("cut");

    await ok(await state(k, { file: o.files[1], state: "cut" }));
    expect((await json(await a.get(`/api/jobs/${o.jobId}`))).status).toBe("cut");

    await ok(await state(k, { file: o.files[1], state: "waiting" }));
    expect((await json(await a.get(`/api/jobs/${o.jobId}`))).status).not.toBe("cut");
    const rows = await json<any[]>(await a.get(`/api/jobs/${o.jobId}/sent`));
    expect(rows.find((r) => r.sheet === 2).cutAt).toBeNull();
    expect(rows.find((r) => r.sheet === 1).cutAt).toBeTruthy();
  });

  test("asking twice changes nothing (the first operator stays)", async () => {
    const o = await order();
    const k = await tablet();
    const first = await json(await ok(await state(k, { file: o.files[0], state: "cut", by: "Operator 1" })));
    const again = await json(await ok(await state(k, { file: o.files[0], state: "cut", by: "Operator 2" })));
    expect(again.cutBy).toBe(first.cutBy);
    expect(again.cutAt).toBe(first.cutAt);
  });

  test("file names: any capitals; a part of a name, an unknown file, a blank: refused", async () => {
    const o = await order();
    const k = await tablet();
    expect((await state(k, { file: o.files[0].toLowerCase(), state: "cutting" })).status()).toBe(200);
    expect((await state(k, { file: o.files[0].slice(1), state: "cut" })).status()).toBe(404);
    expect((await state(k, { file: "NOPE_1.CNC", state: "cut" })).status()).toBe(404);
    expect((await state(k, { file: " ", state: "cut" })).status()).toBe(400);
    expect((await state(k, { file: o.files[0], state: "later" })).status()).toBe(400);
    expect((await state(k, { file: o.files[0] })).status()).toBe(400);
    expect((await state(k, {})).status()).toBe(400);
  });

  test("two jobs wrote a program of the same name: 409 without job, the right one with job and sheet", async () => {
    const a = await order(), b = await order();
    const same = `SAME${Date.now() % 100000}_1.CNC`;
    await ok(await sent(a.jobId, [{ sheet: 1, file: same, parts: { [a.ids[0]]: 2 } }], { all: false }));
    await ok(await sent(b.jobId, [{ sheet: 1, file: same, parts: { [b.ids[0]]: 2 } }], { all: false, machine: "plasma" }));
    const k = await tablet();
    const r = await state(k, { file: same, state: "cut" });
    test.info().annotations.push({ type: "same name", description: `without job → ${r.status()} (409 when the machines differ; on one machine the last written counts)` });
    expect([200, 409]).toContain(r.status());
    const right = await json(await ok(await state(k, { file: same, job: b.jobId, sheet: 1, state: "cut" })));
    expect(right.job).toBe(b.jobId);
  });

  test("a sheet with two programs (A, B): being cut from the first, cut with the last; waitsFor till then", async () => {
    const o = await order();
    const files = [`${o.jobName}_1A.CNC`, `${o.jobName}_1B.CNC`];
    // one item per sheet; its programs comma separated (as Post process records an A / B sheet)
    await ok(await sent(o.jobId, [{ sheet: 1, file: files.join(","), parts: { [o.ids[0]]: 2, [o.ids[1]]: 1 } }], { all: false }));
    const k = await tablet();
    const first = await json(await ok(await state(k, { file: files[0], state: "cut" })));
    expect(first.isCut).toBe(false);
    expect(first.waitsFor).toBeTruthy();
    const last = await json(await ok(await state(k, { file: files[1], state: "cut" })));
    expect(last.isCut).toBe(true);
  });

  test("the operator's mark shows in GNEZDO with the app's name (Job search)", async ({ page }) => {
    const o = await order();
    const k = await tablet();
    await ok(await state(k, { file: o.files[0], state: "cutting", by: "Operator 7" }));
    await signInPage(page);
    await page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
    await jobSearch(page).fill(o.jobName);
    await page.getByText(o.jobName).first().click();
    await expect(page.getByText(/being cut since/i).first()).toBeVisible();
    await expect(page.getByText(/Operator 7/).first()).toBeVisible();
  });
});

test.describe("a sheet being cut is locked", () => {
  async function save(jobId: string, sheets: string[][]) {
    const a = await admin();
    const was = await json(await a.get(`/api/jobs/${jobId}`));
    const partsInNest = [...new Set(sheets.flat())];
    return a.put(`/api/jobs/${jobId}`, {
      data: {
        name: was.name, machine: "laser", stock: [], modifiedBy: "E2E", baseModifiedAt: was.modifiedAt,
        parts: partsInNest.map((partId, i) => ({ partId, qty: sheets.flat().filter((x) => x === partId).length, qtyMax: 99, no: i + 1 })),
        nest: nestOf(sheets),
      },
    });
  }

  test("a save that changes, removes or renumbers a sheet being cut: 422; another sheet may change", async () => {
    const o = await order();
    const k = await tablet();
    await ok(await state(k, { file: o.files[0], state: "cutting" }));
    // sheet 1 changed (one part less): refused
    expect((await save(o.jobId, [[o.ids[0], o.ids[1]], [o.ids[2], o.ids[2]]])).status()).toBe(422);
    // sheet 1 removed: refused
    expect((await save(o.jobId, [[o.ids[2], o.ids[2]]])).status()).toBe(422);
    // sheets swapped (renumbered): refused
    expect((await save(o.jobId, [[o.ids[2], o.ids[2]], [o.ids[0], o.ids[0], o.ids[1]]])).status()).toBe(422);
    // sheet 2 changed, sheet 1 as it was: allowed
    expect((await save(o.jobId, [[o.ids[0], o.ids[0], o.ids[1]], [o.ids[2]]])).status()).toBe(200);
  });

  test("waiting again, or the office's 'not begun' (DELETE …/start), frees it", async () => {
    const o = await order();
    const k = await tablet();
    const a = await admin();
    await ok(await state(k, { file: o.files[0], state: "cutting" }));
    await ok(await state(k, { file: o.files[0], state: "waiting" }));
    expect((await save(o.jobId, [[o.ids[0]], [o.ids[2], o.ids[2]]])).status()).toBe(200);
    await ok(await state(k, { file: o.files[1], state: "cutting" }));
    await ok(await a.delete(`/api/jobs/${o.jobId}/sheets/2/start`), 204);
    expect((await save(o.jobId, [[o.ids[0]], [o.ids[2]]])).status()).toBe(200);
  });

  test("post processing every sheet keeps the one being cut; 'not cut' for the job and deleting jobs leave it", async () => {
    const o = await order();
    const k = await tablet();
    const a = await admin();
    await ok(await state(k, { file: o.files[0], state: "cutting", by: "Op" }));
    await ok(await sent(o.jobId, [], { all: true }));
    const rows = await json<any[]>(await a.get(`/api/jobs/${o.jobId}/sent`));
    expect(rows.map((r) => r.file)).toContain(o.files[0]);
    await ok(await a.put(`/api/jobs/${o.jobId}/cut`, { data: { cut: false } }));
    expect((await json<any[]>(await a.get(`/api/jobs/${o.jobId}/sent`))).find((r) => r.file === o.files[0]).startedAt).toBeTruthy();
    const del = await json(await ok(await a.post("/api/admin/jobs/delete", { data: { ids: [o.jobId] } })));
    expect(del.deleted).toEqual([]);
    expect(JSON.stringify(del.open)).toMatch(/being cut/);
  });

  test("the job page tells the person why a save is refused (not a bare error)", async ({ page }) => {
    const o = await order();
    const k = await tablet();
    await ok(await state(k, { file: o.files[0], state: "cutting", by: "Operator 3" }));
    await signInPage(page);
    await page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
    await jobSearch(page).fill(o.jobName);
    await page.getByText(o.jobName).first().dblclick();
    await page.getByRole("button", { name: "MANUAL NEST" }).first().click();
    // move a part on sheet 1, then save
    const sheet1 = page.locator('svg[aria-label="Sheet 1"] .mn-part').first();
    const box = await sheet1.boundingBox();
    if (box) { await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 40, { steps: 5 }); await page.mouse.up(); }
    await page.keyboard.press("Control+s");
    await expect(page.getByText(/being cut|locked|Operator 3/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test("odd things a tablet could send: wrong types, long text, script in 'by', many at once", async () => {
    const o = await order();
    const k = await tablet();
    for (const data of [
      { file: o.files[0], state: "CUT" }, { file: o.files[0], state: "cut", job: "abc", sheet: -1 }, { file: o.files[0], state: "cut", sheet: 99 },
      { file: o.files[0], state: "cut", by: "<img src=x onerror=alert(1)>" }, { file: o.files[0], state: "cut", by: "x".repeat(5000) },
      { file: 12345, state: "cut" }, { file: [o.files[0]], state: "cut" }, { file: o.files[0], state: null },
    ]) {
      const r = await state(k, data);
      expect(r.status(), JSON.stringify(data).slice(0, 80)).toBeLessThan(500);
    }
    // 20 at once on the same sheet: no 500, one record
    const many = await Promise.all(Array.from({ length: 20 }, (_, i) => state(k, { file: o.files[1], state: i % 2 ? "cut" : "cutting", by: `Op ${i}` })));
    expect(many.every((r) => r.status() < 500)).toBe(true);
    const a = await admin();
    expect((await json<any[]>(await a.get(`/api/jobs/${o.jobId}/sent`))).filter((r) => r.sheet === 2)).toHaveLength(1);
  });

  test("the 'by' name with a script in it is shown as text, not run", async ({ page }) => {
    const o = await order();
    const k = await tablet();
    await ok(await state(k, { file: o.files[0], state: "cutting", by: "<img src=x onerror=window.__xss=1>" }));
    await signInPage(page);
    await page.locator("button.rail-btn", { hasText: "Jobs" }).first().click();
    await jobSearch(page).fill(o.jobName);
    await page.getByText(o.jobName).first().click();
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
  });
});
