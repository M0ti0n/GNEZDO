/* ncview: the areas closed in by cuts (see ncfaces.h).
 * All cut lines of the sheet (the remnant cut left out) are cut at every crossing and touching point, joined
 * where they meet (closer than EPS), and walked round as a planar graph: every closed area is one loop.
 * A loop going round anticlockwise is an area; each connected group of lines has one clockwise loop, its outline.
 * An area's depth is the number of groups whose outline is around it: 1 a part (a part's outline, or a cell of a
 * common-cut grid), 2 a hole in it, 3 a part in that hole, ...
 * Gaps a part keeps on purpose are bridged for this: a contour stopping short of its start (a break cut or micro
 * joint: up to a tenth of its size, at most CLOSE_MAX), and pieces of one outline with micro joints between them
 * (ends closer than GAP). */
#include "ncfaces.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>

#define EPS 0.05
#define GAP 2.0          /* micro joints between pieces of one outline */
#define CLOSE_MAX 15.0   /* a gap left in one contour (break cut, micro joint): at most this, and a tenth of its size */
#define MIN_AREA 1e-4

typedef struct { double ax, ay, bx, by; int tag; } Seg;
typedef struct { int seg; double t; } Split;
typedef struct { int u, v, tag; } Edge;
typedef struct { double x, y; int next; } Vert;

static void *grow(void *a, int *cap, int need, size_t sz) {
    if (need <= *cap) return a;
    int c = *cap ? *cap : 256;
    while (c < need) c *= 2;
    void *b = realloc(a, (size_t)c * sz);
    if (!b) return NULL;
    *cap = c;
    return b;
}

static double dist(double ax, double ay, double bx, double by) { double dx = bx - ax, dy = by - ay; return sqrt(dx * dx + dy * dy); }

typedef struct {
    Seg *seg; int nseg, cseg;
    Split *spl; int nspl, cspl;
    Vert *vert; int nvert, cvert;
    int *bucket; int nbucket;
    Edge *edge; int nedge, cedge;
    int fail;
} Ctx;

static void addSeg(Ctx *c, double ax, double ay, double bx, double by, int tag) {
    if (dist(ax, ay, bx, by) <= 1e-9) return;
    Seg *n = grow(c->seg, &c->cseg, c->nseg + 1, sizeof(Seg));
    if (!n) { c->fail = 1; return; }
    c->seg = n;
    Seg *s = &c->seg[c->nseg++];
    s->ax = ax; s->ay = ay; s->bx = bx; s->by = by; s->tag = tag;
}

static void addSplit(Ctx *c, int seg, double t) {
    Split *n = grow(c->spl, &c->cspl, c->nspl + 1, sizeof(Split));
    if (!n) { c->fail = 1; return; }
    c->spl = n;
    c->spl[c->nspl].seg = seg; c->spl[c->nspl].t = t; c->nspl++;
}

/* --- points closer than EPS are one vertex --- */
static unsigned cellKey(long ix, long iy) { return (unsigned)(ix * 73856093L) ^ (unsigned)(iy * 19349663L); }

static int vertexAt(Ctx *c, double x, double y) {
    long ix = (long)floor(x / EPS), iy = (long)floor(y / EPS);
    for (long dx = -1; dx <= 1; dx++)
        for (long dy = -1; dy <= 1; dy++) {
            int b = (int)(cellKey(ix + dx, iy + dy) & (unsigned)(c->nbucket - 1));
            for (int v = c->bucket[b]; v >= 0; v = c->vert[v].next)
                if (fabs(c->vert[v].x - x) <= EPS && fabs(c->vert[v].y - y) <= EPS && dist(c->vert[v].x, c->vert[v].y, x, y) <= EPS) return v;
        }
    Vert *n = grow(c->vert, &c->cvert, c->nvert + 1, sizeof(Vert));
    if (!n) { c->fail = 1; return 0; }
    c->vert = n;
    int b = (int)(cellKey(ix, iy) & (unsigned)(c->nbucket - 1));
    Vert *v = &c->vert[c->nvert];
    v->x = x; v->y = y; v->next = c->bucket[b];
    c->bucket[b] = c->nvert;
    return c->nvert++;
}

