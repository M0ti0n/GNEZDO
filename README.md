<div align="center">

# GNEZDO

**Nesting, cutting paths and NC programs for laser and plasma cutting, built for metal shops.**

From the drawing to the machine: import parts (2D and 3D), nest them, process the sheets, post process to the machine, report and track the job.
Run it as a web app on your shop server, or as a desktop app on Windows and Linux.

![.NET](https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![SQL Server](https://img.shields.io/badge/SQL%20Server-CC2927?logo=microsoftsqlserver&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

[**⬇ Download GNEZDO**](#download) ·
[**Test parts**](https://github.com/M0ti0n/GNEZDO/raw/main/test-parts/GNEZDO%20TEST%20PARTS.zip) ·
[**User manual (PDF)**](https://github.com/M0ti0n/GNEZDO/raw/main/docs/GNEZDO_User_Manual-eng.pdf) ·
[**Navodila (SLO, PDF)**](https://github.com/M0ti0n/GNEZDO/raw/main/docs/GNEZDO_Navodila_za_uporabo-slo.pdf) ·
[Roadmap](#roadmap) ·
[Run on a server](#run-on-the-server-docker)

![JOB-AUTONEST](images/JOB-AUTONEST.png)

</div>

---

## Why GNEZDO?

Users work in the browser. Parts, jobs and nests live in a database on the shop server (SQL Server or PostgreSQL), or on a personal PC with the desktop version.

I work as a mechanical engineer in a metal processing company. The commercial nesting software we used was expensive, fragile and poorly supported, so I decided to build my own: one I would actually enjoy using. It is based on my experience with many nesting programs over the years and shaped around the workflow I use every day.

It is meant for professional industrial shops, not just hobbyists.


## Features

| | What GNEZDO does |
|---|---|
| **Import 2D** | DXF, DWG and SVG parts, files or whole folders dropped anywhere. Cut, tracing (engraving), open cut, hole and common cut lines found from layers and colors by import rules. A geometry check and tools to repair broken drawings (trim, extend, line, polygon, align, erase, sweep, color lines, measure); text and part-name markings; dimensions kept with the part. Material, thickness, project, customer and nesting rules (rotations, mirror, filler, common cut) per part. |
| **3D Extractor** | Flat patterns out of STEP parts and assemblies, sent to Import 2D; tubes, pipes and profiles are left out. |
| **Special tools** | Parts made from their values by plug-in tools, added without a new build: sheet metal fittings (elbows, transitions, flanges, screw flights), with a guide and an example in [`SPECIAL TOOLS/`](SPECIAL%20TOOLS/). |
| **Parts database** | Parts with versions you can restore, search and filters, projects and customers. |
| **Nesting** | **Automatic:** Fast, Thorough and Custom strategies, several solutions side by side, continue a solution or re-nest one sheet; parts in holes, pairs, blocks, common cut, filler parts; stock sheets and remnants with priorities. **Manual:** drag parts in, move, rotate, mirror, arrange, stack, align, copy, lock, with rulers and a grid. |
| **Processing** | Auto cut of each sheet from the machine's technology table: leads by contour and hole size (several lead types), cut order rules, micro joints, breaks, pre-pierce and common pierce, tracing and part-name marking, remnant cuts. Everything can be changed by hand, and the Simulation plays the sheet as the machine will cut it. |
| **Post processing** | NC programs from each machine's post processor and technology tables (ready-made machine files for a laser and a plasma machine in [`POST PROCESSOR/`](POST%20PROCESSOR/)). Written to the machine's folder on the server, or downloaded. A sheet is checked first: its size against the machine, its parts and cut settings against what was processed. |
| **Reports** | **Nest report:** every sheet with its parts, quantities and times. **Cost report:** material and cutting time (with pierces and head up / down), with shared prices. Both print or save as PDF. |
| **Jobs** | Job search; each sheet shows Sent or Cut and can be marked cut on its own, so a big job is cut a few sheets at a time; safe saving when two people edit the same job. A read-only [status API](docs/STATUS-API.md) tells other software (e.g. an ERP) what is cut. |
| **Remnants** | Remnants from a cut sheet or from a DXF, with their real shape; Remnant search; a remnant taken as stock is reserved for its job and used up when its sheet is cut. |
| **Server and desktop** | **Server:** a web app for the whole shop (SQL Server or PostgreSQL), with users and sign-in, shared machines and rules, and automatic backups; a step-by-step [INSTALLATION GUIDE](INSTALLATION%20GUIDE/README.md) with scripts for a Linux shop server. **Desktop:** one person on one PC (SQLite), nothing to set up. |

### Roadmap

- **In the test version now**, coming to a release after testing: **Download NC** of a whole job, an **archive of old NC programs** on the server, and **NC View**, a small viewer for old machine PCs (Windows 2000 and newer) that draws a sheet and its parts from an NC program.
- **Being worked on:** **keyboard shortcuts**, and an **AI connector**, so an AI assistant can work with GNEZDO.

What changed in each version: [CHANGES.md](CHANGES.md).


## Screenshots

### Part importer

![PART IMPORTER](images/PART%20IMPORTER.png)

Import parts from drawing files into the database, review them and fix problems before they are used in jobs.

### 3D Extractor

![3D EXTRACTOR](images/3D-EXTRACTOR.png)

Flat patterns out of STEP parts and assemblies: the part in 3D beside its flat pattern with the bend marks, and the sheet metal settings (K-factor, fixed face and top side, foil, grain, bend marks). Sheet metal goes on to Import 2D; tubes and other parts are listed apart.

### Job: work part list

![JOB-WORK-PART-LIST](images/JOB-WORK-PART-LIST.png)

The job's parts, picked from the parts search (material, thickness, project, customer, dates), with the required, nested and maximum quantities, and the stock sheets with their quantity and priority.

### Job: auto nesting

![JOB-AUTONEST](images/JOB-AUTONEST.png)

Fast, Thorough or Custom nesting. Each solution's sheets side by side, with the sheets, efficiency and weights per material and thickness; a solution can be exported to DXF.

### Job: manual nesting

![JOB-MANUALNEST](images/JOB-MANUALNEST.png)

An interactive workspace for positioning parts on material sheets by hand. Includes tools for mirroring, rotating, arranging, stacking and aligning, and shows the available job parts and sheet dimensions.

### Job: processing

![JOB-PROCESS](images/JOB-PROCESS.png)

The cutting paths of each sheet: auto cut, manual cut, break cut, micro joints, inline cut, common pierce, lead in / out, movement, remnant and post process. Here the Remnant tool: trim, rectangular or skeleton, the remnant's outline in red, saved with its name.

### Job: simulation

![JOB-SIMULATION](images/JOB-SIMULATION.png)

The sheet played as the machine cuts it, contour by contour, with the head, pre-pierces and rapid moves, at up to 100× speed; the time comes from the machine's Technology table.

### Job: nest report

![JOB-NEST-REPORT](images/JOB-NEST-REPORT.png)

A page per sheet: machine, job, material, rapid, cutting and total time, weights and the remnant, then each part with its quantity, weight and cut time. Print all pages, only the changed ones, or the pages you pick.

## App modules

| Folder | What | Language |
|---|---|---|
| `frontend/` | Screens: home, Import 2D and its tools, 3D Extractor, parts, job and remnant search, job part list, auto and manual nesting, processing, simulation, post processing, reports, settings and rules | TypeScript + React (Vite) |
| `backend/` | Web server and database: parts, imports, projects, jobs, remnants, nesting runs, machines and their folders, users, backups; also the desktop host | C# / .NET 10, SQL Server, PostgreSQL or SQLite |
| `nesting/` | Nesting engine: PackingSolver with our fixes, and our pre-pass (hole filling, pairs, blocks, common cut) and post-pass ([nesting/README.md](nesting/README.md)); started by the backend for every auto nest | C++, Python |
| `POST PROCESSOR/` | Machine files: a post processor and technology tables per machine, imported in Settings → Machines | JSON, CSV |
| `packaging/` | The Windows server zip (`start.bat`) and the desktop builds for Windows and Linux | |
| `INSTALLATION GUIDE/` | A whole Linux shop server with scripts: install, update, roll back, network, HTTPS, the machines' folders, backups | Bash |
| `SPECIAL TOOLS/` | The fittings as plug-in special tools, and how to write one, with an example tool | JavaScript, TypeScript, JSON, SVG |
| `docs/` | User manuals (English, Slovenian) and the status API | PDF, Markdown |

## Quick start

### Download

Nothing to install: unzip and start. The links below are always the newest version; every version stays on the [release page](https://github.com/M0ti0n/GNEZDO/releases) (what changed in each: [CHANGES.md](CHANGES.md)).

| Download | For | Start |
|---|---|---|
| **[⬇ gnezdo-desktop-windows.zip](https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-desktop-windows.zip)** | Desktop, Windows: one person, one PC, no database to set up | `GNEZDO.exe` (opens in its own Edge window) |
| **[⬇ gnezdo-desktop-linux.tar.gz](https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-desktop-linux.tar.gz)** | Desktop, Linux | `gnezdo` (Ungoogled Chromium, Chromium, Chrome, Edge or Brave, as a package, snap, flatpak or AppImage; else the default browser) |
| **[⬇ gnezdo-server-windows.zip](https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-server-windows.zip)** | Server on a Windows PC, used from the browser on <http://localhost:8090> and other PCs | `start.bat`; the first start asks for the SQL Server database |

The server for Linux (PostgreSQL) is [gnezdo-server-linux.tar.gz](https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-server-linux.tar.gz) (see [packaging/linux/INSTALL.txt](packaging/linux/INSTALL.txt)). Setting up a whole shop server (GNEZDO, fixed address, HTTPS, the machines' FTP and shared folders, old Windows and DOS controllers, backups) with scripts: [INSTALLATION GUIDE](INSTALLATION%20GUIDE/README.md).

#### All versions

| Version | Date | Download |
|---|---|---|
| **GNEZDO 1.2.9** | 28 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.9) |
| GNEZDO 1.2.8 | 25 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.8) |
| GNEZDO 1.2.7 | 23 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.7) |
| GNEZDO 1.2.6 | 20 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.6) |
| GNEZDO 1.2.5 | 17 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.5) |
| GNEZDO 1.2.4 | 16 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.4) |
| GNEZDO 1.2.3 | 16 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.3) |
| GNEZDO 1.2.2 | 15 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.2) |
| GNEZDO 1.2.1 | 15 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.1) |
| GNEZDO 1.2.0 | 14 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.2.0) |
| GNEZDO 1.1.2 | 14 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.1.2) |
| GNEZDO 1.1.1 | 13 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.1.1) |
| GNEZDO 1.1.0 | 13 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.1.0) |
| GNEZDO 1.0.8 | 10 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.8) |
| GNEZDO 1.0.7 | 9 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.7) |
| GNEZDO 1.0.6 | 8 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.6) |
| GNEZDO 1.0.5 | 8 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.5) |
| GNEZDO 1.0.4 | 6 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.4) |
| GNEZDO 1.0.3 | 6 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.3) |
| GNEZDO 1.0.2 | 5 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.2) |
| GNEZDO 1.0.1 | 5 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0.1) |
| GNEZDO 1.0 | 3 Dec 2026 | [release page](https://github.com/M0ti0n/GNEZDO/releases/tag/v1.0) |

Before 1.0 there were test builds only (the last one archived on the [release page](https://github.com/M0ti0n/GNEZDO/releases)).

The desktop version keeps its data in your own app-data folder (`%LOCALAPPDATA%\GNEZDO`, `~/.local/share/gnezdo`), not in the GNEZDO folder. See [INSTALL-desktop.txt](packaging/desktop/INSTALL-desktop.txt) and [INSTALL.txt](packaging/INSTALL.txt).

### Test parts

**[⬇ Download GNEZDO TEST PARTS.zip](https://github.com/M0ti0n/GNEZDO/raw/main/test-parts/GNEZDO%20TEST%20PARTS.zip)** (in [`test-parts/`](test-parts/))

Parts for trying GNEZDO: unpack the zip. **TEST PARTS 2D**: DXF parts, drop the folder on the Import 2D panel. **TEST PARTS 3D**: STEP parts, open them in the 3D Extractor.

### Run on the server (Docker)

```bash
cp .env.example .env     # set GNEZDO_DB to a new, empty database
docker compose up -d --build
# or, to try it with its own SQL Server and sample data:
#   set GNEZDO_DB to the "db" line and GNEZDO_SAMPLE_DATA=true in .env, then
docker compose --profile sqlserver up -d --build
```

Open `http://<server>:8080`. The API creates its tables on first start; it also makes the user `Admin`, an admin without a password. Sign in as Admin, give it a password, and add the other users in Settings → Administration.

## Develop

```bash
# backend (needs .NET 10 SDK and a SQL Server; Development seeds sample data)
cd backend/src/Gnezdo.Api
dotnet run                       # http://localhost:5080
# connection string: appsettings.json, or env ConnectionStrings__Gnezdo

# frontend
cd frontend
npm install
npm run dev                      # http://localhost:5173, sample data built in
echo "VITE_USE_API=true" > .env.local   # use the backend instead (proxied to :5080)
```

Tests: `dotnet test backend/Gnezdo.slnx` with `GNEZDO_TEST_SQL` set to a SQL Server connection string without a database name; every run uses and drops its own database (the SQLite tests need nothing set up). GitHub Actions runs the frontend type-check/build, the backend tests on SQL Server and SQLite, the Docker builds and an end-to-end run of the server on every push.

## Technical reference

<details>
<summary><b>API (main endpoints)</b></summary>

| Endpoint | Returns |
|---|---|
| `GET /api/parts?name=&material=&thicknessMm=&project=&description=&created=on:2026-10-24&modified=upTo:2026-10-24&xMin=&xMax=&yMin=&yMax=&engraved=true` | parts, newest change first (max 500) |
| `GET /api/parts/facets` | materials and thicknesses for the filter lists |
| `POST /api/parts/existing` | which of the given parts (project + name) are already in the database |
| `POST /api/parts` | save processed parts from the import screen; `replace` decides whether an existing part (same project and name) is overwritten, otherwise it is reported as `exists` |
| `GET /api/imports/recent`, `GET /api/imports` | import batches |
| `GET /api/jobs/recent` | latest changed jobs |
| `GET /api/jobs?name=&material=&thicknessMm=&project=&created=on:2026-10-24&modified=upTo:2026-10-24&part=` | job search: `project` = jobs containing parts of that project, `part` = jobs a part is used in |
| `GET /api/parts/{id}`, `PUT /api/parts/{id}`, `DELETE /api/parts/{id}` | one part with its nesting rules (rotations, mirror, filler, common cut); change its properties; delete it (kept for the jobs that use it) |
| `GET /api/parts/{id}/geometry` | the part's drawing and operations (see *Saved part geometry*) |
| `GET /api/parts/{id}/history`, `POST /api/parts/{id}/restore` | earlier versions of a part; make one current again |
| `GET /api/jobs/{id}/parts` | parts in a job with quantities |
| `GET /api/jobs/{id}`, `POST /api/jobs`, `PUT /api/jobs/{id}` | a job with its stock and nest; save a new job; save changes |
| `POST /api/nest`, `GET /api/nest/{id}`, `POST /api/nest/{id}/stop` | start an auto nest (Fast, Thorough, Custom), its progress and result, stop it keeping the best layout |
| `GET /api/projects/recent`, `POST /api/projects` | projects by last activity; save a new project |
| `GET /api/auth/state`, `POST /api/auth/signin`, `/api/users` | sign-in and users (server version) |
| `GET /api/health` | `{ "status": "ok" }` |

Sorting (parts and jobs): `sort=name|created|modified|material|thickness|project`, `dir=asc|desc` (default: modified, newest first). Jobs sort by the smallest material/thickness/project among their parts.

Date filters: `on:` that calendar day, `upTo:` up to and including that day, `from:` from that day on; days are shop days (Europe/Ljubljana).

</details>

<details>
<summary><b>Saved part geometry</b></summary>

`Part.Geometry` is JSON (`format: "gnezdo-part"`, `version: 2`, in mm, y up): the drawing's `entities` (line, arc, circle, spline, each with its role) and the `operations` for path generation:

| op | what | leads | start / direction |
|---|---|---|---|
| `cut` | closed cutting contour (`outer: true` for the outside; `slow: true` = marked with the **Hole** tool: cut at slower speed by machines / post processors that can, e.g. plasma; `common` = its straight lines marked with the **Common cut** tool, shared with a neighboring part) | from the technology table | path generation |
| `openCut` | connected open cut lines, cut in one go inside the part | lead-in 0, lead-out 0: piercing exactly at one end | one of `ends`, chosen by the cut order rules on the sheet |
| `engrave` | tracing (engraving), a separate operation, not cut through | none | path generation (shortest travel) |

Entities keep their DXF color (`color` / `rgb`) and the `slow` and `common` flags. Each machine decides what it does with the operations: one that cannot engrave (e.g. plasma) skips `engrave` as if it were not there; one without a slow mode cuts `slow` contours normally.

Parts saved before this (version 1) hold only the entity list with roles; the operations can be rebuilt from the roles.

</details>

<details>
<summary><b>Database updates (migrations)</b></summary>

The database is updated by EF Core migrations: `backend/src/Gnezdo.Api/Data/Migrations` for SQL Server and `Data/SqliteMigrations` for SQLite (the desktop version). On start GNEZDO applies the migrations that have not run yet, each in a transaction; existing parts, jobs and projects are kept.

- **Changing the model** (entities or `GnezdoDb`): add a migration in the same branch. Without the dotnet tools on your PC: write the migration name (e.g. `AddSheetStock`) on the first line of `backend/migration-request.txt` and push; the *EF migration* workflow adds it for both databases and pushes it back. CI fails while the model has changes without a migration.
- **Databases from before migrations** (made with `EnsureCreated`, test data only): GNEZDO stops with a message on start. Drop that database once and start GNEZDO again.
- **Before updating the server**: back up the database. To see the SQL first: `dotnet ef migrations script --idempotent --project backend/src/Gnezdo.Api`.

</details>

## License

Copyright (C) 2026 the GNEZDO authors.

GNEZDO is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0): you may use, change and pass it on; whoever passes on a changed version, or offers one to others over a network (a GNEZDO server), has to make its source code available under the same license. The third-party software it uses keeps its own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Support the project

If GNEZDO is useful to you, you can support development:

[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/m0ti0n)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/M0ti0n)

## Contact

For more info, write to **gnezdo.nest@proton.me**.
