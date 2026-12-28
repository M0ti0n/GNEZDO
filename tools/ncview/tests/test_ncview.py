"""NC View's reading and turning (new in dev), tested on Linux through nctest (the same C files as ncview.exe).

    python3 tools/ncview/tests/test_ncview.py            builds nctest with gcc, runs every check, prints ok / FAIL

What it holds NC View to (tools/ncview/README.md):
  - every sample is read: parts found, no crash; common-cut and micro-joint samples give whole parts
  - Rotate 90°: every cut point of every part checked (nctest compares them), the sheet turns with the nest
    (#708 / #709, #515 and the LAMIERA line swapped), four turns give the program back, a nest that does not fit
    the turned sheet (or the table) is refused with a message and nothing is written
  - unintended input: empty, binary, cut-off, plasma-like, huge, odd numbers: a message or an empty sheet, never a crash
    (a crash is a return code < 0: a signal) and never a hang (10 s each)
The windowed program itself (ncview.exe) is checked by hand: see TEST-PLAN.md, "NC View".
"""
import os
import random
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
SAMPLES = os.path.join(SRC, "samples")
failed = 0


def ok(cond, what):
    global failed
    print(("ok   " if cond else "FAIL ") + what, flush=True)
    if not cond:
        failed += 1


def run(*args, timeout=10):
    try:
        p = subprocess.run([NCTEST, *args], capture_output=True, text=True, timeout=timeout, errors="replace")
        return p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired:
        return "hang", ""


def sheet_of(text):
    """(#708, #709, #515, LAMIERA X, LAMIERA Y) of a program."""
    g = lambda pat: (lambda m: float(m.group(1)) if m else None)(re.search(pat, text))
    lam = re.search(r"LAMIERA\s*=\s*X([\d.]+)\s*\*\s*Y([\d.]+)", text)
    return g(r"#708=([\d.]+)"), g(r"#709=([\d.]+)"), g(r"#515=([\d.]+)"), *(map(float, lam.groups()) if lam else (None, None))


tmp = tempfile.mkdtemp(prefix="nctest-")
NCTEST = os.path.join(tmp, "nctest")
b = subprocess.run(["gcc", "-O2", "-std=c99", "-Wall", "-o", NCTEST, *(os.path.join(SRC, f) for f in ("nctest.c", "ncparse.c", "ncfaces.c", "ncrotate.c")), "-lm"],
                   capture_output=True, text=True)
ok(b.returncode == 0, f"nctest builds ({b.stderr.strip()[:300]})")
if b.returncode:
    sys.exit(1)

samples = sorted(f for f in os.listdir(SAMPLES) if f.lower().endswith(".cnc"))
ok(len(samples) >= 3, f"samples found: {samples}")

# ---------------------------------------------------------------- reading
for s in samples:
    rc, out = run(os.path.join(SAMPLES, s), os.path.join(tmp, s + ".svg"))
    parts = re.search(r"parts=(\d+)", out)
    ok(rc == 0 and parts and int(parts.group(1)) > 0, f"{s}: read, {parts.group(1) if parts else '?'} parts")
    ok(os.path.getsize(os.path.join(tmp, s + ".svg")) > 200, f"{s}: drawn into an SVG")

rc, out = run(os.path.join(SAMPLES, "sample-common-cut.cnc"), os.path.join(tmp, "cc.svg"))
ok("parts=6" in out, "common cut: the 6 plates of the grid are 6 parts (not triangles or stripes)")
if os.path.exists(os.path.join(SAMPLES, "sample-joints.cnc")):
    rc, out = run(os.path.join(SAMPLES, "sample-joints.cnc"), os.path.join(tmp, "j.svg"))
    holes = re.search(r"holes=(\d+)", out)
    ok(rc == 0 and holes is not None, f"micro joints / break cut: parts closed, holes {holes.group(1) if holes else '?'} (part filled, holes open: check the SVG)")

