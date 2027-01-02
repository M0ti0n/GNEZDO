---
title: GNEZDO
subtitle: User Manual
tagline: Laser and plasma nesting software for sheet-metal shops
edition: Chapters 1-9 - GNEZDO 1.0.4, 6 Dec 2026
footer: GNEZDO User Manual
page: Page
---
# 1. Introduction

## 1.1 What is GNEZDO?

GNEZDO is nesting software for laser and plasma cutting. It takes the flat parts you need to cut, arranges them on sheets of material so that as little material as possible is wasted, and prepares the cutting paths and NC programs for the machine.

## 1.2 What is it for?

GNEZDO covers the whole path from a drawing file to an NC program:

- **Import** 2D parts from DXF, DWG and SVG files and repair or draw geometry (Import 2D); unfold 3D sheet-metal parts from STEP files (3D Extractor).

- **Store** parts, jobs, projects and remnants (leftover material) in a database, with part versions that can be restored.

- **Create jobs** in the work part list, with materials, thicknesses, quantities and stock sheets.

- **Nest automatically** (Fast, Thorough, Custom) or **manually**, with common cut, blocks and several solutions to compare.

- **Process** the nests: cut order, lead-ins and lead-outs, micro joints, break cuts, remnants, simulation, and post-processing to the NC program of your machine.

- **Report** with a nest report and a cost report.

- **Special tools**: plug-in tools that make flat parts from values you type, for example sheet-metal fittings. They are not part of the app itself and are added separately (chapter 6).

## 1.3 How you run it

GNEZDO can run in two ways.

- **Server version.** It runs on a server in your company (for example a Windows PC) and everybody works in the browser. Data is kept in a database: SQL Server, PostgreSQL or SQLite, chosen in the browser on the server's first start. Users sign in. A new server starts with one user, **Admin**, with no password; an admin sets a password and adds the other users in Settings > Administration.

- **Desktop version** for Windows and Linux. It is for one person on one PC, needs no database setup, and keeps its data (SQLite) in your own app-data folder. Its window opens maximized (F11 makes it full screen). Closing the window closes GNEZDO, so X always asks first. GNEZDO keeps running while the window is left open, overnight or while the PC sleeps.

## 1.4 Basic workflow

Most work follows the same steps. Each one is explained in its own chapter later in this manual.

| Step | What you do |
|---|---|
| **1 Import parts** | Drop DXF, DWG or SVG files (or STEP files in the 3D Extractor), check the parts, fix problems and save them to the database. |
| **2 Create a job** | Choose parts, quantities, material and stock sheets in the work part list. |
| **3 Nest** | Let GNEZDO arrange the parts automatically, then refine the result by hand if needed. |
| **4 Process** | Generate the cut path, adjust leads and cut order, then post-process to the NC program. |
| **5 Report** | Print the nest report and the cost report; keep the result with the job. |

## 1.5 Development status

GNEZDO is under active development and changes often. This manual follows **GNEZDO 1.0.4** (6 December 2026). From version 1.0 every build is a version of its own (1.0, 1.0.1, 1.0.2 ...), kept on the release page on GitHub; **Settings > About** shows which version you have, and **Check for updates** says whether a newer one is out. Tube and profile nesting is not built yet. The 3D Extractor sorts tubes and profiles into their own groups and does not unfold them (they are cut to length, not on the laser); **Unfold anyway** unfolds one when you need it. Some functions may differ slightly in your build.

## 1.6 The left rail and how this manual is organized

The left rail of the application holds the sections below, top to bottom. Every section chapter follows the same pattern: a screenshot, a short introduction, then the tools, each with its button as it looks in the application, what it does and how to use it.

| Button | Section | What it is for |
|---|---|---|
| ![](img/3_1.png) | **Home** | Start screen: recently added parts and recent jobs. Section 1.7. |
| ![](img/3_2.png) | **New job** | Starts a new job and opens the job workspace. Chapter 4. |
| ![](img/3_3.png) | **Parts** | Search and manage the saved parts. Chapter 5. |
| ![](img/3_4.png) | **Import 2D** | Bring in and repair 2D parts, or draw a new one. The bubble counts parts waiting to be processed. Chapter 2. |
| ![](img/3_5.png) | **3D Extractor** | Flat patterns from STEP parts. Chapter 3. |
| ![](img/3_6.png) | **Special tools** | Plug-in tools that make parts from values, such as fittings. Chapter 6. |
| ![](img/3_7.png) | **Jobs** | Job search, cut-by-sheet status. Chapter 7. |
| ![](img/3_8.png) | **Remnants** | Search and manage saved remnants. Chapter 8. |

The **GNEZDO** logo at the top left of the window opens **Settings**: machines, technology tables, rules, personal and data settings (chapter 9). Beside it are Save, Save as, Undo and Redo, then a tab for every open job or part. Icons in this manual are taken from the application, so you can find a tool by matching its icon.

## 1.7 Home

![Home: recently added parts on the left, recent jobs on the right (desktop version).](img/4_1.jpg)

Home is the start screen. It has two columns:

- **Recently added parts**: the newest parts with a small drawing, the project, material and thickness, and how long ago they were added. Clicking a part, or **All parts**, opens the Parts panel.

- **Recent jobs**: the jobs created or changed last, with the materials and thicknesses they use and their state: **Nested** (every part nested and every sheet post-processed) or **In progress** (anything still to do). Click a job to open it; **All jobs** opens the Jobs search.

On the **server version** the jobs column is split: **Open now** on top lists the jobs open at this moment and who is working on each, and **Recent** below lists the other recent jobs. Home refreshes itself every few seconds.

## 1.8 Good to know

- **GNEZDO is not answering.** When the page cannot reach GNEZDO, an orange band at the top says so and what to do. On the desktop version GNEZDO has stopped: start it again from its icon, and the open window connects again by itself, with your work as it was (close the new window it opens). On the server version the page tries again every few seconds. Nothing can be saved until it answers; the band then says GNEZDO answers again, with no reload needed.

- **Restore unsaved work.** Every job tab with unsaved changes is copied every few seconds. If GNEZDO is closed (or stops) before you save, the next start lists those jobs: **Restore** opens a job as it was, **Discard** drops the copy, **Later** asks again next time. A nest that was still running is not in the copy: nest it again after restoring.

- **Page zoom is off.** Ctrl + mouse wheel, a touchpad pinch and Ctrl + / Ctrl - do not make the whole page bigger or smaller. The drawing views (Import 2D, Manual nest, the 3D Extractor) keep their own wheel zoom. Ctrl 0 sets a page zoomed before back to 100 %.

# 2. Import 2D

![Import 2D: a part from the sample drawings, with the tool strip on top and the Geometry check panel on the right.](img/5_1.jpg)

## 2.1 What it does

Import 2D is where a drawing becomes a part. You bring in DXF, DWG or SVG files, GNEZDO sorts the lines into what the machine will do with them, you fix anything that is wrong, and then you process the part, which saves it to the database ready for jobs. You can also draw a part from scratch on the New part canvas.

Lines are recognized from their layers and colors as:

- **cutting contours** (outer outline and holes),

- **tracing** (engraving: marked, not cut through),

- **open cuts** (connected cut lines inside a part),

- **holes** marked for slow cutting, and **common cut** lines shared with a neighboring part.

## 2.2 Getting files in

- Drop files or whole folders on the Import 2D **list**, or use the **Folder** and **File** buttons. Files dropped anywhere else are not taken; the list opens with a note instead. With an empty list, **Try it with two sample drawings** loads two examples.

- **DXF** and **SVG** are read directly. SVG sizes come from the document's width and height; with no unit, one user unit is one millimeter (the list says so).

- A file that says it is drawn in other units (for example inches) is read as millimeters, and the list says so. Its **Read as inches** button (or the unit the file names) scales it to millimeters; Undo takes it back.

