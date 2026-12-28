/* ncview: the NC reader (see ncparse.h). Understands:
 *  - programs in one file: ":0100(TITLE)" or "O0100" starts one, M99 / M30 ends it; the first is the main program;
 *  - placements of a subprogram on the sheet: "G980 S<sub> X Y [R<deg>]" (and M98 P<sub> calls of programs in the file);
 *  - moves G0 / G1 / G2 / G3 (G90 / G91; arcs by I J from the start, or by R), beam on / off as macro calls
 *    (M98 P8033 marking, P803x cutting, G65 P8041 off) or M07 / M08;
 *  - E004 (or a P8033 start): a marking stroke; the header "#708=" / "#709=" or "G920 A B": the sheet size,
 *    "(MAT = ...)": the material.
 * Control flow (IF / GOTO / WHILE) is not followed: every move is drawn once, as cut. */
#include "ncparse.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdio.h>

/* Own small helpers instead of the C library's strtod / ctype / snprintf: the program must run on an old
 * Windows with its old C runtime and an old processor, and these keep the import list short and free of SSE2. */
#define isalpha(c) (((c) >= 'A' && (c) <= 'Z') || ((c) >= 'a' && (c) <= 'z'))
#define isdigit(c) ((c) >= '0' && (c) <= '9')
#define isspace(c) ((c) == ' ' || (c) == '\t' || (c) == '\r' || (c) == '\n' || (c) == '\f' || (c) == '\v')
#define toupper(c) (((c) >= 'a' && (c) <= 'z') ? (c) - 32 : (c))

static double num(const char *s, const char **end) {
    const char *p = s;
    int neg = 0, any = 0;
    double v = 0, f = 0.1;
    while (*p == ' ') p++;
    if (*p == '+' || *p == '-') { neg = *p == '-'; p++; }
    while (isdigit(*p)) { v = v * 10 + (*p - '0'); p++; any = 1; }
    if (*p == '.') { p++; while (isdigit(*p)) { v += (*p - '0') * f; f *= 0.1; p++; any = 1; } }
    if (end) *end = any ? p : s;
    return neg ? -v : v;
}

static void copyText(char *dst, int size, const char *src, int len) {
    if (len < 0) len = (int)strlen(src);
    if (len > size - 1) len = size - 1;
    memcpy(dst, src, (size_t)len);
    dst[len] = 0;
}
static double dist(double dx, double dy) { return sqrt(dx * dx + dy * dy); }

#define PI 3.14159265358979323846

typedef struct { const char *start; int len; int lineNo; } Line;
typedef struct { int num; char name[96]; int from, to; } Prog;   /* lines [from, to) */

typedef struct {
    NcProgram *p;
    Line *lines; int nlines;
    Prog *progs; int nprogs;
} Ctx;

static void *grow(void *a, int *cap, int need, size_t sz) {
    if (need <= *cap) return a;
    int c = *cap ? *cap * 2 : 256;
    while (c < need) c *= 2;
    void *b = realloc(a, (size_t)c * sz);
    if (!b) return NULL;
    *cap = c;
    return b;
}

static void addPt(NcProgram *p, double x, double y) {
    NcPt *n = grow(p->pts, &p->cpts, p->npts + 1, sizeof(NcPt));
    if (!n) return;
    p->pts = n;
    p->pts[p->npts].x = x; p->pts[p->npts].y = y; p->npts++;
}

/* --- one line's words: a letter and its number; "#..." values, comments and control flow are skipped --- */
typedef struct { char letter; double value; } Word;

static int words(const char *s, int len, Word *out, int max, int *control) {
    int n = 0, i = 0;
    *control = 0;
    while (i < len) {
        char c = s[i];
        if (c == '(') { while (i < len && s[i] != ')') i++; i++; continue; }
        if (c == ';') break;
        if (c == '#' || c == '=' ) { *control = (c == '=') ? 2 : *control; i++; continue; }
        if (isalpha((unsigned char)c)) {
            /* IF / GOTO / WHILE / END: control flow, not a move */
            if ((len - i >= 2 && !strncmp(s + i, "IF", 2) && i + 2 < len && s[i + 2] == '[') ||
                (len - i >= 4 && !strncmp(s + i, "GOTO", 4)) || (len - i >= 5 && !strncmp(s + i, "WHILE", 5))) {
                *control = 1;
                return n;
            }
            char L = (char)toupper((unsigned char)c);
            i++;
            if (i < len && (s[i] == '#' || s[i] == '[')) {    /* a variable / expression: not a number */
                while (i < len && !isspace((unsigned char)s[i]) && !isalpha((unsigned char)s[i])) i++;
                continue;
            }
            const char *end;
            double v = num(s + i, &end);
            if (end == s + i) continue;                       /* a letter without a number */
            if (end > s + len) end = s + len;
            i = (int)(end - s);
            if (n < max) { out[n].letter = L; out[n].value = v; n++; }
            continue;
        }
        i++;
    }
    return n;
}

