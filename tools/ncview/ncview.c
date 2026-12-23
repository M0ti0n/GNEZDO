/* NC View: a small Windows program for the laser's PC that draws a sheet and its parts from a laser NC program,
 * and turns a part or a small nest 90 degrees (a new program) to fit the remnant on the table.
 * Plain C and the Windows API only (no runtimes, no installer), so it also runs on old controller PCs
 * (Windows 2000 and newer). The NC reading is in ncparse.c, the parts as areas closed in by cuts in ncfaces.c.
 *
 *   ncview.exe                     opens the window; the folder of NC programs is remembered in ncview.ini
 *   ncview.exe <file>              opens that program
 *   ncview.exe --turn <file> <out> [turns] [tableX tableY]
 *                                  the program turned 90 degrees counterclockwise (turns times) into a new file
 *   ncview.exe --render <file> <out.bmp> [step] [width] [height]
 *                                  draws the sheet into a picture and exits (for checking a build)
 *   ncview.exe --shot <file> <out.bmp> [step] [width] [height] [listright | turn]
 *                                  the same for the whole window (Windows XP and newer) */
#define WINVER 0x0500
#define _WIN32_WINNT 0x0500
#define _WIN32_IE 0x0500
#include <windows.h>
#include <commctrl.h>
#include <commdlg.h>
#include <shellapi.h>
#include <shlobj.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "ncparse.h"
#include "ncfaces.h"
#include "ncrotate.h"

#define APP_NAME "NC View"

enum {
    ID_FOLDER = 101, ID_OPEN, ID_REFRESH, ID_FILES, ID_CODE, ID_NUMBERS, ID_FIT, ID_TURN, ID_SAVE,
    ID_LIST = 120, ID_CANVAS, ID_EDIT, ID_SLIDER, ID_PREV, ID_NEXT, ID_INFO, ID_STEP, ID_COORD, ID_PATH,
    TIMER_REFRESH = 1
};

/* layout, in pixels */
#define TOOLBAR_H 32
#define BOTTOM_H 58
#define LIST_W 210
#define RULER_L 38
#define RULER_T 22

/* colors */
#define C_BACK      RGB(0x6e, 0x78, 0x7e)
#define C_SHEET     RGB(0xee, 0xf0, 0xf1)
#define C_SHEET_LN  RGB(0x2b, 0x33, 0x37)
#define C_PART      RGB(0xc4, 0xcc, 0xd1)
#define C_PART_LN   RGB(0x33, 0x40, 0x48)
#define C_TODO      RGB(0xd9, 0xdd, 0xe0)
#define C_TODO_LN   RGB(0x80, 0x8a, 0x90)
#define C_DONE      RGB(0x9e, 0xd6, 0xa8)
#define C_DONE_LN   RGB(0x2b, 0x66, 0x37)
#define C_NOW       RGB(0xff, 0xae, 0x45)
#define C_NOW_LN    RGB(0x9c, 0x4a, 0x00)
#define C_MARK      RGB(0x1d, 0x5c, 0xd6)
#define C_REMNANT   RGB(0xd0, 0x24, 0x24)
#define C_RULER     RGB(0xdc, 0xe0, 0xe3)
#define C_RULER_SH  RGB(0xff, 0xff, 0xff)
#define C_RULER_USE RGB(0xb6, 0xd8, 0xfb)
#define C_RULER_NOW RGB(0xff, 0xc4, 0x7c)
#define C_TEXT      RGB(0x1c, 0x23, 0x27)

typedef struct { char name[MAX_PATH]; FILETIME time; } FileItem;

static HINSTANCE gInst;
static HWND hMain, hList, hCanvas, hEdit, hSlider, hPrev, hNext, hInfo, hStep, hCoord, hPath;
static HWND hBtnFolder, hBtnOpen, hBtnRefresh, hBtnFiles, hBtnCode, hBtnNumbers, hBtnFit, hBtnTurn, hBtnSave;
static HFONT fUi, fSmall, fMono, fNum, fArrow;
static HBRUSH bWhite;

static char gIni[MAX_PATH], gFolder[MAX_PATH], gFile[MAX_PATH], gExt[256];
static char *gText;              /* the file as read */
static NcProgram gP;
static NcFaces gF;              /* the parts as areas closed in by cuts */
static int gLoaded, gStep, gEditDirty = 1;
static double gTableW = 3000, gTableH = 1500;  /* the machine table (ncview.ini TableX, TableY): a turned sheet must fit it */
static int gTurns;                /* the program shown is the file turned this many times 90 degrees counterclockwise (not saved) */
static int gShowFiles = 1, gShowCode = 0, gNumbers = 1;
static double gScale = 1, gOffX, gOffY;   /* screen x = gOffX + x * gScale, screen y = gOffY - y * gScale */
static double gUsedX0, gUsedY0, gUsedX1, gUsedY1; /* where the parts are (the remnant cut not counted) */
static int gMouseX = -1, gMouseY = -1, gDrag, gDragX, gDragY, gDragMoved;
static FileItem *gFiles; static int gNFiles, gListDateX = 120;
static POINT *gPts; static int gCapPts;

/* ---------------------------------------------------------------- small helpers */
static void iniPath(void) {
    GetModuleFileNameA(NULL, gIni, MAX_PATH);
    char *dot = strrchr(gIni, '.'), *sl = strrchr(gIni, '\\');
    if (dot && (!sl || dot > sl)) strcpy(dot, ".ini"); else strcat(gIni, ".ini");
}
static int iniInt(const char *k, int def) { return GetPrivateProfileIntA("ncview", k, def, gIni); }
static void iniSetInt(const char *k, int v) { char b[32]; sprintf(b, "%d", v); WritePrivateProfileStringA("ncview", k, b, gIni); }

static const char *baseName(const char *p) {
    const char *a = strrchr(p, '\\'), *b = strrchr(p, '/');
    if (b > a) a = b;
    return a ? a + 1 : p;
}

static int extOk(const char *name) {
    if (!strcmp(gExt, "*")) return 1;
    const char *dot = strrchr(name, '.');
    if (!dot || !dot[1]) return 0;
    char e[32]; int n = 0;
    for (const char *s = dot + 1; *s && n < 30; s++) e[n++] = (char)((*s >= 'A' && *s <= 'Z') ? *s + 32 : *s);
    e[n] = 0;
    const char *s = gExt;
    while (*s) {
        const char *t = s;
        while (*t && *t != ';' && *t != ',') t++;
        if ((int)(t - s) == n && !_strnicmp(s, e, (size_t)n)) return 1;
        s = *t ? t + 1 : t;
    }
    return 0;
}

static void *growArr(void *a, int *cap, int need, size_t sz) {
    if (need <= *cap) return a;
    int c = *cap ? *cap : 1024;
    while (c < need) c *= 2;
    void *b = realloc(a, (size_t)c * sz);
    if (!b) return a;
    *cap = c;
    return b;
}

static int sx(double x) { double v = gOffX + x * gScale; return v > 1e6 ? 1000000 : v < -1e6 ? -1000000 : (int)(v + (v >= 0 ? 0.5 : -0.5)); }
static int sy(double y) { double v = gOffY - y * gScale; return v > 1e6 ? 1000000 : v < -1e6 ? -1000000 : (int)(v + (v >= 0 ? 0.5 : -0.5)); }

static void fmtLen(char *b, double mm) {
    if (mm >= 1000) sprintf(b, "%.1f m", mm / 1000); else sprintf(b, "%.0f mm", mm);
}

/* ---------------------------------------------------------------- view */
static void fitView(int w, int h) {
    double x0 = gP.x0, y0 = gP.y0, x1 = gP.x1, y1 = gP.y1;
    if (!gLoaded) { x0 = 0; y0 = 0; x1 = 3000; y1 = 1500; }
    double m = 14, cw = w - RULER_L - 2 * m, ch = h - RULER_T - 2 * m;
    if (cw < 10) cw = 10;
    if (ch < 10) ch = 10;
    double dx = x1 - x0 > 1 ? x1 - x0 : 1, dy = y1 - y0 > 1 ? y1 - y0 : 1;
    gScale = cw / dx < ch / dy ? cw / dx : ch / dy;
    gOffX = RULER_L + m + (cw - dx * gScale) / 2 - x0 * gScale;
    gOffY = RULER_T + m + (ch + dy * gScale) / 2 + y0 * gScale;
}

static void fitCanvas(void) {
    RECT r; GetClientRect(hCanvas, &r);
    fitView(r.right, r.bottom);
    InvalidateRect(hCanvas, NULL, FALSE);
}

static void zoomAt(int mx, int my, double f) {
    double ns = gScale * f;
    if (ns < 0.002 || ns > 500) return;
    double wx = (mx - gOffX) / gScale, wy = (gOffY - my) / gScale;
    gScale = ns;
    gOffX = mx - wx * gScale;
    gOffY = my + wy * gScale;
    InvalidateRect(hCanvas, NULL, FALSE);
}

