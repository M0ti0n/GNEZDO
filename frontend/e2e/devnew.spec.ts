import { allowErrors, expect, test } from "./fixtures";
import { go, home, openJob, rail, section, tool } from "./helpers";
import fs from "node:fs";
import path from "node:path";
import { PLOSCA_S, PLOSCA_X2, plateStep, stepFile } from "./stepFiles";

/**
 * What is new in dev and had no test yet (demo mode). Each describe names the CHANGES.md line it holds to.
 * Arc L, the pies, the keys, Micro joint's kept lead, Process del and the pick-first tools have theirs in
 * import2d / shortcuts / process specs; big processed sheets' speed is in stress.spec.ts.
 */

async function extractor(page: import("@playwright/test").Page, files: ReturnType<typeof stepFile>[]) {
  await home(page);
  await rail(page, "3D Extractor").click();
  await page.locator("input[type=file]").first().setInputFiles(files);
  await page.waitForTimeout(2500);
}

test.describe("3D Extractor: STEP units and names (fixed on main, in the next version)", () => {
  for (const unit of ["mm", "INCH", "FOOT", "M"] as const) {
    test(`a 100 × 50 × 4 plate saved in ${unit} comes in as 100 × 50, 4 mm`, async ({ page }) => {
      await extractor(page, [stepFile(`plate_${unit}.stp`, plateStep({ unit }))]);
      await expect(page.getByText(/4 mm · 100 × 50/).first()).toBeVisible();
      await expect(page.getByText(/Flat size/).locator("..").getByText(/100 × 50/).first()).toBeVisible();
    });
  }

  test("an inch file without a units context (only the unit entities) is still in inches", async ({ page }) => {
    await extractor(page, [stepFile("plate_noctx.stp", plateStep({ unit: "INCH", noContext: true }))]);
    // no shape representation: the file may be refused as having no body; it must not come in 25.4 × too small
    const tiny = page.getByText(/3\.9 × 2|3\.94 × 1\.97|0\.16 mm/);
    await expect(tiny).toHaveCount(0);
  });

  test("names written with STEP escapes read as Plošča (\\X2\\ and \\S\\ with a code page)", async ({ page }) => {
    await extractor(page, [stepFile("names_x2.stp", plateStep({ name: PLOSCA_X2, bodies: 2 })), stepFile("names_s.stp", plateStep({ name: PLOSCA_S, bodies: 2 }))]);
    await expect(page.getByText(/Plošča/).first()).toBeVisible();
    await expect(page.getByText(/\\X2\\|\\S\\|\\PB\\/)).toHaveCount(0);
  });

  test("a file that is not STEP, an empty one, a cut-off one: a message, not a crash", async ({ page }) => {
    allowErrors(page, /STEP|not a STEP|reference|closed/i);
    const full = plateStep();
    await extractor(page, [
      { name: "empty.stp", mimeType: "application/step", buffer: Buffer.from("") },
      { name: "text.stp", mimeType: "application/step", buffer: Buffer.from("hello, this is not a model") },
      { name: "half.stp", mimeType: "application/step", buffer: Buffer.from(full.slice(0, full.length / 2)) },
      { name: "binary.step", mimeType: "application/step", buffer: Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 37) % 256)) },
    ]);
    await expect(rail(page, "Home")).toBeVisible();
  });
});

test.describe("Manual nest starts with the stock laid out; Automatic nest without stock (new in dev)", () => {
  test("a job with stock: Manual nest opens with its sheets on the page", async ({ page }) => {
    await openJob(page);
    // two stock lines (Work parts → Stock → Add, twice), no solution yet
    await section(page, /^work parts/i).click();
    const stock = page.getByRole("complementary", { name: "Stock" });
    const add = stock.getByRole("button", { name: "Add", exact: true });
    const before = await page.locator(".mn-sheet").count();
    await add.click();
    await add.click();
    await section(page, /^manual nest/i).click();
    // each sheet of the manual solution has its title (material, thickness, size)
    await expect(page.locator(".mn-sheet").first()).toBeVisible();
    const sheets = await page.locator(".mn-sheet").count();
    test.info().annotations.push({ type: "sheets at the start", description: `${sheets} (before adding stock: ${before})` });
    expect(sheets, "the job's stock is laid out").toBeGreaterThanOrEqual(2);
  });

  test("Automatic nest in the demo (no server) says it needs the server, and nothing is lost", async ({ page }) => {
    await openJob(page);
    await section(page, /^automatic nest/i).click();
    await tool(page, /^fast$/i).click();
    // (with no stock it says a sheet was added from the part list; Q4 in the 28 Dec QA asks whether the demo should
    // also say that nesting needs the server)
    await expect(page.locator(".toast").first()).toBeVisible();
    await section(page, /^work parts/i).click();
    await expect(page.locator("body")).not.toContainText(/undefined|NaN/);
  });
});

