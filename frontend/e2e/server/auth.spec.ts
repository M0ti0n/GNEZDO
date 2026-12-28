import { expect, test } from "@playwright/test";
import { ADMIN_PW, admin, client, json, ok, signInPage, uniq, user } from "./api";

/** Signing in, users and what each may do; each user's own settings and drafts. */

test("the API is closed before signing in, and again after signing out", async () => {
  const c = await client();
  expect((await c.get("/api/parts")).status()).toBe(401);
  expect((await c.get("/api/jobs")).status()).toBe(401);
  await admin();
  await ok(await c.post("/api/auth/signin", { data: { name: "Admin", password: ADMIN_PW } }));
  expect((await c.get("/api/parts")).status()).toBe(200);
  await c.post("/api/auth/signout");
  expect((await c.get("/api/parts")).status()).toBe(401);
});

test("wrong passwords, odd names, many tries: refused, never a 500, the right password still works", async () => {
  await admin();
  const c = await client();
  for (const data of [
    { name: "Admin", password: "wrong" }, { name: "Admin", password: "" }, { name: "", password: "" }, { name: "admin ", password: ADMIN_PW.toUpperCase() },
    { name: "' OR 1=1 --", password: "x" }, { name: "x".repeat(10_000), password: "x" }, { name: null, password: null }, {},
  ]) {
    const r = await c.post("/api/auth/signin", { data });
    expect(r.status(), JSON.stringify(data).slice(0, 60)).toBeGreaterThanOrEqual(400);
    expect(r.status()).toBeLessThan(500);
  }
  for (let i = 0; i < 15; i++) await c.post("/api/auth/signin", { data: { name: "Admin", password: `nope${i}` } });
  const r = await c.post("/api/auth/signin", { data: { name: "Admin", password: ADMIN_PW } });
  test.info().annotations.push({ type: "after 15 wrong tries", description: `right password → ${r.status()} (a lock-out would be a choice to note, not a bug)` });
  expect([200, 429]).toContain(r.status());
});

test("a name signs in in any case; a user without a password signs in by name only", async () => {
  const name = uniq("Nika");
  await user(name);
  const c = await client();
  await ok(await c.post("/api/auth/signin", { data: { name: name.toLowerCase(), password: "" } }));
  const st = await json(await c.get("/api/auth/state"));
  expect(st.user.name.toLowerCase()).toBe(name.toLowerCase());
  expect(st.user.isAdmin).toBe(false);
});

test("a user who is not an admin: may work, may not change machines, users, keys, maintenance", async () => {
  const u = await user(uniq("worker").toLowerCase());
  expect((await u.get("/api/parts")).status()).toBe(200);
  expect((await u.get("/api/jobs")).status()).toBe(200);
  expect((await u.put("/api/settings/machines", { data: { value: [] } })).status()).toBe(403);
  expect((await u.post("/api/users", { data: { name: "sneaky", password: "", isAdmin: true } })).status()).toBe(403);
  expect((await u.post("/api/apikeys", { data: { name: "x" } })).status()).toBe(403);
  for (const [m, path, data] of [
    ["get", "/api/admin/backups"], ["post", "/api/admin/backups", {}], ["get", "/api/admin/nc-archive"], ["post", "/api/admin/nc-archive", { jobs: [1] }],
    ["post", "/api/admin/nc-archive/delete", {}], ["post", "/api/admin/jobs/delete", { ids: ["1"] }], ["post", "/api/admin/jobs/move", {}], ["put", "/api/ai/settings", { userKeys: true, appKeys: true }],
    ["post", "/api/data/start-fresh", {}],
  ] as [string, string, object?][]) {
    const r = await (u as any)[m](path, data ? { data } : undefined);
    // (start-fresh is the desktop's only: 404 on the server for everyone)
    expect([401, 403, 404], `${m.toUpperCase()} ${path}`).toContain(r.status());
  }
});

test("each user keeps their own shortcuts and drafts", async () => {
  const a = await user(uniq("ana").toLowerCase()), b = await user(uniq("bor").toLowerCase());
  await ok(await a.put("/api/me/settings/shortcuts", { data: { value: { keys: { line: "q" } } } }));
  const bs = await b.get("/api/me/settings/shortcuts");
  expect(JSON.stringify(bs.ok() ? await json(bs) : null)).not.toContain('"q"');
  const id = crypto.randomUUID();
  await ok(await a.put(`/api/drafts/${id}`, { data: { name: "Ana's draft", content: { parts: [{ partId: "1", qty: 1 }] } } }));
  expect((await b.get(`/api/drafts/${id}`)).status()).toBe(404);
  expect((await b.put(`/api/drafts/${id}`, { data: { name: "taken", content: { parts: [] } } })).status()).toBe(404);
  expect((await json<any[]>(await a.get("/api/drafts"))).some((d) => d.id === id)).toBe(true);
});

test("the sign-in page: wrong password says so, the right one opens Home; signing out shows the page again", async ({ page }) => {
  await admin();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const go = page.getByRole("button", { name: "Sign in" });
  await expect(go, "nothing typed: the button waits").toBeDisabled();
  await page.locator("input:not([type=password])").first().fill("Admin");
  await page.locator("input[type=password]").first().fill("wrong");
  await go.click();
  await expect(page.getByText(/wrong|not right|incorrect/i).first()).toBeVisible();
  await page.locator("input[type=password]").first().fill(ADMIN_PW);
  await page.keyboard.press("Enter");
  await expect(page.locator("button.rail-btn").first()).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.locator("button.rail-btn").first(), "still signed in after a reload").toBeVisible();
});

test("a test build shows the yellow DEV badge on the server; production does not (check which this is)", async ({ page }) => {
  await signInPage(page);
  const health = await (await client()).get("/api/health");
  const h = health.ok() ? await json(health) : {};
  const badge = page.locator(".demo-badge", { hasText: "DEV" });
  test.info().annotations.push({ type: "build", description: JSON.stringify(h).slice(0, 200) });
  if (process.env.E2E_EXPECT_DEV === "1") await expect(badge).toBeVisible();
  else if (process.env.E2E_EXPECT_DEV === "0") await expect(badge).toHaveCount(0);
});

test("a user's password: set, changed (old one needed), wrong old one refused", async () => {
  const name = uniq("pia").toLowerCase();
  const u = await user(name);
  await ok(await u.post("/api/auth/password", { data: { current: "", password: "first-pass-1" } }));
  expect((await u.post("/api/auth/password", { data: { current: "wrong", password: "second-pass-2" } })).status()).toBeGreaterThanOrEqual(400);
  await ok(await u.post("/api/auth/password", { data: { current: "first-pass-1", password: "second-pass-2" } }));
  const c = await client();
  expect((await c.post("/api/auth/signin", { data: { name, password: "first-pass-1" } })).status()).toBe(401);
  await ok(await c.post("/api/auth/signin", { data: { name, password: "second-pass-2" } }));
});