/* ---------------------------------------------------------------- drawing */
static HPEN pen(int style, int w, COLORREF c) { return CreatePen(style, w, c); }

static void fillRectC(HDC dc, int l, int t, int r, int b, COLORREF c) {
    RECT rc = { l, t, r, b };
    HBRUSH br = CreateSolidBrush(c);
    FillRect(dc, &rc, br);
    DeleteObject(br);
}

enum { ST_ALL, ST_DONE, ST_NOW, ST_TODO };

static int stateOf(int i) { return gStep == 0 ? ST_ALL : i < gStep - 1 ? ST_DONE : i == gStep - 1 ? ST_NOW : ST_TODO; }

static int offScreen(double x0, double y0, double x1, double y1, const RECT *view) {
    return sx(x1) < view->left - 2 || sx(x0) > view->right + 2 || sy(y0) < view->top - 2 || sy(y1) > view->bottom + 2;
}

/* the parts as areas closed in by cuts (ncfaces.c): a part's outline may come from several placements
 * (common cuts), so the areas are painted, outer ones first, in the state of the step that finished them */
static void drawFaces(HDC dc, RECT *view) {
    HBRUSH br[5];
    br[ST_ALL] = CreateSolidBrush(C_PART); br[ST_DONE] = CreateSolidBrush(C_DONE);
    br[ST_NOW] = CreateSolidBrush(C_NOW); br[ST_TODO] = CreateSolidBrush(C_TODO); br[4] = CreateSolidBrush(C_SHEET);
    HPEN op = SelectObject(dc, GetStockObject(NULL_PEN));
    HBRUSH ob = SelectObject(dc, br[4]);
    for (int i = 0; i < gF.nfaces; i++) {
        const NcFace *f = &gF.faces[i];
        if (offScreen(f->x0, f->y0, f->x1, f->y1, view)) continue;
        int w = sx(f->x1) - sx(f->x0), h = sy(f->y0) - sy(f->y1);
        if (w < 1 && h < 1) continue;
        gPts = growArr(gPts, &gCapPts, f->count, sizeof(POINT));
        if (gCapPts < f->count) break;
        for (int k = 0; k < f->count; k++) { gPts[k].x = sx(gF.pts[f->first + k].x); gPts[k].y = sy(gF.pts[f->first + k].y); }
        SelectObject(dc, br[f->depth % 2 ? stateOf(f->step) : 4]);
        Polygon(dc, gPts, f->count);
    }
    SelectObject(dc, op); SelectObject(dc, ob);
    for (int k = 0; k < 5; k++) DeleteObject(br[k]);
}

/* a placement's lines: cuts in the color of its step, marking blue, the remnant cut dotted red */
static void drawLines(HDC dc, int i, int st, RECT *view) {
    const NcPlace *pl = &gP.places[i];
    if (!pl->count || offScreen(pl->x0, pl->y0, pl->x1, pl->y1, view)) return;
    COLORREF line = st == ST_DONE ? C_DONE_LN : st == ST_NOW ? C_NOW_LN : st == ST_TODO ? C_TODO_LN : C_PART_LN;
    HPEN pc = pl->remnant ? pen(PS_DOT, 1, st == ST_NOW ? C_NOW_LN : C_REMNANT) : pen(PS_SOLID, st == ST_NOW ? 2 : 1, line);
    HPEN pm = pen(PS_SOLID, st == ST_NOW ? 2 : 1, st == ST_TODO ? RGB(0x8d, 0xa9, 0xe0) : C_MARK);
    HPEN old = SelectObject(dc, pc);
    for (int q = pl->first; q < pl->first + pl->count; q++) {
        const NcPath *pa = &gP.paths[q];
        if (pa->count < 2) continue;
        gPts = growArr(gPts, &gCapPts, pa->count, sizeof(POINT));
        if (gCapPts < pa->count) break;
        for (int k = 0; k < pa->count; k++) { gPts[k].x = sx(gP.pts[pa->first + k].x); gPts[k].y = sy(gP.pts[pa->first + k].y); }
        SelectObject(dc, pa->kind == NC_MARK ? pm : pc);
        Polyline(dc, gPts, pa->count);
    }
    SelectObject(dc, old); DeleteObject(pc); DeleteObject(pm);
}

/* on each part, the step that finished it (its cut order number) */
static void drawNumbers(HDC dc, RECT *view) {
    HFONT of = SelectObject(dc, fNum);
    SetBkMode(dc, TRANSPARENT);
    for (int i = 0; i < gF.nfaces; i++) {
        const NcFace *f = &gF.faces[i];
        if (!(f->depth % 2) || offScreen(f->x0, f->y0, f->x1, f->y1, view)) continue;
        int w = sx(f->x1) - sx(f->x0), h = sy(f->y0) - sy(f->y1);
        if (w < 18 || h < 12) continue;
        char b[16]; sprintf(b, "%d", f->step + 1);
        SetTextColor(dc, stateOf(f->step) == ST_TODO ? C_TODO_LN : C_TEXT);
        SIZE ts; GetTextExtentPoint32A(dc, b, (int)strlen(b), &ts);
        TextOutA(dc, sx(f->cx) - ts.cx / 2, sy(f->cy) - ts.cy / 2, b, (int)strlen(b));
    }
    SelectObject(dc, of);
}

/* tick spacing: 1, 2 or 5 times a power of ten, at least minPx apart */
static double tickStep(double minPx, int *sub) {
    double s = 0.001;
    for (;;) {
        if (s * gScale >= minPx) { *sub = 5; return s; }
        if (2 * s * gScale >= minPx) { *sub = 4; return 2 * s; }
        if (5 * s * gScale >= minPx) { *sub = 5; return 5 * s; }
        s *= 10;
        if (s > 1e7) { *sub = 5; return s; }
    }
}

static void numText(char *b, double v) {
    if (v > -1e-9 && v < 1e-9) v = 0;
    if (v == (double)(long)v) sprintf(b, "%ld", (long)v); else sprintf(b, "%g", v);
}

static void band(HDC dc, int top, int a, int b, int lo, int hi, COLORREF c) {
    if (a > b) { int t = a; a = b; b = t; }
    if (a < lo) a = lo;
    if (b > hi) b = hi;
    if (b > a) { if (top) fillRectC(dc, a, 0, b, RULER_T - 1, c); else fillRectC(dc, 0, a, RULER_L - 1, b, c); }
}

static void drawRulers(HDC dc, int W, int H) {
    fillRectC(dc, RULER_L, 0, W, RULER_T, C_RULER);
    fillRectC(dc, 0, RULER_T, RULER_L, H, C_RULER);
    fillRectC(dc, 0, 0, RULER_L, RULER_T, C_RULER);
    if (gLoaded) {
        if (gP.sheetW > 0 && gP.sheetH > 0) {
            band(dc, 1, sx(0), sx(gP.sheetW), RULER_L, W, C_RULER_SH);
            band(dc, 0, sy(gP.sheetH), sy(0), RULER_T, H, C_RULER_SH);
        }
        if (gUsedX1 > gUsedX0) {
            band(dc, 1, sx(gUsedX0), sx(gUsedX1), RULER_L, W, C_RULER_USE);
            band(dc, 0, sy(gUsedY1), sy(gUsedY0), RULER_T, H, C_RULER_USE);
        }
        if (gStep > 0 && gStep <= gP.nplaces) {
            const NcPlace *pl = &gP.places[gStep - 1];
            if (pl->count) {
                band(dc, 1, sx(pl->x0), sx(pl->x1), RULER_L, W, C_RULER_NOW);
                band(dc, 0, sy(pl->y1), sy(pl->y0), RULER_T, H, C_RULER_NOW);
            }
        }
    }
    HPEN pn = pen(PS_SOLID, 1, RGB(0x55, 0x60, 0x66)), old = SelectObject(dc, pn);
    HFONT of = SelectObject(dc, fSmall);
    SetBkMode(dc, TRANSPARENT);
    SetTextColor(dc, C_TEXT);
    int sub;
    double step = tickStep(56, &sub), minor = step / sub;
    char b[32];
    /* top: x */
    double xa = (RULER_L - gOffX) / gScale, xb = (W - gOffX) / gScale;
    long k0 = (long)(xa / minor) - 1, k1 = (long)(xb / minor) + 1;
    if (k1 - k0 < 4000)
        for (long k = k0; k <= k1; k++) {
            int x = sx(k * minor);
            if (x < RULER_L || x >= W) continue;
            int major = k % sub == 0;
            MoveToEx(dc, x, RULER_T - 1, NULL); LineTo(dc, x, RULER_T - (major ? 10 : 5));
            if (major) {
                numText(b, k * minor);
                SIZE ts; GetTextExtentPoint32A(dc, b, (int)strlen(b), &ts);
                if (x + 2 + ts.cx <= W) TextOutA(dc, x + 2, 1, b, (int)strlen(b));
            }
        }
    /* left: y */
    double ya = (gOffY - H) / gScale, yb = (gOffY - RULER_T) / gScale;
    k0 = (long)(ya / minor) - 1; k1 = (long)(yb / minor) + 1;
    if (k1 - k0 < 4000)
        for (long k = k0; k <= k1; k++) {
            int y = sy(k * minor);
            if (y < RULER_T || y >= H) continue;
            int major = k % sub == 0;
            MoveToEx(dc, RULER_L - 1, y, NULL); LineTo(dc, RULER_L - (major ? 10 : 5), y);
            if (major) {
                numText(b, k * minor);
                SIZE ts; GetTextExtentPoint32A(dc, b, (int)strlen(b), &ts);
                if (y - ts.cy + 2 >= RULER_T) TextOutA(dc, RULER_L - 11 - ts.cx, y - ts.cy + 2, b, (int)strlen(b));
            }
        }
    MoveToEx(dc, RULER_L, RULER_T - 1, NULL); LineTo(dc, W, RULER_T - 1);
    MoveToEx(dc, RULER_L - 1, RULER_T, NULL); LineTo(dc, RULER_L - 1, H);
    TextOutA(dc, 4, 4, "mm", 2);
    SelectObject(dc, old); DeleteObject(pn);
    /* where the mouse is */
    if (gMouseX >= RULER_L && gMouseY >= RULER_T) {
        HPEN pr = pen(PS_SOLID, 1, C_REMNANT);
        old = SelectObject(dc, pr);
        MoveToEx(dc, gMouseX, 0, NULL); LineTo(dc, gMouseX, RULER_T - 1);
        MoveToEx(dc, 0, gMouseY, NULL); LineTo(dc, RULER_L - 1, gMouseY);
        SelectObject(dc, old); DeleteObject(pr);
    }
    SelectObject(dc, of);
}

