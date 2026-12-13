# Nesting: PackingSolver + nestprep

The nesting engine GNEZDO will use, kept here so it is at hand. Nothing in the app calls it yet.

| Folder / file | What |
|---|---|
| [`packingsolver/`](packingsolver/) | A copy of [PackingSolver](https://github.com/fontanf/packingsolver) (C++, MIT license, by Florian Fontan) with our fixes applied. Version in [`PACKINGSOLVER_VERSION`](PACKINGSOLVER_VERSION). |
| [`patches/`](patches/) | Our fixes to PackingSolver, one file each, so they can be applied again to a newer version. |
| [`nestprep/`](nestprep/) | Our pre-pass (Python): puts small parts into the holes of bigger ones and pairs awkward parts before PackingSolver nests the sheet; and the post-pass that fills gaps after the nest (below). Details in its [README](nestprep/README.md). |
| [`update-packingsolver.sh`](update-packingsolver.sh) | Replaces `packingsolver/` with a newer upstream version and applies `patches/`. |

Left out of the copy: PackingSolver's `data/` (260 MB of benchmark instances), `doc/`, `img/`.
Nothing else in it was changed apart from `patches/`.

## Our fixes

| Patch | Problem | Fix |
|---|---|---|
| `0001-periodic-packing-union-of-all-pieces.patch` | `compute_combined_shape` (periodic packing) kept only the first piece of an item made of several pieces, so a part with smaller parts in its holes could be tiled over them: **overlapping layouts**. | Uses the convex hull of all pieces when they don't form one piece (safe, never overlapping). Still needed in upstream as of 2026-10-26; should be reported upstream. |

## Build (Linux)

```bash
cd nesting/packingsolver
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DPACKINGSOLVER_BUILD_TEST=OFF -DPACKINGSOLVER_USE_CLP=OFF -DPACKINGSOLVER_USE_HIGHS=ON
cmake --build build --target packingsolver_irregular
# -> build/src/irregular/packingsolver_irregular
```

The build downloads its libraries (Boost, HiGHS, nlohmann/json and Fontan's helper libraries) at
fixed versions, so it needs internet. CLP is off because it needs extra system packages; HiGHS
(open source, MIT) is the linear-programming solver instead. Then PackingSolver must be told so:
`--linear-programming-solver highs` (nestprep does this; `PACKINGSOLVER_LP_SOLVER` changes it).

The GitHub workflow **Nesting** builds it and runs nestprep on a small demo job whenever
something here changes, and keeps the built program as a download (artifact `packingsolver-linux`).

## Results (test job TEST-2787: 531 parts, 30 types, HARDOX 1 mm, sheet 3000 × 1500, 5 mm spacing)

Sheet-equivalents = full sheets + used length of the last sheet / 3000. 30 s per solve, 2-core
machine, every layout checked by nestprep's own validator (all parts placed, inside the sheet,
no overlaps, gap ≥ 5 mm).

| Run | Sheets | Sheet-equivalents | Parts in holes |
|---|---|---|---|
| Commercial nesting program (its report) | 8 | ≈ 7.49 | yes |
| PackingSolver 2026-10-23 alone | 8 | 7.96 | 0 |
| PackingSolver 2026-10-23 + pre-pass | 8 | 7.34 | 251 |
| PackingSolver 2026-10-26 alone | 8 | 8.00 | 0 |
| **PackingSolver 2026-10-26 + pre-pass** | **7** | **7.00** | 247 |

With the newer PackingSolver the pre-pass job fits on **7 sheets, one fewer than the commercial program**. The
older version on the same machine still gives 7.34, so the gain comes from the upgrade. The
"anytime" and "deterministic" modes gave the same layouts here.

## Post-pass and time levels

After the nest, `nestprep` can move parts forward into gaps. PackingSolver gets the parts already
on a sheet as obstacles, so a gap can be a hole, a bay, a pocket between two parts or a strip
along the edge.

1. **Gap filling**: parts of the last sheet go into the gaps of the earlier sheets. Off by
   default (the chain's first round does the same); kept for adding parts to a finished nest
   (`post --gap`).
2. **Chain**: from the back to the front, the gaps of each sheet get parts from any later sheet
   (latest sheet first, its right-most parts first); repeated until nothing moves.
3. **Sheet pairs**: two neighbouring sheets nested again together, as much as possible on the
   first; kept only when better. Runs before the chain, from the last pair forward.
3a. **Tail** (Thorough and Custom): the last sheet with the emptiest sheets of the nest (of the same
   sheet kind) nested again together by bin packing, as the nest itself, and kept when they need one
   sheet less; two sheets first, then three, up to six. When they come one sheet too many and that
   sheet holds only a few parts (at most 6 % of a sheet), those go into the gaps of the sheets with the
   most free area. Big parts left on the last sheet never fit a gap of a fuller sheet, so gap filling
   and the chain cannot move them; this can. The 1236-piece test job (Custom 6 min, the server's own
   nest layout): 22 sheets with two 1000 x 700 plates on the last; the last sheet with sheets 15, 16 and
   18 went on three in 6-15 s: 21 (three runs of the first variant out of three; the second variant
   stayed at 22). With no sheet saved, the result is still kept when the last sheet comes out at least
   10 % of a sheet emptier (a bigger remnant). Fast runs it only with Rules → Fast: thorough cleanup
   (`fastCleanup`, 3 s per sheet of a try, the post-pass up to 10 s longer).
4. **Compaction**: the last sheet nested again by Rules → Nesting rules → Last sheet (`lastSheet` in the
   request). `box` (default): into the smallest box at the machine's 0,0. Bands across the sheet are
   tried both ways (everything past a line is a defect, the parts as short as they can be along it),
   then the best few are squeezed in turn (the band moved to where they end, and a little inside),
   the smallest box wins. `x` / `y`: as short as possible along X / Y over the whole sheet, leaving
   one strip of the full width. It takes the post-pass time the other steps left (Fast at most 8 s,
   Thorough and Custom 60 s); Thorough's post-pass also gets the nest time the nest did not need.
   The command line tools (`compare`, `nest`, `post`) compact along X, as the benchmarks below.

A whole job (`nest` command, or `compare --post`) runs in the time of its level:

| Level | Total | What |
|---|---|---|
| `quick` (Fast) | 35 s | pre-pass, nest (the time left, 10–30 s); more than one sheet: empty the last sheet once, fill with the time left; compaction (at most 8 s). Post-pass 15 s + 0.6 s/sheet, at most 45 s |
| `thorough` | Rules: 2, 3 or 4 min (default 3) | pre-pass (no blocks); as `custom` with those minutes and Rules → Thorough: cleanup (default 45 %) for the post-pass: the nest keeps its whole share, empty, fill (≤ 30 s), empty, tail (15 s a sheet of the try), pairs and chain from what is left, compaction (up to 60 s) |
| `custom` | the user's minutes | as thorough; 35 % of the minutes go to the post-pass (tail 15 s a sheet of the try), the nest gets the rest; blocks only when chosen (experimental) |

**Nest variants** (Thorough and Custom, only with Rules → Second nest: Auto, `secondNest: true`; off by
default since GNEZDO 1.0.8's tests): with 8 or more CPU threads for the job, two main nests run
side by side, each with its own post-pass, and the better end result is kept (fewest sheets, then
sheet equivalents). Variant 1 fills each sheet along its length (PackingSolver's default), variant 2
up its width first (`--leftover-mode bottom`). On the 1236-piece test job (Thorough, 2 threads,
one variant at a time): length-first 23 sheets after the nest, 22 / 21.39 at the end; width-first
22 after the nest, 22 / 21.47 at the end. Different layouts of about the same quality, and the
winner shows only after the post-pass. Other tree-search guides (2/3) were a sheet worse.
PackingSolver ignores the seed for this kind of job, so seeds give no variety. On a machine with
fewer threads (a 4-thread PC) one nest runs, as before. Rules → Second nest: Off (`secondNest: false`)
runs one nest on any PC; the cleanup's tail then counts the other nest's threads too (16 threads: 5 tries
at once instead of 3). On the 1236-piece job the second variant never won (nest 21.336 vs 21.512 sheet
equivalents on the server; the tail made 21 only from variant 1's layout).

**Search rounds** (our patch `0002`): PackingSolver's tree search runs in rounds, each 1.5× wider
than the last, and a round gives a layout only when it finishes. The main nest now passes
`--tree-search-round-deadline` (its nest time), so a round that would not be done by then is made as
wide as still fits, instead of ending unfinished. The step is a setting (Rules → Nesting rules →
Search step, 1.2–2.0, `--tree-search-growth-factor`). On the 1236-piece test job the best layout
came in round 5–6 (about 40 s on 2 threads) and neither changed anything at 120 or 200 s; they are
for jobs so big that the widest useful round doesn't fit the time.

```bash
python nestprep_cli.py nest job.json --level quick --workers 8      # workers = threads for this job
```

Results on the three test jobs, measured on a **2-core** machine (sheets · sheet-equivalents ·
used length of the last sheet). Every layout passed the validator.

| | test 1 (TEST-2787, 531 parts) | test 2 (532) | test 3 (532) |
|---|---|---|---|
| Commercial program | 8 · ≈ 7.49 · 1475 mm | – | – |
| PackingSolver alone (30 s) | 8 · 8.00 · 3000 mm | 9 · 8.76 · 2271 mm | 9 · 8.86 · 2585 mm |
| **quick** (30 s total) | 8 · 7.43 · 1287 mm | 8 · 7.76 · 2287 mm | 8 · 7.57 · 1714 mm |
| **thorough** (90 s total) | **7 · 7.00** · 2991 mm | **8 · 7.68** · 2033 mm | **8 · 7.54** · 1607 mm |

On 2 cores the pre-pass takes 14 s, so `quick` leaves only 11 s for the nest; on test 1 that is
too short to find the 7-sheet layout (20 s finds it). The pre-pass is 83 small independent solves
and runs them side by side (`--workers`), so on an 8-thread server it should take about 4–6 s and
leave the nest about 20 s: not measured yet. A nest longer than 30 s gave the same layouts.

What the post-pass does: it shortens the last sheet by 0.1–0.3 sheet when that sheet is not
already full; it did not save a whole sheet on these jobs (the earlier sheets are 80–85 % full).
The sheet pairs and the compaction did most of it; gap filling alone moved almost nothing.

## Updating PackingSolver

```bash
nesting/update-packingsolver.sh            # newest upstream (or give a commit)
# build, then compare on a test job:
cd nesting/nestprep
python nestprep_cli.py compare job.json --solver ../packingsolver/build/src/irregular/packingsolver_irregular -t 30 --outdir out
```

If a patch no longer applies, the script stops: fix the patch (or drop it if upstream fixed the
problem) and run it again. `update-packingsolver.sh --check` tells whether `packingsolver/` is
exactly the recorded version plus our patches (the workflow checks this too).
