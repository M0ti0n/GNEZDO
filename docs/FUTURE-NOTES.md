# Future notes

Ideas and decisions for later work, kept so they are not lost. Not planned for a build yet.

## Tube and profile cutting (tube laser)

**What our own geometry can do (no CAD kernel):**
- Recognize the profile from a STEP model: rectangular and square tube, HEA / HEB, IPE / IPN, UPN, L; its height, width and wall / flange thickness. The 3D Extractor already tells tubes and profiles from sheet metal and measures the section (once its kind no longer depends on how the model is turned: QA R3-03).
- Holes and cut-outs on flat sides (not across a corner radius): a loop on a flat face, unrolled into 2D like sheet metal, kept as position along the bar, which face (a tube's four sides; a profile's web or flange, inside or outside) and offset across it.
- Straight and mitred end cuts (a plane through a straight bar): lines on the flat walls, elliptical arcs over the corner radii, worked out exactly from the plane and the radius.
- Nesting on bars: parts along stock lengths, a shared end cut between two parts, leftover lengths kept as remnants. One-dimensional, simpler than sheet nesting; reuses what we have.

**Shop practice:**
- Flange holes in UPN and IPN (tapered inner flange faces) are always cut from the outside, where the flange is flat, square to the outer face, as when drilling. From the model, the hole's edge on the outer face is used; the tapered inner face does not matter. Cutting thickness: the profile's nominal flange thickness (as in the profile tables, measured at the middle of the flange); a hole near the root goes through a little more.

**What needs a geometry kernel (OpenCascade or similar):**
- Holes and slots across a corner radius or the web-to-flange fillet.
- Saddle cuts (pipe into pipe), cope cuts (beam into beam), other intersection cuts; these come as B-spline curves and surfaces in STEP.
- Holes on round tubes beyond simple round holes; bevel cuts for weld preparation.

**Where a kernel would run:** preferably on the server in Python (OCP, as CadQuery uses it, or pythonocc), next to the nesting service: the full OpenCascade API, the browser stays light, and the desktop version already ships its own Python. In the browser instead, opencascade.js is a WebAssembly download of tens of MB (occt-import-js, display only, about 7–10 MB). OpenCascade is LGPL-2.1: fine with AGPL-3.0 (third-party notices, shipped replaceable). It has no sheet-metal unfold: GNEZDO's own unfolder stays either way.

**To prepare now:** keep the 3D Extractor's face model (faces, edges, bends) behind one interface, so a kernel-based reader can replace GNEZDO's own STEP reader later without rewriting the unfolder and the UI.

**To decide with the machine:** which profiles the tube laser clamps, whether open profiles turn only by 0 / 90 / 180 / 270°, whether the head reaches between an H beam's flanges, and the control's program format (position along the bar, rotation, offset).

**First test when it starts:** OCP on the server with a few real tube STEP files: recognize the profile, list holes on flat sides, draw a saddle cut's path.