static void drawAll(HDC dc, int W, int H) {
    fillRectC(dc, 0, 0, W, H, C_BACK);
    RECT view = { RULER_L, RULER_T, W, H };
    if (!gLoaded) {
        drawRulers(dc, W, H);
        const char *t = gText ? "No cut moves found in this file. The Code button shows what it holds."
                              : "Pick an NC program in the list, use Open..., or drop a file here.";
        HFONT of = SelectObject(dc, fUi);
        SetBkMode(dc, TRANSPARENT); SetTextColor(dc, RGB(255, 255, 255));
        RECT r = { RULER_L + 10, RULER_T + 10, W - 10, H - 10 };
        DrawTextA(dc, t, -1, &r, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
        SelectObject(dc, of);
        return;
    }
    HRGN clip = CreateRectRgn(RULER_L, RULER_T, W, H);
    SelectClipRgn(dc, clip);
    /* the sheet */
    if (gP.sheetW > 0 && gP.sheetH > 0) {
        HBRUSH br = CreateSolidBrush(C_SHEET), ob = SelectObject(dc, br);
        HPEN pn = pen(PS_SOLID, 1, C_SHEET_LN), op = SelectObject(dc, pn);
        Rectangle(dc, sx(0), sy(gP.sheetH), sx(gP.sheetW) + 1, sy(0) + 1);
        SelectObject(dc, op); SelectObject(dc, ob); DeleteObject(pn); DeleteObject(br);
    }
    /* the parts, then the lines (the step being cut last, on top), then the numbers */
    drawFaces(dc, &view);
    for (int i = 0; i < gP.nplaces; i++) if (stateOf(i) != ST_NOW) drawLines(dc, i, stateOf(i), &view);
    if (gStep > 0 && gStep <= gP.nplaces) drawLines(dc, gStep - 1, ST_NOW, &view);
    if (gNumbers) drawNumbers(dc, &view);
    /* the zero point */
    HPEN pz = pen(PS_SOLID, 1, C_REMNANT), oz = SelectObject(dc, pz);
    MoveToEx(dc, sx(0) - 6, sy(0), NULL); LineTo(dc, sx(0) + 7, sy(0));
    MoveToEx(dc, sx(0), sy(0) - 6, NULL); LineTo(dc, sx(0), sy(0) + 7);
    SelectObject(dc, oz); DeleteObject(pz);
    SelectClipRgn(dc, NULL);
    DeleteObject(clip);
    drawRulers(dc, W, H);
}

/* ---------------------------------------------------------------- the program and the step */
static void usedArea(void) {
    gUsedX0 = gUsedY0 = 1e30; gUsedX1 = gUsedY1 = -1e30;
    for (int i = 0; i < gP.nplaces; i++) {
        const NcPlace *pl = &gP.places[i];
        if (pl->remnant || !pl->count) continue;
        if (pl->x0 < gUsedX0) gUsedX0 = pl->x0;
        if (pl->y0 < gUsedY0) gUsedY0 = pl->y0;
        if (pl->x1 > gUsedX1) gUsedX1 = pl->x1;
        if (pl->y1 > gUsedY1) gUsedY1 = pl->y1;
    }
    if (gUsedX0 > gUsedX1) gUsedX0 = gUsedX1 = gUsedY0 = gUsedY1 = 0;
}

static void showInfo(void) {
    char b[512], c1[32], c2[32];
    if (!gFile[0]) { SetWindowTextA(hInfo, ""); return; }
    if (!gLoaded) { sprintf(b, "%s: no cut moves found", baseName(gFile)); SetWindowTextA(hInfo, b); return; }
    int parts = 0;
    for (int i = 0; i < gF.nfaces; i++) if (gF.faces[i].depth % 2) parts++;
    fmtLen(c1, gP.cutMm); fmtLen(c2, gP.markMm);
    int n = sprintf(b, "%s", baseName(gFile));
    if (gTurns) n += sprintf(b + n, " TURNED %d\xB0, NOT SAVED", gTurns * 90);
    if (gP.material[0]) n += sprintf(b + n, "   %s", gP.material);
    if (gP.sheetW > 0) n += sprintf(b + n, "   sheet %.0f x %.0f", gP.sheetW, gP.sheetH);
    n += sprintf(b + n, "   used %.0f x %.0f   %d parts   cut %s, %d pierces", gUsedX1, gUsedY1, parts, c1, gP.pierces);
    if (gP.markMm > 0) n += sprintf(b + n, ", marking %s", c2);
    SetWindowTextA(hInfo, b);
}

static void scrollCodeTo(int line) {
    if (!gShowCode || !gText) return;
    int lines = (int)SendMessageA(hEdit, EM_GETLINECOUNT, 0, 0);
    if (line < 0) line = 0;
    if (line >= lines) line = lines - 1;
    int ci = (int)SendMessageA(hEdit, EM_LINEINDEX, line, 0);
    if (ci < 0) return;
    int len = (int)SendMessageA(hEdit, EM_LINELENGTH, ci, 0);
    SendMessageA(hEdit, EM_SETSEL, ci, ci + len);
    int first = (int)SendMessageA(hEdit, EM_GETFIRSTVISIBLELINE, 0, 0);
    SendMessageA(hEdit, EM_LINESCROLL, 0, line - first - 4);
}

static void ensureVisible(const NcPlace *pl) {
    RECT r; GetClientRect(hCanvas, &r);
    int l = sx(pl->x0), rt = sx(pl->x1), t = sy(pl->y1), b = sy(pl->y0);
    if (l >= RULER_L && rt <= r.right && t >= RULER_T && b <= r.bottom) return;
    double cx = (pl->x0 + pl->x1) / 2, cy = (pl->y0 + pl->y1) / 2;
    gOffX = (RULER_L + r.right) / 2.0 - cx * gScale;
    gOffY = (RULER_T + r.bottom) / 2.0 + cy * gScale;
}

static void setStep(int k) {
    if (!gLoaded) k = 0;
    if (k < 0) k = 0;
    if (k > gP.nplaces) k = gP.nplaces;
    gStep = k;
    SendMessageA(hSlider, TBM_SETPOS, TRUE, k);
    char b[400];
    if (!gLoaded) b[0] = 0;
    else if (k == 0) sprintf(b, "Whole sheet, %d steps. Move the slider or click a part to go through them in cut order.", gP.nplaces);
    else {
        const NcPlace *pl = &gP.places[k - 1];
        int n = sprintf(b, "%d / %d:  %s", k, gP.nplaces, pl->remnant ? "Remnant cut" : pl->name);
        if (pl->sub) n += sprintf(b + n, "   (program %d at X%g Y%g", pl->sub, pl->x, pl->y);
        if (pl->sub && pl->r) n += sprintf(b + n, " R%g", pl->r);
        if (pl->sub) n += sprintf(b + n, ")");
        if (pl->count && !pl->remnant) sprintf(b + n, "   %.0f x %.0f mm", pl->x1 - pl->x0, pl->y1 - pl->y0);
        ensureVisible(pl);
    }
    SetWindowTextA(hStep, b);
    EnableWindow(hPrev, gLoaded && k > 0);
    EnableWindow(hNext, gLoaded && k < gP.nplaces);
    scrollCodeTo(k == 0 ? 0 : gP.places[k - 1].line);
    InvalidateRect(hCanvas, NULL, FALSE);
}

static void fillCode(void) {
    if (!gShowCode || !gEditDirty) return;
    gEditDirty = 0;
    if (!gText) { SetWindowTextA(hEdit, ""); return; }
    size_t n = strlen(gText), extra = 0;
    for (size_t i = 0; i < n; i++) if (gText[i] == '\n' || gText[i] == '\r') extra++;
    char *b = malloc(n + extra + 1);
    if (!b) return;
    size_t o = 0;
    for (size_t i = 0; i < n; i++) {
        char c = gText[i];
        if (c == '\r' || c == '\n') {
            if (c == '\r' && gText[i + 1] == '\n') i++;
            b[o++] = '\r'; b[o++] = '\n';
        } else b[o++] = c ? c : ' ';
    }
    b[o] = 0;
    SetWindowTextA(hEdit, b);
    free(b);
}

static char *readFile(const char *path) {
    HANDLE h = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return NULL;
    DWORD size = GetFileSize(h, NULL), got = 0;
    if (size == INVALID_FILE_SIZE || size > 64u * 1024 * 1024) { CloseHandle(h); return NULL; }
    char *b = malloc(size + 2);
    if (b && !ReadFile(h, b, size, &got, NULL)) { free(b); b = NULL; }
    CloseHandle(h);
    if (b) { b[got] = 0; b[got + 1] = 0; for (DWORD i = 0; i < got; i++) if (!b[i]) b[i] = ' '; }
    return b;
}

/* a program's text on the screen (read from a file, or turned) */
static void showText(char *t) {
    nc_free(&gP);
    nc_faces_free(&gF);
    free(gText);
    gText = t;
    gLoaded = nc_parse(gText, &gP) == 0;
    if (gLoaded) nc_faces(&gP, &gF);
    usedArea();
    gEditDirty = 1;
    fillCode();
    char title[MAX_PATH + 64];
    if (gTurns) sprintf(title, "%s (turned %d\xB0, not saved) - %s", baseName(gFile), gTurns * 90, APP_NAME);
    else sprintf(title, "%s - %s", baseName(gFile), APP_NAME);
    SetWindowTextA(hMain, title);
    SendMessageA(hSlider, TBM_SETRANGE, TRUE, MAKELONG(0, gLoaded ? gP.nplaces : 0));
    EnableWindow(hBtnTurn, gLoaded);
    EnableWindow(hBtnSave, gTurns != 0);
    showInfo();
    fitCanvas();
    setStep(0);
}

static int loadFile(const char *path) {
    char *t = readFile(path);
    if (!t) {
        char m[MAX_PATH + 64]; sprintf(m, "Could not read %s", path);
        MessageBoxA(hMain, m, APP_NAME, MB_ICONWARNING);
        return 0;
    }
    lstrcpynA(gFile, path, MAX_PATH);
    gTurns = 0;
    showText(t);
    return 1;
}

/* turn the nest 90 degrees counterclockwise (shown, saved with Save as...) */
static void turnProgram(void) {
    if (!gLoaded || !gText) return;
    char err[600];
    char *t = nc_rotate_ccw(gText, &gP, gTableW, gTableH, NULL, err, sizeof err);
    if (!t) { MessageBoxA(hMain, err, APP_NAME, MB_ICONWARNING); return; }
    gTurns = (gTurns + 1) % 4;
    if (!gTurns) { free(t); loadFile(gFile); return; }   /* round once: the program as it is in the file */
    showText(t);
}

static void openPath(const char *path);

/* the turned program into a new file next to the original (never over it) */
static void saveTurned(void) {
    if (!gTurns || !gText) return;
    char dir[MAX_PATH], name[MAX_PATH + 40], base[MAX_PATH], ext[32] = "", file[MAX_PATH];
    lstrcpynA(dir, gFile, MAX_PATH);
    char *sl = strrchr(dir, '\\');
    if (sl) *sl = 0; else dir[0] = 0;
    lstrcpynA(base, baseName(gFile), MAX_PATH);
    char *dot = strrchr(base, '.');
    if (dot) { lstrcpynA(ext, dot, sizeof ext); *dot = 0; }
    sprintf(name, "%s_R%d%s", base, gTurns * 90, ext);   /* 19_1.CNC -> 19_1_R90.CNC */
    lstrcpynA(file, name, MAX_PATH);
    OPENFILENAMEA of;
    memset(&of, 0, sizeof of);
    of.lStructSize = sizeof of;
    of.hwndOwner = hMain;
    of.lpstrFilter = "Laser programs (*.cnc)\0*.cnc\0All files\0*.*\0";
    of.lpstrFile = file;
    of.nMaxFile = MAX_PATH;
    of.lpstrInitialDir = dir[0] ? dir : NULL;
    of.lpstrTitle = "Save the turned program as";
    of.lpstrDefExt = ext[0] ? ext + 1 : NULL;
    of.Flags = OFN_OVERWRITEPROMPT | OFN_HIDEREADONLY | OFN_PATHMUSTEXIST | OFN_NOREADONLYRETURN;
    if (!GetSaveFileNameA(&of)) return;
    if (!lstrcmpiA(file, gFile)) {
        MessageBoxA(hMain, "Choose another name: NC View never writes over the program it turned.", APP_NAME, MB_ICONWARNING);
        return;
    }
    HANDLE h = CreateFileA(file, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    DWORD put = 0, len = (DWORD)strlen(gText);
    int ok = h != INVALID_HANDLE_VALUE && WriteFile(h, gText, len, &put, NULL) && put == len;
    if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
    if (!ok) {
        char m[MAX_PATH + 64]; sprintf(m, "Could not write %s", file);
        MessageBoxA(hMain, m, APP_NAME, MB_ICONWARNING);
        return;
    }
    openPath(file);   /* the saved program, as the machine will read it */
}

/* ---------------------------------------------------------------- the folder's file list */
static int byTime(const void *a, const void *b) {
    return -CompareFileTime(&((const FileItem *)a)->time, &((const FileItem *)b)->time);
}

static void refreshList(int keepSel) {
    char sel[MAX_PATH] = "";
    int cur = (int)SendMessageA(hList, LB_GETCURSEL, 0, 0), top = (int)SendMessageA(hList, LB_GETTOPINDEX, 0, 0);
    if (keepSel && cur >= 0 && cur < gNFiles) strcpy(sel, gFiles[cur].name);
    int n = 0, cap = 0;
    FileItem *list = NULL;
    if (gFolder[0]) {
        char pat[MAX_PATH + 4];
        sprintf(pat, "%s\\*", gFolder);
        WIN32_FIND_DATAA fd;
        HANDLE h = FindFirstFileA(pat, &fd);
        if (h != INVALID_HANDLE_VALUE) {
            do {
                if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) continue;
                if (!extOk(fd.cFileName)) continue;
                list = growArr(list, &cap, n + 1, sizeof(FileItem));
                if (cap < n + 1) break;
                lstrcpynA(list[n].name, fd.cFileName, MAX_PATH);
                list[n].time = fd.ftLastWriteTime;
                n++;
            } while (FindNextFileA(h, &fd));
            FindClose(h);
        }
    }
    if (n > 1) qsort(list, (size_t)n, sizeof(FileItem), byTime);
    /* nothing changed: leave the list alone (it is refreshed every few seconds) */
    int same = n == gNFiles;
    for (int i = 0; same && i < n; i++)
        same = !strcmp(list[i].name, gFiles[i].name) && !CompareFileTime(&list[i].time, &gFiles[i].time);
    if (same && keepSel) { free(list); return; }
    free(gFiles);
    gFiles = list; gNFiles = n;
    SendMessageA(hList, WM_SETREDRAW, FALSE, 0);
    SendMessageA(hList, LB_RESETCONTENT, 0, 0);
    const char *cur2 = gFile[0] && gFolder[0] && !_strnicmp(gFile, gFolder, strlen(gFolder)) ? baseName(gFile) : "";
    int selIdx = -1;
    for (int i = 0; i < n; i++) {
        SendMessageA(hList, LB_ADDSTRING, 0, (LPARAM)gFiles[i].name);
        if ((sel[0] && !lstrcmpiA(sel, gFiles[i].name)) || (!sel[0] && cur2[0] && !lstrcmpiA(cur2, gFiles[i].name))) selIdx = i;
    }
    /* two columns: the name, then the date and time after the longest name; scrolled sideways when wider */
    HDC dc = GetDC(hList);
    HFONT of = SelectObject(dc, fUi);
    SIZE ts;
    int nameW = 60;
    for (int i = 0; i < n; i++) {
        GetTextExtentPoint32A(dc, gFiles[i].name, (int)strlen(gFiles[i].name), &ts);
        if (ts.cx > nameW) nameW = ts.cx;
    }
    GetTextExtentPoint32A(dc, "00.00. 00:00", 12, &ts);
    SelectObject(dc, of);
    ReleaseDC(hList, dc);
    gListDateX = 4 + nameW + 14;
    SendMessageA(hList, LB_SETHORIZONTALEXTENT, gListDateX + ts.cx + 6, 0);
    if (selIdx >= 0) SendMessageA(hList, LB_SETCURSEL, selIdx, 0);
    if (keepSel && top > 0 && top < n) SendMessageA(hList, LB_SETTOPINDEX, top, 0);
    SendMessageA(hList, WM_SETREDRAW, TRUE, 0);
    InvalidateRect(hList, NULL, TRUE);
    char b[MAX_PATH + 32];
    if (gFolder[0]) sprintf(b, "%s", gFolder); else strcpy(b, "No folder chosen: click Folder...");
    SetWindowTextA(hPath, b);
}

/* one line of the program list: the name, then the date and time (in their own column) */
static void drawListItem(const DRAWITEMSTRUCT *d) {
    if (d->itemID == (UINT)-1) { if (d->itemAction & ODA_FOCUS) DrawFocusRect(d->hDC, &d->rcItem); return; }
    if (d->itemAction == ODA_FOCUS) { DrawFocusRect(d->hDC, &d->rcItem); return; }
    int sel = (d->itemState & ODS_SELECTED) != 0;
    HDC dc = d->hDC;
    RECT r = d->rcItem;
    FillRect(dc, &r, GetSysColorBrush(sel ? COLOR_HIGHLIGHT : COLOR_WINDOW));
    if ((int)d->itemID < gNFiles) {
        const FileItem *f = &gFiles[d->itemID];
        HFONT of = SelectObject(dc, fUi);
        SetBkMode(dc, TRANSPARENT);
        SetTextColor(dc, GetSysColor(sel ? COLOR_HIGHLIGHTTEXT : COLOR_WINDOWTEXT));
        TextOutA(dc, r.left + 4, r.top + 1, f->name, (int)strlen(f->name));
        FILETIME lt; SYSTEMTIME st;
        FileTimeToLocalFileTime(&f->time, &lt);
        FileTimeToSystemTime(&lt, &st);
        char b[32];
        sprintf(b, "%02d.%02d. %02d:%02d", st.wDay, st.wMonth, st.wHour, st.wMinute);
        if (!sel) SetTextColor(dc, GetSysColor(COLOR_GRAYTEXT));
        TextOutA(dc, r.left + gListDateX, r.top + 1, b, (int)strlen(b));
        SelectObject(dc, of);
    }
    if (d->itemState & ODS_FOCUS) DrawFocusRect(dc, &r);
}

static void setFolder(const char *f) {
    lstrcpynA(gFolder, f, MAX_PATH);
    size_t n = strlen(gFolder);
    while (n > 3 && gFolder[n - 1] == '\\') gFolder[--n] = 0;
    WritePrivateProfileStringA("ncview", "Folder", gFolder, gIni);
    refreshList(0);
}

static void openPath(const char *path) {
    char full[MAX_PATH], *fp = NULL;
    if (!GetFullPathNameA(path, MAX_PATH, full, &fp)) lstrcpynA(full, path, MAX_PATH);
    if (!loadFile(full)) return;
    char dir[MAX_PATH];
    lstrcpynA(dir, full, MAX_PATH);
    char *sl = strrchr(dir, '\\');
    if (sl) {
        *sl = 0;
        if (lstrcmpiA(dir, gFolder)) setFolder(dir); else refreshList(0);
    }
}

static int CALLBACK browseInit(HWND h, UINT msg, LPARAM lp, LPARAM data) {
    (void)lp;
    if (msg == BFFM_INITIALIZED && data && *(const char *)data) SendMessageA(h, BFFM_SETSELECTIONA, TRUE, data);
    return 0;
}

static void chooseFolder(void) {
    BROWSEINFOA bi;
    char name[MAX_PATH];
    memset(&bi, 0, sizeof bi);
    bi.hwndOwner = hMain;
    bi.pszDisplayName = name;
    bi.lpszTitle = "The folder with the NC programs (a folder on the server works too):";
    bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_EDITBOX;
    bi.lpfn = browseInit;
    bi.lParam = (LPARAM)gFolder;
    LPITEMIDLIST id = SHBrowseForFolderA(&bi);
    if (!id) return;
    char path[MAX_PATH];
    if (SHGetPathFromIDListA(id, path)) setFolder(path);
    CoTaskMemFree(id);
}

static void chooseFile(void) {
    OPENFILENAMEA of;
    char file[MAX_PATH] = "";
    memset(&of, 0, sizeof of);
    of.lStructSize = sizeof of;
    of.hwndOwner = hMain;
    of.lpstrFilter = "Laser programs (*.cnc)\0*.cnc\0All files\0*.*\0";
    of.lpstrFile = file;
    of.nMaxFile = MAX_PATH;
    of.lpstrInitialDir = gFolder[0] ? gFolder : NULL;
    of.Flags = OFN_FILEMUSTEXIST | OFN_HIDEREADONLY | OFN_PATHMUSTEXIST;
    if (GetOpenFileNameA(&of)) openPath(file);
}

/* ---------------------------------------------------------------- picking a part with the mouse */
static int inside(const NcPt *p, int n, double x, double y) {
    int in = 0;
    for (int i = 0, j = n - 1; i < n; j = i++)
        if (((p[i].y > y) != (p[j].y > y)) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) in = !in;
    return in;
}

/* the step of the innermost area under the mouse: the step that finished the part (or cut the hole) */
static int partAt(int mx, int my) {
    double x = (mx - gOffX) / gScale, y = (gOffY - my) / gScale;
    for (int i = gF.nfaces - 1; i >= 0; i--) {
        const NcFace *f = &gF.faces[i];
        if (x < f->x0 || x > f->x1 || y < f->y0 || y > f->y1) continue;
        if (inside(gF.pts + f->first, f->count, x, y)) return f->step;
    }
    return -1;
}

/* ---------------------------------------------------------------- windows */
static void layout(void) {
    RECT r; GetClientRect(hMain, &r);
    int W = r.right, H = r.bottom, x = 6, y = 4, bh = 24;
    MoveWindow(hBtnFolder, x, y, 74, bh, TRUE); x += 78;
    MoveWindow(hBtnOpen, x, y, 64, bh, TRUE); x += 68;
    MoveWindow(hBtnRefresh, x, y, 62, bh, TRUE); x += 72;
    MoveWindow(hBtnFiles, x, y, 50, bh, TRUE); x += 54;
    MoveWindow(hBtnCode, x, y, 50, bh, TRUE); x += 54;
    MoveWindow(hBtnNumbers, x, y, 66, bh, TRUE); x += 70;
    MoveWindow(hBtnFit, x, y, 40, bh, TRUE); x += 50;
    MoveWindow(hBtnTurn, x, y, 76, bh, TRUE); x += 80;
    MoveWindow(hBtnSave, x, y, 70, bh, TRUE); x += 80;
    MoveWindow(hInfo, x, y, W - x - 6 > 0 ? W - x - 6 : 0, bh, TRUE);
    int top = TOOLBAR_H, bottom = H - BOTTOM_H, left = 0, right = W;
    ShowWindow(hList, gShowFiles ? SW_SHOW : SW_HIDE);
    ShowWindow(hPath, gShowFiles ? SW_SHOW : SW_HIDE);
    if (gShowFiles) {
        int lw = W < 700 ? 160 : LIST_W;
        MoveWindow(hPath, 4, top, lw - 8, 18, TRUE);
        MoveWindow(hList, 4, top + 18, lw - 8, bottom - top - 18, TRUE);
        left = lw;
    }
    ShowWindow(hEdit, gShowCode ? SW_SHOW : SW_HIDE);
    if (gShowCode) {
        int cw = W * 35 / 100;
        if (cw < 240) cw = 240;
        if (cw > 460) cw = 460;
        MoveWindow(hEdit, W - cw, top, cw - 4, bottom - top, TRUE);
        right = W - cw - 4;
    }
    MoveWindow(hCanvas, left, top, right - left > 50 ? right - left : 50, bottom - top, TRUE);
    /* big step buttons at both ends, as tall as the step line and the slider together */
    int bw = 56, bx = 6 + bw + 8;
    MoveWindow(hPrev, 6, bottom + 4, bw, BOTTOM_H - 8, TRUE);
    MoveWindow(hNext, W - 6 - bw, bottom + 4, bw, BOTTOM_H - 8, TRUE);
    MoveWindow(hStep, bx, bottom + 4, W - 2 * bx - 170 > 50 ? W - 2 * bx - 170 : 50, 18, TRUE);
    MoveWindow(hCoord, W - bx - 170, bottom + 4, 170, 18, TRUE);
    MoveWindow(hSlider, bx - 4, bottom + 24, W - 2 * bx + 8, 28, TRUE);
}

static void setCoord(int mx, int my) {
    char b[64] = "";
    if (gLoaded && mx >= RULER_L && my >= RULER_T)
        sprintf(b, "X %.1f   Y %.1f", (mx - gOffX) / gScale, (gOffY - my) / gScale);
    SetWindowTextA(hCoord, b);
}

static LRESULT CALLBACK canvasProc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
    switch (m) {
    case WM_PAINT: {
        PAINTSTRUCT ps; HDC dc = BeginPaint(h, &ps);
        RECT r; GetClientRect(h, &r);
        HDC mem = CreateCompatibleDC(dc);
        HBITMAP bm = CreateCompatibleBitmap(dc, r.right > 0 ? r.right : 1, r.bottom > 0 ? r.bottom : 1), ob = SelectObject(mem, bm);
        drawAll(mem, r.right, r.bottom);
        BitBlt(dc, 0, 0, r.right, r.bottom, mem, 0, 0, SRCCOPY);
        SelectObject(mem, ob); DeleteObject(bm); DeleteDC(mem);
        EndPaint(h, &ps);
        return 0;
    }
    case WM_ERASEBKGND: return 1;
    case WM_SIZE: if (!gLoaded) fitView(LOWORD(lp), HIWORD(lp)); return 0;
    case WM_LBUTTONDOWN:
    case WM_MBUTTONDOWN:
        SetFocus(h); SetCapture(h);
        gDrag = 1; gDragMoved = 0; gDragX = (short)LOWORD(lp); gDragY = (short)HIWORD(lp);
        return 0;
    case WM_MOUSEMOVE: {
        int mx = (short)LOWORD(lp), my = (short)HIWORD(lp);
        if (gDrag) {
            if (abs(mx - gDragX) + abs(my - gDragY) > 3) gDragMoved = 1;
            if (gDragMoved) { gOffX += mx - gDragX; gOffY += my - gDragY; gDragX = mx; gDragY = my; }
        }
        gMouseX = mx; gMouseY = my;
        setCoord(mx, my);
        TRACKMOUSEEVENT te = { sizeof te, TME_LEAVE, h, 0 };
        TrackMouseEvent(&te);
        InvalidateRect(h, NULL, FALSE);
        return 0;
    }
    case WM_MOUSELEAVE: gMouseX = gMouseY = -1; setCoord(-1, -1); InvalidateRect(h, NULL, FALSE); return 0;
    case WM_LBUTTONUP:
    case WM_MBUTTONUP:
        if (gDrag && !gDragMoved && m == WM_LBUTTONUP && gLoaded) {
            int i = partAt((short)LOWORD(lp), (short)HIWORD(lp));
            if (i >= 0) setStep(i + 1);
        }
        gDrag = 0; ReleaseCapture();
        return 0;
    case WM_LBUTTONDBLCLK: fitCanvas(); return 0;
    case WM_MOUSEWHEEL: {
        POINT p = { (short)LOWORD(lp), (short)HIWORD(lp) };
        ScreenToClient(h, &p);
        zoomAt(p.x, p.y, (short)HIWORD(wp) > 0 ? 1.25 : 0.8);
        return 0;
    }
    case WM_KEYDOWN: {
        RECT r; GetClientRect(h, &r);
        switch (wp) {
        case VK_LEFT: case VK_UP: setStep(gStep - 1); return 0;
        case VK_RIGHT: case VK_DOWN: case VK_SPACE: setStep(gStep + 1); return 0;
        case VK_HOME: setStep(0); return 0;
        case VK_END: setStep(gP.nplaces); return 0;
        case VK_ADD: case VK_OEM_PLUS: zoomAt((RULER_L + r.right) / 2, (RULER_T + r.bottom) / 2, 1.25); return 0;
        case VK_SUBTRACT: case VK_OEM_MINUS: zoomAt((RULER_L + r.right) / 2, (RULER_T + r.bottom) / 2, 0.8); return 0;
        case 'F': fitCanvas(); return 0;
        }
        break;
    }
    case WM_GETDLGCODE: return DLGC_WANTARROWS | DLGC_WANTCHARS;
    }
    return DefWindowProcA(h, m, wp, lp);
}

