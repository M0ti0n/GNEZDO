"""One nesting job: pre-pass, main nest, post-pass, within a time budget.

Used by the command line (`nestprep_cli.py nest`) and by the runner GNEZDO starts
(`nestprep_cli.py run`, see service.py).
"""
from __future__ import annotations

import copy
import dataclasses
import json
import math
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

from . import geom, psrun
from .holefill import Options, PrePass
from .postpass import PostOptions, PostPass
from .solution import expand, metrics

# Whole-job time budgets (pre-pass + nest + post-pass), on the machine it runs on.
# The post-pass gets post + post_per_sheet x the sheets of the nest: a big job has more gaps to
# fill. Its steps: fill (gaps of the emptiest sheets from later sheets), tail (the last sheets
# nested again on one sheet less), pairs and chain from what time is left, compaction last.
# (A 1358-piece job, 30 sheets: the nest alone left sheets at 55-72 %; fill + tail made it 29.)
# The main nest of Thorough and Custom runs in VARIANTS side by side when the machine has the
# cores (service.py): the same job, filled along the sheet's length and up its width first. They
# give different layouts of about the same quality; which one wins depends on the job, and only
# after the post-pass (on the test job the width-first nest had a sheet less, the length-first
# one ended better), so each variant gets its own post-pass and the best end result is kept.
# PackingSolver ignores the seed for this kind of job: two runs with other seeds are the same.
VARIANTS = [[], ["--leftover-mode", "bottom"]]

LEVELS = {
    # grace: more nest time when there is no layout yet at the end of it (then a warning)
    # Fast: one nest; more than one sheet: the last sheet emptied into the others once, then the
    # gaps filled from later sheets with the time left, then compacted (one sheet: compacted only)
    "quick": dict(total=35.0, post=15.0, post_per_sheet=0.6, post_max=45.0, grace=15.0, min_nest=10.0, max_nest=30.0,
                  stop_after=5.0, two_phase=False, variants=1,
                  pre_opts=dict(pair_max_fill=0.75, blocks=False),
                  post_opts=dict(pool_time=1.5, fill_time=1.5, fill_rounds=2, empty=True, empty_first=True, empty_again=False,
                                 tail=False, pairs=False, chain=False, compact_time=5.0, compact_max=8.0)),
    # Thorough: Rules -> Thorough: time (2, 3 or 4 min, default 3) split as Custom's minutes by Rules ->
    # Thorough: cleanup (default 45 %); the nest keeps its whole share (it used to end after 15 s without
    # a better layout: on the 1236-piece job it could end at 23 sheets, and Custom 2 min beat it).
    # Blocks off: on real jobs they never did better.
    "thorough": dict(total=180.0, post=30.0, post_per_sheet=2.5, post_max=120.0, grace=30.0, min_nest=None, max_nest=None,
                     two_phase=False, variants=2,
                     pre_opts=dict(blocks=False, block_budget=30.0),
                     post_opts=dict(pool_time=3.0, fill_time=3.0, fill_rounds=3, fill_max=30.0, empty_time=3.0, tail_time=15.0,
                                    pairs=True, chain_time=2.0, pair_time=5.0, compact_time=8.0, compact_max=60.0)),
    # a short try of one way to nest (common cut block sizes, service.py): `budget` seconds in all,
    # most of it nest, the rest a quick post-pass (as Fast)
    "trial": dict(total=None, post=0.0, post_per_sheet=0.0, post_max=0.0, grace=10.0, min_nest=None, max_nest=None,
                  two_phase=False, variants=1,
                  pre_opts=dict(pair_max_fill=0.75, blocks=False),
                  post_opts=dict(pool_time=1.5, fill_time=1.5, fill_rounds=2, empty=True, empty_first=True, empty_again=False,
                                 tail=False, pairs=False, chain=False, compact_time=3.0, compact_max=3.0)),
    # the user sets the minutes (or none: until stopped); 35 % of them go to the post-pass, whose tail
    # re-nests the last sheet with the emptiest ones (a 1236-piece job: the post-pass had 72 s of 6 min,
    # 22 sheets; with more of them: 21). The nest keeps its whole share: on a 4-thread laptop its last
    # improvement came 127 s after the one before, near the end of its time.
    "custom": dict(total=None, two_phase=False, post=30.0, post_per_sheet=2.5, post_max=150.0, grace=60.0, min_nest=None, max_nest=None,
                   variants=2,
                   pre_opts=dict(block_budget=60.0),
                   post_opts=dict(pool_time=3.0, fill_time=3.0, fill_rounds=3, fill_max=30.0, empty_time=3.0, tail_time=15.0,
                                  pairs=True, chain_time=2.0, pair_time=5.0, compact_time=8.0, compact_max=60.0)),
}


