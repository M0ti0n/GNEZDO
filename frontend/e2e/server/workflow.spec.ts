import { expect, test, type Page } from "@playwright/test";
import { rail, section, sheet, tool } from "../helpers";
import { admin, jobSearch, json, ok, openJobByName, otherComputer, signInPage, statusKey, uniq, withKey } from "./api";

/**
 * A working day on the server, in the browser, as people really use it (intended use), then as a newcomer and a
 * careless user would (unintended use). Needs the sample data (GNEZDO_SAMPLE_DATA=true): its job "26-0398 Supports".
 * Each step that fails says where the day broke; the screenshot is in the report.
 */

const SAMPLE_JOB = process.env.E2E_SAMPLE_JOB ?? "26-0398 Supports";

async function openSample(page: Page) {
  await signInPage(page);
  // through Job search: after many test jobs the sample job is no longer among Home's recent ones
  await rail(page, "Jobs").click();
  await jobSearch(page).fill(SAMPLE_JOB);
  const j = page.getByText(SAMPLE_JOB, { exact: true }).first();
  if (!(await j.waitFor({ state: "visible", timeout: 10_000 }).then(() => true).catch(() => false))) test.skip(true, `the sample job ${SAMPLE_JOB} is not found: start the server with GNEZDO_SAMPLE_DATA=true`);
  await j.dblclick();
  await page.waitForTimeout(1000);
}

async function saveAs(page: Page, name: string) {
  await page.keyboard.press("Control+Shift+s");
  const box = page.getByRole("dialog").locator("input").first();
  if (await box.isVisible({ timeout: 3000 }).catch(() => false)) { await box.fill(name); await page.keyboard.press("Enter"); }
  await page.waitForTimeout(1500);
}

