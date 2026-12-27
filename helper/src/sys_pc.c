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
