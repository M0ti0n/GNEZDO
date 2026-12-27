# GNEZDO end-to-end tests

**Testing a dev build? Start with [TEST-PLAN.md](TEST-PLAN.md):** what is new, how to run everything (demo, server,
NC View), the people to test as (intended and unintended use), how to sort failures and the report to write.

Playwright tests of the web app in **demo mode** (no server: sample data in the browser). They click
through real use flows, feed odd and wrong input, and push the app to its limits. Every test also fails
when the page throws an error, logs one, or a file of the app does not load (`fixtures.ts`); the demo's
calls to `/api` are expected to fail and are not counted.

## Running

```bash
cd frontend
npm install
npx playwright install chromium     # once (or use a local Chrome: E2E_CHROME=/usr/bin/google-chrome)
npm run e2e                         # builds the demo, serves it on :4320, runs everything
npm run e2e -- import2d             # one file
npm run e2e -- -g "Micro joint"     # tests whose name matches
npx playwright show-report e2e/report
```

`E2E_SEED=12345 npm run e2e -- stress` repeats a monkey test exactly (each prints its seed in its name).
On GitHub: Actions → *End-to-end tests (demo)* → Run workflow.

## The files

| File | Covers |
|---|---|
| `fixtures.ts` | the error watcher every test uses; `allowErrors()` for errors a test provokes on purpose |
| `helpers.ts` | shared steps and selectors (fix markup changes here): navigation, Import 2D, jobs, Manual nest drops, pies, timing, a seeded random generator |
| `app.spec.ts` | Home, every module, every Settings section, tabs, reloads, window sizes, fast switching |
| `import2d.spec.ts` | drawing keys and tools, typed values (odd ones too), pick-first tools, undo past the ends, zoom extremes, the samples, broken files |
| `job.spec.ts` | job sections, odd quantities, Add sheet validation, Automatic nest without a server, Save as with odd names, New job numbers, search with odd text |
| `manual.spec.ts` | dropping on and off the sheet, overfilling, stacking / arranging / deleting with and without a selection, copy / paste, undo, more sheets, zoom |
| `process.spec.ts` | Auto cut and its second key, the deletes and undo, every Micro joint mode with and without the kept lead, odd lengths, every process tool, simulation, Process del |
| `shortcuts.spec.ts` | the pies (hold, tap, 1-6, Esc, window corners, fast repeats), gray slots, keys in the wrong place or in text boxes, side mouse buttons, pinning, the Shortcuts settings, a broken saved set |
| `modules.spec.ts` | 3D Extractor and Remnants with broken files, Special tools and Settings with odd values, broken settings and technology files |
| `devnew.spec.ts` | what is new in dev and had no test: STEP units and names, stock in Manual nest, Special tools' value boxes, touch, small and 4K screens, keyboard only |
| `novice.spec.ts` | a newcomer: every button of every module, Back / Forward, Esc and Ctrl+Z spam, wrong files, odd typing, the wrong order, random Settings |
| `stepFiles.ts` | STEP test files made on the fly (mm, inch, foot, metre; escaped names; several bodies) |
| `server/…` | **the server build** (`npm run e2e:server`, `playwright.server.config.ts`): sign-in and rights, the status API as the BOM and overview apps use it, sheet states and the lock as the tablet app uses them, the AI connector, nests and jobs with several people, Maintenance, robustness, a whole day in the browser. See TEST-PLAN.md |
| `stress.spec.ts` | seeded monkey tests (Import 2D, Manual nest, the job page, the modules), a big processed sheet's speed, garbage and a full browser storage, a long session's memory, two windows |

## Notes for whoever runs them

- Selectors were written against the code, not yet run: a test that fails on a selector (not on the
  app) is fixed in `helpers.ts` or the spec, not reported as a bug.
- What counts as a bug: a page error, a wrong result an assertion names, a hang, a frozen screen, a
  value shown as `undefined` / `NaN`, or a time budget missed (`stress.spec.ts` annotations show the times).
- The demo cannot nest automatically (that needs the server); jobs nested by hand in Manual nest cover
  Process. The server tests (`server/`) cover the API, the other apps, the AI connector and nesting; the backend
  has its unit tests in `backend/tests`; NC View has `tools/ncview/tests/test_ncview.py`.