static int has(const Word *w, int n, char L, double *v) {
    for (int k = 0; k < n; k++) if (w[k].letter == L) { if (v) *v = w[k].value; return 1; }
    return 0;
}
static int hasValue(const Word *w, int n, char L, double v) {
    for (int k = 0; k < n; k++) if (w[k].letter == L && fabs(w[k].value - v) < 1e-6) return 1;
    return 0;
}

/* --- a program's moves, placed on the sheet by (tx, ty, rot) --- */
typedef struct {
    double x, y;      /* position, program coordinates */
    int g;            /* 0 1 2 3 */
    int inc;          /* G91 */
    int on;           /* beam on */
    int kind;         /* of the path being drawn */
    int path;         /* the path being drawn, -1 none */
} State;

typedef struct { double tx, ty, c, s; } Xf;

static void toSheet(const Xf *t, double x, double y, double *ox, double *oy) {
    *ox = t->tx + x * t->c - y * t->s;
    *oy = t->ty + x * t->s + y * t->c;
}

static void startPath(NcProgram *p, State *st, const Xf *t) {
    NcPath *n = grow(p->paths, &p->cpaths, p->npaths + 1, sizeof(NcPath));
    if (!n) return;
    p->paths = n;
    NcPath *q = &p->paths[p->npaths];
    q->kind = st->kind; q->first = p->npts; q->count = 0;
    st->path = p->npaths++;
    double X, Y; toSheet(t, st->x, st->y, &X, &Y);
    addPt(p, X, Y); q = &p->paths[st->path]; q->count = 1;
}

static void endPath(NcProgram *p, State *st) {
    if (st->path >= 0 && p->paths[st->path].count < 2) {  /* nothing drawn: drop it */
        p->npts = p->paths[st->path].first;
        p->npaths--;
    }
    st->path = -1;
}

static void lineTo(NcProgram *p, State *st, const Xf *t, double x, double y) {
    double X, Y; toSheet(t, x, y, &X, &Y);
    addPt(p, X, Y);
    p->paths[st->path].count++;
}

static const Prog *findProg(const Ctx *cx, int num) {
    for (int k = 0; k < cx->nprogs; k++) if (cx->progs[k].num == num) return &cx->progs[k];
    return NULL;
}

static void run(Ctx *cx, const Prog *pg, const Xf *t, int depth, int isMain);

/* depth: how deep the placing program is (a placement inside a subprogram counts on from it, so a program that
   places itself, or two that place each other, stop at the limit instead of filling the stack) */
static void place(Ctx *cx, const Prog *sub, double x, double y, double r, int line, int depth) {
    NcProgram *p = cx->p;
    NcPlace *n = grow(p->places, &p->cplaces, p->nplaces + 1, sizeof(NcPlace));
    if (!n) return;
    p->places = n;
    NcPlace *pl = &p->places[p->nplaces++];
    memset(pl, 0, sizeof *pl);
    if (sub->name[0]) copyText(pl->name, sizeof pl->name, sub->name, -1);
    else sprintf(pl->name, "Program %d", sub->num);
    pl->sub = sub->num; pl->x = x; pl->y = y; pl->r = r; pl->line = line;
    pl->first = p->npaths;
    char up[96]; int k = 0;
    for (; pl->name[k] && k < 95; k++) up[k] = (char)toupper((unsigned char)pl->name[k]);
    up[k] = 0;
    pl->remnant = strstr(up, "REMNANT") || strstr(up, "SKELETON") || strstr(up, "SCRAP");
    Xf t = { x, y, cos(r * PI / 180), sin(r * PI / 180) };
    int idx = p->nplaces - 1;
    run(cx, sub, &t, depth + 1, 0);
    p->places[idx].count = p->npaths - p->places[idx].first;
}