static void addEdge(Ctx *c, int u, int v, int tag) {
    if (u == v) return;
    Edge *n = grow(c->edge, &c->cedge, c->nedge + 1, sizeof(Edge));
    if (!n) { c->fail = 1; return; }
    c->edge = n;
    Edge *e = &c->edge[c->nedge++];
    e->u = u < v ? u : v; e->v = u < v ? v : u; e->tag = tag;
}

/* --- crossing and touching points --- */
static void onSeg(Ctx *c, int i, double px, double py) {
    const Seg *s = &c->seg[i];
    double rx = s->bx - s->ax, ry = s->by - s->ay, l2 = rx * rx + ry * ry, l = sqrt(l2);
    double t = ((px - s->ax) * rx + (py - s->ay) * ry) / l2;
    if (t * l <= EPS || (1 - t) * l <= EPS) return;
    if (dist(s->ax + t * rx, s->ay + t * ry, px, py) < EPS) addSplit(c, i, t);
}

static void testPair(Ctx *c, int i, int j) {
    const Seg *a = &c->seg[i], *b = &c->seg[j];
    if ((a->ax < b->ax - EPS && a->bx < b->ax - EPS && a->ax < b->bx - EPS && a->bx < b->bx - EPS) ||
        (a->ax > b->ax + EPS && a->bx > b->ax + EPS && a->ax > b->bx + EPS && a->bx > b->bx + EPS) ||
        (a->ay < b->ay - EPS && a->by < b->ay - EPS && a->ay < b->by - EPS && a->by < b->by - EPS) ||
        (a->ay > b->ay + EPS && a->by > b->ay + EPS && a->ay > b->by + EPS && a->by > b->by + EPS)) return;
    onSeg(c, i, b->ax, b->ay); onSeg(c, i, b->bx, b->by);
    onSeg(c, j, a->ax, a->ay); onSeg(c, j, a->bx, a->by);
    double rx = a->bx - a->ax, ry = a->by - a->ay, sx = b->bx - b->ax, sy = b->by - b->ay;
    double lr = sqrt(rx * rx + ry * ry), ls = sqrt(sx * sx + sy * sy), den = rx * sy - ry * sx;
    if (fabs(den) <= 1e-12 * lr * ls) return;
    double qx = b->ax - a->ax, qy = b->ay - a->ay;
    double t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
    if (t * lr > EPS && (1 - t) * lr > EPS && u * ls > EPS && (1 - u) * ls > EPS) { addSplit(c, i, t); addSplit(c, j, u); }
}

static int bySegT(const void *a, const void *b) {
    const Split *x = a, *y = b;
    if (x->seg != y->seg) return x->seg - y->seg;
    return x->t < y->t ? -1 : x->t > y->t;
}
static int byEdge(const void *a, const void *b) {
    const Edge *x = a, *y = b;
    if (x->u != y->u) return x->u - y->u;
    if (x->v != y->v) return x->v - y->v;
    return x->tag - y->tag;
}

static int inPoly(const NcPt *p, int n, double x, double y) {
    int in = 0;
    for (int i = 0, j = n - 1; i < n; j = i++)
        if (((p[i].y > y) != (p[j].y > y)) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) in = !in;
    return in;
}

static int byDepthArea(const void *a, const void *b) {
    const NcFace *x = a, *y = b;
    if (x->depth != y->depth) return x->depth - y->depth;
    return x->area > y->area ? -1 : x->area < y->area;
}

static int findRoot(int *uf, int a) { while (uf[a] != a) { uf[a] = uf[uf[a]]; a = uf[a]; } return a; }

