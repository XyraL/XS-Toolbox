/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The parts that only exist on a PS5. */
#include "helper.h"
#include <dlfcn.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <unistd.h>

int sceKernelGetCpuTemperature(int *);
int sceKernelGetSocSensorTemperature(int, int *);
int sceKernelGetCurrentFanDuty(uint16_t *, uint64_t *);

int sys_start(void) {
  syscall(SYS_thr_set_name, -1, "xyral-helper.elf");
  return 0;
}

void sys_stats(int *cpu, int *soc, int *duty) {
  int t = 0;
  uint16_t d[8] = {0};
  uint64_t x[4] = {0};
  if (!sceKernelGetCpuTemperature(&t) && t > 0 && t < 150) *cpu = t;
  if (!sceKernelGetSocSensorTemperature(0, &t) && t > 0 && t < 150) *soc = t;
  if (!sceKernelGetCurrentFanDuty(d, x) && d[0] <= 1024) *duty = (d[0] * 100 + 512) / 1024;
}

int sys_fan(int set, uint8_t b[32]) {
  int fd = open("/dev/icc_fan", O_RDONLY);
  if (fd < 0) return -1;
  int r = ioctl(fd, set ? 0xC01C8F07UL : 0xC01C8F08UL, b); /* both carry 28 bytes, there and back */
  close(fd);
  return r ? -1 : 0;
}

/* These libraries are only opened when they are needed, so a missing one cannot keep the helper from starting. */
static void *call(const char *lib, const char *name) {
  void *h = dlopen(lib, RTLD_LAZY);
  return h ? dlsym(h, name) : NULL;
}

int sys_power(conn *c, int how) {
  static const char *names[] = {"sceSystemStateMgrEnterStandby", "sceSystemStateMgrReboot", "sceSystemStateMgrTurnOff"};
  int (*f)(void) = (int (*)(void))call("libSceSystemService.sprx", names[how - 1]);
  if (!f) return fail(c, "This PS5 does not offer that to the helper.");
  int r = f();
  return r ? fail(c, "The PS5 said no (0x%08x).", (unsigned)r) : 0;
}

typedef struct { const char *uri, *ex_uri, *scenario, *content_id, *name, *icon; } package;

int sys_install(conn *c, const char *url, uint32_t *code) {
  static atomic_int ready;
  int (*init)(void) = (int (*)(void))call("libSceAppInstUtil.sprx", "sceAppInstUtilInitialize");
  int (*go)(const package *, void *, void *) = (int (*)(const package *, void *, void *))call("libSceAppInstUtil.sprx", "sceAppInstUtilInstallByPackage");
  if (!init || !go) return fail(c, "This PS5 does not offer installs to the helper.");
  if (!atomic_load(&ready)) {
    int r = init();
    if (r) return *code = (uint32_t)r, 0;
    atomic_store(&ready, 1);
  }
  const char *name = strrchr(url, '/');
  package p = {url, "", "", "", name ? name + 1 : url, ""};
  uint64_t *room = calloc(64 + 2048, 8); /* more than what the PS5 writes there */
  if (!room) return fail(c, "The PS5 has no memory left for this.");
  *code = (uint32_t)go(&p, room, room + 64);
  free(room);
  return 0;
}
