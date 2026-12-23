/* Tries ncparse.c on any computer: prints what it read and, with a second argument, writes an SVG picture.
 *   gcc -O2 -std=c99 nctest.c ncparse.c ncfaces.c ncrotate.c -lm -o nctest && ./nctest samples/sample-laser.cnc sample.svg
 *   ./nctest --turn <program> <out> [turns] [tableX tableY] (table 3000 x 1500 if not given): turns it (Rotate 90 degrees) and checks every cut point of every part
 *   against the old one turned; exit 1 if one is off by more than 0.001 mm */
#include "ncparse.h"
#include "ncfaces.h"
#include "ncrotate.h"
#include <string.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static char *readAll(const char *f) {
    FILE *h = fopen(f, "rb");
    if (!h) return NULL;
    fseek(h, 0, SEEK_END); long n = ftell(h); rewind(h);
    char *b = malloc((size_t)n + 1);
    if (b && fread(b, 1, (size_t)n, h) != (size_t)n) { free(b); b = NULL; }
    if (b) b[n] = 0;
    fclose(h);
    return b;
}

static int turnCheck(const char *in, const char *out, int turns, double tableW, double tableH) {
    char *t = readAll(in), err[600];
    if (!t) { perror(in); return 1; }
    NcProgram a;
    nc_parse(t, &a);
    char *cur = malloc(strlen(t) + 1);
    strcpy(cur, t);
    for (int k = 0; k < turns; k++) {
        NcProgram q;
        nc_parse(cur, &q);
        int sheetTurned = 0;
        char *r = nc_rotate_ccw(cur, &q, tableW, tableH, &sheetTurned, err, sizeof err);
        if (r) printf("turn %d: the sheet %s\n", k + 1, sheetTurned ? "turns with the nest" : "stays as it is");
        nc_free(&q);
        if (!r) { printf("%s: not turned: %s\n", in, err); return 2; }
        free(cur);
        cur = r;
    }
    FILE *o = fopen(out, "wb");
    if (o) { fputs(cur, o); fclose(o); }
    NcProgram b;
    nc_parse(cur, &b);
    double maxd = 0, sx = 0, sy = 0;
    int compared = 0, bad = 0, ia = 0, ib = 0, shift = 0;
    while (ia < a.nplaces && ib < b.nplaces) {
        const NcPlace *pa = &a.places[ia], *pb = &b.places[ib];
        if (pa->remnant) { ia++; continue; }
        if (pb->remnant) { ib++; continue; }
        if (pa->count != pb->count) bad++;
        for (int q = 0; q < pa->count && q < pb->count; q++) {
            const NcPath *A = &a.paths[pa->first + q], *B = &b.paths[pb->first + q];
            if (A->count != B->count || A->kind != B->kind) { bad++; continue; }
            for (int i = 0; i < A->count; i++) {
                double x = a.pts[A->first + i].x, y = a.pts[A->first + i].y;
                for (int k = 0; k < turns; k++) { double s2 = x; x = -y; y = s2; }
                if (!shift) { sx = b.pts[B->first + i].x - x; sy = b.pts[B->first + i].y - y; shift = 1; }
                double d = hypot(b.pts[B->first + i].x - (x + sx), b.pts[B->first + i].y - (y + sy));
                if (d > maxd) maxd = d;
                compared++;
            }
        }
        ia++; ib++;
    }
    printf("%s turned %d x 90: %d points checked, largest difference %.4f mm, %d paths different\n", in, turns, compared, maxd, bad);
    return maxd > 0.001 || bad || !compared ? 1 : 0;
}

int main(int argc, char **argv) {
    if (argc >= 4 && !strcmp(argv[1], "--turn"))
        return turnCheck(argv[2], argv[3], argc > 4 ? atoi(argv[4]) : 1, argc > 6 ? atof(argv[5]) : 3000, argc > 6 ? atof(argv[6]) : 1500);
    if (argc < 2) { fprintf(stderr, "nctest <program> [picture.svg]\n"); return 1; }
    FILE *f = fopen(argv[1], "rb");
    if (!f) { perror(argv[1]); return 1; }
    fseek(f, 0, SEEK_END); long n = ftell(f); rewind(f);
    char *b = malloc((size_t)n + 1);
    if (!b || fread(b, 1, (size_t)n, f) != (size_t)n) { fclose(f); return 1; }
    b[n] = 0; fclose(f);
    NcProgram p;
    int r = nc_parse(b, &p), cut = 0, mark = 0;
    for (int i = 0; i < p.npaths; i++) { if (p.paths[i].kind == NC_MARK) mark++; else cut++; }
    printf("title=%s material=%s sheet=%gx%g steps=%d cut paths=%d marking paths=%d cut=%.0f mm marking=%.0f mm pierces=%d\n",
           p.title, p.material, p.sheetW, p.sheetH, p.nplaces, cut, mark, p.cutMm, p.markMm, p.pierces);
    NcFaces fc;
    int parts = 0, holes = 0;
    if (nc_faces(&p, &fc) == 0)
        for (int i = 0; i < fc.nfaces; i++) { if (fc.faces[i].depth % 2) parts++; else holes++; }
    printf("parts=%d holes=%d (areas closed in by cuts)\n", parts, holes);
    for (int k = 0; k < p.nplaces; k++)
        printf("%3d  %-40s S%d X%g Y%g R%g  line %d  paths %d%s\n", k + 1, p.places[k].name, p.places[k].sub,
               p.places[k].x, p.places[k].y, p.places[k].r, p.places[k].line + 1, p.places[k].count, p.places[k].remnant ? "  remnant" : "");
    if (argc > 2) {
        FILE *o = fopen(argv[2], "w");
        if (o) {
            fprintf(o, "<svg xmlns='http://www.w3.org/2000/svg' viewBox='%g %g %g %g' width='1200'><g transform='scale(1,-1)'>",
                    p.x0 - 10, -p.y1 - 10, p.x1 - p.x0 + 20, p.y1 - p.y0 + 20);
            if (p.sheetW > 0) fprintf(o, "<rect x='0' y='0' width='%g' height='%g' fill='#eef0f1' stroke='#2b3337'/>", p.sheetW, p.sheetH);
            for (int i = 0; i < fc.nfaces; i++) {
                fprintf(o, "<polygon fill='%s' points='", fc.faces[i].depth % 2 ? "#c4ccd1" : "#eef0f1");
                for (int k = 0; k < fc.faces[i].count; k++) fprintf(o, "%.3f,%.3f ", fc.pts[fc.faces[i].first + k].x, fc.pts[fc.faces[i].first + k].y);
                fprintf(o, "'/>");
            }
            for (int i = 0; i < p.npaths; i++) {
                fprintf(o, "<polyline fill='none' stroke='%s' stroke-width='1' points='", p.paths[i].kind == NC_MARK ? "#1d5cd6" : "#333");
                for (int j = 0; j < p.paths[i].count; j++) fprintf(o, "%.2f,%.2f ", p.pts[p.paths[i].first + j].x, p.pts[p.paths[i].first + j].y);
                fprintf(o, "'/>");
            }
            fprintf(o, "</g></svg>\n");
            fclose(o);
        }
    }
    nc_faces_free(&fc);
    nc_free(&p);
    free(b);
    return r == 0 ? 0 : 2;
}