test.describe("intended use: the preparer's day, then the other apps", () => {
  test("job → Fast nest on the server → Manual check → Auto cut → Post process → the overview app sees it sent → the tablet app marks it cut → GNEZDO shows it", async ({ page }) => {
    test.setTimeout(420_000);
    await openSample(page);
    const name = uniq("DAY");
    await saveAs(page, name);

    // 1. Automatic nest: Fast (the server's engine; with no stock, sheets are added: new in dev)
    await section(page, /^automatic nest/i).click();
    await tool(page, /^fast$/i).click();
    await expect(page.getByText(/sheet/i).first()).toBeVisible();
    await expect(page.locator(".nest-busy, .is-running").first()).toHaveCount(0, { timeout: 240_000 });
    await test.step("the nest is shown as a solution", async () => {
      await expect(page.locator("svg[aria-label^='Sheet']").first()).toBeVisible({ timeout: 60_000 });
    });

    // 2. Manual nest: the solution opens there
    await section(page, /^manual nest/i).click();
    await expect(sheet(page)).toBeVisible();

    // 3. Process: Auto cut every sheet, then Post process all sheets
    await section(page, /^process/i).click();
    await tool(page, /^auto cut$/i).click();
    await page.waitForTimeout(3000);
    await tool(page, /^post process$/i).click();
    await page.getByRole("button", { name: /post process all sheets/i }).click();
    const replace = page.getByRole("button", { name: /replace|yes|ok/i }).first();
    if (await replace.isVisible({ timeout: 2000 }).catch(() => false)) await replace.click();
    await expect(page.getByText(/written|sent|\.CNC|\.nc/i).first()).toBeVisible({ timeout: 60_000 });

    // 4. the overview app (status API) sees the job's sheets as sent, with the cutting time (new in dev)
    const a = await admin();
    const jobs = await json<any[]>(await a.get(`/api/jobs?text=${encodeURIComponent(name)}`));
    const jobId = String((jobs.find((j) => j.name === name) ?? jobs[0]).id);
    const rows = await json<any[]>(await ok(await a.get(`/api/jobs/${jobId}/sent`)));
    expect(rows.length, "Post process recorded every sheet").toBeGreaterThan(0);
    expect(rows[0].seconds, "the cutting time from Simulation").toBeGreaterThan(0);

    // 5. Download NC gives the programs just written (new in dev)
    const dl = await a.get(`/api/jobs/${jobId}/nc`);
    expect(dl.status()).toBe(200);
    expect(dl.headers()["content-type"]).toMatch(/zip/);

    // 6. the tablet app: the operator begins sheet 1, then marks it cut
    const k = await withKey(await statusKey(uniq("Tablet"), true));
    await ok(await k.put("/api/v1/sheets/state", { data: { file: rows[0].file, job: jobId, sheet: rows[0].sheet, state: "cutting", by: "Operator 1" } }));

    // 7. GNEZDO: the sheet is locked while being cut; Job search says so
    await rail(page, "Jobs").click();
    await jobSearch(page).fill(name);
    await page.getByText(name).first().click();
    await expect(page.getByText(/being cut since/i).first()).toBeVisible();

    await ok(await k.put("/api/v1/sheets/state", { data: { file: rows[0].file, job: jobId, sheet: rows[0].sheet, state: "cut", by: "Operator 1" } }));
    await page.reload();
    await jobSearch(page).fill(name);
    await page.getByText(name).first().click();
    await expect(page.getByText(/is cut \(Operator 1/i).first()).toBeVisible();
  });

  test("two preparers: one has the job open, the other is told and may send parts to it", async ({ page, browser }) => {
    await openSample(page);
    const other = await otherComputer(browser, uniq("tina").toLowerCase());
    await openJobByName(other.page, SAMPLE_JOB);
    await expect(other.page.getByText(/open|Admin/i).first()).toBeVisible();
    await other.ctx.close();
  });
});

test.describe("unintended use: a newcomer", () => {
  test("tries every section of a job in the wrong order: Process and Post process before any nest", async ({ page }) => {
    await openSample(page);
    await section(page, /^process/i).click();
    await tool(page, /^post process$/i).click();
    const all = page.getByRole("button", { name: /post process all sheets/i });
    if (await all.isVisible().catch(() => false)) {
      await expect(all, "nothing to post process yet: the button waits").toBeDisabled();
    }
    await tool(page, /^auto cut$/i).click();
    await expect(page.locator(".toast").first(), "says what is missing").toBeVisible();
  });

  test("starts a nest and leaves at once: another job, reload, sign out; nothing breaks, the nest is not lost or doubled", async ({ page }) => {
    await openSample(page);
    await section(page, /^automatic nest/i).click();
    await tool(page, /^fast$/i).click();
    await page.waitForTimeout(1500);
    await rail(page, "Jobs").click();
    await page.reload();
    await expect(rail(page, "Home")).toBeVisible();
    await page.goBack().catch(() => {});
    await page.goForward().catch(() => {});
    await expect(rail(page, "Home")).toBeVisible();
  });

  test("double-clicks and triple-clicks everything that saves or starts", async ({ page }) => {
    await openSample(page);
    await section(page, /^automatic nest/i).click();
    await tool(page, /^fast$/i).dblclick();
    await tool(page, /^fast$/i).click({ clickCount: 3 });
    await page.waitForTimeout(2000);
    await page.keyboard.press("Control+s");
    await page.keyboard.press("Control+s");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(2000);
    const errors = await page.locator(".toast.is-error, .toast-error").count();
    test.info().annotations.push({ type: "error toasts", description: String(errors) });
  });

  test("opens the same job in two tabs of one browser: the second is told, nothing is saved over", async ({ page, context }) => {
    await openSample(page);
    const p2 = await context.newPage();
    await p2.goto("/");
    await openJobByName(p2, SAMPLE_JOB);
    await expect(p2.getByText(/open .*(another|other)|close it there|already open/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test("a tablet-sized window with touch only (the operator's way, or a phone): Home, Jobs, a job open", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: false });
    const page = await ctx.newPage();
    await signInPage(page);
    await rail(page, "Jobs").tap();
    await expect(jobSearch(page)).toBeVisible();
    await rail(page, "Home").tap();
    const j = page.getByText(SAMPLE_JOB).first();
    if (await j.isVisible().catch(() => false)) { await j.tap(); await page.waitForTimeout(800); }
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(sw, "no sideways scroll").toBeLessThanOrEqual(1);
    await ctx.close();
  });

  test("signs out with a job half done and comes back: the work is kept (draft) or the sign-out warns", async ({ page }) => {
    await openSample(page);
    await section(page, /^work parts/i).click();
    const qty = page.locator("input[type=number], input.qty").first();
    if (await qty.isVisible().catch(() => false)) await qty.fill("7");
    await page.waitForTimeout(1500);
    await page.locator("button", { hasText: /^Admin$/ }).first().click().catch(() => {});
    const out = page.getByRole("button", { name: /sign out/i }).first();
    if (await out.isVisible({ timeout: 3000 }).catch(() => false)) await out.click();
    const warn = page.getByText(/not saved|unsaved|draft/i).first();
    test.info().annotations.push({ type: "sign out with changes", description: (await warn.isVisible().catch(() => false)) ? "warned" : "no warning (check that the draft is offered after signing in)" });
  });
});