int nc_faces(const NcProgram *p, NcFaces *out) {
    memset(out, 0, sizeof *out);
    Ctx c;
    memset(&c, 0, sizeof c);
    /* 1. the cut lines, as straight pieces, tagged with their placement; and the gaps a part keeps on purpose
     *    (break cuts, micro joints) bridged, so its outline is closed for this */
    for (int i = 0; i < p->nplaces; i++) {
        const NcPlace *pl = &p->places[i];
        if (pl->remnant) continue;
        for (int q = pl->first; q < pl->first + pl->count; q++) {
            const NcPath *pa = &p->paths[q];
            if (pa->kind != NC_CUT || pa->count < 2) continue;
            const NcPt *pt = p->pts + pa->first;
            for (int k = 0; k + 1 < pa->count; k++) addSeg(&c, pt[k].x, pt[k].y, pt[k + 1].x, pt[k + 1].y, i);
            /* one contour stopping short of where it started: its start (after the lead-in) or first point,
             * and its end (before the lead-out) or last point; a gap up to a tenth of its size, at most CLOSE_MAX */
            int n = pa->count;
            if (n < 4) continue;
            double x0 = 1e30, y0 = 1e30, x1 = -1e30, y1 = -1e30;
            for (int k = 0; k < n; k++) {
                if (pt[k].x < x0) x0 = pt[k].x;
                if (pt[k].x > x1) x1 = pt[k].x;
                if (pt[k].y < y0) y0 = pt[k].y;
                if (pt[k].y > y1) y1 = pt[k].y;
            }
            double lim = dist(x0, y0, x1, y1) * 0.1;
            if (lim > CLOSE_MAX) lim = CLOSE_MAX;
            if (lim < GAP) lim = GAP;
            const int si[4] = { 1, 1, 0, 0 }, ei[4] = { n - 2, n - 1, n - 2, n - 1 };
            double best = 1e30; int bs = -1, be = -1;
            for (int k = 0; k < 4; k++) {
                double d = dist(pt[si[k]].x, pt[si[k]].y, pt[ei[k]].x, pt[ei[k]].y);
                if (d < best) { best = d; bs = si[k]; be = ei[k]; }
            }
            /* and only a contour that goes round: much longer between those points than the gap (not a corner) */
            double len = 0;
            for (int k = bs; k < be; k++) len += dist(pt[k].x, pt[k].y, pt[k + 1].x, pt[k + 1].y);
            if (best > EPS && best <= lim && len >= 20 * best) addSeg(&c, pt[be].x, pt[be].y, pt[bs].x, pt[bs].y, i);
        }
        /* a contour cut in pieces with micro joints between them: an end of a piece within GAP of an end of
         * another piece of the same placement */
        for (int q = pl->first; q < pl->first + pl->count; q++) {
            const NcPath *pa = &p->paths[q];
            if (pa->kind != NC_CUT || pa->count < 2) continue;
            for (int end = 0; end < 2; end++) {
                const NcPt *e = &p->pts[pa->first + (end ? pa->count - 1 : 0)];
                const NcPt *to = NULL;
                double best = GAP;
                for (int r = pl->first; r < pl->first + pl->count; r++) {
                    const NcPath *pb = &p->paths[r];
                    if (r == q || pb->kind != NC_CUT || pb->count < 2) continue;
                    for (int end2 = 0; end2 < 2; end2++) {
                        const NcPt *o = &p->pts[pb->first + (end2 ? pb->count - 1 : 0)];
                        double d = dist(e->x, e->y, o->x, o->y);
                        if (d > EPS && d <= best) { best = d; to = o; }
                    }
                }
                if (to) addSeg(&c, e->x, e->y, to->x, to->y, i);
            }
        }
    }
    if (!c.nseg || c.fail) { free(c.seg); return -1; }

    /* 2. where pieces cross or touch: a grid of cells, each piece in the cells it passes */
    double bx0 = 1e30, by0 = 1e30, bx1 = -1e30, by1 = -1e30;
    for (int i = 0; i < c.nseg; i++) {
        Seg *s = &c.seg[i];
        if (s->ax < bx0) bx0 = s->ax;
        if (s->bx < bx0) bx0 = s->bx;
        if (s->ay < by0) by0 = s->ay;
        if (s->by < by0) by0 = s->by;
        if (s->ax > bx1) bx1 = s->ax;
        if (s->bx > bx1) bx1 = s->bx;
        if (s->ay > by1) by1 = s->ay;
        if (s->by > by1) by1 = s->by;
    }
    int g = (int)sqrt((double)c.nseg);
    if (g < 8) g = 8;
    if (g > 400) g = 400;
    double span = (bx1 - bx0 > by1 - by0 ? bx1 - bx0 : by1 - by0) + 2 * EPS;
    double cs = span / g;
    if (cs < 1) cs = 1;
    int nx = (int)((bx1 - bx0 + 2 * EPS) / cs) + 1, ny = (int)((by1 - by0 + 2 * EPS) / cs) + 1;
    int *cnt = calloc((size_t)nx * ny + 1, sizeof(int));
    if (!cnt) { free(c.seg); return -1; }
    /* the cells a piece passes (its box, a little wider) */
    #define CELLS(s, x0, x1, y0, y1) \
        int x0 = (int)((((s)->ax < (s)->bx ? (s)->ax : (s)->bx) - bx0) / cs), x1 = (int)((((s)->ax > (s)->bx ? (s)->ax : (s)->bx) + 2 * EPS - bx0) / cs); \
        int y0 = (int)((((s)->ay < (s)->by ? (s)->ay : (s)->by) - by0) / cs), y1 = (int)((((s)->ay > (s)->by ? (s)->ay : (s)->by) + 2 * EPS - by0) / cs); \
        if (x0 < 0) x0 = 0; \
        if (y0 < 0) y0 = 0; \
        if (x1 >= nx) x1 = nx - 1; \
        if (y1 >= ny) y1 = ny - 1;
    for (int i = 0; i < c.nseg; i++) {
        CELLS(&c.seg[i], x0, x1, y0, y1)
        for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) cnt[y * nx + x + 1]++;
    }
    for (int k = 1; k <= nx * ny; k++) cnt[k] += cnt[k - 1];
    int total = cnt[nx * ny];
    int *cell = malloc((size_t)(total ? total : 1) * sizeof(int)), *fill = malloc((size_t)nx * ny * sizeof(int)), *mark = malloc((size_t)c.nseg * sizeof(int));
    if (!cell || !fill || !mark) { free(cnt); free(cell); free(fill); free(mark); free(c.seg); return -1; }
    memcpy(fill, cnt, (size_t)nx * ny * sizeof(int));
    for (int i = 0; i < c.nseg; i++) {
        CELLS(&c.seg[i], x0, x1, y0, y1)
        for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) cell[fill[y * nx + x]++] = i;
    }
    for (int i = 0; i < c.nseg; i++) mark[i] = -1;
    for (int i = 0; i < c.nseg && !c.fail; i++) {
        CELLS(&c.seg[i], x0, x1, y0, y1)
        for (int y = y0; y <= y1; y++)
            for (int x = x0; x <= x1; x++)
                for (int k = cnt[y * nx + x]; k < cnt[y * nx + x + 1]; k++) {
                    int j = cell[k];
                    if (j <= i || mark[j] == i) continue;
                    mark[j] = i;
                    testPair(&c, i, j);
                }
    }
    #undef CELLS
    free(cnt); free(cell); free(fill); free(mark);
    if (c.fail) { free(c.seg); free(c.spl); return -1; }

    /* 3. the pieces cut at those points, their ends joined into vertices */
    if (c.nspl > 1) qsort(c.spl, (size_t)c.nspl, sizeof(Split), bySegT);
    c.nbucket = 1024;
    while (c.nbucket < 4 * c.nseg) c.nbucket *= 2;
    c.bucket = malloc((size_t)c.nbucket * sizeof(int));
    if (!c.bucket) { free(c.seg); free(c.spl); return -1; }
    for (int b = 0; b < c.nbucket; b++) c.bucket[b] = -1;
    int sp = 0;
    for (int i = 0; i < c.nseg && !c.fail; i++) {
        Seg *s = &c.seg[i];
        int prev = vertexAt(&c, s->ax, s->ay);
        while (sp < c.nspl && c.spl[sp].seg < i) sp++;
        for (; sp < c.nspl && c.spl[sp].seg == i; sp++) {
            double t = c.spl[sp].t;
            int v = vertexAt(&c, s->ax + t * (s->bx - s->ax), s->ay + t * (s->by - s->ay));
            addEdge(&c, prev, v, s->tag);
            prev = v;
        }
        addEdge(&c, prev, vertexAt(&c, s->bx, s->by), s->tag);
    }
    free(c.seg); free(c.spl); free(c.bucket);
    if (c.fail || !c.nedge) { free(c.vert); free(c.edge); return -1; }
    /* the same line cut twice (common cuts, overlaps): once, cut by the first placement that cuts it */
    qsort(c.edge, (size_t)c.nedge, sizeof(Edge), byEdge);
    int ne = 0;
    for (int i = 0; i < c.nedge; i++)
        if (!ne || c.edge[i].u != c.edge[ne - 1].u || c.edge[i].v != c.edge[ne - 1].v) c.edge[ne++] = c.edge[i];
    c.nedge = ne;

    /* 4. the loops: at each vertex its lines in angle order; a loop turns to the next line clockwise */
    int nv = c.nvert, nh = 2 * ne;
    int *off = calloc((size_t)nv + 1, sizeof(int)), *out_ = malloc((size_t)nh * sizeof(int)), *pos = malloc((size_t)nh * sizeof(int));
    double *ang = malloc((size_t)nh * sizeof(double));
    int *cyc = malloc((size_t)nh * sizeof(int)), *seq = malloc((size_t)nh * sizeof(int)), *uf = malloc((size_t)nv * sizeof(int));
    int ncyc = 0, ccyc = 0, *cstart = NULL, *ccount = NULL;
    double *carea = NULL;
    int ok = off && out_ && pos && ang && cyc && seq && uf;
    if (ok) {
        #define FROM(h) ((h) & 1 ? c.edge[(h) >> 1].v : c.edge[(h) >> 1].u)
        #define TO(h) ((h) & 1 ? c.edge[(h) >> 1].u : c.edge[(h) >> 1].v)
        for (int h = 0; h < nh; h++) {
            off[FROM(h) + 1]++;
            ang[h] = atan2(c.vert[TO(h)].y - c.vert[FROM(h)].y, c.vert[TO(h)].x - c.vert[FROM(h)].x);
        }
        for (int v = 0; v < nv; v++) off[v + 1] += off[v];
        int *at = malloc((size_t)nv * sizeof(int));
        ok = at != NULL;
        if (ok) {
            memcpy(at, off, (size_t)nv * sizeof(int));
            for (int h = 0; h < nh; h++) out_[at[FROM(h)]++] = h;
            free(at);
            for (int v = 0; v < nv; v++) {   /* a few lines per vertex: insertion sort by angle */
                for (int i = off[v] + 1; i < off[v + 1]; i++) {
                    int h = out_[i], j = i - 1;
                    while (j >= off[v] && ang[out_[j]] > ang[h]) { out_[j + 1] = out_[j]; j--; }
                    out_[j + 1] = h;
                }
                for (int i = off[v]; i < off[v + 1]; i++) pos[out_[i]] = i - off[v];
            }
            for (int h = 0; h < nh; h++) cyc[h] = -1;
            int ns = 0;
            for (int h0 = 0; h0 < nh && ok; h0++) {
                if (cyc[h0] >= 0) continue;
                int *a1 = grow(cstart, &ccyc, ncyc + 1, sizeof(int));
                if (!a1) { ok = 0; break; }
                cstart = a1;
                int cap2 = ccyc;
                ccount = realloc(ccount, (size_t)cap2 * sizeof(int));
                carea = realloc(carea, (size_t)cap2 * sizeof(double));
                if (!ccount || !carea) { ok = 0; break; }
                cstart[ncyc] = ns;
                double area = 0;
                int h = h0, n = 0;
                do {
                    cyc[h] = ncyc;
                    seq[ns++] = h;
                    const Vert *a = &c.vert[FROM(h)], *b = &c.vert[TO(h)];
                    area += a->x * b->y - b->x * a->y;
                    int v = TO(h), tw = h ^ 1, deg = off[v + 1] - off[v];
                    h = out_[off[v] + (pos[tw] - 1 + deg) % deg];
                    n++;
                } while (h != h0 && cyc[h] < 0 && n <= nh);
                ccount[ncyc] = n;
                carea[ncyc] = area / 2;
                ncyc++;
            }
        }
    }
    if (ok) {
        /* 5. groups of connected lines, and each group's outline (its clockwise loop) */
        for (int v = 0; v < nv; v++) uf[v] = v;
        for (int e = 0; e < ne; e++) { int a = findRoot(uf, c.edge[e].u), b = findRoot(uf, c.edge[e].v); if (a != b) uf[a] = b; }
        int *outer = malloc((size_t)nv * sizeof(int));
        NcPt *poly = NULL; int cpoly = 0;
        double *ob = malloc((size_t)(ncyc ? ncyc : 1) * 4 * sizeof(double));
        int *outerList = malloc((size_t)(ncyc ? ncyc : 1) * sizeof(int)), nouter = 0;
        ok = outer && ob && outerList;
        if (ok) {
            for (int v = 0; v < nv; v++) outer[v] = -1;
            for (int k = 0; k < ncyc; k++) {
                int r = findRoot(uf, FROM(seq[cstart[k]]));
                if (outer[r] < 0 || carea[k] < carea[outer[r]]) outer[r] = k;
            }
            for (int v = 0; v < nv; v++) if (outer[v] >= 0 && carea[outer[v]] <= 0) outerList[nouter++] = outer[v];
            for (int k = 0; k < ncyc; k++) {
                double *b = ob + 4 * k;
                b[0] = b[1] = 1e30; b[2] = b[3] = -1e30;
                for (int i = 0; i < ccount[k]; i++) {
                    const Vert *a = &c.vert[FROM(seq[cstart[k] + i])];
                    if (a->x < b[0]) b[0] = a->x;
                    if (a->y < b[1]) b[1] = a->y;
                    if (a->x > b[2]) b[2] = a->x;
                    if (a->y > b[3]) b[3] = a->y;
                }
            }
            /* 6. the areas: a point just inside, the depth there, and when its last line was cut */
            int cpts = 0, cfaces = 0;
            for (int k = 0; k < ncyc && ok; k++) {
                if (carea[k] <= MIN_AREA) continue;
                int n = ccount[k], s0 = cstart[k];
                NcPt *np = grow(out->pts, &cpts, out->npts + n, sizeof(NcPt));
                NcFace *nf = grow(out->faces, &cfaces, out->nfaces + 1, sizeof(NcFace));
                if (!np || !nf) { ok = 0; break; }
                out->pts = np; out->faces = nf;
                NcPt *fp = out->pts + out->npts;
                int step = -1;
                for (int i = 0; i < n; i++) {
                    int h = seq[s0 + i];
                    fp[i].x = c.vert[FROM(h)].x; fp[i].y = c.vert[FROM(h)].y;
                    if (cyc[h ^ 1] != k && c.edge[h >> 1].tag > step) step = c.edge[h >> 1].tag;   /* lines with this area on one side only */
                }
                /* a point inside: beside the middle of a long side, a little to its left */
                double px = 0, py = 0;
                int found = 0;
                for (int tries = 0; tries < 6 && !found; tries++) {
                    int bi = -1; double bl = 0;
                    for (int i = 0; i < n; i++) {
                        int h = seq[s0 + i];
                        if (cyc[h ^ 1] == k) continue;
                        const Vert *a = &c.vert[FROM(h)], *b = &c.vert[TO(h)];
                        double l = dist(a->x, a->y, b->x, b->y);
                        if (tries) l *= 0.5 + 0.5 * (double)((i * 7919 + tries * 104729) % 1000) / 1000.0;
                        if (l > bl) { bl = l; bi = i; }
                    }
                    if (bi < 0) break;
                    int h = seq[s0 + bi];
                    const Vert *a = &c.vert[FROM(h)], *b = &c.vert[TO(h)];
                    double l = dist(a->x, a->y, b->x, b->y), d = l * 0.1 < 0.02 ? l * 0.1 : 0.02;
                    px = (a->x + b->x) / 2 - (b->y - a->y) / l * d;
                    py = (a->y + b->y) / 2 + (b->x - a->x) / l * d;
                    found = inPoly(fp, n, px, py);
                }
                if (!found) continue;
                int depth = 0;
                for (int o = 0; o < nouter; o++) {
                    int oc = outerList[o];
                    const double *b = ob + 4 * oc;
                    if (px < b[0] || px > b[2] || py < b[1] || py > b[3]) continue;
                    poly = grow(poly, &cpoly, ccount[oc], sizeof(NcPt));
                    if (!poly) { ok = 0; break; }
                    for (int i = 0; i < ccount[oc]; i++) { poly[i].x = c.vert[FROM(seq[cstart[oc] + i])].x; poly[i].y = c.vert[FROM(seq[cstart[oc] + i])].y; }
                    if (inPoly(poly, ccount[oc], px, py)) depth++;
                }
                NcFace *f = &out->faces[out->nfaces];
                f->first = out->npts; f->count = n; f->depth = depth < 1 ? 1 : depth; f->step = step < 0 ? 0 : step;
                f->area = carea[k];
                f->x0 = ob[4 * k]; f->y0 = ob[4 * k + 1]; f->x1 = ob[4 * k + 2]; f->y1 = ob[4 * k + 3];
                /* the number's place: the middle of the area if that is inside it, else the point beside its side */
                double ax = 0, ay = 0, a6 = 0;
                for (int i = 0, j = n - 1; i < n; j = i++) {
                    double cr = fp[j].x * fp[i].y - fp[i].x * fp[j].y;
                    a6 += cr; ax += (fp[j].x + fp[i].x) * cr; ay += (fp[j].y + fp[i].y) * cr;
                }
                if (fabs(a6) > 1e-12 && inPoly(fp, n, ax / (3 * a6), ay / (3 * a6))) { f->cx = ax / (3 * a6); f->cy = ay / (3 * a6); }
                else { f->cx = px; f->cy = py; }
                out->npts += n;
                out->nfaces++;
            }
        }
        free(outer); free(poly); free(ob); free(outerList);
        #undef FROM
        #undef TO
    }
    free(off); free(out_); free(pos); free(ang); free(cyc); free(seq); free(uf);
    free(cstart); free(ccount); free(carea);
    free(c.vert); free(c.edge);
    if (!ok) { nc_faces_free(out); return -1; }
    if (out->nfaces > 1) qsort(out->faces, (size_t)out->nfaces, sizeof(NcFace), byDepthArea);
    /* the number's place must be on the part, not in one of its holes: if the middle is in a hole, the point
     * of a grid over the part nearest the middle that is in the part and in none of its holes */
    for (int i = 0; i < out->nfaces; i++) {
        NcFace *f = &out->faces[i];
        if (!(f->depth % 2)) continue;
        double gx = f->cx, gy = f->cy, best = -1, bx = f->cx, by = f->cy;
        for (int gi = -1; gi <= 10 * 10 - 1; gi++) {
            double x = gi < 0 ? gx : f->x0 + (f->x1 - f->x0) * (gi % 10 + 0.5) / 10;
            double y = gi < 0 ? gy : f->y0 + (f->y1 - f->y0) * (gi / 10 + 0.5) / 10;
            if (gi >= 0 && !inPoly(out->pts + f->first, f->count, x, y)) continue;
            int inHole = 0;
            for (int j = i + 1; j < out->nfaces && !inHole; j++) {
                const NcFace *h = &out->faces[j];
                if (h->depth != f->depth + 1 || x < h->x0 || x > h->x1 || y < h->y0 || y > h->y1) continue;
                if (inPoly(out->pts + h->first, h->count, x, y)) inHole = 1;
            }
            if (inHole) continue;
            if (gi < 0) { best = 0; break; }
            double d = (x - gx) * (x - gx) + (y - gy) * (y - gy);
            if (best < 0 || d < best) { best = d; bx = x; by = y; }
        }
        if (best >= 0) { f->cx = bx; f->cy = by; }
    }
    return 0;
}

void nc_faces_free(NcFaces *f) {
    free(f->pts); free(f->faces);
    memset(f, 0, sizeof *f);
}
