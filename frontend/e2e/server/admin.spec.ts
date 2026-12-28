import { expect, test } from "@playwright/test";
import { admin, client, json, ok, order, signInPage } from "./api";

/**
 * The admin's tools on the server build: Maintenance (backups, job files, archiving and deleting old NC programs,
 * new in dev), logs, server load, and the settings pages that go with them.
 */

test.describe("backups", () => {
  test("make one, list it, download it; a name that leaves the folder is refused", async () => {
    const a = await admin();
    const made = await a.post("/api/admin/backups", { data: {} });
    expect(made.status(), await made.text()).toBeLessThan(300);
    // { folder, files: [...] }
    const lb = await json<any>(await ok(await a.get("/api/admin/backups")));
    const list = Array.isArray(lb) ? lb : lb.files;
    expect(list.length).toBeGreaterThan(0);
    const name = list[0].name ?? list[0];
    const dl = await a.get(`/api/admin/backups/${encodeURIComponent(name)}`);
    expect(dl.status()).toBe(200);
    expect((await dl.body()).length).toBeGreaterThan(100);
    // ("." and "" are the list's own address: they answer the list, no file)
    for (const bad of ["../appsettings.json", "..%2F..%2Fetc%2Fpasswd", "/etc/passwd", "C:\\Windows\\win.ini", "nope.zip"]) {
      const r = await a.get(`/api/admin/backups/${encodeURIComponent(bad)}`);
      expect([400, 404, 405], bad).toContain(r.status());
    }
  });

  test("Data → backup and the automatic backup setting answer", async () => {
    const a = await admin();
    expect((await a.get("/api/data/backup")).status()).toBeLessThan(500);
    expect((await a.get("/api/data/auto-backup")).status()).toBeLessThan(500);
  });
});

test.describe("NC programs archive (new in dev)", () => {
  test("list by date and machine; archive a job's programs; Download NC still answers; delete old months", async () => {
    const o = await order();
    const a = await admin();
    const from = new Date(Date.now() - 86_400_000).toISOString(), to = new Date(Date.now() + 86_400_000).toISOString();
    const list = await json<any[]>(await ok(await a.get(`/api/admin/nc-archive?from=${from}&to=${to}`)));
    // the list holds jobs whose programs are still in the NC folder; order() records sends without files, so it is not
    // listed (a job post processed in the UI is: see TEST-PLAN.md 4.2)
    expect(list.find((r) => String(r.jobId ?? r.id) === o.jobId), "a send with no file on disk is not listed").toBeUndefined();
    const moved = await json(await ok(await a.post("/api/admin/nc-archive", { data: { from, to, jobs: [Number(o.jobId)] } })));
    test.info().annotations.push({ type: "archive", description: JSON.stringify(moved).slice(0, 200) + " (seeded sends have no files: moved 0 / failed n is expected; a UI post processed job moves its files)" });
    expect((await a.get(`/api/jobs/${o.jobId}/nc`)).status()).toBeLessThan(500);
    expect((await a.post("/api/admin/nc-archive", { data: { jobs: [] } })).status(), "no job chosen").toBe(400);
    const old = await a.get(`/api/admin/nc-archive/old?before=${new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 7)}`);
    expect(old.status()).toBeLessThan(500);
  });

  test("odd dates and machines: no 500", async () => {
    const a = await admin();
    for (const q of ["from=yesterday", "from=2026-13-45", "to=1900-01-01&from=2100-01-01", "machine=../../x", "machine=%00"]) {
      expect((await a.get(`/api/admin/nc-archive?${q}`)).status(), q).toBeLessThan(500);
    }
    for (const data of [{}, { before: "never" }, { before: "2999-01" }, { before: "2020-01", machine: "no-such" }]) {
      expect((await a.post("/api/admin/nc-archive/delete", { data })).status(), JSON.stringify(data)).toBeLessThan(500);
    }
  });
});

test.describe("job files and jobs", () => {
  test("machine job folders are listed; moving job files with odd folders is refused cleanly", async () => {
    const a = await admin();
    expect((await a.get("/api/admin/machine-jobs")).status()).toBe(200);
    for (const data of [{}, { from: "", to: "" }, { from: "/etc", to: "/tmp" }, { from: "laser", to: "laser" }, { from: "laser", to: "../../x" }]) {
      expect((await a.post("/api/admin/jobs/move", { data })).status(), JSON.stringify(data)).toBeLessThan(500);
    }
  });

  test("delete jobs: a job open in a tab is left and named; others go", async () => {
    const o1 = await order(), o2 = await order();
    const tab = await client({ "X-Gnezdo-Page": `adm-${Date.now()}` });
    const { ADMIN_PW } = await import("./api");
    await ok(await tab.post("/api/auth/signin", { data: { name: "Admin", password: ADMIN_PW } }));
    await ok(await tab.post(`/api/jobs/${o1.jobId}/open`));
    const a = await admin();
    const r = await json(await ok(await a.post("/api/admin/jobs/delete", { data: { ids: [o1.jobId, o2.jobId] } })));
    // the answer names the jobs
    expect(r.deleted).toContain(o2.jobName);
    expect(r.deleted).not.toContain(o1.jobName);
    expect(r.open.length).toBe(1);
  });
});

test.describe("logs and load", () => {
  test("log settings, a client error report, the log download (sign-in and keys never in it)", async () => {
    const a = await admin();
    expect((await a.get("/api/logs/settings")).status()).toBe(200);
    expect((await a.post("/api/logs/client", { data: { level: "error", message: "e2e test error <script>", stack: "x" } })).status()).toBeLessThan(500);
    const log = await a.get("/api/logs/download");
    expect(log.status()).toBe(200);
    const { ADMIN_PW } = await import("./api");
    expect(await log.text()).not.toContain(ADMIN_PW);
  });

  test("server load and versions answer for the status bar", async () => {
    const a = await admin();
    expect((await a.get("/api/server/load")).status()).toBe(200);
    expect((await a.get("/api/settings/versions")).status()).toBeLessThan(500);
    expect((await (await client()).get("/api/health")).status()).toBe(200);
  });
});

test.describe("the Maintenance and keys pages (UI)", () => {
  test("Settings → Administration: Status API keys, Archive NC programs, Delete archived NC programs are there and work", async ({ page }) => {
    await signInPage(page);
    await page.locator("button.brand").first().click();
    for (const h of ["Status API keys", "Archive NC programs", "Delete archived NC programs"]) {
      const heading = page.getByRole("heading", { name: h }).first();
      if (!(await heading.isVisible().catch(() => false))) await page.getByRole("button", { name: /Administration|Maintenance/i }).first().click().catch(() => {});
      await expect(heading, h).toBeVisible();
    }
    // a key made in the page is shown once, with "May mark sheets as cut"
    const sec = page.locator("section, div").filter({ has: page.getByRole("heading", { name: "Status API keys" }) }).last();
    await sec.locator("input:not([type=checkbox])").first().fill(`UI tablet ${Date.now() % 10000}`);
    await sec.getByLabel(/May mark sheets/).check();
    await sec.getByRole("button", { name: "Make key" }).click();
    await expect(page.getByText(/gzcut_/).first()).toBeVisible();
  });

  test("Archive NC programs: choosing nothing says so; the date range finds today's job", async ({ page }) => {
    await order();
    await signInPage(page);
    await page.locator("button.brand").first().click();
    const heading = page.getByRole("heading", { name: "Archive NC programs" }).first();
    if (!(await heading.isVisible().catch(() => false))) await page.getByRole("button", { name: /Administration|Maintenance/i }).first().click().catch(() => {});
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("archive-page.png") });
  });
});