static HWND button(const char *t, int id, DWORD style) {
    HWND b = CreateWindowA("BUTTON", t, WS_CHILD | WS_VISIBLE | WS_TABSTOP | style, 0, 0, 10, 10, hMain, (HMENU)(INT_PTR)id, gInst, NULL);
    SendMessageA(b, WM_SETFONT, (WPARAM)fUi, TRUE);
    return b;
}
static HWND label(int id, DWORD style) {
    HWND s = CreateWindowA("STATIC", "", WS_CHILD | WS_VISIBLE | SS_NOPREFIX | style, 0, 0, 10, 10, hMain, (HMENU)(INT_PTR)id, gInst, NULL);
    SendMessageA(s, WM_SETFONT, (WPARAM)fUi, TRUE);
    return s;
}

static void saveWindow(void) {
    WINDOWPLACEMENT wp; wp.length = sizeof wp;
    if (!GetWindowPlacement(hMain, &wp)) return;
    RECT r = wp.rcNormalPosition;
    iniSetInt("Left", r.left); iniSetInt("Top", r.top);
    iniSetInt("Width", r.right - r.left); iniSetInt("Height", r.bottom - r.top);
    iniSetInt("Maximized", wp.showCmd == SW_SHOWMAXIMIZED);
}

static LRESULT CALLBACK mainProc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
    switch (m) {
    case WM_CREATE: {
        hMain = h;
        hBtnFolder = button("Folder...", ID_FOLDER, BS_PUSHBUTTON);
        hBtnOpen = button("Open...", ID_OPEN, BS_PUSHBUTTON);
        hBtnRefresh = button("Refresh", ID_REFRESH, BS_PUSHBUTTON);
        hBtnFiles = button("Files", ID_FILES, BS_AUTOCHECKBOX | BS_PUSHLIKE);
        hBtnCode = button("Code", ID_CODE, BS_AUTOCHECKBOX | BS_PUSHLIKE);
        hBtnNumbers = button("Numbers", ID_NUMBERS, BS_AUTOCHECKBOX | BS_PUSHLIKE);
        hBtnFit = button("Fit", ID_FIT, BS_PUSHBUTTON);
        hBtnTurn = button("Rotate 90\xB0", ID_TURN, BS_PUSHBUTTON);
        hBtnSave = button("Save as...", ID_SAVE, BS_PUSHBUTTON);
        EnableWindow(hBtnTurn, FALSE);
        EnableWindow(hBtnSave, FALSE);
        hPrev = button("3", ID_PREV, BS_PUSHBUTTON);    /* Marlett: 3 = a triangle pointing left, 4 = right */
        hNext = button("4", ID_NEXT, BS_PUSHBUTTON);
        SendMessageA(hPrev, WM_SETFONT, (WPARAM)fArrow, TRUE);
        SendMessageA(hNext, WM_SETFONT, (WPARAM)fArrow, TRUE);
        SendMessageA(hBtnFiles, BM_SETCHECK, gShowFiles, 0);
        SendMessageA(hBtnCode, BM_SETCHECK, gShowCode, 0);
        SendMessageA(hBtnNumbers, BM_SETCHECK, gNumbers, 0);
        hInfo = label(ID_INFO, SS_LEFT | SS_CENTERIMAGE | SS_ENDELLIPSIS);
        hStep = label(ID_STEP, SS_LEFT | SS_ENDELLIPSIS);
        hCoord = label(ID_COORD, SS_RIGHT);
        hPath = label(ID_PATH, SS_LEFT | SS_PATHELLIPSIS | SS_CENTERIMAGE);
        hList = CreateWindowExA(WS_EX_CLIENTEDGE, "LISTBOX", "", WS_CHILD | WS_VISIBLE | WS_VSCROLL | WS_HSCROLL | WS_TABSTOP | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT | LBS_OWNERDRAWFIXED | LBS_HASSTRINGS,
                                0, 0, 10, 10, h, (HMENU)ID_LIST, gInst, NULL);
        SendMessageA(hList, WM_SETFONT, (WPARAM)fUi, TRUE);
        hCanvas = CreateWindowExA(0, "NcViewCanvas", "", WS_CHILD | WS_VISIBLE | WS_TABSTOP, 0, 0, 10, 10, h, (HMENU)ID_CANVAS, gInst, NULL);
        hEdit = CreateWindowExA(WS_EX_CLIENTEDGE, "EDIT", "", WS_CHILD | WS_VSCROLL | WS_HSCROLL | ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL | ES_AUTOHSCROLL | ES_NOHIDESEL,
                                0, 0, 10, 10, h, (HMENU)ID_EDIT, gInst, NULL);
        SendMessageA(hEdit, WM_SETFONT, (WPARAM)fMono, TRUE);
        SendMessageA(hEdit, EM_SETLIMITTEXT, 0, 0);
        hSlider = CreateWindowExA(0, TRACKBAR_CLASSA, "", WS_CHILD | WS_VISIBLE | WS_TABSTOP | TBS_HORZ | TBS_NOTICKS,
                                  0, 0, 10, 10, h, (HMENU)ID_SLIDER, gInst, NULL);
        SendMessageA(hSlider, TBM_SETRANGE, TRUE, MAKELONG(0, 0));
        SendMessageA(hSlider, TBM_SETLINESIZE, 0, 1);
        SendMessageA(hSlider, TBM_SETPAGESIZE, 0, 5);
        DragAcceptFiles(h, TRUE);
        SetTimer(h, TIMER_REFRESH, 10000, NULL);
        return 0;
    }
    case WM_SIZE: layout(); return 0;
    case WM_GETMINMAXINFO: ((MINMAXINFO *)lp)->ptMinTrackSize.x = 620; ((MINMAXINFO *)lp)->ptMinTrackSize.y = 420; return 0;
    case WM_COMMAND:
        switch (LOWORD(wp)) {
        case ID_FOLDER: chooseFolder(); return 0;
        case ID_OPEN: chooseFile(); return 0;
        case ID_REFRESH: refreshList(1); if (gFile[0]) { int k = gStep; loadFile(gFile); setStep(k); } return 0;
        case ID_FIT: fitCanvas(); SetFocus(hCanvas); return 0;
        case ID_TURN: turnProgram(); return 0;
        case ID_SAVE: saveTurned(); return 0;
        case ID_PREV: setStep(gStep - 1); return 0;
        case ID_NEXT: setStep(gStep + 1); return 0;
        case ID_FILES: gShowFiles = SendMessageA(hBtnFiles, BM_GETCHECK, 0, 0) == BST_CHECKED; iniSetInt("Files", gShowFiles); layout(); return 0;
        case ID_NUMBERS: gNumbers = SendMessageA(hBtnNumbers, BM_GETCHECK, 0, 0) == BST_CHECKED; iniSetInt("Numbers", gNumbers); InvalidateRect(hCanvas, NULL, FALSE); return 0;
        case ID_CODE:
            gShowCode = SendMessageA(hBtnCode, BM_GETCHECK, 0, 0) == BST_CHECKED;
            iniSetInt("Code", gShowCode);
            layout();
            fillCode();
            scrollCodeTo(gStep > 0 && gLoaded ? gP.places[gStep - 1].line : 0);
            return 0;
        case ID_LIST:
            if (HIWORD(wp) == LBN_SELCHANGE) {
                int i = (int)SendMessageA(hList, LB_GETCURSEL, 0, 0);
                if (i >= 0 && i < gNFiles) {
                    char p[MAX_PATH * 2];
                    sprintf(p, "%s\\%s", gFolder, gFiles[i].name);
                    loadFile(p);
                }
            }
            return 0;
        }
        break;
    case WM_HSCROLL:
        if ((HWND)lp == hSlider) { setStep((int)SendMessageA(hSlider, TBM_GETPOS, 0, 0)); return 0; }
        break;
    case WM_MEASUREITEM:
        if (wp == ID_LIST) {
            HDC dc = GetDC(h);
            HFONT of = SelectObject(dc, fUi);
            TEXTMETRICA tm; GetTextMetricsA(dc, &tm);
            SelectObject(dc, of); ReleaseDC(h, dc);
            ((MEASUREITEMSTRUCT *)lp)->itemHeight = (UINT)(tm.tmHeight + 3);
            return TRUE;
        }
        break;
    case WM_DRAWITEM:
        if (wp == ID_LIST) { drawListItem((DRAWITEMSTRUCT *)lp); return TRUE; }
        break;
    case WM_CTLCOLORSTATIC:
        if ((HWND)lp == hEdit) { SetBkColor((HDC)wp, RGB(255, 255, 255)); return (LRESULT)bWhite; }
        break;
    case WM_TIMER:
        if (wp == TIMER_REFRESH && gFolder[0] && IsWindowVisible(hList) && GetForegroundWindow() == h) refreshList(1);
        return 0;
    case WM_DROPFILES: {
        char p[MAX_PATH];
        if (DragQueryFileA((HDROP)wp, 0, p, MAX_PATH)) openPath(p);
        DragFinish((HDROP)wp);
        return 0;
    }
    case WM_CLOSE: saveWindow(); DestroyWindow(h); return 0;
    case WM_DESTROY: PostQuitMessage(0); return 0;
    }
    return DefWindowProcA(h, m, wp, lp);
}