- **DWG** needs a converter on the GNEZDO server (the free ODA File Converter, or LibreDWG's dwg2dxf). Without one, the list says so.

- **New part** (beside Folder and File) opens an empty 1000 x 700 mm canvas with 0,0 at the lower left, one part at a time.

- A file already in the list is not added again; a note says so.

- Double-click a file in the list to open it. The rail bubble counts the parts waiting to be processed. A part that came from the 3D Extractor shows a 3D chip with its quantity.

Every part has its own tab, marked **2D**.

## 2.3 Working on the canvas

| Action | How |
|---|---|
| **Pan** | Hold the middle mouse button and drag. Only the middle button pans. |
| **Zoom** | Mouse wheel, zooming where the pointer is. |
| **Fit** | Fit button, or double-click the middle button (wheel). |
| **Pick lines** | With no tool on: click a line, arc or circle; Ctrl+click adds more; Esc clears. |
| **Pick with a window** | Drag with no tool on. Left to right picks lines fully inside; right to left picks lines it touches; Ctrl adds to the picked. |
| **Pick everything** | Ctrl+A with no tool on. |
| **Delete** | Delete key erases the picked lines. Undo (Ctrl+Z) brings them back. |
| **Copy and paste** | Ctrl+C copies the picked lines; Ctrl+V hangs the copy on the pointer by its middle. Each click places a copy; Esc or right click stops. The copy can go into another part. |
| **Step back** | Esc or right click steps back or ends the current tool. |
| **Tip cards** | Rest the pointer on a tool's button for 2 seconds: a card shows its name, its keys and how to use it (a grayed-out tool says why first). It stays 3 seconds after you move away; moving to another tool shows that one's at once; a click closes it. On a tablet, press and hold the button. The same on the job toolbar, the 3D Extractor and Special tools. |
| **Center of a circle** | Hover over a circle or an arc: its center shows as a small blue cross, with any tool or none. |
| **Drag by grips** | Lines drawn here show small blue grips: drag a line end to stretch it or its middle to move it; a circle or arc center to move it, a point on it to change the radius. Points snap while dragging. |

**Lines from the file stay one block.** Picking one of them picks them all, so an imported part is only rotated, mirrored or moved whole. Lines you draw in Import 2D move on their own. Lines from the file are locked: they have no grips, but every tool still works on them.

**Snapping.** While drawing, the pointer snaps to ends, middles, centers, quadrants of circles and arcs, crossings, and perpendicular and tangent points from the last point. Which snaps are on is set in Settings > Rules > Import rules > Snapping while drawing. Within 3 degrees of horizontal or vertical a line snaps exactly, and a dashed guide shows it (it can be turned off there too).

**Dynamic input.** Boxes next to the pointer take typed values while you draw. Tab moves to the next box, Enter applies, Esc steps back, and a box left empty follows the pointer. The boxes show the live value in gray.

## 2.4 The tool strip

The strip holds, from left to right: Extend, Trim, the **Drawing** group, Align H, Align V, Erase, the **Dimension** group, Annotation, Markings, Scale, the **Manipulate** group, Trace, Open cut, Hole, Common cut, Color lines, Sweep, Check lines and Process. A group button (with a small triangle) opens its tools below the strip; while one of them is on, the group button shows it. The group stays open while you use its tools; another group's button, or a second click on its own, closes it. When the window is narrow, arrows at the ends scroll the strip.

![The Drawing group open below the tool strip, with the Polygon tool on: its boxes by the center and the FLAT / CORNER strip at the bottom.](img/polygon.jpg)

## 2.5 Drawing tools

Drawn lines are cutting lines.

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/7_2.png) | **Drawing** | Opens the drawing tools below. |
| ![](img/7_3.png) | **Line** | Click the start, then the end, or type Length [Tab] Angle + Enter (positive angle turns counterclockwise, negative clockwise). |
| ![](img/7_4.png) | **Circle** | Click the center, then a point on it, or type the diameter (for example 20) + Enter. |
| ![](img/7_5.png) | **Arc** | Click the start, a point the arc goes through, then the end. |
| ![](img/7_6.png) | **Rect.** | Click one corner, then the opposite one, or type X [Tab] Y + Enter (for example 200 [Tab] 100). |
| ![](img/ic_polygon.png) | **Polygon** | Click the center, then a point; or type and press Enter. The boxes by the center: **Corners** (3 to 100; your last number, 6 at first), the **size** and the **Angle**. The size is **FLAT**, the width across flats (the middle of a side lands where you click), or **CORNER**, the diameter of the circle through the corners (a corner lands where you click). Switch with the strip at the bottom, in the boxes, or with F / C. Even numbers of corners start on FLAT, odd ones on CORNER. The size box is active first (Tab: Angle, Corners); a box left empty follows the pointer. The polygon is ordinary joined cutting lines; one Ctrl+Z takes it away. |
| ![](img/7_7.png) | **Slot** | Click the center of one end, the center of the other, then a point for the radius; or the first center, then Distance [Tab] Radius [Tab] Angle. The dashed center line is kept. |
| ![](img/7_8.png) | **Aid line** | An endless dashed blue line through two points, or a point and a typed angle. With Ctrl held, click a line, then a point or a parallel line, and the aid line goes half way between. With lines picked and no tool on, Aid line turns them into aid lines (dashed, never cut). |
| ![](img/8_1.png) | **Offset** | Click a line, arc, circle or aid line, then click the side or type the distance + Enter. The distance stands next to the pointer. |
| ![](img/8_2.png) | **Radius** | Rounds a corner: click a corner where exactly two lines meet and type R. It can be no bigger than the shorter line allows. |
| ![](img/8_3.png) | **Chamfer** | Click a corner, then type Distance 1 [Tab] Distance 2. |

## 2.6 Dimension tools

Dimensions and aid lines are saved with the part and shown again in Import 2D only; they are never cut or nested. Erase removes them, and the export has a **With dimensions and aid lines** check box (layers DIM and AID). Dimension numbers are shown large for readability.

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/8_4.png) | **Dimension** | Opens the dimension tools below. |
| ![](img/8_5.png) | **Length** | Click two things: end points, lines, or the centers of arcs and circles. Then click where the dimension goes. A length along a contour's own line is drawn a little off the line, on the side away from the part's middle, with extension lines to the points measured. |
| ![](img/8_6.png) | **Diameter** | Click a circle or arc, then where the dimension goes. |
| ![](img/8_7.png) | **Radius** | Click an arc or circle, then where the dimension goes. |
| ![](img/8_9.png) | **Arc L** (arc length) | Click an arc: its length along the curve is drawn beside it, with extension lines from its ends. The message also gives its radius and angle. A full circle has no ends, so for a circle it says the circumference instead. |
| ![](img/8_8.png) | **Angle** | Click two lines near the ends that form the angle, then where the dimension goes. |

## 2.7 Editing tools

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/9_1.png) | **Extend** | Click a line near the end to lengthen it to the next line. Shift+click trims instead. Ctrl+click two straight lines: both are lengthened (or cut back) to where they cross. |
| ![](img/9_2.png) | **Trim** | Click the piece of a line to cut off; all lines are cutting edges. Shift+click extends instead. |
| ![](img/9_3.png) | **Align H** | Click a straight line: the whole part turns counterclockwise until that line is horizontal. |
| ![](img/9_4.png) | **Align V** | Click a straight line: the whole part turns counterclockwise until that line is vertical. |
| ![](img/9_5.png) | **Erase** | Removes lines, dimensions and aid lines you click. The Delete key does the same for picked lines. |
| ![](img/9_6.png) | **Scale** | Click a line, arc or circle, or drag a window (Ctrl+A for everything; or pick first, then Scale), then type a size with a unit (for example 200mm) or a scale factor (for example 2) in the box that opens. Enter scales the whole part. |
| ![](img/9_7.png) | **Sweep** | Cleans a drawing. Highlighted: lines on top of other lines (within 0.1 mm), lines outside the part outline, and loose points. Click a highlighted line to keep it; Delete removes the rest. |
| ![](img/9_8.png) | **Check lines** | Shows or hides the Geometry check panel (2.11). When everything is right it says: All contours are closed: ready to process. |

## 2.8 Manipulate tools

The green **Manipulate** group moves and copies lines. Rotate, Mirror and Move all pick the same way: click, Ctrl+click or a window, Ctrl+A for the whole part, and Enter, letting go of Ctrl or a right click when done. Lines picked before the tool is turned on (no tool on: click, Ctrl+click or a window) are taken as they are, and the tool goes straight on to its next step; the same works for Scale and both patterns.

![The Manipulate group open below the tool strip.](img/9_9.jpg)

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/ic_manipulate.png) | **Manipulate** | Opens the manipulate tools below. |
| ![](img/10_2.png) | **Rotate** | After picking, click the point to turn around (ends, middles and centers snap), then turn by hand (0 degrees = right; whole degrees, caught within 3 degrees of every 45) or type the angle + Enter (+ counterclockwise, - clockwise). A preview shows the result; Esc steps back. |
| ![](img/10_3.png) | **Mirror** | After picking, click the mirror axis: any straight line (also one of the part's own) or a dashed aid line. The mirror image shows in green. A small box at the pointer then asks what to do with the original: **Keep** (a mirrored copy is added) or **Delete** (mirrored in place). Click one or press K / D; Enter takes the marked one (your last choice); Esc goes back to picking the axis. |
| ![](img/10_4.png) | **Move** | After picking, click the pick-up point, then click the new place, or type distance [Tab] angle + Enter (0 degrees = right). |
| ![](img/10_5.png) | **Linear pat.** | Pick what to copy, click the pick-up point, then type count [Tab] distance [Tab] angle + Enter, or click where the next copy goes. The count includes the original. One Undo removes the copies. |
| ![](img/10_6.png) | **Circular pat.** | Pick what to copy, click the axis point, type the count (the original included) + Enter to spread them evenly round the full circle, or [Tab] an angle to spread them over less. |

## 2.9 Text and marks

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/10_7.png) | **Annotation** | Drag a box (or click) and type, as the text tool in Paint. Set the text height (mm) in the bar above the box. Wraps at the box's width; Enter starts a new line. Move or resize the box by its frame and 8 handles. Click outside, OK or another tool places it; Esc or Cancel drops it. Placed text becomes tracing (engraved) lines. |
| ![](img/10_8.png) | **Markings** | Click where the marking goes, then in the panel choose: 1. the marking (U, V, cross +, cross x, octagon with a slash; click or keys 1 to 5), 2. an annotation (optional, for example M8; Enter), 3. the size: SMALL (half), MEDIUM (12 mm), BIG (twice). Clicking the size places it. The marking is centered on the place with the annotation to its right, and everything is traced right away. A dashed preview shows it first; Esc or Back steps back; right click drops it. |