/* moves in the main program itself (a program without part subprograms): each beam-on is a step of its own */
static int contourStep(NcProgram *p, int line) {
    NcPlace *n = grow(p->places, &p->cplaces, p->nplaces + 1, sizeof(NcPlace));
    if (!n) return -1;
    p->places = n;
    NcPlace *pl = &p->places[p->nplaces++];
    memset(pl, 0, sizeof *pl);
    sprintf(pl->name, "Contour %d", p->nplaces);
    pl->line = line; pl->first = p->npaths;
    return p->nplaces - 1;
}

static void run(Ctx *cx, const Prog *pg, const Xf *t, int depth, int isMain) {
    NcProgram *p = cx->p;
    State st = { 0, 0, 0, 0, 0, NC_CUT, -1 };
    int mainStart = -1;   /* the main program's own moves: one placement per beam-on */
    for (int li = pg->from; li < pg->to; li++) {
        const Line *L = &cx->lines[li];
        Word w[40]; int control;
        int n = words(L->start, L->len, w, 40, &control);
        if (control == 1 || control == 2 || n == 0) continue;
        double v;
        /* a placement of a subprogram, or a call of a program in this file */
        if (hasValue(w, n, 'G', 980) && has(w, n, 'S', &v)) {
            const Prog *sub = findProg(cx, (int)v);
            double x = 0, y = 0, r = 0;
            has(w, n, 'X', &x); has(w, n, 'Y', &y); has(w, n, 'R', &r);
            if (sub && sub != pg && depth < 4) place(cx, sub, x, y, r, L->lineNo, depth);
            continue;
        }
        double pv;
        int m98 = hasValue(w, n, 'M', 98) && has(w, n, 'P', &pv);
        int g65 = hasValue(w, n, 'G', 65) && has(w, n, 'P', &pv);
        if (m98) {
            int pn = (int)pv;
            const Prog *sub = findProg(cx, pn);
            if (sub && sub != pg && depth < 4) {
                Xf here = *t;
                if (isMain) place(cx, sub, t->tx, t->ty, 0, L->lineNo, depth); else run(cx, sub, &here, depth + 1, 0);
                continue;
            }
            /* machine macros: beam on (8030..8039: 8033 marking) */
            if (pn >= 8030 && pn <= 8039) {
                endPath(p, &st);
                st.on = 1; st.kind = pn == 8033 ? NC_MARK : NC_CUT;
                if (isMain && mainStart < 0) mainStart = contourStep(p, L->lineNo);
                startPath(p, &st, t);
                if (st.kind == NC_CUT) p->pierces++;
            }
        }
        if (g65 && (int)pv == 8041) {    /* beam off */
            endPath(p, &st); st.on = 0;
            if (mainStart >= 0) { p->places[mainStart].count = p->npaths - p->places[mainStart].first; mainStart = -1; }
            continue;
        }
        if (hasValue(w, n, 'M', 7) || hasValue(w, n, 'M', 3)) {
            endPath(p, &st); st.on = 1; st.kind = NC_CUT;
            if (isMain && mainStart < 0) mainStart = contourStep(p, L->lineNo);
            startPath(p, &st, t); p->pierces++;
        }
        if (hasValue(w, n, 'M', 8) || hasValue(w, n, 'M', 5)) {
            endPath(p, &st); st.on = 0;
            if (mainStart >= 0) { p->places[mainStart].count = p->npaths - p->places[mainStart].first; mainStart = -1; }
        }
        if (hasValue(w, n, 'E', 4) && st.on && st.path >= 0) p->paths[st.path].kind = st.kind = NC_MARK;
        if (hasValue(w, n, 'G', 90)) st.inc = 0;
        if (hasValue(w, n, 'G', 91)) st.inc = 1;
        for (int k = 0; k < n; k++)
            if (w[k].letter == 'G' && (w[k].value == 0 || w[k].value == 1 || w[k].value == 2 || w[k].value == 3)) st.g = (int)w[k].value;
        double X = st.x, Y = st.y, I = 0, J = 0, R = 0;
        int hx = has(w, n, 'X', &X), hy = has(w, n, 'Y', &Y);
        if (!hx && !hy) continue;
        if (st.inc) { if (hx) X += st.x; else X = st.x; if (hy) Y += st.y; else Y = st.y; }
        if (g65 || m98) { st.x = X; st.y = Y; continue; }
        if (st.g == 0) {
            if (st.path >= 0 && p->paths[st.path].count > 1) { int kind = st.kind; endPath(p, &st); st.kind = kind; }
            st.x = X; st.y = Y;
            if (st.on) startPath(p, &st, t);
            continue;
        }
        if (!st.on) { st.x = X; st.y = Y; continue; }
        if (st.path < 0) startPath(p, &st, t);
        if (st.g == 1) {
            lineTo(p, &st, t, X, Y);
            double d = dist(X - st.x, Y - st.y);
            if (st.kind == NC_MARK) p->markMm += d; else p->cutMm += d;
        } else {
            int hi = has(w, n, 'I', &I), hj = has(w, n, 'J', &J), hr = has(w, n, 'R', &R);
            double cxp, cyp;
            if (hi || hj) { cxp = st.x + I; cyp = st.y + J; }
            else if (hr) {
                /* the center from the radius (negative: the long way round) */
                double mx = (st.x + X) / 2, my = (st.y + Y) / 2, dx = X - st.x, dy = Y - st.y, d = dist(dx, dy);
                double h = R * R - d * d / 4; h = h > 0 ? sqrt(h) : 0;
                int side = (st.g == 3) == (R > 0) ? 1 : -1;
                cxp = mx - side * h * dy / (d ? d : 1); cyp = my + side * h * dx / (d ? d : 1);
            } else { lineTo(p, &st, t, X, Y); st.x = X; st.y = Y; continue; }
            double r0 = dist(st.x - cxp, st.y - cyp);
            double a0 = atan2(st.y - cyp, st.x - cxp), a1 = atan2(Y - cyp, X - cxp);
            int ccw = st.g == 3;
            if (ccw) { while (a1 <= a0 + 1e-9) a1 += 2 * PI; } else { while (a1 >= a0 - 1e-9) a1 -= 2 * PI; }
            double sweep = a1 - a0;
            int steps = (int)(fabs(sweep) / (PI / 36)) + 2;     /* a point every 5 degrees or less */
            if (r0 * fabs(sweep) / steps > 5) steps = (int)(r0 * fabs(sweep) / 5) + 2;
            for (int k = 1; k <= steps; k++) {
                double a = a0 + sweep * k / steps;
                lineTo(p, &st, t, k == steps ? X : cxp + r0 * cos(a), k == steps ? Y : cyp + r0 * sin(a));
            }
            double d = r0 * fabs(sweep);
            if (st.kind == NC_MARK) p->markMm += d; else p->cutMm += d;
        }
        st.x = X; st.y = Y;
    }
    endPath(p, &st);
    if (mainStart >= 0) p->places[mainStart].count = p->npaths - p->places[mainStart].first;
}