/* keys that work wherever the focus is */
static int globalKey(MSG *msg) {
    HWND f = GetFocus();
    int ctrl = GetKeyState(VK_CONTROL) < 0;
    switch (msg->wParam) {
    case VK_F5: SendMessageA(hMain, WM_COMMAND, ID_REFRESH, 0); return 1;
    case 'O': if (ctrl) { chooseFile(); return 1; } break;
    case 'S': if (ctrl) { saveTurned(); return 1; } break;
    case VK_PRIOR: if (f != hEdit && f != hList) { setStep(gStep - 1); return 1; } break;
    case VK_NEXT: if (f != hEdit && f != hList) { setStep(gStep + 1); return 1; } break;
    case VK_TAB: {
        HWND order[] = { hList, hCanvas, hSlider };
        int n = 3, at = -1, back = GetKeyState(VK_SHIFT) < 0;
        for (int i = 0; i < n; i++) if (order[i] == f) at = i;
        for (int t = 1; t <= n; t++) {
            HWND c = order[((at < 0 ? 0 : at) + (back ? n - t : t)) % n];
            if (IsWindowVisible(c)) { SetFocus(c); return 1; }
        }
        return 1;
    }
    }
    return 0;
}

/* ---------------------------------------------------------------- --render / --shot: draw into a picture */
static int writeBmp(const char *out, const BITMAPINFO *bi, const void *bits) {
    int w = bi->bmiHeader.biWidth, h = bi->bmiHeader.biHeight, stride = ((w * 3 + 3) & ~3);
    BITMAPFILEHEADER fh;
    memset(&fh, 0, sizeof fh);
    fh.bfType = 0x4D42;
    fh.bfOffBits = sizeof fh + sizeof bi->bmiHeader;
    fh.bfSize = fh.bfOffBits + (DWORD)stride * (DWORD)h;
    FILE *f = fopen(out, "wb");
    if (!f) return 0;
    fwrite(&fh, sizeof fh, 1, f);
    fwrite(&bi->bmiHeader, sizeof bi->bmiHeader, 1, f);
    fwrite(bits, (size_t)stride, (size_t)h, f);
    fclose(f);
    return 1;
}

