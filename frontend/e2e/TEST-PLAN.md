# GNEZDO dev: test plan and instructions for the tester

You are testing the **dev** branch of GNEZDO (the test build) before it becomes a production version.
This plan has three parts, done in this order:

1. **Automated tests:** run them, then sort every failure into "the app is wrong" or "the test is wrong".
2. **Exploratory testing:** use the app as the people below do, intended and unintended, and look for what tests can't judge.
3. **Report:** one report in the format at the end.

Don't change app code (`frontend/src`, `backend/src`). You may fix the tests: a wrong selector, wait or field name.
Say in the report which tests you changed and why.

---

## 0. What GNEZDO is, and who uses it

GNEZDO nests laser and plasma parts on sheets, works out the cut order, and writes NC programs for the machines.
It runs as a web app on a company server, with a desktop build for one PC.
Four apps work together, and GNEZDO is the only one under test here:

| App | What it does with GNEZDO | How |
|---|---|---|
| **BOM app** | checks an order's laser drawings: imported, nested, sent, cut, missing | status API `POST /api/v1/projects/{code}/check`, read-only key `gz_…` |
| **Overview app** (the shop floor) | follows every part of an order: in job, nested, sent, cut, being cut | status API `GET /api/v1/projects/{code}`, read-only key |
| **Tablet app** (the operators', at the machines) | says a sheet **is being cut**, **is cut**, or neither after all | `PUT /api/v1/sheets/state`, key `gzcut_…` (*May mark sheets as cut*) |
| **AI agent** (a local model on the server, or a cloud assistant) | looks at parts and jobs, makes jobs, starts nests | AI connector (MCP) `POST /api/mcp`, key `gzai_…` |

The contracts are `docs/STATUS-API.md` and `docs/AI-CONNECTOR.md`, and the user manual is `docs/manual/en.md`.
When the app and a contract disagree, that is a finding, whichever one is wrong.

## 1. What is new in dev (test these hardest)

These are the CHANGES.md lines under *Next build*. The tests that cover each one:

| New in dev | Automated tests | Look at by hand |
|---|---|---|
| A machine app marks a sheet as **being cut** or **cut**; Job search shows it | `server/machine-app.spec.ts` | Job search wording, who and when, the lock icon |
| A sheet being cut is **locked** (no change, no new post processing, no renumbering, no deleting) | `server/machine-app.spec.ts` ("locked") | the message a person gets when a save is refused |
| Post process keeps each sheet's **cutting time** (seconds) | `status-api`, `machine-app`, `workflow` | is the time plausible against Simulation? |
| **AI connector (MCP)**, look and prepare, and its settings | `server/ai-connector.spec.ts` | connect a real MCP client if you can (section 4.6) |
| **Arc L** (arc length) in Import 2D | `import2d.spec.ts` | check the number against the drawing's real arc length |
| **STEP inch / foot files** at real size, **č š ž names** from STEP (fixed on main too) | `devnew.spec.ts` | a real STEP from a CAD program, in inches, if you have one |
| **Big processed sheets** lighter on the browser | `stress.spec.ts` | an old or slow PC: zoom and pan a full sheet |
| **NC View** (Windows program for the laser PC): Rotate 90°, Save as, common cut, micro joints | `tools/ncview/tests/test_ncview.py` | the .exe on Windows (section 4.7) |
| **Special tools**: value boxes on dimension lines | `devnew.spec.ts` | every fitting's diagram, by eye |
| **Micro joint**: Keep the original lead in / out for the Opposite modes | `process.spec.ts` | the leads on the sheet after Micro joint |
| **Process deletes** and **Auto cut** from anywhere in the job | `process.spec.ts` | |
| **Pie menus**, **Pin to a pie**, **keyboard shortcuts**, a tool's key on its button | `shortcuts.spec.ts` | how the pies feel with a mouse and with a pen or touch |
| **Automatic nest with no stock** adds sheets; **Manual nest starts with the stock** laid out | `server/jobs-nest`, `server/workflow`, `devnew` | |
| Import 2D: **Rotate, Mirror, Move, Scale take lines picked first** | `import2d.spec.ts` | |
| **DEV badge** on test builds | `server/auth.spec.ts` (with `E2E_EXPECT_DEV`) | yellow DEV in the tab bar of the test GNEZDO, none in production |
| **rollback.sh**, **Jobs → ⋯ → Download NC**, **Maintenance → Archive / Delete archived NC programs**, old programs moved aside | `server/admin.spec.ts`, `server/workflow.spec.ts` | rollback.sh on a test VM (section 4.8) |

## 2. Getting ready

You need Node.js 22 and a Chromium. For the server tests you also need Docker with compose, and for NC View `gcc` and Python 3.
Every command below is run from the repository's root unless it says otherwise.

```bash
git checkout dev
```

```bash
cd frontend
```

```bash
npm install
```

```bash
npx playwright install chromium
```

If Playwright's browser can't be downloaded, use a local Chrome: put `E2E_CHROME=/usr/bin/google-chrome` before each `npm run …` below.

### 2.1 The server (for `npm run e2e:server`)

The server tests fill the database with test parts, jobs, users and keys. **Never point them at a server people use.**
Start a fresh one with the sample data. From the repository's root:

```bash
cat > .env <<'ENV'
GNEZDO_PORT=8080
GNEZDO_DB_KIND=postgres
PG_PASSWORD=E2e_Test_Pass1
GNEZDO_DB=Host=pg;Port=5432;Database=gnezdo;Username=gnezdo;Password=E2e_Test_Pass1
GNEZDO_SAMPLE_DATA=true
ENV
```

```bash
docker compose --profile postgres up -d --build
```

```bash
curl -fs http://localhost:8080/api/health
```

The tests sign in as `Admin`. On a new installation Admin has no password: the first test sets it to `E2E_ADMIN_PASSWORD`
(default `e2e-admin-pass-1`). To start over with an empty database:

```bash
docker compose --profile postgres down -v
```

To test the real test build as the server builds it (the DEV badge, update scripts), install it on a VM with
`INSTALLATION GUIDE/test-instance.sh` and point `E2E_SERVER` at it, with `E2E_EXPECT_DEV=1`.

## 3. Running the automated tests

| What | Command (in `frontend/`) | Time |
|---|---|---|
| Demo: the web app without a server, 152 tests in 10 files (30 of them new) | `npm run e2e` | 20–40 min |
| Server: API, other apps, users, maintenance, browser on the server, 89 tests in 8 files | `E2E_SERVER=http://localhost:8080 npm run e2e:server` | 20–40 min |
| NC View (from the repository's root) | `python3 tools/ncview/tests/test_ncview.py` | under 1 min |
| Backend unit tests (optional, needs the .NET 10 SDK and NuGet) | `cd backend && dotnet test` | 5 min |

Run one file or one test like this:

```bash
npm run e2e -- novice
```

```bash
npm run e2e:server -- machine-app
```

```bash
npm run e2e -- -g "Arc L"
```

Reports are written here, with a screenshot, trace and page errors for every failure:

```bash
npx playwright show-report e2e/report
```

```bash
npx playwright show-report e2e/report-server
```

The same runs on GitHub: Actions → **End-to-end tests** → Run workflow on `dev` (target: all, demo, server or ncview).
The reports are attached to the run.

A monkey test repeats exactly with its seed, which it prints in its name:

```bash
E2E_SEED=12345 npm run e2e -- stress
```

### 3.1 The test files

| File | Mode | Covers |
|---|---|---|
| `app.spec.ts` | demo | Home, every module and Settings section, tabs, reloads, window sizes |
| `import2d.spec.ts` | demo | drawing tools and keys, typed values, pick-first tools, Arc L, undo, zoom, broken files |
| `job.spec.ts` | demo | job sections, quantities, Add sheet, Save as, New job numbers, search |
| `manual.spec.ts` | demo | dropping, overfilling, arranging, copy and paste, undo, more sheets |
| `process.spec.ts` | demo | Auto cut, the deletes, every Micro joint mode, process tools, Simulation |
| `shortcuts.spec.ts` | demo | pies, keys in the wrong places, side mouse buttons, pinning, the Shortcuts settings |
| `modules.spec.ts` | demo | 3D Extractor, Remnants, Special tools and Settings with odd input |
| `stress.spec.ts` | demo | seeded monkey tests, a big processed sheet's speed, full browser storage, a long session, two windows |
| `devnew.spec.ts` | demo | **new in dev**: STEP units and names, stock in Manual nest, Special tools' value boxes, touch, small and 4K screens, keyboard only |
| `novice.spec.ts` | demo | **a newcomer**: every button in every module, Back and Forward, Esc / Ctrl+Z spam, wrong files, odd typing, wrong order, random Settings |
| `server/auth.spec.ts` | server | sign-in, wrong passwords, users and rights, each user's own settings and drafts, DEV badge |
| `server/status-api.spec.ts` | server | **the BOM app and the overview app**: keys, every status step by step, the BOM check (ZR, notInList, short), odd requests |
| `server/machine-app.spec.ts` | server | **the tablet app**: cutting / cut / waiting, same file names, two programs per sheet, **the lock**, what a tablet could send by mistake, script text in names |
| `server/ai-connector.spec.ts` | server | **the AI agent**: rights, the protocol, look tools, prepare tools, a nest from the agent into a job someone has open, Slovenian searches, the settings page |
| `server/jobs-nest.spec.ts` | server | the nesting engine (no stock, limited stock, too big, stop, three people at once), save conflicts, one tab per job, offers between people, Download NC, odd job names |
| `server/admin.spec.ts` | server | backups (and file names that leave the folder), NC archive, job folders, deleting jobs, logs, the Maintenance pages |
| `server/robustness.spec.ts` | server | odd text and ids everywhere, broken parts / jobs / reports, path tricks, non-JSON and 10 MB bodies, 50 requests at once, error pages that leak details |
| `server/workflow.spec.ts` | server | **a whole day in the browser**: job → Fast nest → Manual → Auto cut → Post process → the overview app sees it → the tablet app marks it → GNEZDO shows it; then a newcomer on the server |
| `tools/ncview/tests/test_ncview.py` | CLI | NC View reading and Rotate 90° on the samples, refusals, and 15 kinds of broken programs |

## 4. Exploratory testing: the people who use GNEZDO

Automated tests can't tell whether a drawing is right, a message is clear or a screen feels slow.
For each person below, spend the time shown and work through the list, then anything else they would do.
Note everything odd, even if you're not sure it's a bug.

### 4.1 The preparer (intended use, about 60 min)

They import an order's DXF / DWG / STEP files, make jobs, nest, check, process and post process.

- Import the real test parts in `test-parts/GNEZDO TEST PARTS.zip` (DXF, and DWG where there are any).
  Do the shapes, holes and engraving look like the drawings? Are names split into drawing, position and pieces?
- 3D Extractor on a STEP assembly: parts found, thickness, flat pattern size against the model, bend marks.
- Job → Automatic nest (Fast, then Thorough) → Manual nest: move, rotate, swap sheets, add a remnant → Process: Auto cut, Micro joint
  (every mode, with and without *Keep the original lead*), Simulation → Post process all sheets.
- Open the nest report: does every sheet match the program written? (Open the program in NC View or a text editor.)
- Arc L on arcs of a real part: check the numbers with a calculator (r × angle in radians).
- Special tools: make each fitting with realistic values. Are the boxes readable, and do the flat patterns look right?

### 4.2 The admin (intended use, about 30 min)

- Users: add, change, make admin, remove; a user without a password.
- Status API keys: one read-only, one *May mark sheets as cut*. Each key is shown once. Remove one and check it stops working.
- AI connector: both switches; a user's own key in Personal; an app key.
- Maintenance: backup and download it; Archive NC programs for a date range, then Jobs → ⋯ → Download NC on an archived job;
  Delete archived NC programs; move job files; delete jobs, one of them open on another computer.
- Machines and technology settings: change and save, reload, check the change is kept and is used in the next nest.

### 4.3 The operator at the machine, via the tablet app (intended use, about 20 min)

Use curl or a REST client with a `gzcut_` key (see `docs/STATUS-API.md`). Example:

```bash
curl -s -X PUT http://localhost:8080/api/v1/sheets/state -H "X-Api-Key: gzcut_..." -H "Content-Type: application/json" -d '{"file":"0021_1.CNC","state":"cutting","by":"Operator 1"}'
```

- Begin a sheet (`cutting`). In GNEZDO, try to change that sheet in Manual nest and save, post process it again, delete the job.
  Each must be refused, and the message must say why and who is cutting it.
- Mark it `cut`, then `waiting`. Do Job search, Home and the status API all agree?
- A program name that two machines both have, without `job`: 409. With `job` and `sheet`: the right one is marked.

### 4.4 The BOM app and the overview app (intended use, about 20 min)

- `GET /api/v1/projects/{code}` for a sample project, after each step of 4.1. Does each part's `status` move as the table in STATUS-API.md says?
- `POST …/check` with the order's real drawing list, with a missing drawing, a `…ZR` mirrored drawing, and quantities short.

### 4.5 The newcomer and the careless user (unintended use, about 60 min, the most important part)

Be someone who has never seen GNEZDO, in a hurry, a bit careless. For example:

- Click things in the wrong order: Post process before nesting, Process with no sheet, Manual nest with no parts.
- Type what people type: `2,5` (comma), `10 mm`, `five`, nothing, `-3`, `999999999`, pasted text with line breaks.
- Drop the wrong files: PDF, photos, Excel, zip, a DXF from another program, a 50 MB file, a file named `Plošča čšž (copy) #2.dxf`.
- Leave mid-way: close the tab while a nest runs, sign out with unsaved changes, reload during Post process, use the browser's Back button.
- Do it twice: double-click Save, Post process, Make key and Delete; open the same job in two tabs and on two computers.
- Work small and odd: a 1024 × 600 laptop, browser zoom at 150 %, a tablet with touch only (or the browser's device mode), keyboard only.
- Be clumsy with the mouse: right-click everything, drag off the sheet, wheel-zoom to the limits, press keys while dragging.

For each problem you find, write what you expected, what happened, and whether a newcomer would understand the message.

### 4.6 The AI agent (about 20 min, if an MCP client is at hand)

Connect an MCP client (an AI desktop app, an MCP inspector, or `curl` with JSON-RPC) with an app key, as docs/AI-CONNECTOR.md shows.
Ask in Slovenian as well as English: "Kateri deli naročila 26-0398 še niso razrezani?" ("Which parts of order 26-0398 aren't cut yet?").
Then "Make a job of these parts and nest it".

- Are the answers right against the app?
- Is the job made, and named "AI: <key>"?
- Does the nest arrive as a new solution, and never over a job someone has open?

### 4.7 NC View on Windows (about 20 min)

Build NC View (Actions → NC View build), or take `ncview.exe` from the `ncview` pre-release. Copy it with `tools/ncview/samples` to a Windows PC (Windows 7 or newer is enough).

- Open each sample, step through with the slider and the ◀ ▶ buttons, and click parts. Are the numbers in cut order?
- Rotate 90° up to four times, then Save as: a new file `…_R90.CNC` next to the original, and the original unchanged.
  The turned sheet's size is in the title.
- A program GNEZDO just post processed: does it match the nest report sheet for sheet?
- An 800 × 600 window, a folder on a network share, a folder with 500 programs, a file that is not a program.

### 4.8 The server scripts (about 20 min, on a test VM only)

`INSTALLATION GUIDE/update.sh`, `test-instance.sh update`, and the new `rollback.sh`:

- Update to the test build, then roll back to the previous version.
- Is the data kept? Does the app start? Is the DEV badge shown only on the test instance?

## 5. Sorting failures

| It is... | When |
|---|---|
| **an app bug** | a page error or console error the test didn't provoke; a 500 from the server; a wrong number or status the contract defines; a hang or freeze; `undefined`, `NaN` or `[object Object]` on screen; data lost or saved over without a question; another user's data shown; a file read or written outside GNEZDO's folders; a key or password in a log or a page |
| **a test bug** | a selector or label that doesn't exist (the app's markup differs), a wait too short on a slow machine, a field name that differs from the contract while the app does the right thing. **Fix the test and note it.** |
| **a question for the owner** | behaviour the contract doesn't settle (the tests mark these with annotations, e.g. "after 15 wrong tries", "same name"): report what happens, don't call it a bug |

Severity:
- **S1:** data lost or wrong (wrong cut status, a locked sheet changed, a wrong part size), a security hole, the app unusable.
- **S2:** a function doesn't work, with no workaround.
- **S3:** it works, but the message is unclear or the layout is broken.
- **S4:** cosmetic.

## 6. The report

One Markdown file, `QA-GNEZDO-dev-<date>.md`, with these sections:

1. **Build:** the dev commit (`git rev-parse --short HEAD`), server or demo, browser, OS.
2. **Results:** passed / failed / skipped per file, for demo, server and NC View.
3. **App bugs:** one row each in this table, most severe first:

   | # | Severity | Where | What happened | Expected | Steps to repeat | Test or charter | Screenshot or trace |
   |---|---|---|---|---|---|---|---|

4. **Test fixes:** every test you changed, with the reason, as a diff or file list.
5. **Questions for the owner:** behaviour to decide.
6. **Notes from exploring:** what felt slow, unclear or surprising, by person (4.1–4.8).

Attach the Playwright reports (`e2e/report`, `e2e/report-server`), the NC View output, and the screenshots you refer to.
