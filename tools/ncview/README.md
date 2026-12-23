# NC View

A small Windows program for the **laser's** PC that draws a sheet and its parts from a laser NC program, so you can
check at the machine that the program is the layout you expect (the same as the sheet in the nest report), and turn
a part or a small nest to fit the remnant on the table.

- **One file, nothing to install:** `ncview.exe` (32-bit, about 100 KB). Runs on Windows 2000 and every newer
  Windows. It writes nothing but `ncview.ini` next to itself (the folder, the window, the buttons' state).
  It can also be started straight from a server folder.
- **Never changes a program.** Rotate 90° saves a new file next to the program; nothing else is written on the
  PC or the server.

## Using it

| | |
|---|---|
| **Folder...** | the folder with the NC programs (a server folder too, e.g. `\\nc-server\nc\laser`). The list shows its programs (name, then date and time; it scrolls sideways for long names), newest first, and refreshes by itself every 10 s (and with **Refresh** / F5). Click a program, or go through them with the arrow keys. |
| **Open...** (Ctrl+O) | any other program; or drop a file onto the window. |
| **The sheet** | parts as filled shapes (holes open), marking in blue, the remnant cut dotted red, the zero point as a red cross. No rapid moves. A part is any area closed in by cuts, whichever programs cut its sides, so common-cut layouts (grids, snakes, honeycombs: one program cutting the shared lines, others the holes) show each part on its own. |
| **Rulers** (mm) | the sheet in white, the area the parts take in blue, the selected part in orange; the top line gives the sheet size and the used area (*used X x Y*). The mouse position is at the bottom right. |
| **Slider** | 0 = the whole sheet. Each step is the next program placement in cut order; its lines are drawn thick orange. A part turns orange at the step that cuts its last side, then green; parts not cut yet are grey. Also the big ◀ ▶ buttons at both ends, PgUp / PgDn, or arrow keys and Home / End after clicking the sheet. Clicking a part jumps to the step that finishes it. |
| **Code** | shows the program next to the sheet; the line of the current part is selected. |
| **Numbers** | on each part, the step that finishes it (when the part is big enough on the screen). In a common-cut grid several parts can have the same number. |
| **Rotate 90°** | turns the program 90° counterclockwise, to fit a part or a small nest to the remnant on the table; press again for 180° and 270°. The turned nest is shown first (the title says *not saved*), then **Save as...** (Ctrl+S) writes it as a new file next to the original, never over it: `19_1.CNC` → `19_1_R90.CNC` (`_R180`, `_R270`). Each part is cut exactly as programmed, leads included, only turned with it; the nest keeps its corner distance. Only the part placements change (`G980 ... X Y R`, R plus 90); the remnant cut is left out. **The sheet turns with the nest** (its X and Y swapped in `#708` / `#709`, the X sheet measurement `#515` and the `LAMIERA` line: 400 × 150 becomes 150 × 400), as long as the turned sheet fits the machine table (`TableX` / `TableY` in `ncview.ini`, 3000 × 1500 if not set); a full-size sheet would not, so it stays as it is and only the nest turns on it. A nest that fits neither is not turned. **Before the first real job, cut one small turned part on scrap** to check that the machine turns parts the same way. |
| **Zoom** | mouse wheel (around the mouse), + / −; drag to move; double-click or **Fit** (F) to see all. |

The screen can be small: at 800 × 600 it opens maximized; **Files** hides the list for more room.

## What it reads

- **Programs with part subprograms** (one program per part, placed on the sheet by `G980 S<sub> X Y R`):
  each placement is a step, with the part's name from its subprogram's title. Sheet size from `#708=` / `#709=`
  (or `G920 … A B`), material from `(MAT = …)`, the remnant cut from a subprogram titled `REMNANT`.
- `G0 G1 G2 G3`, `G90 / G91`, arcs by `I J` (from the start point) or `R`. Beam on: `M98 P8030…8039`
  (`P8033` = marking) or `M07` / `M03`; off: `G65 P8041` or `M08` / `M05`. `E004` = marking.
- Parts: all cut lines of the sheet (not the remnant cut) are joined where they meet or cross (closer than 0.05 mm);
  every closed area is a part, an area inside a part a hole (a part inside a hole a part again). Gaps a part keeps on
  purpose count as closed: a contour that stops short of its start (a break cut or micro joint: up to a tenth of
  its size, at most 15 mm), and an outline cut in pieces with micro joints between them (ends up to 2 mm apart).
- Program flow (`IF`, `GOTO`, `WHILE`) is not followed: every move is drawn once, so pre-pierced contours
  appear once, as cut.

## Building

GitHub → Actions → **NC View build** → Run workflow (tick *publish* to put `ncview.exe` on the `ncview`
pre-release). It builds with MinGW for i686 (`-march=i686`, x87 floating point, no SSE2, Windows 2000 subsystem
version), checks that the `.exe` asks Windows only for functions Windows 2000 has, and draws `samples/` into
pictures: `ncview.exe --render <program> <picture.bmp> [step] [width] [height]`.

The reading and turning (`ncparse.c`, `ncfaces.c`, `ncrotate.c`) is plain C without Windows, so it can be tried on any computer:

```
gcc -O2 -std=c99 nctest.c ncparse.c ncfaces.c ncrotate.c -lm -o nctest
./nctest samples/sample-laser.cnc sample.svg
./nctest --turn samples/sample-laser.cnc turned.cnc
```
