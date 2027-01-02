// What a tool does, for its tip card (shown after hovering its button, or a long press on a tablet).
// Kept short, in the manual's words: the manual (docs/manual) has the whole story.

/** Import 2D (and its groups): by tool id. */
export const IMPORT_TIPS: Record<string, string> = {
  // drawing
  line: "Click the start, then the end. For an exact line type **Length** [Tab] **Angle** and press Enter (a positive angle turns counterclockwise).",
  circle: "Click the center, then a point on it, or type the **diameter** (for example 20) and press Enter.",
  arc: "Click the start, a point the arc goes through, then the end.",
  rect: "Click one corner, then the opposite one, or type **X** [Tab] **Y** and press Enter (for example 200 [Tab] 100).",
  polygon: "Click the center, then a point, or type and press Enter. The boxes by the center set the **corners**, the **size** (across flats or across corners) and the **angle**.",
  slot: "Click the center of one end, the center of the other, then a point for the radius; or the first center, then Distance [Tab] Radius [Tab] Angle.",
  xline: "An endless dashed line through two points, or a point and a typed angle; never cut. **Ctrl**: click a line, then a point or a parallel line, and it goes half way between.",
  offset: "Click a line, arc, circle or aid line, then click the side or type the **distance** and press Enter.",
  fillet: "Rounds a corner: click a corner where exactly two lines meet and type the **radius**.",
  chamfer: "Click a corner, then type **Distance 1** [Tab] **Distance 2**.",
  // edit
  extend: "Click a line near its end to lengthen it to the next line. **Shift+click** trims instead. **Ctrl+click** two straight lines: both meet where they cross.",
  trim: "Click the piece of a line to cut off; all lines are cutting edges. **Shift+click** extends instead.",
  alignH: "Click a straight line: the whole part turns counterclockwise until that line is horizontal.",
  alignV: "Click a straight line: the whole part turns counterclockwise until that line is vertical.",
  erase: "Removes the lines, dimensions and aid lines you click. The **Delete** key does the same for picked lines.",
  // dimension and text
  dimension: "Click two things (end points, lines, or the centers of arcs and circles), then where the dimension goes.",
  diameter: "Click a circle or arc, then where the dimension goes.",
  radius: "Click an arc or circle, then where the dimension goes.",
  arclen: "Click an arc: its length along the curve is drawn beside it. On a circle the message gives the circumference.",
  angle: "Click two lines near the ends that form the angle, then where the dimension goes.",
  annotate: "Drag a box (or click) and type. Set the text height above the box. Click outside or OK to place it: the text is engraved (traced).",
  markings: "Click where the marking goes, then choose it (U, V, a cross, …), an optional note (for example M8) and its size.",
  // manipulate
  scale: "Click a line or drag a window (**Ctrl+A** for everything), then type a size with a unit (200mm) or a factor (2). Enter scales the whole part.",
  rotate: "After picking, click the point to turn around, then turn by hand or type the **angle** and press Enter (+ counterclockwise, − clockwise).",
  mirror: "After picking, click the mirror axis (any straight line or an aid line), then **Keep** the original (a mirrored copy) or **Delete** it (mirrored in place).",
  move: "After picking, click the pick-up point, then the new place, or type **distance** [Tab] **angle** and press Enter.",
  patternL: "Pick what to copy, click the pick-up point, then type **count** [Tab] **distance** [Tab] **angle** and press Enter. The count includes the original.",
  patternC: "Pick what to copy, click the axis point, then type the **count** (the original included) and press Enter; [Tab] an angle to spread them over less than a circle.",
  // lines
  trace: "Traced lines are engraved, not cut through. Click a line, or drag a window, to mark it; again to unmark.",
  openCut: "A cut inside the part with no lead-in or lead-out, piercing at one end. Click a line, or drag a window, to mark it; again to unmark.",
  hole: "Marks holes to be cut slower by the machines that can. With Hole compensation (Settings → Machines) they are cut to that percentage of the drawn size.",
  commonCut: "With Common cut ticked, the part's straight outline lines may be shared with a neighbor (blue). Click lines or a window to leave them out; again to take them back.",
  colourLines: "Paints lines with a color from your color lists, which sets what they are: cutting contour, tracing or open cut.",
  sweep: "Cleans the drawing: lines on top of lines, lines outside the outline and loose points are highlighted. Click one to keep it; Delete removes the rest.",
  // actions
  checkLines: "Shows or hides the Geometry check panel. When everything is right it says: All contours are closed: ready to process.",
  process: "Saves the open part to the database; its tab closes.",
};

/** The groups' buttons: what they open. */
export const GROUP_TIPS: Record<string, string> = {
  drawGroup: "Opens the drawing tools below the strip.",
  dimGroup: "Opens the dimension tools below the strip.",
  manipGroup: "Opens the tools that move, turn, mirror and copy below the strip.",
};

/** The 3D Extractor: by tool id. */
export const EXTRACT_TIPS: Record<string, string> = {
  stitch: "Stitch faces by hand: click flat or round faces one next to the other; they are laid flat across the edges they share (round faces rolled out, a pipe opened at its seam). Off: unfolded as sheet metal.",
  edge: "Stitch: click two points of a flat face's outline to split it (corners and edge middles snap; **Ctrl** for square to the edge). The new edge is cut in the flat pattern. Along an existing edge: that edge is a seam.",
  base: "Click a flat face of the part: the flat pattern is unfolded from it (else from the biggest).",
  top: "Click a face on the side that lies up on the machine (the foil or finish side, or the inside of the bends to trace).",
  topStitch: "Turn the flat pattern over: the faces' other side up.",
  one: "Click one flat face: its outline, with its holes, is the flat pattern as it is.",
  measure3d: "Click a face, an edge, a hole's edge or a corner, then a second one: offsets between faces, hole sizes, distances between holes, angles.",
  look: "Click a face of the part: the view turns to look straight at it.",
  measure: "Measure the flat pattern: click two things (points snap; an edge or bend line takes the line, an arc its center). Each measurement stays until CLEAR.",
  send: "Puts the flat pattern into Import 2D, with its pieces, to be processed there.",
  dxf: "Saves the flat pattern as a DXF file, with the whole bend lines on layer BEND.",
};
