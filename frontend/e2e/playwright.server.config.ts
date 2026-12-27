import { defineConfig } from "@playwright/test";

// End-to-end tests against a running GNEZDO server build (web + API + database), as the other apps and
// the users at their own computers meet it. Start one first (see TEST-PLAN.md, "The server"), then:
//   E2E_SERVER=http://localhost:8080 npm run e2e:server
//   npm run e2e:server -- status-api          only that file
// Its database is changed by the tests (parts, jobs, keys, users with a run id in their names): never point
// this at a server in use.
const SERVER = (process.env.E2E_SERVER ?? "http://localhost:8080").replace(/\/$/, "");

export default defineConfig({
  testDir: "./server",
  outputDir: "./results-server",
  timeout: 180_000,
  expect: { timeout: 10_000 },
  // one at a time: the tests change server-wide settings (AI connector, machines, keys)
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "./report-server", open: "never" }]],
  use: {
    baseURL: `${SERVER}/`,
    viewport: { width: 1600, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME, args: ["--no-sandbox"] } : {},
  },
});