def post_budget(level: str, sheets: int) -> float:
    L = LEVELS[level]
    return min(L["post_max"], L["post"] + L["post_per_sheet"] * max(0, sheets))


def small_items(pre: dict, mapping: dict, max_sheet_share: float = 0.03, max_area_share: float = 0.25) -> dict[int, int]:
    """Item types for the second phase of a two-phase nest: plain parts (not a host with filled holes,
    not a pair) of at most 3 % of a sheet each, the smallest first, together at most a quarter of
    all the parts' area. {item type: copies}; empty when the job is too small to split."""
    bins = pre.get("bin_types") or []
    if not bins:
        return {}
    sheet = min(geom.shape_to_poly(b).area if "elements" in b else float(b["width"]) * float(b["height"]) for b in bins)
    kinds = [e.get("kind", "original") for e in mapping.get("item_types", [])]
    items = []
    for i, it in enumerate(pre["item_types"]):
        shapes = it["shapes"] if "shapes" in it else [it]
        a = sum(geom.shape_to_poly(sh).area for sh in shapes)
        items.append((a, i, int(it.get("copies", 1))))
    total = sum(a * c for a, _, c in items)
    out, acc = {}, 0.0
    for a, i, c in sorted(items):
        if (i < len(kinds) and kinds[i] != "original") or a > max_sheet_share * sheet:
            continue
        if acc + a * c > max_area_share * total:
            break
        out[i] = c
        acc += a * c
    # a split is worth it only with enough small pieces, and something left for the main nest
    if sum(out.values()) < 20 or len(out) == len(items):
        return {}
    return out


def pre_options(level: str, base: Options) -> Options:
    """The pre-pass options of a level on top of the caller's (workers, verbosity)."""
    return dataclasses.replace(base, **LEVELS.get(level, {}).get("pre_opts", {}))

# a nest that runs "until stopped" still needs a limit for PackingSolver: a week
FOREVER = 7 * 24 * 3600.0


def post_options(level: str, budget: float, quiet: bool = False, last_goal: str = "box") -> PostOptions:
    if level not in LEVELS:
        raise SystemExit(f"level must be one of {', '.join(LEVELS)}, not {level}")
    return PostOptions(budget=budget, quiet=quiet, last_goal=last_goal, **LEVELS[level]["post_opts"])


class NestError(Exception):
    """A job that cannot be nested as it is; the message says why, for the user."""


def _shapes(it: dict) -> list[dict]:
    return it["shapes"] if "shapes" in it else [it]


def _corners(s: dict):
    if "elements" in s:
        return geom.shape_to_poly(s).outer
    return [(0, 0), (s["width"], 0), (s["width"], s["height"]), (0, s["height"])]  # rectangle


def sheet_sizes(inst: dict) -> list[tuple[float, float]]:
    """Usable length x width of every sheet type: its bounding box less the edge distance."""
    out = []
    for b in inst["bin_types"]:
        x0, y0, x1, y1 = geom.shape_to_poly(b).bbox if "elements" in b else (0, 0, b["width"], b["height"])
        e = 2 * float(b.get("item_bin_minimum_spacing", 0.0))
        out.append((x1 - x0 - e, y1 - y0 - e))
    return out


def parts_too_big(inst: dict) -> list[tuple[int, str]]:
    """Part types that fit no sheet at any allowed rotation (bounding boxes; PackingSolver would
    otherwise just find no layout and not say why)."""
    sheets = sheet_sizes(inst)
    out = []
    for n, it in enumerate(inst["item_types"]):
        if int(it.get("copies", 1)) == 0:
            continue
        pts = [p for s in _shapes(it) for p in _corners(s)]
        angles = sorted({a for r in it.get("allowed_rotations", [{"start": 0, "end": 0}]) for a in (r["start"], r["end"])})

        def size(a):
            c, s_ = math.cos(math.radians(a)), math.sin(math.radians(a))
            xs = [x * c - y * s_ for x, y in pts]
            ys = [x * s_ + y * c for x, y in pts]
            return max(xs) - min(xs), max(ys) - min(ys)
        fits = any(w <= L + 1e-6 and h <= W + 1e-6 for a in angles for (w, h) in [size(a)] for (L, W) in sheets)
        if not fits:
            w, h = size(0)
            out.append((n, f"{w:.0f} x {h:.0f} mm"))
    return out


def dump(obj, p):
    with open(p, "w") as f:
        json.dump(obj, f, indent=1)


