/* ncview: an NC program turned 90 degrees counterclockwise (see ncrotate.h). Plain C, no Windows calls.
 * A point (x, y) turned counterclockwise about the zero point is (-y, x); the nest is then moved by (sx, sy) so its
 * lower left corner is where it was. A move or increment is turned as (-dy, dx), arc centers I J the same way;
 * arcs keep their direction (G2 / G3), kerf compensation keeps its side (G41 / G42). */
#include "ncrotate.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include <stdarg.h>

#define ISALPHA(c) (((c) >= 'A' && (c) <= 'Z') || ((c) >= 'a' && (c) <= 'z'))
#define ISDIGIT(c) ((c) >= '0' && (c) <= '9')
#define UPPER(c) (((c) >= 'a' && (c) <= 'z') ? (c) - 32 : (c))

typedef struct { char L; double v; int s, e; } Tok;   /* a word: its letter, value and place in the line */

/* the words of one line (comments skipped); returns -1 for a line with variables or program flow */
static int tokens(const char *s, int len, Tok *t, int max) {
    int n = 0, i = 0;
    while (i < len) {
        char c = s[i];
        if (c == '(') { while (i < len && s[i] != ')') i++; i++; continue; }
        if (c == ';') break;
        if (c == '#' || c == '[' || c == '=') return -1;
        if (ISALPHA(c)) {
            if (len - i >= 2 && UPPER(c) == 'I' && UPPER(s[i + 1]) == 'F') return -1;
            if (len - i >= 4 && UPPER(c) == 'G' && UPPER(s[i + 1]) == 'O' && UPPER(s[i + 2]) == 'T') return -1;
            if (len - i >= 5 && UPPER(c) == 'W' && UPPER(s[i + 1]) == 'H') return -1;
            int st = i++;
            int j = i;
            if (j < len && (s[j] == '+' || s[j] == '-')) j++;
            int dig = 0;
            while (j < len && (ISDIGIT(s[j]) || s[j] == '.')) { j++; dig = 1; }
            if (!dig) continue;
            double v = 0, f = 0.1; int k = i, neg = 0;
            if (s[k] == '+' || s[k] == '-') { neg = s[k] == '-'; k++; }
            while (k < j && ISDIGIT(s[k])) { v = v * 10 + (s[k] - '0'); k++; }
            if (k < j && s[k] == '.') { k++; while (k < j && ISDIGIT(s[k])) { v += (s[k] - '0') * f; f *= 0.1; k++; } }
            if (n < max) { t[n].L = (char)UPPER(c); t[n].v = neg ? -v : v; t[n].s = st; t[n].e = j; n++; }
            i = j;
            continue;
        }
        i++;
    }
    return n;
}

/* own small helpers instead of snprintf / atof / fmod, as in ncparse.c (an old C runtime, no SSE2) */
static void setErr(char *err, int errlen, const char *f, ...) {
    char b[600];
    va_list a;
    va_start(a, f); vsprintf(b, f, a); va_end(a);
    strncpy(err, b, (size_t)errlen - 1); err[errlen - 1] = 0;
}
static double num(const char *s) {
    double v = 0, f = 0.1; int neg = 0;
    if (*s == '+' || *s == '-') { neg = *s == '-'; s++; }
    while (ISDIGIT(*s)) { v = v * 10 + (*s - '0'); s++; }
    if (*s == '.') { s++; while (ISDIGIT(*s)) { v += (*s - '0') * f; f *= 0.1; s++; } }
    return neg ? -v : v;
}

static int find(const Tok *t, int n, char L) { for (int k = 0; k < n; k++) if (t[k].L == L) return k; return -1; }
static int hasG(const Tok *t, int n, double g) { for (int k = 0; k < n; k++) if (t[k].L == 'G' && fabs(t[k].v - g) < 1e-6) return 1; return 0; }

/* a number as programs write it: up to 3 decimals, no trailing zeros, never "-0" */
static void fmt(char *b, double v) {
    if (fabs(v) < 0.0005) v = 0;
    sprintf(b, "%.3f", v);
    char *e = b + strlen(b) - 1;
    while (*e == '0') *e-- = 0;
    if (*e == '.') *e = 0;
    if (!strcmp(b, "-0")) strcpy(b, "0");
}

/* --- the output text --- */
typedef struct { char *s; size_t n, cap; int fail; } Out;
static void put(Out *o, const char *s, size_t n) {
    if (o->fail) return;
    if (o->n + n + 1 > o->cap) {
        size_t c = o->cap ? o->cap * 2 : 4096;
        while (c < o->n + n + 1) c *= 2;
        char *b = realloc(o->s, c);
        if (!b) { o->fail = 1; return; }
        o->s = b; o->cap = c;
    }
    memcpy(o->s + o->n, s, n); o->n += n; o->s[o->n] = 0;
}
static void puts_(Out *o, const char *s) { put(o, s, strlen(s)); }