/* the whole window as it looks, into a picture (for checking a build; needs Windows XP or newer) */
typedef BOOL (WINAPI *PrintWindowFn)(HWND, HDC, UINT);
static void shot(const char *out) {
    PrintWindowFn pw = (PrintWindowFn)GetProcAddress(GetModuleHandleA("user32.dll"), "PrintWindow");
    RECT r; GetWindowRect(hMain, &r);
    int w = r.right - r.left, h = r.bottom - r.top;
    BITMAPINFO bi;
    memset(&bi, 0, sizeof bi);
    bi.bmiHeader.biSize = sizeof bi.bmiHeader;
    bi.bmiHeader.biWidth = w; bi.bmiHeader.biHeight = h;
    bi.bmiHeader.biPlanes = 1; bi.bmiHeader.biBitCount = 24; bi.bmiHeader.biCompression = BI_RGB;
    void *bits = NULL;
    HDC screen = GetDC(NULL), mem = CreateCompatibleDC(screen);
    HBITMAP bm = CreateDIBSection(screen, &bi, DIB_RGB_COLORS, &bits, NULL, 0);
    ReleaseDC(NULL, screen);
    if (!bm || !pw) return;
    HBITMAP ob = SelectObject(mem, bm);
    pw(hMain, mem, 0);
    GdiFlush();
    writeBmp(out, &bi, bits);
    SelectObject(mem, ob); DeleteObject(bm); DeleteDC(mem);
}

