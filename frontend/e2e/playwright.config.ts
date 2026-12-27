import { defineConfig } from "@playwright/test";

// End-to-end tests of the web app in demo mode (no server: sample data in the browser).
//   npm run e2e            build the demo, serve it, run every spec
//   npm run e2e -- import  only the specs whose name has "import"
// A browser: Playwright's (npx playwright install chromium), or a local Chrome with E2E_CHROME=/path/to/chrome.
const PORT = Number(process.env.E2E_PORT ?? 4320);

export default defineConfig({
  testDir: ".",
  testIgnore: ["server/**"],
  outputDir: "./results",
  timeout: 90_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "./report", open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    viewport: { width: 1600, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME, args: ["--no-sandbox"] } : {},
  },
  webServer: {
    command: `npx vite build --outDir e2e-dist --emptyOutDir && npx vite preview --outDir e2e-dist --port ${PORT} --strictPort`,
    env: { VITE_USE_API: "false" },
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    cwd: "..",
  },
});