/* the line again with the words of the letters in `drop` taken out and `ins` put where the first of them stood */
static void rewrite1(Out *o, const char *s, int len, const Tok *t, int n, const char *drop, const char *ins);
static void rewrite(Out *o, const char *s, int len, const Tok *t, int n, const char *drop, const char *ins) {
    size_t from = o->n;
    rewrite1(o, s, len, t, n, drop, ins);
    /* no spaces left at the end that the line did not have */
    int keep = 0;
    while (keep < len && s[len - 1 - keep] == ' ') keep++;
    size_t lim = from;
    for (size_t k = from; k < o->n; k++) if (o->s[k] != ' ') lim = k + 1;
    if (!o->fail && o->n > lim + (size_t)keep) { o->n = lim + (size_t)keep; o->s[o->n] = 0; }
}
static void rewrite1(Out *o, const char *s, int len, const Tok *t, int n, const char *drop, const char *ins) {
    int at = 0, done = 0;
    for (int k = 0; k < n; k++) {
        if (!strchr(drop, t[k].L)) continue;
        put(o, s + at, (size_t)(t[k].s - at));
        at = t[k].e;
        if (at < len && s[at] == ' ') at++;   /* the space after a dropped word goes with it */
        if (!done) { puts_(o, ins); done = 1; if (at < len) puts_(o, " "); }
    }
    if (!done) {   /* none there: put it at the end */
        put(o, s, (size_t)len);
        if (len && s[len - 1] != ' ') puts_(o, " ");
        puts_(o, ins);
        return;
    }
    put(o, s + at, (size_t)(len - at));
}