static int render(const char *in, const char *out, int step, int w, int h) {
    gText = readFile(in);
    if (!gText) return 1;
    gLoaded = nc_parse(gText, &gP) == 0;
    if (gLoaded) nc_faces(&gP, &gF);
    usedArea();
    fitView(w, h);
    gStep = step < 0 ? 0 : step > gP.nplaces ? gP.nplaces : step;
    BITMAPINFO bi;
    memset(&bi, 0, sizeof bi);
    bi.bmiHeader.biSize = sizeof bi.bmiHeader;
    bi.bmiHeader.biWidth = w; bi.bmiHeader.biHeight = h;
    bi.bmiHeader.biPlanes = 1; bi.bmiHeader.biBitCount = 24; bi.bmiHeader.biCompression = BI_RGB;
    void *bits = NULL;
    HDC screen = GetDC(NULL), mem = CreateCompatibleDC(screen);
    HBITMAP bm = CreateDIBSection(screen, &bi, DIB_RGB_COLORS, &bits, NULL, 0);
    ReleaseDC(NULL, screen);
    if (!bm) return 1;
    HBITMAP ob = SelectObject(mem, bm);
    drawAll(mem, w, h);
    GdiFlush();
    int f = writeBmp(out, &bi, bits);
    SelectObject(mem, ob); DeleteObject(bm); DeleteDC(mem);
    /* and what was read, as text, for the build log */
    char tp[MAX_PATH + 8]; sprintf(tp, "%s.txt", out);
    FILE *t = fopen(tp, "w");
    if (t) {
        int parts = 0, holes = 0;
        for (int i = 0; i < gF.nfaces; i++) { if (gF.faces[i].depth % 2) parts++; else holes++; }
        fprintf(t, "title=%s material=%s sheet=%gx%g steps=%d paths=%d cut=%.0f mark=%.0f pierces=%d used=%.0fx%.0f parts=%d holes=%d\n",
                gP.title, gP.material, gP.sheetW, gP.sheetH, gP.nplaces, gP.npaths, gP.cutMm, gP.markMm, gP.pierces, gUsedX1, gUsedY1, parts, holes);
        for (int i = 0; i < gP.nplaces; i++)
            fprintf(t, "%d\t%s\tS%d\tX%g Y%g R%g\tline %d\tpaths %d%s\n", i + 1, gP.places[i].name, gP.places[i].sub,
                    gP.places[i].x, gP.places[i].y, gP.places[i].r, gP.places[i].line + 1, gP.places[i].count, gP.places[i].remnant ? "\tremnant" : "");
        fclose(t);
    }
    return f && gLoaded ? 0 : 2;
}