## 2.10 Line roles

These tools change what the machine does with a line.

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/ic_trace.png) | **Trace** | Tracing is engraved, not cut through. Click a line, or drag a window, to mark it; again to unmark. |
| ![](img/ic_open_cut.png) | **Open cut** | A cut inside the part with no lead-in or lead-out, piercing exactly at one end. Click a line, or drag a window, to mark it; again to unmark. |
| ![](img/10_11.png) | **Hole** | Marks holes to be cut at a slower speed by machines that can (for example plasma). On a machine with Hole compensation set (Settings > Machines), marked holes are cut that percentage of the drawn size, for example 115 % gives a 23 mm hole from a 20 mm drawing. |
| ![](img/11_1.png) | **Common cut** | A part with Common cut ticked may share every straight line of its outline with a neighbor, shown blue. This tool does the opposite: click a line or window a few to leave them out (cut on their own, dashed); click again to take them back. Holes and arcs are never common cut. |
| ![](img/11_2.png) | **Color lines** | Paints lines with a color from your own color lists, which sets their operation: cutting contour, tracing or open cut (exact HEX and AutoCAD colors, any shade, grays). One list entry is No common cut. |

## 2.11 Geometry check

Parts from files are checked all the time. The panel lists problems (open contours, crossing contours, splines, and so on) with balloons on the drawing. Some checks to know:

- **No cutting outline**: a drawing whose lines are all tracing or open cut is flagged and not processed.

- **Contours cross each other**: real crossings (a figure eight, a hole over the edge) are found; a hair-thin overlap at a sharp corner is not.

- **Arc with the same start and end**: a full circle drawn as an arc; **Remove** takes it out.

- **Splines** block processing: the list marks the part (for example splines (4)) and Process all leaves it out until **To polyline** turns them into lines and arcs within a tolerance set in Settings > Rules > Import rules > Splines to polyline (0.001 to 1 mm, default 0.1 mm). Undo brings the splines back.

- **Contour inside a hole** (often a hole drawn twice, like a 10 mm circle left in a 10 mm slot): **Remove** takes it out. Until then the list marks the part and Process all leaves it out.

- **Loose ends**: each gap or overshoot is listed with its size and a **Close**, **Trim** or **Erase** button; **Fix all under 1** **mm** fixes the small ones at once.

- **Save as remnant**: saves the drawing's outline (its biggest closed cutting contour, with the closed ones inside as holes) as a remnant, after a dialog for name, material, thickness, pieces and a note.

- **Save to list**: names a part that is not finished and keeps it in the import list to wait.

- On a part drawn in Import 2D, a green CHECK button replaces the status; the check does not run while you draw. Process needs it.

The part's own nesting rules (for example 180 degrees only and no mirror for a flat pattern from 3D) are shown here too.

## 2.12 Properties and processing

- **Properties** at the top of the Import 2D list: set material and thickness, which come only from your machines' Technology tables, the project, a description and the nesting rules (rotations, Mirror, Filler, Common cut). Every part must belong to a project.

- **Check lines** under Properties checks the whole list; **Process all** saves every part that is ready. With no project set, the hint under the button says so and the Project box is highlighted, like Material and Thickness. A new project typed in the Project box is saved with **Enter** (or Save new project); on a project not saved yet the Process box opens by itself.

- If a part with the same project and name already exists, you choose whether to replace it; jobs that use the old one keep it. Earlier versions of a part can be restored later.

- Closing a New part tab with something drawn asks: Discard, Cancel, Add to the list, or Process.

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/11_3.png) | **Process** | Saves the open part to the database (its tab closes). It is grayed out, as here, until the part has no problems left. |

# 3. 3D Extractor

![3D Extractor: the list of STEP parts, the 3D part and its flat pattern side by side, and the part's panel on the right.](img/12_1.jpg)

## 3.1 What it does

The 3D Extractor turns sheet-metal parts from STEP files into flat patterns and sends them to Import 2D. It reads STEP parts and assemblies, finds the sheet-metal parts, unfolds them along their bends and shows the 3D part and its flat pattern side by side. Nothing is saved to the database from here: the finished flat pattern goes to Import 2D, where it is checked and processed like any other part.

## 3.2 Getting STEP files in

- Use **Folder** or **STEP files** on the list, or drop STEP files on the 3D Extractor list. Files dropped anywhere else are not taken; the list opens with a note instead. The files are read in the browser.

- Every body becomes a part in the list with its name and quantity. For an assembly the quantity is how many times the part is placed in it.

- Parts are grouped as Sheet metal, Surfaces, Tubes, Profiles, Other parts and Hardware, and a search box finds them by name. The kind is judged on the part's own shape and size, so it does not depend on how the part is placed in the model. Double-click a part to open it.

- **Hide hardware** is on by default. Bolts, nuts, washers, pins and the like are found by their names (bolt, screw, nut, washer, DIN, ISO, EN numbers, M8x20 and so on) and by their shape.

- Colors and materials are read from the STEP file where it gives them. A material named in the file becomes the part's material when your Technology tables know it. Otherwise the panel shows what the file says, with a use it button.

- The rail button opens the part you had open last, or an empty screen until a STEP file is dropped. Tabs of 3D parts show **3D**.

## 3.3 Tubes and profiles

Tubes (round, square and rectangular) and profiles (angles, flat bars, round bars and the like) are listed in their own groups with their section and length, for example 48.3 x 2.6 - L 1200. They are cut to length, not on the laser, so they are **not unfolded**: the panel shows **Cut to length**, and Send to Import 2D is off. **Unfold anyway** unfolds one when you do want its flat pattern.

![A tube: listed under Tubes with its section and length, not unfolded, with Unfold anyway.](img/13_1.jpg)

## 3.4 The screen

An open part shows the **Part** (3D) and its **Flat pattern** side by side, with the panel on the right.

| Action | How |
|---|---|
| **Turn the 3D part** | Drag with the mouse. |
| **Move the 3D part** | Right or middle drag, or Shift + drag. |
| **Zoom** | Mouse wheel, zooming where the pointer is. The flat pattern also has + / - and Fit buttons. |
| **Fit** | Double-click the middle button (wheel): the 3D view shows the whole part again; the flat pattern does Fit. |
| **Look at a face** | Double-click a face, or use Face view. |
| **Move the flat pattern** | Drag it (right or middle button while measuring). |
| **Make one pane bigger** | Click the arrow in that pane's title. The other pane folds to a narrow strip; click the strip to put them side by side again. |

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/13_2.png) | **Solid / wireframe** | In the Part pane's title. Switches between a solid part and a wireframe; edges hidden behind the part are drawn dashed in wireframe. Lit means wireframe. |
| ![](img/13_3.png) | **View** | In the Part pane's title. Opens the View options: Edge lines thickness and face Colors: Unfold (the default), STEP file (the colors the file gives) or Material (a color set per material). The choice is remembered. |

## 3.5 Sheet-metal information

For a sheet-metal part the panel shows the thickness found, the number of bends (up and down), the flat size, the K-factor (the bend allowance uses inner radius + K x thickness) and a bend table with angle, UP or DOWN, inner radius and length. The flat pattern is always laid with the top side up and mirrored when needed; a bent part's flat pattern is never mirrored when nesting (its bend marks would lie underneath). Walls joined at sharp corners, not across bends, are not unfolded: the panel says how many and that **Stitch faces** joins them. **Mode** chooses **Sheet metal** (unfold along the bends) or **Stitch faces** (3.6).

Curves that come out as many short lines (round corner reliefs across bends, cuts through a bend) are joined into lines and arcs within the Splines to polyline tolerance (Settings > Rules > Import rules, default 0.1 mm), so the machine does not run thousands of tiny moves at the corners. The default K-factor of the Standard profile is 0.25.

