/* ncview: an NC program turned 90 degrees counterclockwise, as a new program for the machine.
 * The operator turns a part or a small nest to fit the remnant on the table. Plain C, no Windows calls.
 *
 * Programs with part subprograms (placed by G980 S X Y R): only the placements change (new X and Y, R plus 90),
 * so every part is cut exactly as it was programmed, leads included, only turned. The remnant cut is left out.
 * Plain programs: every move is turned (X Y and the arc centers I J), absolute and incremental.
 * The nest is moved back to where it started (the same corner distance), and must still fit the sheet. */
#ifndef NCROTATE_H
#define NCROTATE_H
#include "ncparse.h"

/* The program text turned once (90 degrees counterclockwise). Returns a new text (free() it), or NULL with the
 * reason in err. p is the program as read from text by nc_parse. */
char *nc_rotate_ccw(const char *text, const NcProgram *p, char *err, int errlen);
#endif
