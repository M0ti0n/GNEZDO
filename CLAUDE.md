# GNEZDO: rules for working on this repository

## Branches: production and test

| Branch | What goes in | Builds become |
|---|---|---|
| `main` | **production: bug fixes only** | versions (`## GNEZDO 1.0.x` in CHANGES.md) → a release, "latest" |
| `dev` | **new features**, under test | the `test-build` pre-release, never "latest" |

- **A new feature, or a change in how something works: `dev`.** Never straight to `main`, even when asked "just push it": say it goes to `dev` and ask if the person means otherwise.
- **A bug fix: `main`**, then merged into `dev` too (`git checkout dev && git merge main`), so the test version has it.
- **Ready for production:** `dev` is merged into `main` only when the person says so; it becomes a new version (e.g. 1.1.0: a `## GNEZDO 1.1.0 · <date> (`<commit>`)` heading in CHANGES.md and a row in README.md's version table).
- **Builds** run only when the person asks: GitHub → Actions → *Windows test build* → Run workflow, on `main` (a version) or `dev` (the test build). From the command line: `gh workflow run windows-build.yml --ref dev`.
- On the server, production updates from "latest" (`INSTALLATION GUIDE/update.sh`), the test GNEZDO from `test-build` (`INSTALLATION GUIDE/test-instance.sh update`): a test build never reaches production.

## CHANGES.md

Every change gets a line under `## Next build` (on the branch it goes to). A version heading moves those lines under `## GNEZDO x.y.z · <date> (`<commit>`)` and leaves `## Next build` with "Nothing yet.".

## What stays out of the repository

- The name of the company that uses GNEZDO, real people's names, and other software's product names (generic wording instead). Sample data uses neutral names.
- One shop's addresses, server names, machine settings or passwords (in guides: neutral examples like `nc-server`, `192.168.1.10`).

## Wording

User-facing text in American English spelling ("color", not "colour").