## 3.6 Choosing how the part unfolds

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/14_1.png) | **Fixed face** | Click the flat face to unfold from. If you do not, the biggest flat face is used. |
| ![](img/14_2.png) | **Top side** | Click a face on the side that lies up on the machine. If you do not, the inside of most bends is taken as the top. |
| ![](img/14_3.png) | **One face** | Click one flat face. Its outline, with its holes, becomes the flat pattern as it is, ready to send (a Stitch with that one face). |
| ![](img/14_4.png) | **Stitch** | For surface models and parts drawn with sharp corners. Click flat faces one next to the other (click again to take one out). The first stays; each next one is laid flat across the edge it shares with one picked before. Top side: Turn over or Auto. Compensate: No (faces as they are, the default); Top side or Bottom side (the faces are that side of the sheet, and each bend gets its allowance less its setbacks from thickness, inner radius and K-factor); Direct (the faces are the top side and on every down bend the thickness comes off both faces). A compensation that would take more off a face than it is wide is reported: check the thickness. Round faces can be picked too: a tube or pipe is rolled out (a pipe opens at its seam line, holes and slots in it are cut out); with Compensate a round face is laid at the bend's neutral radius. |
| ![](img/14_5.png) | **Add edge** | In Stitch (also in the panel under Added edges: Add, Del, Clear). Click two points of a flat face's outline and it is split along the line between them (green). Corners and middles of edges snap; hold Ctrl for the second point square to the edge under the pointer. An added edge is a seam (cut), so a tube opens there. Click along an existing edge (its two ends) to make that edge a seam (red dashed); the same two points again stitch it back. Del then clicks one added edge to delete it. Seams > Clear removes the seams. |

## 3.7 Looking and measuring

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/15_1.png) | **Face view** | Turns the view to look straight at a face. Click the tool and then a face, or double-click a face. |
| ![](img/15_2.png) | **Measure 3D** | Click a flat face, a round face, an edge, a hole (inside it or on its edge) or a corner; then a second. One pick tells you what it is (edge length, hole diameter, corner X Y Z). Two picks give the offset between parallel faces (a thickness, a slot, a step), the angle between faces, hole to hole distance (axis to axis, or coaxial and how far along, the wall between them, both diameters), or the distance of a corner, edge or hole from a face. The pointer lights yellow, picks orange. The panel shows 1. and 2. picks with CLEAR, the result in a big box and dX dY dZ in boxes ready to copy. |
| ![](img/15_3.png) | **Measure 2D** | Two clicks on the flat pattern. Corners, hole centers, middles of straight edges and the ends and middles of bend lines snap; otherwise any point on a line snaps. Every measurement stays on the flat pattern until **CLEAR** (bottom left). Measure 2D is turned on and off on its own, so it can stay on with Measure 3D to compare; Esc turns both off. |

## 3.8 Holes, bend marks, foil and grain

These are sections of the part's panel, below the sheet-metal information.

| Section | What it does and how to use it |
|---|---|
| **Holes** | Lists the flat pattern's round holes by size (diameter, how many). Each size can be Cut or a thread (M2 to M24). A threaded hole is not cut: a small traced cross marks it for drilling and tapping, with its thread beside it (for example M8). Holes the size of a tap drill (6.8 mm for M8, 8.5 mm for M10 and so on, metric coarse) are set to their thread automatically and marked 'probably'; you can change any size. Marks go to Import 2D as tracing lines and to the exported DXF on layer THREAD. The cross and its text are 15 mm by default and can be set in the Holes section. |
| **Bend marks** | Marks the bend lines on the top side, only on UP bends: 20 mm long, starting 2 mm in from both ends (changeable), as Trace (default), Open cut or None. |
| **Angle, UP** | Off, Shown (on screen only) or Engraved. Engraved traces each bend's label (for example 60 deg UP) beside its bend line, in a single-line font, 6 mm high by default (smaller on short bends so it fits). It goes to Import 2D as tracing and to the exported DXF on layer BEND_TEXT. |
| **Foil / finish** | Foil / finish on the top side: the part is never mirrored when nesting. |
| **Grain** | None, X or Y. A pattern with the grain along Y is turned 90 degrees so it runs along the sheet; nesting then only turns it 180 degrees. |
| **Profile** | A profile keeps settings per customer or as the shop standard: a K-factor, K-factors by material and thickness, bend marks, angle labels, foil on by default. Pick it in the list beside Profile, or use **Edit...**. Profiles are kept in this browser for now. |

Grain and foil travel with the part. In Process they show as small icons beside the part's size, and a grain part shows three brown dashed lines along its grain. Those lines are only shown; they are never cut, traced or written to the NC program.

## 3.9 Name, pieces and material

At the top of a part's panel set the **Name** and the number of **Pieces**. You can also use the pencil on a row in the list, or F2. Beside the pieces is the part's **Material**, chosen from the materials of your Technology tables (or typed). It goes to Import 2D with the part, is used instead of the Properties' material, and picks the profile's K-factor for that material. If it is empty, Import 2D's Properties material is used. A STEP file's material is offered only when it can be taken, that is when it is a material of the Technology tables.

## 3.10 Sending to Import 2D and exporting

| Icon | Tool | What it does and how to use it |
|---|---|---|
|  | **Send sheet metal to Import 2D** | The green button on top of the list: sends every sheet-metal part that has not been sent yet. The bubble counts them. |
| ![](img/16_1.png) | **Send to Import 2D** | On the tool strip: sends the open part and keeps it in the 3D Extractor list. If the part is sent again, it replaces the one waiting in Import 2D. |
|  | **Send to Import 2D (panel)** | Under Name and pieces: sends this part with its name, pieces and material and takes it off the list; the next part in the list opens. Handy for going through a list part by part. |
| ![](img/16_2.png) | **Export to DXF** | Exports the flat pattern as DXF, with the whole bend lines on layer BEND and the marks on BEND_MARK. |
|  | **Open in 3D Extractor** | In Import 2D, on a part that came from here: goes back to its 3D part. |

- In Import 2D the flat pattern shows a 3D chip with its quantity, which is saved with the part.

- The thickness found, foil (no mirror) and grain (180 degrees only) are used for that part instead of the list's Properties.

- The Import 2D rail bubble counts the parts waiting to be processed.

# 4. New job

![A job open on Work parts: the imported parts on the left, the job part list and the stock in the middle.](img/17_1.jpg)

## 4.1 What it does

A job is a set of parts to be cut from chosen material on sheets. **New job** opens a job tab. The name is suggested from your job names (Settings > Personal) and the next free number, and from the picked machine's own name when you have set one. On the server version a job that is open on another computer cannot be opened again; GNEZDO says who has it open. The job toolbar has five sections, which follow the work in order:

| Button | Section | What it is for |
|---|---|---|
| ![](img/17_2.png) | **Work parts** | Choose parts, quantities, materials, thicknesses and stock sheets. |
| ![](img/17_3.png) | **Automatic nest** | Let GNEZDO arrange the parts on the sheets and compare solutions. |
| ![](img/17_4.png) | **Manual nest** | Arrange or correct the nest by hand. |
| ![](img/17_5.png) | **Process** | Cut path, leads, remnants, simulation and the NC program. |
| ![](img/17_6.png) | **Report** | Nest report and cost report. |

Clicking a section opens its tools in the toolbar; the arrow at the left of the open section closes it (or Esc). Each open job tab remembers the section it was on and, in Manual nest, the sheet it had open. Sections open either on all sheets (Work parts, Report, Automatic nest) or on one sheet (the EDIT / VIEW button of a sheet; Automatic nest, like BACK, returns to all sheets). Manual nest and Process keep the view as it is.

## 4.2 Work parts

The work part list holds every part assigned to the job: name, material, thickness, required quantity, nested quantity and maximum quantity. Drag parts from the Parts panel on the left, or pick them and press **Add to** the job. In **Stock** choose the sheet size and press **Add**; **Job part list** adds a whole sheet for every material and thickness of the parts (also when a remnant or DXF sheet of that material is in the stock). With no stock at all, Automatic nest adds those sheets itself and starts, with a note saying so. Opening Manual nest with stock but no solution lays the stock out as empty sheets, ready for parts (one sheet per stock line, an unlimited one once), so Add sheet is not needed to begin.

- The Material and Thickness lists offer what the job's machine has in its Technology table, not only what parts in the database use. Thickness lists the thicknesses the table has for that part's material.

- Material and thickness are locked while the part is on the sheets of any solution.

- Removing a nested part asks first and takes its pieces off the sheets. A sheet left empty stays, so you can nest on it again by hand.

- A part with no required quantity set cannot be dragged in Manual nest, and the tile says why.

- On the server version, **Send to job...** in the Parts panel sends the picked parts to a job.

- **Add from Remnant** opens the saved remnants to pick one or more: at first only those of the job's materials and thicknesses (**Job materials only**), searchable by name, material or note. Each goes into the stock with its shape, size, material, thickness and pieces, turned 90 degrees when only that way it fits the machine. A remnant already in this job's stock is marked **In stock**. A remnant in another saved job's stock is reserved for that job: it shows **In** and the job's name and cannot be picked. When its sheet is marked as cut, the remnant is used up (chapter 8).

## 4.3 Automatic nest

