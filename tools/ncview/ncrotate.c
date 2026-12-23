/* ncview: an NC program turned 90 degrees counterclockwise (see ncrotate.h). Plain C, no Windows calls.
 * A point (x, y) turned counterclockwise about the zero point is (-y, x); the nest is then moved by (sx, sy) so its
 * lower left corner is where it was. Each part placement (G980 S X Y R) moves there and turns with it (R + 90): the
 * part's own program, leads included, is not touched. */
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

/* own small helper instead of snprintf, as in ncparse.c (an old C runtime) */
static void setErr(char *err, int errlen, const char *f, ...) {
    char b[600];
    va_list a;
    va_start(a, f); vsprintf(b, f, a); va_end(a);
    strncpy(err, b, (size_t)errlen - 1); err[errlen - 1] = 0;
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

/* a header line with the sheet size, written for the turned sheet: "#708=3000(X)", "#709=...", "#515=..." (the X
 * sheet measurement, when it is the sheet's X) and "(LAMIERA = X3000 * Y1500)"; returns 0 for any other line */
static int sheetLine(Out *o, const char *s, int len, double oldW, double newW, double newH) {
    const char *keys[3] = { "#708=", "#709=", "#515=" };
    for (int k = 0; k < 3; k++) {
        for (int i = 0; i + 5 <= len; i++) {
            if (strncmp(s + i, keys[k], 5)) continue;
            int a = i + 5, b = a;
            if (b < len && (s[b] == '-' || s[b] == '+')) b++;
            while (b < len && (ISDIGIT(s[b]) || s[b] == '.')) b++;
            if (b == a) return 0;
            double v = 0, f = 0.1; int c = a;
            while (c < b && ISDIGIT(s[c])) { v = v * 10 + (s[c] - '0'); c++; }
            if (c < b && s[c] == '.') { c++; while (c < b && ISDIGIT(s[c])) { v += (s[c] - '0') * f; f *= 0.1; c++; } }
            if (k == 2 && fabs(v - oldW) > 0.001) return 0;   /* a sheet measurement elsewhere stays */
            char num[32];
            fmt(num, k == 1 ? newH : newW);
            put(o, s, (size_t)a); puts_(o, num); put(o, s + b, (size_t)(len - b));
            return 1;
        }
    }
    /* (LAMIERA = X3000 * Y1500): the numbers after X and Y */
    int lam = 0;
    for (int i = 0; i + 7 <= len && !lam; i++) if (!strncmp(s + i, "LAMIERA", 7)) lam = 1;
    if (!lam) return 0;
    int at = 0, done = 0;
    for (int i = 0; i + 1 < len; i++) {
        if ((s[i] != 'X' && s[i] != 'Y') || !ISDIGIT(s[i + 1])) continue;
        int b = i + 1;
        while (b < len && (ISDIGIT(s[b]) || s[b] == '.')) b++;
        char num[32];
        fmt(num, s[i] == 'X' ? newW : newH);
        put(o, s + at, (size_t)(i + 1 - at)); puts_(o, num);
        at = b; i = b - 1; done = 1;
    }
    if (!done) return 0;
    put(o, s + at, (size_t)(len - at));
    return 1;
}

char *nc_rotate_ccw(const char *text, const NcProgram *p, double tableW, double tableH, int *sheetTurned,
                    char *err, int errlen) {
    err[0] = 0;
    if (sheetTurned) *sheetTurned = 0;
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
    if (!g980) {
        setErr(err, errlen, "NC View turns laser programs whose parts are placed by G980 lines; this program has none.");
        return NULL;
    }
    double w = x1 - x0, h = y1 - y0;
    /* the sheet turns with the nest (its X and Y swapped) when the turned sheet still fits the table; otherwise the
     * sheet stays as it is, and the turned nest must fit it */
    int known = p->sheetW > 0 && p->sheetH > 0;
    int swap = known && (tableW <= 0 || tableH <= 0 || (p->sheetH <= tableW + 0.001 && p->sheetW <= tableH + 0.001));
    double sw = swap ? p->sheetH : p->sheetW, sh = swap ? p->sheetW : p->sheetH;
    if (known && (x0 + h > sw + 0.001 || y0 + w > sh + 0.001)) {
        if (!swap)
            setErr(err, errlen, "Turned, the nest would be %.0f x %.0f mm from %.0f, %.0f. The sheet (%.0f x %.0f mm) "
                   "cannot turn with it, since %.0f x %.0f mm would not fit the table (%.0f x %.0f mm), and the turned nest "
                   "does not fit the sheet as it is. Turning is for a part or a small nest.",
                   h, w, x0, y0, p->sheetW, p->sheetH, p->sheetH, p->sheetW, tableW, tableH);
        else
            setErr(err, errlen, "Turned, the nest would be %.0f x %.0f mm from %.0f, %.0f: it does not fit the turned "
                   "sheet (%.0f x %.0f mm).", h, w, x0, y0, sw, sh);
        return NULL;
    }
    if (sheetTurned) *sheetTurned = swap;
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
        if (swap && inMain && sheetLine(&o, s, len, p->sheetW, sw, sh)) {
            handled = 1;
        } else if (swap && n > 0 && inMain && hasG(t, n, 920) && find(t, n, 'A') >= 0 && find(t, n, 'B') >= 0) {
            /* G920 with the sheet size written out (not #708 / #709): A and B swapped too */
            char b[96], a1[32], b1[32];
            fmt(a1, sw); fmt(b1, sh);
            sprintf(b, "A%s B%s", a1, b1);
            rewrite(&o, s, len, t, n, "AB", b);
            handled = 1;
        } else if (n > 0 && placeAt[lineNo] >= 0 && hasG(t, n, 980)) {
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
        } else if (n > 0 && inMain && (find(t, n, 'X') >= 0 || find(t, n, 'Y') >= 0)
                   && !hasG(t, n, 920) && !hasG(t, n, 980) && !hasG(t, n, 65) && find(t, n, 'P') < 0) {
            skipped++;   /* a move in the main program itself: not a part placement, so it would not turn */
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
        setErr(err, errlen, "This program has %d move(s) in its main program, outside the part placements: "
                 "NC View does not turn those, so the program is not turned.", skipped);
        return NULL;
    }
    if (!o.s) puts_(&o, "");
    return o.s;
}
