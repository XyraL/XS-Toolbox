/* SPDX-License-Identifier: GPL-3.0-or-later */
/*
 * The fan. The PS5 runs it by a target temperature. This only ever sets a LOWER target than the PS5 has by
 * itself, so the worst it can do is make the fan louder. It never makes the console run hotter.
 *
 * The controller hands out 28 bytes: 0-1 its own error code, 2 the zone, 4-7 the target in 1/256 degree, and
 * after that settings which are always given back exactly as they came.
 */
#include "helper.h"
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

enum { SIZE = 28, LOWEST = 60, HIGHEST = 100, TRIES = 10 };
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static int want, own, fails, started; /* own: the target the PS5 chose, in 1/256 degree */
static char note[200];

static int target(const uint8_t *b) {
  uint32_t v;
  memcpy(&v, b + 4, 4);
  return v >= 50 * 256 && v <= HIGHEST * 256 ? (int)v : -1;
}
static int get(uint8_t b[32]) {
  memset(b, 0, 32);
  if (sys_fan(0, b) || b[0] || b[1] || b[2]) return -1;
  return target(b);
}
/* Changes only the target, and looks if exactly that happened. */
static int set(int v) {
  uint8_t was[32], b[32], is[32];
  if (get(was) < 0) return -1;
  memcpy(b, was, 32);
  uint32_t t = (uint32_t)v;
  memcpy(b + 4, &t, 4);
  if (sys_fan(1, b) || b[0] || b[1]) return -1;
  if (get(is) != v || memcmp(is + 8, was + 8, SIZE - 8)) {
    was[0] = was[1] = 0;
    sys_fan(1, was);
    return -1;
  }
  return 0;
}

/* The PS5 takes its own target back when a game starts or ends. */
static void look(void) {
  uint8_t b[32];
  int t = get(b);
  if (t >= 0 && t <= want * 256) { /* already as cool as asked */
    fails = 0;
    return;
  }
  if (t >= 0) own = t;
  if (t >= 0 && !set(want * 256)) fails = 0;
  else if (++fails >= TRIES) want = 0, snprintf(note, sizeof note, "The PS5 stopped taking the fan setting, so the helper gave up on it.");
}
static void *watch(void *v) {
  (void)v;
  while (!atomic_load(&quitting)) {
    for (int i = 0; i < 20 && !atomic_load(&quitting); i++) usleep(100000);
    pthread_mutex_lock(&lock);
    if (want && !atomic_load(&quitting)) look();
    pthread_mutex_unlock(&lock);
  }
  return NULL;
}
static int back(void) {
  uint8_t b[32];
  int t = get(b), r = t < 0 ? -1 : want && t == want * 256 && own > t ? set(own) : 0;
  want = 0;
  return r;
}

int fan_want(conn *c, int celsius) {
  uint8_t b[32];
  pthread_mutex_lock(&lock);
  note[0] = 0;
  int t = get(b), bad = 0;
  if (t < 0) bad = fail(c, "The fan of this PS5 did not answer as expected, so nothing was changed.");
  else if (!celsius) bad = back() ? fail(c, "The fan could not be given back. Restart the PS5 to reset it.") : 0;
  else {
    if (!want || t != want * 256) own = t;
    if (celsius < LOWEST || celsius * 256 >= own) bad = fail(c, "The PS5 aims for %d °C by itself. Choose something from %d to %d °C.", own / 256, LOWEST, (own - 1) / 256);
    else if (set(celsius * 256)) bad = fail(c, "The PS5 did not take the fan setting, so nothing was changed.");
    else {
      want = celsius, fails = 0;
      pthread_t th;
      if (!started && !pthread_create(&th, NULL, watch, NULL)) started = 1, pthread_detach(th);
    }
  }
  pthread_mutex_unlock(&lock);
  return bad;
}

void fan_state(int *t, int *o, int *w, char *n, size_t size) {
  uint8_t b[32];
  pthread_mutex_lock(&lock);
  *t = get(b), *w = want, *o = want && *t == want * 256 ? own : *t;
  snprintf(n, size, "%s", note);
  pthread_mutex_unlock(&lock);
}
void fan_leave(void) {
  pthread_mutex_lock(&lock);
  if (want) back();
  pthread_mutex_unlock(&lock);
}