![Automatic nest: the sheets of a Fast solution and the Solutions panel with Solution info.](img/18_1.jpg)

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/18_2.png) | **Fast** | A quick result: about 30 s to 1 min (longer for big jobs). |
| ![](img/18_3.png) | **Thorough** | About 3 min, for fewer and fuller sheets. On a server, two nests run side by side and the better one is kept. |
| ![](img/18_4.png) | **Custom** | You set the time, or it runs until you stop it, and keeps the best layout so far; it ends within the minutes set. It has a **Common cut** box (see 4.4) to join copies along shared cut lines: short trials (at least 15 s each) first decide how big the blocks are, and Solution info says whether common cut was used, or why not (for example when the nest without blocks needed fewer sheets). |

While a nest runs, **Stop and keep** ends it with the best layout so far. The result is shown as one or more solutions with material usage statistics, so you can compare them. The Solutions panel has the tabs Solution info, Nest info and Parts info, and under its table the **Export solution to DXF** button (when the nest has finished). The export carries every part's aid lines (layer AID) and dimensions (layer DIM) too. A failed solution does not lock a part's material. Fast, Thorough and Arrange never join parts by common cut; only Custom with its Common cut box ticked does. Stop and keep takes about 10 s.

- **The last sheet** (or the only one) is packed into the smallest box at the machine's 0,0, so the rest of the sheet stays usable both ways. The default is set in Settings > Rules > Nesting rules > Last sheet: **Smallest box at 0,0**, **Shortest along X** or **Shortest along Y**.

- In the Solutions panel the last sheet's box has a drop-down with the rule it was nested with and a **refresh** button. Pick another rule and refresh: that sheet alone is nested again with the solution's strategy, and the other sheets stay. Click the button again to stop (the best layout so far is kept if every part fits). If the parts do not all fit, the sheet stays as it was. A layout the sheet had before comes back at once when its rule is picked again, so the rules can be compared. Parts locked in Manual nest stay where they are.

- Each sheet's box shows the sheet's material and thickness beside its name (for example Sheet 3 · S355 10 mm).

- A nest run again on a nested solution with stock sheets of a set quantity puts the missing parts into the free space of the sheets already nested first, and onto a new sheet only what does not fit there.

- Every layout is checked. When parts come closer than the part gap, the nest runs again by itself with a bigger gap (it then takes about twice as long). A layout that fails the check is never used: a refreshed sheet stays as it was and says why.

## 4.4 Manual nest

![Manual nest on one sheet, with the job's parts as tiles on the right.](img/19_1.jpg)

Manual nest is the workspace for placing parts by hand. The job's parts wait as tiles beside the sheet: a tile is green from the required to the maximum quantity, red below and above, and cannot be dragged beyond the maximum. When zoomed in, the sheet can be moved well past its edges. Click a part to select it, Ctrl+click or a window for several. The **i** beside the sheet's name opens the sheet's properties: size, 0,0 corner, gaps, material and thickness. A new sheet takes its gaps from the machine's Technology row (Gaps: Parts, Sheet trim, Cutting: Kerf). A new size keeps the parts where they are measured from the 0,0 corner, and a processed sheet's cut path moves with them.

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/19_2.png) | **Add sheet** | A new empty sheet in the stock and the shown solution, opened in Manual nest. Its properties come first: ADD FROM REMNANT takes a saved remnant, ADD FROM DXF takes size and shape from a DXF file (SVG and DWG also work). A remnant or DXF sheet is never merged into identical stock. |
| ![](img/19_3.png) | **Mirror V** | Flips the selected parts left-right. |
| ![](img/19_4.png) | **Mirror H** | Flips the selected parts top-bottom. |
| ![](img/19_5.png) | **Arrange** | Nests the selected parts (up to 50) as compactly as possible into the free space: 1.5 s, or 3 s for more than 20 parts. A second copy turned 180 degrees is tried lined up with the first (trapezoids and L shapes interlock). It moves a common cut block as one piece. |
| ![](img/20_1.png) | **Stack V** | Copies of the selection along Y until the edge or the next part. |
| ![](img/20_2.png) | **Stack H** | Copies of the selection along X until the edge or the next part. |
| ![](img/20_3.png) | **Stack grid** | Rows and columns of copies of the selection until the edges or other parts. |
| ![](img/20_4.png) | **Align edge** | Click the edge that stays (a part's or the sheet's), then an edge of the part to turn: it turns until the two are parallel. |
| ![](img/20_5.png) | **Common cut** | An action, not a switch: select parts and press it, and the copies of each part join into the tightest block (a row, a grid, or every other copy turned 180 degrees) sharing their marked lines, cut once where they meet. Of equally tight ways, the one along X or Y wins. Triangles pair into squares and join into a whole grid; hexagons make an upright block (every other row steps back). Copies of **one part** are laid out directly, with **no 50-part limit**: a grid that takes all the copies (long rows along the sheet; else full rows and the rest as a row of its own), or rows or pairs side by side, from the selection's corner nearest 0,0, turned 90 degrees when that takes more. When they do not fit there, it says how many do. With several parts, the 50 limit counts the pieces once joined. A note says which parts were not joined and why. Drag a part out of a block to take it out. |

