/* Tries ncparse.c on any computer: prints what it read and, with a second argument, writes an SVG picture.
 *   gcc -O2 -std=c99 nctest.c ncparse.c ncfaces.c -lm -o nctest && ./nctest samples/sample-laser.cnc sample.svg */
#include "ncparse.h"
#include "ncfaces.h"
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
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