def run_job(inst: dict, binary: str, level: str, pre_opts: Options, outdir: str, quiet: bool = False, *,
            minutes: float | None = None, stop_after: float | None = None,
            should_stop: Callable[[], bool] | None = None,
            on_progress: Callable[[dict], None] | None = None, variants: int = 1,
            growth: float | None = None, budget: float | None = None, last_goal: str = "box", post_share: float = 0.35,
            tail_parallel: bool | None = None, fast_tail: bool = False, tail_threads: int | None = None,
            thorough_minutes: float = 3.0, thorough_share: float = 0.45) -> dict:
    """The whole nesting job within the level's time budget: pre-pass, nest, post-pass.

    level custom: the nest runs `minutes` (None: until stopped). stop_after: seconds with no
    better layout after which the nest ends (custom only). should_stop: polled during the
    nest; when it says so the best layout so far is kept and only the last sheet is compacted.
    on_progress gets {stage, sheets?, waste?, layout?} as the job goes on (layout: the best
    layout so far, expanded to the original parts). variants: at most this many nests side by
    side (VARIANTS, the level's own maximum applies too), each with its own post-pass; the best
    end result is kept. growth: the tree search step (each round this many times wider than the
    last; None: PackingSolver's 1.5).
    """
    say = on_progress or (lambda d: None)
    os.makedirs(outdir, exist_ok=True)
    # parts that fit no sheet are left out (nested by hand); the job goes on with the rest
    big = parts_too_big(inst)
    if big:
        inst = copy.deepcopy(inst)
        for n, _ in big:
            inst["item_types"][n]["copies"] = 0
        if not quiet:
            print("skipped, bigger than every sheet: " + ", ".join(f"#{n + 1} {t}" for n, t in big), flush=True)
    if not any(int(it.get("copies", 1)) for it in inst["item_types"]):
        raise NestError("Every part is bigger than every stock sheet")
    L = LEVELS[level]
    t0 = time.perf_counter()
    say({"stage": "prepare"})
    pre, mapping = PrePass(inst, binary, pre_options(level, pre_opts)).build()
    pre_t = time.perf_counter() - t0
    if level == "trial":
        budget = budget or 30.0
        nest_t = max(5.0, 0.7 * budget - pre_t)
        stop_after = max(3.0, 0.2 * budget)
    elif level == "thorough":
        # Rules -> Thorough: time and cleanup: as a Custom nest of that many minutes
        minutes, post_share = thorough_minutes, thorough_share
        nest_t = max(10.0, minutes * 60.0 - pre_t - post_share * minutes * 60.0)
    elif level == "custom":
        # the post-pass's share: 35 % of the minutes (6 min: about 2 min; Rules -> Custom: cleanup, post_share)
        post_t = post_share * minutes * 60.0 if minutes is not None else 0.0
        nest_t = FOREVER if minutes is None else max(10.0, minutes * 60.0 - pre_t - post_t)
    else:
        nest_t = min(L["max_nest"], max(L["min_nest"], L["total"] - pre_t - L["post"]))
        # the nest usually finds its best layout early: it ends after this long without a better one
        stop_after = L.get("stop_after")
    say({"stage": "nest"})

    # two-phase nest: the main nest gets the big and medium parts; the small ones go into its gaps
    # afterwards (PostPass step_pool), the emptiest sheet first, and on new sheets what is left
    small = small_items(pre, mapping) if L.get("two_phase") and pre.get("objective") != "knapsack" else {}
    keep = [i for i in range(len(pre["item_types"])) if i not in small]
    nest_inst = pre if not small else {**pre, "item_types": [pre["item_types"][i] for i in keep]}
    remap = (lambda sol: sol) if not small else (lambda sol: {**sol, "bins": [
        {**b, "items": [{**it, "id": keep[it["id"]]} for it in b["items"]]} for b in sol.get("bins", [])]})

    n_var = max(1, min(variants, L.get("variants", 1), len(VARIANTS)))
    if pre.get("objective") == "knapsack":
        n_var = 1   # one sheet: the fill direction is chosen by the solver itself
    lock = threading.Lock()
    shown = {"key": None, "at": None}

    def progress(best):
        best = dict(best)
        sol = best.pop("solution", None)
        n, w = best.get("sheets") or 0, best.get("waste")
        with lock:
            # the best layout of all variants so far; a variant's worse layout is not shown. The
            # waste can be missing (PackingSolver's output file not written yet): then the sheets decide
            prev = shown["key"]
            if prev is not None and (n > prev[0] or (n == prev[0] and w is not None and prev[1] is not None and w > prev[1])):
                return
            shown["key"] = (n, w if w is not None else (prev[1] if prev is not None and n == prev[0] else None))
            # when the nest found it, from the start of the job (pre-pass included), as the user
            # sees the run's clock: shown while it runs and kept with the result
            shown["at"] = best["seconds"] = round(time.perf_counter() - t0, 1)
        if sol:
            best["layout"] = expand(remap(sol), mapping)  # the best layout so far, as original parts
        say({"stage": "nest", **best})

    # the tree search sizes its rounds so the last one is done when the nest time is up, instead of
    # spending the end of it on a round that never finishes (a slow core: a round earlier); not
    # for a nest that runs until stopped. On a 1236-piece job that found its best layout in round 5-6
    # (40 s) the fitted round and a 1.33 step changed nothing; they are for jobs so big that the
    # widest useful round does not fit the time
    solver_args = [] if nest_t >= FOREVER else ["--tree-search-round-deadline", f"{nest_t:.1f}"]
    if growth and abs(growth - 1.5) > 1e-9:
        solver_args += ["--tree-search-growth-factor", f"{growth:g}"]

    def variant(k: int) -> dict:
        sub = outdir if k == 0 else os.path.join(outdir, f"variant{k + 1}")
        # no layout yet when the time is up (a hard job): a little more time, stopping at the first one
        r = psrun.solve_grace(nest_inst, binary, nest_t, L["grace"], workdir=os.path.join(sub, "nest"),
                              stop_after=stop_after, should_stop=should_stop, on_progress=progress,
                              extra_args=VARIANTS[k] + solver_args)
        if r["solution"]:
            r["solution"] = remap(r["solution"])
        if not r["solution"]:
            return {"r": r}
        nest_done = time.perf_counter() - t0
        say({"stage": "improve"})
        if r.get("stopped"):
            # stopped by hand: only the last sheet is compacted, quickly
            opts = PostOptions(fill=False, tail=False, pairs=False, chain=False, compact_time=5.0, budget=6.0, quiet=quiet,
                               last_goal=last_goal, compact_max=6.0)
        else:
            n = sum(int(b.get("copies", 1)) for b in r["solution"].get("bins", []))
            opts = post_options(level, 0.3 * budget if level == "trial" else post_budget(level, n), quiet, last_goal)
            opts.tail_parallel = tail_parallel
            opts.tail_threads = tail_threads
            if level == "quick" and fast_tail:
                # Rules -> Fast: thorough cleanup: the tail too, the post-pass up to 10 s longer (only used
                # when a try can save a sheet or empty the last one)
                opts.tail, opts.tail_time, opts.budget = True, 3.0, opts.budget + 10.0
            if level in ("custom", "thorough") and minutes is not None:
                # a Custom nest of so many minutes ends then: the post-pass gets what is left of them (all of
                # it: a nest that ended early leaves its time to the post-pass), not its own 30 s + 2.5 s a
                # sheet on top (QA 1.0.2: 1 min, 23 sheets, ran 2:41), at least 15 s
                opts.budget = max(15.0, minutes * 60.0 - (time.perf_counter() - t0))
            opts.should_stop = should_stop
        opts.workers = max(1, pre_opts.workers // n_var)
        pp = PostPass(pre, r["solution"], binary, opts, pool=small)
        sol = pp.run()
        m = metrics(inst, expand(sol, mapping)) if sol.get("bins") else {}
        last = pp.goal_score(pp.sheets[-1].items) if pp.sheets else 10.0 ** 18
        return {"r": r, "sol": sol, "log": pp.log, "nest_done": nest_done,
                "key": (m.get("sheets", 10 ** 9), last, m.get("sheet_equivalents", 10.0 ** 9))}

    if n_var == 1:
        results = [variant(0)]
    else:
        with ThreadPoolExecutor(max_workers=n_var) as ex:
            results = list(ex.map(variant, range(n_var)))
    done = [(k, x) for k, x in enumerate(results) if x.get("sol") is not None]
    if not done:
        r = results[0]["r"]
        if any(x["r"].get("stopped") for x in results):
            raise NestError("Stopped before a layout was found")
        raise NestError(f"No layout found in {time.perf_counter() - t0:.0f} s. "
                        "Try Thorough nest, or nest fewer parts at a time.")
    k, best = min(done, key=lambda kx: kx[1]["key"])
    r, sol, nest_done = best["r"], best["sol"], best["nest_done"]
    log = best["log"]
    if n_var > 1:
        log = [{"step": "variants", "seconds": 0.0, "moved": 0, "chosen": k + 1,
                "results": [{"variant": j + 1, "args": " ".join(VARIANTS[j]) or "default",
                             "sheets": x["key"][0], "equiv": x["key"][2]} for j, x in done]}] + log
    total = time.perf_counter() - t0
    dump(pre, os.path.join(outdir, "instance_pre.json"))
    dump(mapping, os.path.join(outdir, "composites.json"))
    dump(sol, os.path.join(outdir, "solution.json"))
    return {"solution": sol, "mapping": mapping, "steps": log, "variant": k + 1, "variants": n_var, "bestAt": shown["at"], "instance": inst,
            "skipped": big, "stopped": bool(r.get("stopped")),
            "seconds": {"prepass": round(pre_t, 1), "nest": round(r["time"], 1),
                        "post": round(total - nest_done, 1), "total": round(total, 1)}}