| Action | How |
|---|---|
| **Lock / Unlock** | Right click a part (or the selection it is in) to lock it in place or unlock it. |
| **Copy and paste** | Ctrl+C copies the selected parts; Ctrl+V hangs the copy on the pointer until a click puts it down (not over a part's required or maximum number). |
| **Undo / Redo** | Ctrl+Z and Ctrl+Y, or Undo and Redo in the top bar. Arrow-key moves one after another undo as one step. Esc clears the selection. |
| **Move and turn by keys** | Default keys: Numpad 5 or Up moves up, Numpad 2 or Down down, Numpad 1 or Left left, Numpad 3 or Right right, 1 mm a press (held down, it repeats); Numpad 4 / 6 turn 1 degree, Numpad 7 / 9 turn 45 degrees. A move stops at the sheet edge (the trim), not at other parts: a part can be moved onto another one, which then glows red and the note under the sheet counts the parts that overlap or are too close. Numpad keys work with Num Lock on or off. Change them in Settings > Personal > Shortcuts; Ctrl, Delete, Esc, Tab, Enter and the letters A, C, V, Y and Z cannot be given to a Manual nest action. |
| **Aid lines** | Click (or drag from) the X ruler for a horizontal aid line, the Y ruler for a vertical one; click where it goes or type its value + Enter. Aid lines snap to the sheet's edges and trims. A line just placed or moved shows its number with an × in front: click the × (or right click the line) to take it away. A line stays at its number on the ruler when the sheet's size changes. |
| **Snapping** | With Ctrl held a dragged part snaps at the part gap. With the Common cut snapping key held (Shift unless changed in Settings > Personal > Manual nest: move and turn keys), a marked common cut line snaps onto another part's, a kerf apart. |

## 4.5 Process

![Process after Auto cut: the sheet's cut path, with the Auto cut panel on the right.](img/21_1.jpg)

Process turns the nest into a cut path and an NC program, one sheet at a time. On the sheet, parts show their cut and trace lines; lead-ins are green, lead-outs red, travel dashed, a pierce is a green dot and a cut end without lead-out is a red dot. Direction arrows along the cut and rapids can be turned on or off in Settings > Personal > Cut path. Parts not processed yet can still be moved, and show their trace and open cut lines; processed parts stay (Delete cut path to move them). The toolbar's tools follow the work: Auto cut first, Process del last.

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/21_2.png) | **Auto cut** | Works out the cut path. Choose a Select mode: Multi sheet (every sheet; saves a new job first), Selected sheet, Selected parts (press SELECT and click parts in the order to cut them; drag or use the arrows to change the order; a trace box per part), Trace, or Cut internal. PROCESS then does tracing, holes, then the outline; parts inside another part's hole first; big parts last; then the path rule (bottom to top, left to right, right to left, top to bottom, shortest distance, smallest to biggest). Leads come from Leads and cutting and the Technology table and are checked against neighboring parts and the sheet edge; the panel reports leads moved or shortened, and warns in red about any with no room. **Cut internal** cuts only the picked parts' insides (holes, windows, tracing and open cuts), in the order picked, for a part whose outline is the sheet's edge or holes forgotten on parts already cut; any other mode starts the sheet's path from scratch. The panel's other choices are described under the table. |
| ![](img/21_3.png) | **Manual cut** | Press SELECT, then click contours in the order to cut them (a sheet with no cut path is processed first, with the rule picked in Auto cut last). The list holds them in that order (drag, or Up / Down, to change it; a contour clicked again leaves the list). PROCESS applies the order. A part's outline cannot come before its own holes, marking or open cuts. |
| ![](img/21_4.png) | **Break cut** | A break is a lead with a negative gap: the cut stops short and leaves a bridge, so the part stays held in the sheet. ADD NEW + APPLY puts a BC balloon on the pointer; drop it on an outline. With Manual gap distance selection two balloons mark where the cut stops (1) and starts again (2). MODIFY EXISTING: click a lead or balloon, change the values, APPLY. MOVE moves a balloon. Keep the original lead in / out cuts the outline in pieces. RESET: click the part (or its line). |
| ![](img/21_5.png) | **Micro joint** | Short uncut places along a contour, with no lead-in or lead-out. Length and restart come from the Technology table and can be changed in the panel. Modes: MANUAL (click a contour), CORNERS, SIDES, OPPOSITE SIDES X / Y, OPPOSITE CORNERS X / Y. **Keep the original lead in / out** (every mode): the contour keeps its lead and the joints are added (Corners and Sides 3, the Opposite modes 2; an Opposite joint where the lead is takes its place); off, the cut starts at a joint. Balloons MJ1, MJ2 ... can be picked and changed; DELETE removes one. RESET brings back the automatic cut's leads: click the part (or its line). |
| ![](img/22_1.png) | **Inline cut** | A flying cut for grids of parts on thin sheet: the sides that lie in line are cut in passes across the sheet, first along X, then along Y (or Y first). Set the corridor width, the run-in, and the pierce (Quick, Normal or None). INLINE CUT applies; RESET goes back to the automatic cut. |
| ![](img/22_2.png) | **Common pierce** | One pierce hole in the scrap for several parts' outlines; the others start in it with a quick pierce, each keeping its own lead-in. SELECT parts and JOIN, or PLACE a point in the scrap and every outline whose lead-in starts within the radius joins. Lead-ins can be limited to Any side / Left / Right. With **To the corner**, each joined outline gets a lead-out as long as the Technology row's Common pierce Lead-out, in line with its last edge where that stays clear of the parts. MOVE and DELETE change or remove a pierce point (CP balloon). |
| ![](img/22_3.png) | **Lead in / out** | Click a lead (or its outline or hole) to pick it. MOVE: click a lead, then the new place on the same contour (within 3 mm of a sharp corner it lands on the corner; a corner type goes to the nearest sharp corner within 25 mm). Choose the lead type, set its values in the drawing and press APPLY. RESET gives back the automatic cut's type; DELETE makes it 0 / 0. A toggle chooses this part only or every copy on the sheet. |
| ![](img/ic_corner_loop.png) | **Corner loop** | Loops by hand on a processed sheet's parts: at a sharp corner the cut goes on past the corner, loops round in the scrap and comes back along the next edge, so the corner stays sharp. SELECT, then click the parts (again: taken out). Lead-out, radius and lead-in are typed into the drawing; they start from the Technology row's Loop corners values, or 3 / 2 / 3 mm. APPLY puts a loop at each free sharp corner of the parts' outlines and holes where it has room (never at the lead's corner, into another part or off the sheet). RESET goes back to what Auto cut made; DELETE takes the loops off. The toggle: the selected parts only, or every copy on the sheet. Loops set here are changes made by hand: processing the sheet again asks to keep them. |
| ![](img/22_4.png) | **Movement** | Edits rapid moves. SINGLE POINT: click a rapid, then the point it should pass through. MULTIPOINT: click a rapid, then its points one by one and close on a lead-in; closing on another lead-in changes the cut order. DELETE POINT takes a point out. STRAIGHT RAPIDS removes every point of the sheet. |
| ![](img/22_5.png) | **Remnant** | Works out the leftover material. Modes: TRIM (rough outline of the parts), RECTANGULAR (a cut across the whole sheet, a second up to it, along X or Y), SKELET (round the parts at the minimum distance). Tools: CUT V / CUT H (a hand cut edge to edge; near a corner of the remnant's line a blue circle and a dashed line show a cut exactly through that corner) and DELETE CUT; they also work from the sheets side by side, opening the sheet clicked. A remnant's name goes in its largest open part. Remnants are named REM_*S* (1 = biggest); SAVE keeps the ticked ones in the remnant store, DISCARD marks them as scrap. |
| ![](img/22_7.png) | **Post process** | POST PROCESS SELECTED SHEET and POST PROCESS ALL SHEETS write one NC file per sheet with the machine's postprocessor, named by the machine's Program name (Settings > Machines > NC output), to its NC folder or as a download. A sheet needs its cut path and a Technology row for its material and thickness. A Pre-pierce box can override the table for this sheet. With pre-pierce on, a sheet whose first parts were processed by hand (Selected parts) is written as two programs, A and B (JOB_2A and JOB_2B), each with its own pre-pierce pass: run A, then B with the same 0,0. Post process stops, naming the part, on a Technology lead-in shorter than the kerf, an outline pierced on its own line, contours that cross each other, or a part cut after the hole it lies in. RESTART HELP (when enabled for the machine) shows where the program restarts a contour you click. |
| ![](img/22_8.png) | **Simulation** | Plays the sheet's cut back: parts keep their colors until cut out, then turn see-through. PLAY / PAUSE, STOP, a playback bar, contour back / on, speed 1x to 100x, and what is being cut now. Times come from the Technology row's speeds and pierce time. Pre-pierce is played as a first pass. |
| ![](img/22_6.png) | **Process del** | Delete remnant, Delete cut path, Delete process (both), Delete process all (every sheet) and Delete selected (click parts to take their cut path away). It asks first; UNDO DELETE brings the last delete back while the sheet is as it was. The deletes have keys and pie slots of their own (Settings > Personal > Shortcuts, Job tab): they work at once, without the panel and without asking, also in Manual nest (on the open sheet, or the one selected among the sheets), and **Undo the last delete** brings one back. The standard **Sheet** pie (X) has Delete process, Delete cut path, Delete remnant, Undo delete, Fit view and **Auto cut, last settings**: Auto cut with the settings the panel has, after one more key: A all sheets, S the open or selected sheet, Esc (or any other key) cancels. Parts changed by hand keep their changes; a job never saved is saved first. |

### Auto cut choices

- **Loop corners** (a box): loops at the sharp corners of outlines (25 to 145 degrees) where they have room, with the lead-out, radius and lead-in of the Technology row's Loop corners group. A loop smaller than the kerf is not made, and the box says so.

- **Round corners** (Technology columns Radius and Tip radius; 0 or empty: off): sharp corners of outlines and holes are rounded on a small arc so the head keeps its speed; a tip under 5 degrees is cut off as far back as a round of the Tip radius needs. Not at a lead, a gap, a loop, a common cut or an inline cut.

- **Common cut** chooses how common cut blocks are cut (grayed out when the sheet has none). **GRID**: the holes, then straight lines across the whole block, its outline last. **SNAKE** (the default): row by row, the row's holes, then one path through the row that frees the parts one after another, and the next row back the other way. Triangles, hexagons and other straight-edged parts go row by row too: the row's holes, its near edge, then the lines inside the row (a zig-zag that frees the parts on the near side one by one), and the line it shares with the next row last, which frees the rest. A row of right triangles paired into squares is one path: along the bottom, up the side, diagonal and up across the row, up the far side, back along the top. Nothing is ever cut loose from the sheet before its parts are, and each path starts in a kerf already cut where it can (hexagons need about one path each). The rows follow the **Path generation rule**: Bottom to top cuts rows from the bottom up, Left to right columns from the left (Top to bottom and Right to left alike); with Shortest distance or Smallest to biggest the rows run along the block's longer side, from where the head is. In GRID the shared lines go in the rule's order too. Blocks of parts with rounded or chamfered corners are cut as Grid. The section says how many blocks and parts there are. Shared lines are cut on the kerf as nested (no compensation by the control).

- The cut rule, Loop corners, Common cut and the Common pierce and Inline cut options are **kept with the job**: whoever processes it next gets the same.

- **Order**: tracing, holes, then the outline. A part lying in another part's hole is always cut before that hole, also in Selected parts (it is taken along) and Manual cut (an order that breaks this is refused).

- **Outline leads** go to the lead place (the box corner, bottom-right by default) when the outline comes within 25 mm of it: a straight lead at a sharp corner, a 90 degree lead on a radius or edge. A lead that does not fit is first shortened there (75 %, then 50 %, never less), then moved to the next sharp corner. A pierce stays at least half the sheet's trim off the sheet's edge. An obtuse corner (over 135 degrees) where a straight lead does not fit gets 45 degree leads in and out.

![Auto cut with the Common cut section on SNAKE: a block of 144 hexagons, upright, with its cut path.](img/common_snake.jpg)

## 4.6 Report

![Report: the nest report pages with the print choices.](img/23_1.jpg)

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/23_2.png) | **Nest report** | One A4 page per sheet: machine, job, sheet data, estimated times, weights, the sheet drawn to scale with part numbers and rulers, remnant pieces hatched, and the parts table. GENERATE, then PRINT all pages, only changed pages, or chosen pages; **Add full page sheet view** adds a page with the sheet alone, landscape for a sheet longer in X (shown turned on screen), portrait otherwise; a report with both kinds prints as two prints, upright pages first. A small part numbered above the sheet gets one number and line, on its copy nearest the top. With a cut path the times, cut length and pierces are the cut path's; without one the rapids are estimated from the machine's 0,0 corner. |
| ![](img/23_3.png) | **Cost report** | Price per part from weight and cutting time, per project, with prices per material, a fixed cost and the sum right under the last part. **Gross weight** (%) adds a share to the parts' net weight for offcuts and skeleton (0 %: the net weight only). The prices are shared by everyone; only an admin changes them. |

