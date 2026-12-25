import { test as base, expect, type Page } from "@playwright/test";

/**
 * Every test fails when the page throws, logs an error, or a file of the app does not load. The demo has
 * no server: its calls to /api are expected to fail and are not counted (the app tolerates them).
 * A test that provokes an error on purpose lists what it expects with `allowErrors(page, /pattern/)`.
 */
const allowed = new WeakMap<Page, RegExp[]>();

export function allowErrors(page: Page, ...patterns: RegExp[]) {
  allowed.set(page, [...(allowed.get(page) ?? []), ...patterns]);
}

export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use, info) => {
      const errors: string[] = [];
      const ok = (text: string) => (allowed.get(page) ?? []).some((r) => r.test(text));
      page.on("pageerror", (e) => { const t = `page error: ${e.message}`; if (!ok(t)) errors.push(t); });
      page.on("console", (m) => {
        if (m.type() !== "error") return;
        const t = `console error: ${m.text()}`;
        // failed loads are judged by the response below (an /api call in the demo is expected to fail)
        if (/Failed to load resource/.test(t) || ok(t)) return;
        errors.push(t);
      });
      page.on("response", (r) => {
        if (r.status() < 400) return;
        const path = new URL(r.url()).pathname;
        if (path.startsWith("/api/")) return;
        const t = `${r.status()} ${path}`;
        if (!ok(t)) errors.push(t);
      });
      await use(errors);
      if (errors.length) await info.attach("page-errors", { body: errors.join("\n"), contentType: "text/plain" });
      expect(errors, "errors on the page during the test").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