char *nc_rotate_ccw(const char *text, const NcProgram *p, char *err, int errlen) {
    err[0] = 0;
    /* where the parts are (the remnant cut not counted): the nest is moved back to this corner */
    double x0 = 1e30, y0 = 1e30, x1 = -1e30, y1 = -1e30;
    int g980 = 0;
    for (int i = 0; i < p->nplaces; i++) {
        const NcPlace *pl = &p->places[i];
        if (pl->sub) g980 = 1;
        if (pl->remnant || !pl->count) continue;
        if (pl->x0 < x0) x0 = pl->x0;
        if (pl->y0 < y0) y0 = pl->y0;
        if (pl->x1 > x1) x1 = pl->x1;
        if (pl->y1 > y1) y1 = pl->y1;
    }
    if (x0 > x1) { setErr(err, errlen, "There is nothing to turn: no cut moves in this program."); return NULL; }
    double w = x1 - x0, h = y1 - y0;
    if (p->sheetW > 0 && p->sheetH > 0 && (x0 + h > p->sheetW + 0.001 || y0 + w > p->sheetH + 0.001)) {
        setErr(err, errlen, "Turned, the nest would be %.0f x %.0f mm from %.0f, %.0f: it does not fit the sheet "
                 "(%.0f x %.0f mm). Turning is for a part or a small nest.", h, w, x0, y0, p->sheetW, p->sheetH);
        return NULL;
    }
    double sx = x0 + y1, sy = y0 - x0;   /* (x, y) -> (-y + sx, x + sy) keeps the lower left corner in place */

    /* the placement of each G980 line (by line number) */
    int nlines = 1;
    for (const char *c = text; *c; c++) if (*c == '\n' || (*c == '\r' && c[1] != '\n')) nlines++;
    int *placeAt = malloc((size_t)(nlines + 1) * sizeof(int));
    if (!placeAt) { setErr(err, errlen, "Out of memory."); return NULL; }
    for (int i = 0; i <= nlines; i++) placeAt[i] = -1;
    for (int i = 0; i < p->nplaces; i++) if (p->places[i].sub && p->places[i].line >= 0 && p->places[i].line < nlines) placeAt[p->places[i].line] = i;

    Out o = { NULL, 0, 0, 0 };
    const char *s = text;
    int lineNo = 0, inMain = 1, programs = 0;
    int g = 0, inc = 0;                          /* modal motion and G91 */
    double ox = 0, oy = 0, nx = 0, ny = 0;       /* where the head is: in the program as it was, and turned */
    int skipped = 0;
    while (*s) {
        const char *e = s;
        while (*e && *e != '\n' && *e != '\r') e++;
        int len = (int)(e - s);
        const char *eol = e;
        if (*e == '\r' && e[1] == '\n') e += 2; else if (*e) e++;
        /* a program starts: ":0101(...)" or "O0101"; the first one is the main program */
        int k = 0;
        while (k < len && (s[k] == ' ' || s[k] == '\t')) k++;
        if (k < len && (s[k] == ':' || ((s[k] == 'O' || s[k] == 'o') && k + 1 < len && ISDIGIT(s[k + 1])))) {
            if (++programs > 1) inMain = 0;
        }
        Tok t[48];
        int n = tokens(s, len, t, 48);
        int handled = 0;
        if (n > 0 && placeAt[lineNo] >= 0 && hasG(t, n, 980)) {
            const NcPlace *pl = &p->places[placeAt[lineNo]];
            if (pl->remnant) {
                /* the remnant cut belongs to the sheet as it was: left out, the line number kept for restarts */
                int nk = find(t, n, 'N');
                if (nk >= 0) put(&o, s + t[nk].s, (size_t)(t[nk].e - t[nk].s));
                puts_(&o, nk >= 0 ? " (REMNANT CUT LEFT OUT)" : "(REMNANT CUT LEFT OUT)");
            } else {
                char b[128], xs[32], ys[32], rs[32];
                double r = pl->r + 90;
                while (r >= 360) r -= 360;
                while (r < 0) r += 360;
                fmt(xs, -pl->y + sx); fmt(ys, pl->x + sy); fmt(rs, r);
                sprintf(b, "X%s Y%s R%s", xs, ys, rs);
                rewrite(&o, s, len, t, n, "XYR", b);
            }
            handled = 1;
        } else if (n > 0 && (!g980 || inMain)) {
            for (int q = 0; q < n; q++) {
                if (t[q].L != 'G') continue;
                double v = t[q].v;
                if (v == 0 || v == 1 || v == 2 || v == 3) g = (int)v;
                if (v == 90) inc = 0;
                if (v == 91) inc = 1;
            }
            int hx = find(t, n, 'X'), hy = find(t, n, 'Y'), hi = find(t, n, 'I'), hj = find(t, n, 'J');
            int special = hasG(t, n, 4) || hasG(t, n, 10) || hasG(t, n, 28) || hasG(t, n, 52) || hasG(t, n, 53) || hasG(t, n, 65)
                       || hasG(t, n, 92) || hasG(t, n, 920) || hasG(t, n, 980) || find(t, n, 'P') >= 0;
            if ((hx >= 0 || hy >= 0 || hi >= 0 || hj >= 0) && special) skipped++;
            if ((hx >= 0 || hy >= 0) && !special) {
                double tx = inc ? ox + (hx >= 0 ? t[hx].v : 0) : (hx >= 0 ? t[hx].v : ox);
                double ty = inc ? oy + (hy >= 0 ? t[hy].v : 0) : (hy >= 0 ? t[hy].v : oy);
                double ntx, nty;
                if (g == 0 && fabs(tx) < 0.001 && fabs(ty) < 0.001) { ntx = 0; nty = 0; }   /* back to the zero point: stays */
                else { ntx = -ty + sx; nty = tx + sy; }
                char b[160], a1[32], a2[32];
                if (inc) {
                    /* an increment turned exactly; written from the turned position so rounding never adds up */
                    fmt(a1, ntx - nx); fmt(a2, nty - ny);
                    nx += num(a1); ny += num(a2);
                } else {
                    fmt(a1, ntx); fmt(a2, nty);
                    nx = num(a1); ny = num(a2);
                }
                sprintf(b, "X%s Y%s", a1, a2);
                if ((g == 2 || g == 3) && (hi >= 0 || hj >= 0)) {
                    char c1[32], c2[32];
                    fmt(c1, -(hj >= 0 ? t[hj].v : 0)); fmt(c2, hi >= 0 ? t[hi].v : 0);
                    sprintf(b + strlen(b), " I%s J%s", c1, c2);
                }
                rewrite(&o, s, len, t, n, "XYIJ", b);
                ox = tx; oy = ty;
                handled = 1;
            }
        }
        if (!handled) put(&o, s, (size_t)len);
        put(&o, eol, (size_t)(e - eol));
        s = e;
        lineNo++;
    }
    free(placeAt);
    if (o.fail) { free(o.s); setErr(err, errlen, "Out of memory."); return NULL; }
    if (skipped) {
        free(o.s);
        setErr(err, errlen, "This program has %d move(s) NC View cannot turn safely (G4, G10, G28, G52, G53, G65 or G92 "
                 "with coordinates, or a call with P): not turned.", skipped);
        return NULL;
    }
    if (!o.s) puts_(&o, "");
    return o.s;
}