The mouse wheel scrolls the row of pages sideways. A sheet's **Efficiency** counts the sheet up to the box the parts take from the 0,0 corner; without Process > Remnant, the strips outside that box are remnant when they are at least 100 mm wide.

# 5. Parts

![The Parts panel with the search and the parts as tiles; Home stays in the main area.](img/24_1.jpg)

## 5.1 What it does

The Parts panel is the search and management view for every saved part. Open it from the rail, right under New job. Parts are shown newest change first, as tiles or as a list.

- Search by name, material, thickness, project, description, created and modified dates, size X and Y, and whether the part has engraving (the last ones under **More filters**).

- Date filters use GNEZDO's own calendar (Monday first, with Today and Clear); dates show and type as 13. 11. 2026.

- **Sort** by date modified, name and more; the arrow beside it turns the order round.

- Right click a part: Properties or Versions (double-click opens Properties).

- Part properties hold the name, project, material, thickness and the part's nesting rules (rotation steps, Common cut ticked or not), with a link to see versions. Material and thickness come from the Technology tables.

- Every part belongs to a project. Part properties will not save a part without one. Changing the project moves the part. If the target project already has a part of that name you can Replace it (jobs that use the old one keep it) or go back.

- Earlier versions of a part can be restored.

- With a job open, drag parts into it, or pick them and press **Add to** the job. On the server version, **Send to job...** sends them to a job.

Projects themselves are managed in Settings > Projects and parts (chapter 9).

# 6. Special tools

![Special tools with the Flange tool open: the values on the diagram, the part on the canvas and Send to Import 2D.](img/25_1.jpg)

## 6.1 What it does

Special tools make flat parts from values you type, such as sheet-metal fittings for ventilation. Every special tool is a **plug-in**: none are built into GNEZDO, so a new installation shows an empty Special tools screen until tools are added (6.3). The screen shows the values in boxes on a diagram, the tool's parts in a list, and the picked part on the canvas. Special tools only make the parts; Import 2D processes them, as with 3D Extractor flat patterns.

- Each tool has its own button on the strip.

- In the panel set the values; the boxes on the diagram take them too. Under them set the Name (parts are named after it, with -A, -B ... where there are several), the number of pieces, the material and the thickness.

- **Send to Import 2D** puts the parts in the import list with their quantity, material and thickness. Sending again replaces the part waiting there. Material, thickness and project not set here come from Import 2D's Properties. **Clear** sets the values back.

- Every curve is arcs and lines within 0.01 mm (no splines). Fold marks and X marks are tracing lines.

## 6.2 An example: Flange

Tools are not part of GNEZDO itself: each one is added separately, as a .gnezdo-tool.zip file in Settings > Special tools (6.3). Ready-made tools, such as sheet-metal fittings, come as tool files in the SPECIAL TOOLS folder. The Flange tool shown above is one of them:

| Icon | Tool | What it does and how to use it |
|---|---|---|
| ![](img/25_2.png) | **Flange** | A flat ring with arc slots 25 mm long. With **Sizes from the table** ticked, B, E and N come from the standard sizes A80 to A820 (an A between two sizes is taken as the smaller one); untick it to type them. Combined or Divided into three 120 degree sections (A over 100 only). The recommended thickness is shown in the part's label. |

## 6.3 Adding and writing tools

Tools are added without a new GNEZDO build. A tool is a small folder: tool.json (the values it asks for), tool.js (the math), and an optional icon and diagram. Add it as a .gnezdo-tool.zip in Settings > Special tools > Add tool. It is kept in GNEZDO's database, so on the server everyone has it and backups carry it; only an admin adds or removes tools there. Each tool can be switched off (kept, but not on the strip), exported or removed. On the desktop version you can also drop a tool in the tools folder and press **Reload**; a folder tool wins over an added one with the same id. Tools run in a locked sandbox in the browser (no network, no data, stopped after 4 seconds). A guide and an example tool (Mounting plate) are in the SPECIAL TOOLS folder.

# 7. Jobs

![Job search with a job picked: its parts on the right, with Mark all as cut and Open job.](img/27_1.jpg)

## 7.1 What it does

Jobs is the search view for saved jobs. Pick a job to see its sheets, parts and status; **Open job** (or a double-click) opens it in a tab to continue working. The list, the picked job and the scroll position are kept while you work on other screens.

- Search by name, material, thickness, machine, project, created and modified dates, and part name (jobs a part is used in). Choosing a project shows jobs that contain parts of that project.

- Results show the status, a Machine column, and materials, thicknesses and projects as small bubbles; **Columns** chooses the columns, and the sheet preview shows 2 x 2 or one per row.

- You can send a sheet's parts to a job open in a tab.

- The job's saved nest is drawn, with its cut path where one exists.

## 7.2 Cut by sheet

Each sheet sent to the machine shows Sent or Cut on its tile. This lets a big job be cut a few sheets at a time while others wait to be filled. A sheet made from a remnant uses up one piece of that remnant when it is marked as cut; Not cut gives it back.

| Button | What it does and how to use it |
|---|---|
| **Mark sheet N as cut** | Pick a sheet and press it; pressing again shows Sheet N not cut. The job counts as Cut when all its sheets are. |
| **Mark all as cut** | Marks the whole job as cut, and every sheet shows Cut; Not cut takes it back. |
| **Post process record** | Every NC program written or downloaded for a sheet of a saved job is recorded with the pieces of each part on it. Post processing a waiting sheet again leaves sheets already cut marked, when their parts did not change. |

## 7.3 Status API (server version)

Other apps (a BOM app, a workflow overview) can ask GNEZDO which laser parts of an order are imported, in a saved job, nested and sent to a machine, and which drawings of the order were never imported. An admin makes a key per app in Settings > Administration > Status API keys (shown once, removable; it only reads, unless **May mark sheets as cut** is ticked when it is made: then an app the operators use at the machines can also say that a sheet is being cut, or is cut). From the moment cutting begins the sheet is locked and shows as **CUTTING**: it cannot be changed, deleted or post processed again until it is released in Job search (**Sheet N not being cut**). GET /api/v1/projects/{code} lists the project's parts with their jobs and nested and sent pieces. POST /api/v1/projects/{code}/check takes the order's drawings and answers each one found or missing. Part names are read as drawing_position_pieces (for example 1234-56-78_P2_3pcs). Details are in docs/STATUS-API.md.

## 7.4 AI connector (server version)

