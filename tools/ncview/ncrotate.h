/* ncview: a laser program turned 90 degrees counterclockwise, as a new program for the machine.
 * The operator turns a part or a small nest to fit the remnant on the table. Plain C, no Windows calls.
 *
 * Only the part placements change (G980 S X Y R: new X and Y, R plus 90), so every part is cut exactly as it was
 * programmed, leads included, only turned. The remnant cut is left out. The nest is moved back to where it started
 * (the same corner distance); the sheet turns with it, as far as the table goes. Programs without G980 placements are
 * not turned. */
#ifndef NCROTATE_H
#define NCROTATE_H
#include "ncparse.h"

/* The program text turned once (90 degrees counterclockwise). Returns a new text (free() it), or NULL with the
 * reason in err. p is the program as read from text by nc_parse.
 * The sheet turns with the nest (X and Y of its size swapped: #708 / #709, the LAMIERA line, G920 A B), each cut down
 * to the table (tableW x tableH; 0 = no limit): 3000 x 1500 turned is 1500 x 1500. The turned nest must fit it.
 * *sheetTurned (may be NULL) is 1 when the sheet size was known and turned. */
char *nc_rotate_ccw(const char *text, const NcProgram *p, double tableW, double tableH, int *sheetTurned,
                    char *err, int errlen);
#endif