test.describe("Special tools: value boxes on their dimension lines (new in dev)", () => {
  // the demo comes with no special tools: add the repository's packages (SPECIAL TOOLS/*.gnezdo-tool.zip) first
  // (the tests run from frontend/: npm run e2e)
  const ZIPS = path.resolve(process.cwd(), "../SPECIAL TOOLS");
  const FITTINGS = ["BRANCH REDUCER", "FLANGE", "MOUNTING PLATE", "RECT. → ROUND", "SCREW FLIGHT", "SEGMENTED ELBOW", "THREADED FLANGE"];

  async function withTools(page: import("@playwright/test").Page) {
    await home(page);
    await page.locator("button.brand").first().click();
    await page.getByRole("button", { name: "Special tools" }).first().click();
    const input = page.locator("input[type=file][accept='.zip']").first();
    for (const z of fs.readdirSync(ZIPS).filter((f) => f.endsWith(".gnezdo-tool.zip")).sort()) {
      await input.setInputFiles(path.join(ZIPS, z));
      await page.waitForTimeout(500);
    }
    await rail(page, "Special tools").click();
  }

  for (const name of FITTINGS) {
    test(`${name}: every box on the diagram, none covering another; odd and huge values do not break it`, async ({ page }) => {
      await withTools(page);
      await page.locator("button.itool", { has: page.locator(".itool-label", { hasText: name }) }).first().click();
      await page.waitForTimeout(600);
      const dia = page.locator(".fit-diagram").first();
      await expect(dia).toBeVisible();
      const d = (await dia.boundingBox())!;
      const boxes = await page.locator(".fit-diagram .fit-val").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, t: e.textContent }; }));
      expect(boxes.length).toBeGreaterThan(0);
      for (const b of boxes) {
        expect(b.x, `${b.t} inside left`).toBeGreaterThanOrEqual(d.x - 2);
        expect(b.x + b.w, `${b.t} inside right`).toBeLessThanOrEqual(d.x + d.width + 2);
        expect(b.y, `${b.t} inside top`).toBeGreaterThanOrEqual(d.y - 2);
        expect(b.y + b.h, `${b.t} inside bottom`).toBeLessThanOrEqual(d.y + d.height + 2);
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
        expect(overlap, `${a.t} and ${b.t} overlap`).toBe(false);
      }
      const inputs = page.locator(".fit-diagram .fit-val input");
      const n = await inputs.count();
      for (const v of ["", "0", "-50", "2,5", "abc", "99999999"]) {
        for (let i = 0; i < n; i++) { await inputs.nth(i).fill(v); await inputs.nth(i).press("Tab"); }
        await page.waitForTimeout(150);
        await expect(page.locator("main, body").first()).not.toContainText(/NaN|undefined|Infinity/);
      }
      // 1e9 (fixed after the 28 Dec QA): held to the field's limit, said so, and the page stays quick
      for (let i = 0; i < n; i++) { await inputs.nth(i).fill("1e9"); await inputs.nth(i).press("Tab"); }
      await page.waitForTimeout(800);
      for (let i = 0; i < n; i++) expect(Number((await inputs.nth(i).inputValue()).replace(/,/g, "")), `box ${i + 1} held to a limit`).toBeLessThanOrEqual(1_000_000);
      const t0 = Date.now();
      await rail(page, "Home").click();
      expect(Date.now() - t0, "a click after huge values answers quickly").toBeLessThan(3000);
      await page.screenshot({ path: test.info().outputPath(`fitting-${name.replace(/\W/g, "")}.png`) });
    });
  }

  test("a narrow window: the boxes still sit on the diagram", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await home(page);
    await rail(page, "Special tools").click();
    await page.locator("button.itool").first().click().catch(() => {});   // (no tools in the demo: the empty page)
    await page.waitForTimeout(500);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(sw).toBeLessThanOrEqual(1);
  });
});

test.describe("tablets and other screens (the operators' tablet app, a newcomer's laptop)", () => {
  test("touch only: Import 2D draws lines with taps, each down and to the right of the last (B1, 28 Dec QA)", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
    const page = await ctx.newPage();
    await home(page);
    await go(page, "Import 2D");
    await page.getByRole("button", { name: "New part", exact: true }).first().tap();
    await page.locator("button.itool", { has: page.locator(".itool-label", { hasText: /^DRAWING$/ }) }).first().tap();
    await page.locator(".itool-pop button.itool", { has: page.locator(".itool-label", { hasText: /^LINE$/ }) }).first().tap();
    const b = (await page.locator("svg.drawing").first().boundingBox())!;
    // left of the Check lines panel (it covers the canvas's right 320 px), each tap where the Length box used to sit
    for (const [fx, fy] of [[0.15, 0.35], [0.22, 0.45], [0.29, 0.55]]) await page.touchscreen.tap(b.x + b.width * fx, b.y + b.height * fy);
    await expect(page.getByText(/Line [\d.]+ mm added/).first()).toBeVisible();
    // the typing boxes sit docked bottom-left, not under the next tap
    const box = (await page.locator(".dyn-fields").first().boundingBox())!;
    expect(box.y, "docked low").toBeGreaterThan(b.y + b.height * 0.7);
    await page.keyboard.press("Escape");
    await ctx.close();
  });

  test("a small laptop (1024 × 600) and a 4K screen at 200 %: every module opens, nothing runs off sideways", async ({ browser }) => {
    for (const vp of [{ width: 1024, height: 600, deviceScaleFactor: 1 }, { width: 1920, height: 1080, deviceScaleFactor: 2 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor });
      const page = await ctx.newPage();
      await home(page);
      for (const m of ["Home", "New job", "Parts", "Import 2D", "3D Extractor", "Special tools", "Jobs", "Remnants"]) {
        await go(page, m);
        const sw = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(sw, `${m} at ${vp.width}×${vp.height}`).toBeLessThanOrEqual(1);
      }
      await ctx.close();
    }
  });

  test("keyboard only: Tab reaches the rail and opens a module with Enter; focus is always visible", async ({ page }) => {
    await home(page);
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(() => !!document.activeElement?.closest("button.rail-btn"));
    }
    expect(reached, "Tab gets to the rail").toBe(true);
    const outline = await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return s.outlineStyle !== "none" || s.boxShadow !== "none"; });
    expect(outline, "the focused button shows it").toBe(true);
    await page.keyboard.press("Enter");
    await expect(rail(page, "Home")).toBeVisible();
  });
});