static double headerNum(const Ctx *cx, const char *key) {
    size_t kl = strlen(key);
    for (int i = 0; i < cx->nlines; i++) {
        const Line *L = &cx->lines[i];
        for (int k = 0; k + (int)kl <= L->len; k++)
            if (!strncmp(L->start + k, key, kl)) return num(L->start + k + kl, NULL);
    }
    return 0;
}

int nc_parse(const char *text, NcProgram *p) {
    memset(p, 0, sizeof *p);
    Ctx cx = { p, NULL, 0, NULL, 0 };
    int cl = 0, cp = 0;
    /* lines */
    const char *s = text;
    int lineNo = 0;
    while (*s) {
        const char *e = s;
        while (*e && *e != '\n' && *e != '\r') e++;
        Line *nl = grow(cx.lines, &cl, cx.nlines + 1, sizeof(Line));
        if (!nl) break;
        cx.lines = nl;
        cx.lines[cx.nlines].start = s; cx.lines[cx.nlines].len = (int)(e - s); cx.lines[cx.nlines].lineNo = lineNo++;
        cx.nlines++;
        if (*e == '\r' && e[1] == '\n') e += 2; else if (*e) e++;
        s = e;
    }
    /* programs: ":0101(NAME)" / "O0101 (NAME)" */
    for (int i = 0; i < cx.nlines; i++) {
        const Line *L = &cx.lines[i];
        int k = 0;
        while (k < L->len && isspace((unsigned char)L->start[k])) k++;
        if (k < L->len && (L->start[k] == ':' || ((L->start[k] == 'O' || L->start[k] == 'o') && k + 1 < L->len && isdigit((unsigned char)L->start[k + 1])))) {
            Prog *np = grow(cx.progs, &cp, cx.nprogs + 1, sizeof(Prog));
            if (!np) break;
            cx.progs = np;
            Prog *pg = &cx.progs[cx.nprogs++];
            memset(pg, 0, sizeof *pg);
            pg->num = (int)num(L->start + k + 1, NULL);
            const char *o = memchr(L->start, '(', (size_t)L->len), *c = o ? memchr(o, ')', (size_t)(L->start + L->len - o)) : NULL;
            if (o && c) copyText(pg->name, sizeof pg->name, o + 1, (int)(c - o - 1));
            pg->from = i + 1; pg->to = cx.nlines;
            if (cx.nprogs > 1) cx.progs[cx.nprogs - 2].to = i;
        }
    }
    Prog whole = { 0, "", 0, cx.nlines };
    const Prog *mainP = cx.nprogs ? &cx.progs[0] : &whole;
    if (cx.nprogs) copyText(p->title, sizeof p->title, cx.progs[0].name, -1);
    /* header */
    p->sheetW = headerNum(&cx, "#708=");
    p->sheetH = headerNum(&cx, "#709=");
    if (!p->sheetW || !p->sheetH) {
        for (int i = 0; i < cx.nlines; i++) {
            Word w[20]; int control;
            int n = words(cx.lines[i].start, cx.lines[i].len, w, 20, &control);
            double a, b;
            if (hasValue(w, n, 'G', 920) && has(w, n, 'A', &a) && has(w, n, 'B', &b)) { p->sheetW = a; p->sheetH = b; break; }
        }
    }
    for (int i = 0; i < cx.nlines && !p->material[0]; i++) {
        const Line *L = &cx.lines[i];
        for (int k = 0; k + 4 < L->len; k++)
            if (!strncmp(L->start + k, "MAT", 3)) {
                const char *eq = memchr(L->start + k, '=', (size_t)(L->len - k));
                const char *c = memchr(L->start + k, ')', (size_t)(L->len - k));
                if (eq && c && c > eq) {
                    eq++;
                    while (*eq == ' ') eq++;
                    int l = (int)(c - eq); if (l > 63) l = 63;
                    memcpy(p->material, eq, (size_t)l); p->material[l] = 0;
                    while (l > 0 && p->material[l - 1] == ' ') p->material[--l] = 0;
                }
                break;
            }
    }
    Xf id = { 0, 0, 1, 0 };
    run(&cx, mainP, &id, 0, 1);
    /* boxes */
    p->x0 = p->y0 = 1e30; p->x1 = p->y1 = -1e30;
    for (int k = 0; k < p->nplaces; k++) {
        NcPlace *pl = &p->places[k];
        pl->x0 = pl->y0 = 1e30; pl->x1 = pl->y1 = -1e30;
        for (int q = pl->first; q < pl->first + pl->count; q++)
            for (int i = p->paths[q].first; i < p->paths[q].first + p->paths[q].count; i++) {
                NcPt *t = &p->pts[i];
                if (t->x < pl->x0) pl->x0 = t->x;
                if (t->x > pl->x1) pl->x1 = t->x;
                if (t->y < pl->y0) pl->y0 = t->y;
                if (t->y > pl->y1) pl->y1 = t->y;
            }
        if (!pl->count) continue;
        if (pl->x0 < p->x0) p->x0 = pl->x0;
        if (pl->x1 > p->x1) p->x1 = pl->x1;
        if (pl->y0 < p->y0) p->y0 = pl->y0;
        if (pl->y1 > p->y1) p->y1 = pl->y1;
    }
    if (p->sheetW > 0 && p->sheetH > 0) {
        if (0 < p->x0) p->x0 = 0;
        if (0 < p->y0) p->y0 = 0;
        if (p->sheetW > p->x1) p->x1 = p->sheetW;
        if (p->sheetH > p->y1) p->y1 = p->sheetH;
    }
    if (p->x0 > p->x1) { p->x0 = p->y0 = 0; p->x1 = p->y1 = 100; }
    free(cx.lines); free(cx.progs);
    return p->npaths ? 0 : -1;
}

void nc_free(NcProgram *p) {
    free(p->pts); free(p->paths); free(p->places);
    memset(p, 0, sizeof *p);
}
