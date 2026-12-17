/* ncview: the parts as areas closed in by cuts, found from all cut lines of the sheet together.
 * A part's outline can come from several placements (common cuts: one program cuts the shared lines of many
 * parts, other programs their holes), so the areas are worked out from the lines, not from one program.
 * Each closed area has a depth: how many separate groups of cut lines enclose it. Odd = a part, even = a hole
 * (or a part's hole inside a common-cut grid). Plain C, no Windows calls. */
#ifndef NCFACES_H
#define NCFACES_H
#include "ncparse.h"

typedef struct {
    int first, count;          /* outline points in NcFaces.pts */
    int depth;                 /* odd: material (a part), even: a hole */
    int step;                  /* the placement (0-based) whose cut finished this area */
    double area, cx, cy;       /* cx, cy: a point inside, for the number */
    double x0, y0, x1, y1;
} NcFace;

typedef struct {
    NcPt *pts; int npts;
    NcFace *faces; int nfaces;  /* depth first (outer areas first), so later ones can be painted over earlier ones */
} NcFaces;

int nc_faces(const NcProgram *p, NcFaces *f);
void nc_faces_free(NcFaces *f);
#endif