/* ---------------------------------------------------------------- start */
int WINAPI WinMain(HINSTANCE inst, HINSTANCE prev, LPSTR cmd, int show) {
    (void)prev; (void)cmd;
    gInst = inst;
    iniPath();
    fUi = (HFONT)GetStockObject(DEFAULT_GUI_FONT);
    fSmall = CreateFontA(-10, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, 0, 0, DEFAULT_QUALITY, DEFAULT_PITCH, "Tahoma");
    fNum = CreateFontA(-11, 0, 0, 0, FW_BOLD, 0, 0, 0, DEFAULT_CHARSET, 0, 0, DEFAULT_QUALITY, DEFAULT_PITCH, "Tahoma");
    fArrow = CreateFontA(-24, 0, 0, 0, FW_NORMAL, 0, 0, 0, SYMBOL_CHARSET, 0, 0, DEFAULT_QUALITY, DEFAULT_PITCH, "Marlett");
    fMono = CreateFontA(-12, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, 0, 0, DEFAULT_QUALITY, FIXED_PITCH | FF_MODERN, "Courier New");
    bWhite = CreateSolidBrush(RGB(255, 255, 255));
    GetPrivateProfileStringA("ncview", "Extensions", "cnc", gExt, sizeof gExt, gIni);
    gTableW = iniInt("TableX", 3000);
    gTableH = iniInt("TableY", 1500);

    if (__argc >= 4 && !strcmp(__argv[1], "--turn")) {
        char *t = readFile(__argv[2]), err[600] = "";
        int n = __argc > 4 ? atoi(__argv[4]) : 1;
        for (int k = 0; t && k < n; k++) {
            NcProgram q;
            nc_parse(t, &q);
            char *r = nc_rotate_ccw(t, &q, __argc > 6 ? atof(__argv[5]) : gTableW, __argc > 6 ? atof(__argv[6]) : gTableH, NULL, err, sizeof err);
            nc_free(&q);
            free(t);
            t = r;
        }
        FILE *f = t ? fopen(__argv[3], "wb") : NULL;
        if (f) { fputs(t, f); fclose(f); }
        else { char ep[MAX_PATH + 8]; sprintf(ep, "%s.err", __argv[3]); FILE *e = fopen(ep, "w"); if (e) { fputs(err, e); fclose(e); } }
        return f ? 0 : 1;
    }
    if (__argc >= 4 && !strcmp(__argv[1], "--render")) {
        int step = __argc > 4 ? atoi(__argv[4]) : 0, w = __argc > 5 ? atoi(__argv[5]) : 1200, h = __argc > 6 ? atoi(__argv[6]) : 800;
        return render(__argv[2], __argv[3], step, w < 100 ? 100 : w, h < 100 ? 100 : h);
    }

    CoInitialize(NULL);
    INITCOMMONCONTROLSEX icc = { sizeof icc, ICC_BAR_CLASSES };
    InitCommonControlsEx(&icc);
    gShowFiles = iniInt("Files", 1);
    gShowCode = iniInt("Code", 0);
    gNumbers = iniInt("Numbers", 1);
    GetPrivateProfileStringA("ncview", "Folder", "", gFolder, MAX_PATH, gIni);

    WNDCLASSA wc;
    memset(&wc, 0, sizeof wc);
    wc.lpfnWndProc = canvasProc; wc.hInstance = inst; wc.hCursor = LoadCursor(NULL, IDC_CROSS);
    wc.lpszClassName = "NcViewCanvas"; wc.style = CS_DBLCLKS;
    RegisterClassA(&wc);
    wc.lpfnWndProc = mainProc; wc.hCursor = LoadCursor(NULL, IDC_ARROW); wc.style = 0;
    wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1); wc.lpszClassName = "NcViewMain";
    wc.hIcon = LoadIconA(inst, MAKEINTRESOURCEA(1));
    if (!wc.hIcon) wc.hIcon = LoadIcon(NULL, IDI_APPLICATION);
    RegisterClassA(&wc);

    int sw = GetSystemMetrics(SM_CXSCREEN), sh = GetSystemMetrics(SM_CYSCREEN);
    int w = iniInt("Width", 0), h = iniInt("Height", 0), x = iniInt("Left", CW_USEDEFAULT), y = iniInt("Top", CW_USEDEFAULT);
    int maxi = iniInt("Maximized", sw <= 1024);
    if (w < 620 || h < 420 || w > sw + 40 || h > sh + 40) { w = sw * 85 / 100; h = sh * 85 / 100; x = y = CW_USEDEFAULT; }
    if (x != (int)CW_USEDEFAULT && (x < -20 || y < -20 || x > sw - 100 || y > sh - 100)) x = y = CW_USEDEFAULT;
    CreateWindowA("NcViewMain", APP_NAME, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, x, y, w, h, NULL, NULL, inst, NULL);
    if (!hMain) return 1;
    ShowWindow(hMain, maxi ? SW_SHOWMAXIMIZED : show);
    layout();
    refreshList(0);
    /* --shot <program> <out.bmp> [step] [width] [height]: the window with that program, into a picture */
    int shotMode = __argc >= 4 && !strcmp(__argv[1], "--shot");
    if (shotMode) {
        int sw2 = __argc > 5 ? atoi(__argv[5]) : 1000, sh2 = __argc > 6 ? atoi(__argv[6]) : 640;
        ShowWindow(hMain, SW_SHOWNORMAL);
        MoveWindow(hMain, 0, 0, sw2, sh2, TRUE);
        layout();
        openPath(__argv[2]);
    } else if (__argc >= 2 && __argv[1][0] != '-') openPath(__argv[1]);
    setStep(shotMode && __argc > 4 ? atoi(__argv[4]) : 0);
    if (shotMode) {
        DWORD until = GetTickCount() + 800;
        MSG m;
        while (GetTickCount() < until) {
            while (PeekMessageA(&m, NULL, 0, 0, PM_REMOVE)) { TranslateMessage(&m); DispatchMessageA(&m); }
            Sleep(20);
        }
        if (__argc > 7 && !strcmp(__argv[7], "listright")) { SendMessageA(hList, WM_HSCROLL, SB_RIGHT, 0); UpdateWindow(hList); }
        if (__argc > 7 && !strcmp(__argv[7], "turn")) { turnProgram(); UpdateWindow(hMain); }
        UpdateWindow(hMain);
        shot(__argv[3]);
        DestroyWindow(hMain);
        return 0;
    }
    SetFocus(gShowFiles ? hList : hCanvas);

    MSG msg;
    while (GetMessageA(&msg, NULL, 0, 0) > 0) {
        if (msg.message == WM_KEYDOWN && globalKey(&msg)) continue;
        if (msg.message == WM_MOUSEWHEEL) {
            /* the wheel turns what is under the mouse (old Windows sends it to the focus) */
            POINT p = { (short)LOWORD(msg.lParam), (short)HIWORD(msg.lParam) };
            HWND under = WindowFromPoint(p);
            if (under == hCanvas) msg.hwnd = hCanvas;
        }
        TranslateMessage(&msg);
        DispatchMessageA(&msg);
    }
    CoUninitialize();
    return 0;
}