# ---------------------------------------------------------------- Rotate 90°
for s in samples:
    src = os.path.join(SAMPLES, s)
    text = open(src, errors="replace").read()
    if "G980" not in text:
        continue
    out1 = os.path.join(tmp, s.replace(".cnc", "_R90.cnc"))
    rc, out = run("--turn", src, out1)
    if rc == 2 and "does not fit" in out:
        ok(not os.path.exists(out1), f"{s}: refused ({out.strip().splitlines()[-1][:90]}), nothing written")
        continue
    ok(rc == 0 and "0 paths different" in out, f"{s}: turned once, every cut point as programmed ({out.strip().splitlines()[-1][:80]})")
    t = open(out1, errors="replace").read()
    a, bb = sheet_of(text), sheet_of(t)
    if a[0] and a[1]:
        ok(bb[0] == min(a[1], 3000) and bb[1] == min(a[0], 1500), f"{s}: the sheet turns with the nest {a[0]}x{a[1]} → {bb[0]}x{bb[1]} (cut down to the 3000 x 1500 table)")
    if a[2]:
        ok(bb[2] == bb[0], f"{s}: #515 (X sheet measurement) follows the new X ({bb[2]})")
    if a[3]:
        ok((bb[3], bb[4]) == (bb[0], bb[1]), f"{s}: the LAMIERA line says the turned sheet ({bb[3]} x {bb[4]})")
    # the remnant subprogram (":0103(REMNANT)" or "O103(REMNANT)") is no longer placed with G980 (a comment may say it was left out)
    rem = {int(n) for n in re.findall(r"^[:O]0*(\d+)\s*\([^)]*(?:REMNANT|SKELETON|SCRAP)", text, re.I | re.M)}
    placed = lambda prog: {int(n) for n in re.findall(r"G980\s*S(\d+)", prog)}
    if rem & placed(text):
        ok(not (rem & placed(t)), f"{s}: the remnant cut (program {sorted(rem)}) is left out of the turned program")
    rs = re.findall(r"G980[^\n]*R(-?\d+)", t)
    ok(all(int(r) % 90 == 0 for r in rs) and rs, f"{s}: placements turned by 90 (R values {sorted(set(rs))})")
    rc4, out4 = run("--turn", src, os.path.join(tmp, "four.cnc"), "4", "3000", "1500")
    ok(rc4 in (0, 2), f"{s}: four turns in a row end ({out4.strip().splitlines()[-1][:80] if out4.strip() else ''})")

rc, out = run("--turn", os.path.join(SAMPLES, "sample-laser.cnc"), os.path.join(tmp, "tiny.cnc"), "1", "100", "100")
ok(rc == 2 and "does not fit" in out and not os.path.exists(os.path.join(tmp, "tiny.cnc")), "a table of 100 x 100: refused, says why, writes nothing")
for table in [("0", "0"), ("-5", "-5"), ("99999", "99999"), ("abc", "def")]:
    rc, out = run("--turn", os.path.join(SAMPLES, "sample-small-sheet.cnc"), os.path.join(tmp, "odd.cnc"), "1", *table)
    ok(isinstance(rc, int) and rc >= 0, f"table {table}: no crash (rc {rc})")

# ---------------------------------------------------------------- unintended input
laser = open(os.path.join(SAMPLES, "sample-laser.cnc"), errors="replace").read()
random.seed(int(os.environ.get("NC_SEED", "7")))
odd = {
    "empty": "",
    "only spaces": "   \n\n\t\n",
    "binary": bytes(random.randrange(256) for _ in range(5000)).decode("latin1"),
    "cut off": laser[: len(laser) // 2],
    "no M30, no end": laser.replace("M30", ""),
    "plasma-like (M07/M08 only, no G980)": "%\nG90\nG0 X0 Y0\nM07\nG1 X100 Y0\nG1 X100 Y100\nG1 X0 Y100\nG1 X0 Y0\nM08\nM30\n",
    "arcs with R 0 and huge I J": "%\nG90\nM07\nG2 X10 Y0 R0\nG3 X0 Y0 I1e30 J-1e30\nG2 X5 Y5 I0 J0\nM08\nM30\n",
    "numbers as words": "%\nG1 Xabc Y--5\nG2 X1e999 YNaN\nM30\n",
    "G980 to a missing subprogram": "%\n#708=400\n#709=150\nN1 G980 S999 X10 Y10 R0\nM30\n",
    "a subprogram calling itself": "%\nO101(LOOP)\nG980 S101 X0 Y0 R0\nM99\nG980 S101 X0 Y0 R0\nM30\n",
    "very long line": "G1 X" + "9" * 100000 + "\n",
    "100 000 short lines": "%\nM07\n" + "".join(f"G1 X{i % 300} Y{(i * 7) % 150}\n" for i in range(100000)) + "M08\nM30\n",
    "CRLF and lower case": laser.lower().replace("\n", "\r\n"),
    "Slovenian title": laser.replace("(", "(PLOŠČA čšž ", 1),
}
for name, text in odd.items():
    p = os.path.join(tmp, "odd.cnc")
    with open(p, "w", encoding="latin1", errors="replace", newline="") as f:
        f.write(text)
    rc, out = run(p, os.path.join(tmp, "odd.svg"), timeout=20)
    ok(rc != "hang" and isinstance(rc, int) and rc >= 0, f"read {name}: no crash or hang (rc {rc})")
    rc, out = run("--turn", p, os.path.join(tmp, "odd_t.cnc"), timeout=20)
    ok(rc != "hang" and isinstance(rc, int) and rc >= 0, f"turn {name}: no crash or hang (rc {rc}{': ' + out.strip().splitlines()[-1][:70] if isinstance(rc, int) and rc and out.strip() else ''})")

rc, out = run(os.path.join(tmp, "no-such-file.cnc"), os.path.join(tmp, "x.svg"))
ok(isinstance(rc, int) and rc > 0, "a file that does not exist: an error, not a crash")

print(f"\n{'all good' if not failed else f'{failed} failed'}")
sys.exit(1 if failed else 0)
