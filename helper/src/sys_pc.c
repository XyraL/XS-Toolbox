/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Stands in for the PS5 in the tests on a PC. What it does is steered by files next to the pretend drive. */
#include "helper.h"
#include <pthread.h>
#include <stdio.h>
#include <string.h>

static uint8_t fan[28] = {0, 0, 0, 0, 0, 91, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20};

static int knob(const char *name, int none) {
  char p[MAXPATH + 40];
  int v = none;
  snprintf(p, sizeof p, "%s.%s", root, name);
  FILE *f = fopen(p, "r");
  if (f) {
    if (fscanf(f, "%d", &v) != 1) v = none;
    fclose(f);
  }
  return v;
}
static void note(const char *what) {
  char p[MAXPATH + 40];
  snprintf(p, sizeof p, "%s.said", root);
  FILE *f = fopen(p, "a");
  if (f) fprintf(f, "%s\n", what), fclose(f);
}

int sys_start(void) { return 0; }
void sys_stats(int *cpu, int *soc, int *duty) { *cpu = 61, *soc = 58, *duty = 34; }

/* fan: 0 works, 1 gives an error, 2 refuses quietly, 3 answers nonsense, 4 changes something else too. game: a new target of the PS5. */
int sys_fan(int set, uint8_t b[32]) {
  static int game;
  static pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
  pthread_mutex_lock(&m);
  int mode = knob("fan", 0), g = knob("game", 0), r = 0;
  char s[60];
  if (g != game) game = g, fan[4] = 0, fan[5] = (uint8_t)g;
  if (mode == 1) r = -1;
  else if (!set) {
    memcpy(b, fan, 28);
    if (mode == 3) memset(b + 4, 0xee, 4);
  } else if (mode == 2) b[0] = 3;
  else {
    snprintf(s, sizeof s, "fan %d.%d", b[5], b[4]), note(s);
    memcpy(fan + 2, b + 2, 26);
    if (mode == 4) fan[12] ^= 1;
  }
  pthread_mutex_unlock(&m);
  return r;
}
int sys_power(conn *c, int how) {
  if (knob("power", 0)) return fail(c, "The PS5 said no (0x80a40001).");
  char s[20];
  snprintf(s, sizeof s, "power %d", how), note(s);
  return 0;
}
int sys_install(conn *c, const char *url, uint32_t *code) {
  (void)c;
  char s[MAXPATH + 20];
  snprintf(s, sizeof s, "install %s", url), note(s);
  *code = (uint32_t)knob("install", 0);
  return 0;
}
/* forget: 0 works, 1 says yes and does nothing, anything else is the PS5's error */
int sys_forget(conn *c, const char *path, uint32_t *code) {
  (void)c;
  char s[MAXPATH + 20], r[MAXPATH * 2];
  int k = knob("forget", 0);
  snprintf(s, sizeof s, "forget %s", path), note(s);
  if (!k && !real(r, path)) k = remove(r) ? 5 : 0;
  *code = k == 1 ? 0 : (uint32_t)k;
  return 0;
}
/* remote: 0 on, 1 off, 2 on but not for this user, 3 an older system, 4 the PS5 has no code for us. account: 0 there, 1 a user without one, 2 nobody. */
int sys_remote(conn *c, int what, remote_state *s) {
  static const uint8_t id[8] = {1, 2, 3, 4, 5, 6, 7, 0x88};
  int m = knob("remote", 0), a = knob("account", 0);
  char t[30];
  if (a < 2) s->user = 0x10000001, snprintf(s->name, sizeof s->name, "Pl\"ayer\\\n1");
  if (!a) memcpy(s->id, id, 8);
  s->on = m != 1, s->allowed = m == 3 || a ? -1 : m != 1 && m != 2;
  if (what == REMOTE_LOOK) return 0;
  snprintf(t, sizeof t, "remote %d", what), note(t);
  if (what == REMOTE_DONE) return 0;
  if (a) return fail(c, "The user on the PS5 has no account to link with.");
  if (what == REMOTE_ON) return s->on = 1, s->allowed = m == 3 ? -1 : 1, 0;
  if (!s->on || !s->allowed) return fail(c, "Remote Play is off on the PS5.");
  if (m == 4) return fail(c, "This PS5 does not make a code for the helper. Open Link Device in its settings and type the code.");
  return s->pin = 1234567, 0;
}
/* open and tile: 0 works, anything else is the PS5's error */
int sys_open(conn *c, const char *url) {
  char s[200];
  snprintf(s, sizeof s, "open %s", url), note(s);
  int k = knob("open", 0);
  return k ? fail(c, "The PS5 did not open its browser (0x%08x).", (unsigned)k) : 0;
}
int sys_tile(conn *c, const char *title, const char *dir) {
  char s[200];
  snprintf(s, sizeof s, "tile %s %s", title, dir), note(s);
  int k = knob("tile", 0);
  return k ? fail(c, "The PS5 did not add the icon (0x%08x).", (unsigned)k) : 0;
}
void sys_say(const char *text) {
  char s[500];
  snprintf(s, sizeof s, "say %.400s", text), note(s);
}
void sys_firmware(char to[8]) { strcpy(to, "14.40"); }
/* .programs has a line for each: pid, title or -, name. A line with a question mark means that the PS5 does not say. */
int sys_programs(program f, void *who) {
  char p[MAXPATH + 40], line[200], title[20], name[60];
  int pid, bad = 0;
  snprintf(p, sizeof p, "%s.programs", root);
  FILE *l = fopen(p, "r");
  while (l && fgets(line, sizeof line, l)) {
    if (line[0] == '?') bad = -1;
    else if (sscanf(line, "%d %19s %59[^\n]", &pid, title, name) == 3 && f(who, pid, strcmp(title, "-") ? title : "", name)) break;
  }
  if (l) fclose(l);
  return bad;
}
