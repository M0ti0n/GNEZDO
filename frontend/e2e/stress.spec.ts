import { test, expect } from "./fixtures";
import { autoCutSheet, dropPart, fillGrid, frameTime, go, home, importCanvas, manualWithSheet, newPart, openJob, partIds, rail, rng, sheet } from "./helpers";

// Breaking points: random input (monkey tests, seeded: the seed is printed to repeat a run), a big processed
// sheet's speed, garbage in the browser's storage, long sessions.

// the runner and its worker each read Date.now(), so the titles (with the seed) did not match and
// the monkey tests never ran ("0ms"); the first reading is kept in the environment, which the workers inherit.
const SEED = Number(process.env.E2E_SEED ?? (process.env.E2E_SEED = String(Date.now() % 100000)));

/** Random clicks, drags, wheel turns and keys inside an area; stays off the rail (no navigation). */
async function monkey(page: import("@playwright/test").Page, area: { x: number; y: number; width: number; height: number }, steps: number, seed: number) {
  const r = rng(seed);
  const keys = ["Escape", "Enter", "Delete", "Backspace", "Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Control+z", "Control+y",
    "a", "c", "d", "e", "f", "g", "l", "m", "n", "o", "r", "t", "x", "1", "2", "3", "4", "5", "6", "Shift+A", "0", "5", "."];
  for (let i = 0; i < steps; i++) {
    const x = area.x + r() * area.width, y = area.y + r() * area.height;
    const what = r();
    if (what < 0.35) await page.mouse.click(x, y);
    else if (what < 0.45) await page.mouse.click(x, y, { button: "right" });
    else if (what < 0.55) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + (r() - 0.5) * 300, y + (r() - 0.5) * 300, { steps: 3 }); await page.mouse.up(); }
    else if (what < 0.65) { await page.mouse.move(x, y); await page.mouse.wheel(0, (r() - 0.5) * 1200); }
    else if (what < 0.7) await page.mouse.dblclick(x, y);
    else await page.keyboard.press(keys[Math.floor(r() * keys.length)]);
    // a dialog that opened: closed again, so the run goes on
    if (i % 25 === 0) await page.keyboard.press("Escape");
  }
}

test(`monkey in Import 2D (seed ${SEED})`, async ({ page }) => {
  test.setTimeout(240_000);
  await newPart(page);
  await monkey(page, (await importCanvas(page).boundingBox())!, 400, SEED);
});

test(`monkey on a full-screen Manual nest sheet (seed ${SEED + 1})`, async ({ page }) => {
  test.setTimeout(240_000);
  await manualWithSheet(page);
  const [, plate] = await partIds(page);
  for (let i = 0; i < 6; i++) await dropPart(page, plate, 0.1 + i * 0.14, 0.4);
  await monkey(page, (await sheet(page).boundingBox())!, 400, SEED + 1);
});

test(`monkey over the whole job page (seed ${SEED + 2})`, async ({ page }) => {
  test.setTimeout(240_000);
  await openJob(page);
  const vp = page.viewportSize()!;
  // right of the rail, below the top bar
  await monkey(page, { x: 80, y: 60, width: vp.width - 90, height: vp.height - 70 }, 300, SEED + 2);
});

test(`monkey on Home and the modules (seed ${SEED + 3})`, async ({ page }) => {
  test.setTimeout(240_000);
  const r = rng(SEED + 3);
  await home(page);
  const mods = ["Home", "Parts", "Import 2D", "3D Extractor", "Special tools", "Jobs", "Remnants"];
  const vp = page.viewportSize()!;
  for (let i = 0; i < 8; i++) {
    await rail(page, mods[Math.floor(r() * mods.length)]).click();
    await monkey(page, { x: 80, y: 60, width: vp.width - 90, height: vp.height - 70 }, 40, SEED + 10 + i);
  }
});

test("a big processed sheet: mouse moves stay quick", async ({ page }) => {
  test.setTimeout(240_000);
  await manualWithSheet(page);
  const [, plate] = await partIds(page);
  await fillGrid(page, plate, 11, 5);
  await autoCutSheet(page);
  const b = (await sheet(page).boundingBox())!;
  const times: number[] = [];
  for (let i = 0; i < 30; i++) {
    const x = b.x + b.width * ((i * 37) % 30) / 30, y = b.y + b.height * ((i * 13) % 30) / 30;
    times.push(await frameTime(page, () => page.mouse.move(x, y)));
  }
  times.sort((a, z) => a - z);
  test.info().annotations.push({ type: "median mouse move [ms]", description: times[15].toFixed(1) });
  expect(times[15], "median time of a mouse move over a big processed sheet").toBeLessThan(120);
  const zoom: number[] = [];
  for (let i = 0; i < 10; i++) zoom.push(await frameTime(page, () => page.mouse.wheel(0, i < 5 ? -300 : 300)));
  zoom.sort((a, z) => a - z);
  test.info().annotations.push({ type: "median zoom step [ms]", description: zoom[5].toFixed(1) });
  expect(zoom[5], "median time of a zoom step").toBeLessThan(600);
});

test("garbage in every key the app keeps in the browser, then a reload", async ({ page }) => {
  await openJob(page);
  await newPart(page);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  for (const junk of ["{", "null", "[]", "12", '"text"', "{\"v\":-1}", "\u0000"]) {
    await page.evaluate(({ keys, junk }) => { for (const k of keys) localStorage.setItem(k, junk); }, { keys, junk });
    await page.goto("/");
    await expect(rail(page, "Home")).toBeVisible();
    await go(page, "Import 2D");
    await go(page, "Home");
  }
});

test("the browser's storage full: the app still works (saving fails quietly or says so)", async ({ page }) => {
  await home(page);
  await page.evaluate(() => {
    const chunk = "x".repeat(1024 * 1024);
    try { for (let i = 0; i < 20; i++) localStorage.setItem(`fill-${i}`, chunk); } catch { /* full */ }
  });
  await openJob(page);
  await go(page, "Import 2D");
  await go(page, "Home");
});

test("a long session: 25 rounds of job, Manual nest, Import 2D, Home", async ({ page }) => {
  test.setTimeout(300_000);
  await home(page);
  const heap0 = await page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
  for (let i = 0; i < 25; i++) {
    await go(page, "Home");
    await page.getByText("26-0398 Supports").first().click();
    // the job opens again on the section it was left on; Manual nest open has no such button
    const mn = page.getByRole("button", { name: /^manual nest/i }).first();
    if (await mn.count()) await mn.click();
    await go(page, "Import 2D");
  }
  await go(page, "Home");
  const heap1 = await page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
  if (heap0 && heap1) {
    test.info().annotations.push({ type: "heap growth [MB]", description: ((heap1 - heap0) / 1e6).toFixed(1) });
    expect(heap1 - heap0, "memory growth over the session").toBeLessThan(300e6);
  }
});

test("two windows of the app at once (two tabs of the same browser)", async ({ page, context }) => {
  await openJob(page);
  const other = await context.newPage();
  await other.goto("/");
  await other.getByText("26-0398 Supports").first().click();
  await page.bringToFront();
  await page.keyboard.press("Control+s");
  await other.bringToFront();
  await other.keyboard.press("Control+s");
  await other.close();
});