An AI assistant, in the cloud or a model on your own server, can work with GNEZDO through the AI connector (MCP, at `/api/mcp`). It can **look** at parts, projects, jobs, nests, stock and remnants, and **prepare** jobs: make a job (no name: the machine's next number), add parts and stock sheets, start a Fast or Thorough nest, which is saved into the job as a new solution. Processing, post processing and NC programs stay with people; a job open on someone's screen is never changed. An admin switches it on in Settings > Administration > AI connector: **users make their own AI key** (Settings > Personal > AI connector; the AI works with that user's rights and its changes are saved under their name), and / or **admins make keys for apps** (each looks only, or looks and prepares; saved as "AI: name"). A key is shown once; removing it stops it at once. The AI app connects with the key in the header `Authorization: Bearer gzai_…`. More in docs/AI-CONNECTOR.md.

# 8. Remnants

![Remnants: the search on the left with a picked remnant's details, and the remnants as tiles.](img/29_1.jpg)

## 8.1 What it does

Remnants holds the leftover material you have saved, so it can be reused as stock in later jobs. A saved remnant keeps the projects of its sheet's parts and when it was saved and changed.

- Remnant search: job name, material, thickness, project, created, modified and size X / Y. A turned remnant matches too.

- Remnants are shown as tiles of one size, four across, with name, EDIT (name, material, thickness, pieces, note), DELETE, outline, size, material and thickness. Material and Thickness in the remnant windows are drop-down lists of the Technology tables.

- **Add to ▾** under the picked remnant's details lists the jobs open in tabs; picking one adds the remnant to that job's stock, as Stock > Add from Remnant does.

- A remnant in a saved job's stock is **reserved** for it and shows In and the job's name; no other job can take it. When its sheet is marked as cut (Jobs > Mark sheet N as cut, or Mark all as cut), one piece is used; with no pieces left it leaves Remnants and the pickers.

- Click a card to see its details: size, weight, created and modified with how long ago, by whom, where it came from, projects and its note (for example 'protective foil on top' or 'badly scratched').

- **Import remnant** brings in a remnant drawn in DXF, SVG or DWG, with name, material, thickness, pieces and a note. A remnant with the name of a saved one does not replace it silently.

### Where remnants come from

- In Process > Remnant, SAVE keeps the ticked remnants of a sheet.

- In Import 2D, Geometry check > Save as remnant saves a drawing's outline as a remnant.

- Job > Stock > Add from Remnant and Manual nest > Add sheet > ADD FROM REMNANT use a saved remnant as a sheet.

# 9. Settings

![Settings > Machines, on the Machine tab.](img/30_1.jpg)

## 9.1 What it does

The GNEZDO logo at the top left opens Settings. Its sections are listed on the left; **Close** (or Esc) goes back. On the server version, shared settings are the same for everyone and only an admin changes them; a user sees them grayed out.

| Section | What it holds |
|---|---|
| **Stock and remnants** | Global sheet size, default sheets, remnant calculation. |
| **Machines** | Each machine: Machine (with Folders), Technology, Leads & cutting, NC output. |
| **Rules** | Tabs Import rules and Nesting rules; the tab last used is kept. |
| **Special tools** | Add and manage plug-in tools. |
| **Projects and parts** | Every saved project and its parts. |
| **Personal** | Your shortcuts, job names, cut path display, Manual nest move keys and the job parts list. |
| **Data** | Where data lives, backup, settings file, Start fresh (desktop). |
| **Diagnostic log** | A log to find out afterwards what went wrong, and Report a problem. |
| **Administration** | Server version, admins only: users, Status API keys and the AI connector. |
| **About** | The version and when it was built, the license (GNU AGPL-3.0, with a link to the source code), links to the README and these manuals, the contact address (gnezdo.nest@proton.me) and **Check for updates**, which says whether a newer version is out, with a link to the release page. |

## 9.2 Machines

Machines are listed as tabs on top (the star marks the default for new jobs); **+ Add machine** adds one as a copy of the shown one, without its folders (set them in Folders). Each machine has four tabs. A machine can be exported and imported as a .zip (Export machine / Import machine), which also carries its postprocessor. Ready-made machine files (a laser and a plasma machine) are in the POST PROCESSOR folder; import one again after an update to get new values. A machine file is checked when it is read: numbers where numbers go, sizes over 0, a known technology, 0,0 corner and lead types; otherwise it is refused, naming the field.

| Tab | What it holds |
|---|---|
| **Machine** | Name and technology (laser or plasma), Default for new jobs, Delete machine. What the machine cuts (common cut, open cut, tracing, holes), cut order rules (holes first and parts inside other parts first always apply; Big parts last stays an option), cutting area, Rapid speed for time estimates (empty: 15,000 mm/min on a plasma, 20,000 on others), Hole compensation (50 to 200 %; holes marked with the Hole tool in Import 2D are cut that size, for example 115 % cuts a 20 mm hole as 23 mm), the sheet origin (0,0) and the gaps of a new sheet. **Folders**: the NC folder (required, or tick to download NC programs in the browser instead) and the job folder, with the option to also write every saved job as a file. Check tests a folder. |
| **Technology** | Cutting tables per thickness: kerf, speeds, pierce time, leads, gaps (Gaps: Parts, Sheet trim), angles, micro joint length and restart, remnant cut gaps, torch down / up time (plasma). Column groups include Loop corners (lead-out, radius, lead-in), Round corners (Radius, Tip radius) and Common pierce Lead-out. Laser machines have four cutting speeds (E001 Fast, E002 Medium, E003 Slow, E004 Trace, as the ready-made laser postprocessor names them), size limits for Medium and Slow, Pre-pierce, Quick pierce and Tech program columns, and Trace shortest. A For materials column and a Note per technology decide where it applies. Tables open locked; Unlock all, or the padlock on a row or column, makes values changeable. **Import table** reads a material table (.DBF) or a CSV, for example one saved with Export CSV and changed in a spreadsheet; a technology of the same name is replaced. |
| **Leads & cutting** | Six lead-in / lead-out pair types with drawings, and which one Auto cut uses on sharp corners and elsewhere, for outlines and holes. Also the Common cut lead (in line from outside, at an angle, or none) and the Remnant cut lead (including In line, from outside). |
| **NC output** | The machine's postprocessor (a JavaScript file it carries; Load postprocessor or Start from the generic ISO one), the file extension, and Try it on a sample plate. **Program name** names each NC file from {jobname} and {#} (the sheet number), for example {jobname}_{#}. With **letters and digits only** ticked, every other character is replaced by the character in the box beside it (for example S instead of _). A Restart help box enables Post process's RESTART HELP. |

## 9.3 Rules, Personal, Stock and the other sections

![Settings > Personal: job names, cut path and the Manual nest shortcuts.](img/31_1.jpg)

| Section | What it holds |
|---|---|
| **Stock and remnants** | **Global sheet size** (the size Job part list adds), the four **Default sheets** of a job's STOCK panel (red: bigger than the machine can cut), and the **Remnants** settings: minimum distance to parts, smallest edge, smallest remnant (percent of the sheet), RECTANGULAR first cut along X or Y, and the arc radius from which SKELET follows a part's arc (default 20 mm). |
| **Rules** | **Import rules**: allow mirror for parts without tracing (traced parts are never mirrored), take the number of pieces from the file name, default rotations, Filler and Common cut ticked for new parts (off by default), treat all layers as one layer, color rules, Splines to polyline tolerance (0.001 to 1 mm, default 0.1 mm) and snapping while drawing (which snaps are on, horizontal / vertical guide). **Nesting rules**: how nesting treats parts, and **Last sheet** (Smallest box at 0,0, Shortest along X or Shortest along Y; see 4.3). |
| **Special tools** | Add tool (.gnezdo-tool.zip), and for each tool On, Export and Remove; on the desktop version also the tools folder and Reload. See 6.3. |
| **Projects and parts** | Every saved project with its parts: search by code, name or customer, by part name, created from / to, Show projects without parts, and Delete for projects without parts. Set the Default project offered to parts imported without one. A project cannot be renamed. Right click a part: Properties or Versions. |
| **Personal** | **Shortcuts** (yours, kept with your user on the server, so they follow you to any PC): a key and a second key for each tool and action, on tabs Import 2D, Job, Manual nest, Process and Everywhere. A key is a letter, Shift + a letter or a side mouse button (4 or 5); Ctrl and Alt combinations keep their jobs. A key box opens a keyboard where the keys already used are gray; pressing a used key again takes it from its tool. A tool's keys show on its tip card (rest the pointer on its button for 2 seconds). Keys work only where their tool works: pressed elsewhere, a note says where (Arrange: on a full-screen sheet in Manual nest). While a text field or a filled typing box is open, letters go into it; in Import 2D's empty typing box (a tool waiting for a length) a key switches the tool. Reset to defaults brings back the standard set (L Line, C Circle, A Arc, R Rect., T Trim, E Extend, O Offset, M Move, in Manual nest A Arrange and G Stack grid, F Fit; the pies Drawing D, Nest N, Cut C, Sheet X). **Pies** (under the keys, per tab): six slots round the pointer. Hold the pie's key, point at a slot and let go; or tap the key and click a slot (1 to 6 take a slot, Esc or the key again closes it). A **tool pie** holds the screen's own tool buttons; an **action pie** holds actions done at once from any screen (an action pie made on the Everywhere tab opens on every screen). A pie of the Manual nest or Process tab works anywhere in an open job and opens its section first: the Cut pie from Work parts opens Process, then the pie; the Nest pie opens Manual nest with the chosen sheet in edit mode. A Job tab pie (Sheet) opens where you are and changes nothing. A slot that can't run where you are is gray, and pointing at it says why. Each pie has a name, a color, a key and a second key, and six slots to fill; New tool pie, New action pie, Delete pie. A right click on a tool's button opens **Pin to a pie**: click a slot of a pie to put the tool there (the tool's own slot again takes it out), or New pie with it. The rest is kept in this browser. **Job names**: your own job name (for example JOHN); a new job gets the next number after your saved ones (with JOHN231 to JOHN233 saved, JOHN234); + Add job name gives a name its own machine. **Cut path**: direction arrows on the rapids and on the cut contours. **Manual nest: move and turn keys**: two per action, and the snapping keys (Ctrl for the part gap; Shift for common cut by default). **Manual nest: job parts list**: two columns of tiles or one column of wider tiles. Shortcuts and list: reset to defaults. |
| **Data** | The desktop's data folder (open, **Back up**) and the server's database (an admin can change it; the server's first start asks for the database in the browser). **Settings file**: Export settings and Import settings write and read the shared settings as one file (machines, stock and remnants, import and nesting rules, added special tools; not personal settings); Share this browser's settings puts settings still kept in a browser on the server for everyone. Admins only. **Start fresh** (desktop) makes a backup copy in data\backups, deletes all parts, jobs, projects, remnants, machines and settings, and is confirmed by typing DELETE. |
| **Diagnostic log** | Keep a diagnostic log (on by default; an admin can switch it off), **Report a problem** (a few words go into the log as a marked entry, with what the browser did just before) and **Download log** to send it. |
| **Administration** | Server version, admins only. **Users**: add a user (name, optional password), make a user admin, set or change a password, rename or remove a user, and see when each last signed in. A warning stays while an admin has no password. **Status API keys**: see 7.3. **AI connector**: see 7.4. |

