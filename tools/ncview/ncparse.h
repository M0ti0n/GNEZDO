/* ncview: reads an NC program (G-code) into what was cut: one path per beam-on, grouped by part placement.
 * Plain C, no Windows calls: the viewer draws it, and a test on any computer can check it. */
#ifndef NCPARSE_H
#define NCPARSE_H

typedef struct { double x, y; } NcPt;

enum { NC_CUT = 0, NC_MARK = 1 };

typedef struct {
    int kind;          /* NC_CUT or NC_MARK (a marking / tracing stroke) */
    int first, count;  /* its points in NcProgram.pts */
} NcPath;

typedef struct {
    char name[96];     /* the subprogram's title, e.g. a part name */
    int sub;           /* subprogram number (0: moves of the main program itself) */
    double x, y, r;    /* where it is placed, rotation [deg] */
    int line;          /* the line of the file that places it (0-based) */
    int first, count;  /* its paths in NcProgram.paths */
    int remnant;       /* a remnant / scrap cut, not a part */
    double x0, y0, x1, y1; /* its box on the sheet */
} NcPlace;

typedef struct {
    double sheetW, sheetH;      /* from the header (0: not given) */
    char material[64];
    char title[96];
    NcPt *pts; int npts, cpts;
    NcPath *paths; int npaths, cpaths;
    NcPlace *places; int nplaces, cplaces;
    double x0, y0, x1, y1;      /* box of everything drawn (and the sheet) */
    double cutMm, markMm;       /* length cut and marked */
    int pierces;
} NcProgram;

/* Reads text (NUL-terminated) into p. Returns 0, or -1 when nothing could be read. */
int nc_parse(const char *text, NcProgram *p);
void nc_free(NcProgram *p);

#endif
