/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The parts that only exist on a PS5. */
#include "helper.h"
#include <dlfcn.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ps5/kernel.h>
#include <sys/ioctl.h>
#include <sys/proc.h>
#include <sys/syscall.h>
#include <sys/sysctl.h>
#include <sys/user.h>
#include <unistd.h>

int sceKernelGetCpuTemperature(int *);
int sceKernelGetSocSensorTemperature(int, int *);
int sceKernelGetCurrentFanDuty(uint16_t *, uint64_t *);
int sceKernelSendNotificationRequest(int, void *, size_t, int);
typedef struct { uint32_t app_id; uint64_t a; char title[14]; char b[0x3c]; } app_info;
int sceKernelGetAppInfo(pid_t, app_info *);
int sceUserServiceInitialize(void *);
int sceSystemServiceLaunchWebBrowser(const char *, void *);
int sceAppInstUtilInitialize(void);

/* The PS5 only opens things for a program that asked who is signed in. It says no when it was ready already. */
static void users_once(void) { sceUserServiceInitialize(NULL); }
static void users(void) {
  static pthread_once_t once = PTHREAD_ONCE_INIT;
  pthread_once(&once, users_once);
}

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

/* What the gallery's own Delete uses: it takes the file, its small picture and its line in the gallery's list away together. */
int sys_forget(conn *c, const char *path, uint32_t *code) {
  static pthread_mutex_t one = PTHREAD_MUTEX_INITIALIZER;
  static int ready;
  static const char lib[] = "/system/common/lib/libSceContentDelete.sprx";
  int (*init)(const uint64_t *) = (int (*)(const uint64_t *))call(lib, "sceContentDeleteInitialize");
  int (*go)(const char *) = (int (*)(const char *))call(lib, "sceContentDeleteByPath");
  if (!init || !go) return fail(c, "This PS5 does not offer that to the helper.");
  const uint64_t how[8] = {0, 0x4000}; /* the second one is the size of its work space, and it takes no other */
  int r = 0;
  pthread_mutex_lock(&one);
  if (!ready && !(r = init(how))) ready = 1;
  if (ready && (r = go(path)) && go(path + 5) == 0) r = 0; /* some versions know it without /user in front */
  pthread_mutex_unlock(&one);
  *code = (uint32_t)r;
  return 0;
}

int sys_open(conn *c, const char *url) {
  users();
  int r = sceSystemServiceLaunchWebBrowser(url, NULL);
  return r ? fail(c, "The PS5 did not open its browser (0x%08x).", (unsigned)r) : 0;
}

/* An app made of an icon and an address. The function has no public name, so it is looked up by its number. */
int sys_tile(conn *c, const char *title, const char *dir) {
  uint32_t lib = 0;
  int (*go)(const char *, const char *, void *) = NULL;
  sceAppInstUtilInitialize();
  if (!kernel_dynlib_handle(-1, "libSceAppInstUtil.sprx", &lib)) go = (int (*)(const char *, const char *, void *))kernel_dynlib_resolve(-1, lib, "Wudg3Xe3heE");
  if (!go) return fail(c, "This PS5 does not let the helper add an icon.");
  int r = go(title, dir, NULL);
  return r ? fail(c, "The PS5 did not add the icon (0x%08x).", (unsigned)r) : 0;
}

void sys_say(const char *text) {
  struct { char head[45]; char text[3075]; } m = {0};
  snprintf(m.text, sizeof m.text, "%s", text);
  sceKernelSendNotificationRequest(0, &m, sizeof m, 0);
}

void sys_firmware(char to[8]) {
  uint32_t v = kernel_get_fw_version() >> 16; /* 0x1440 */
  to[0] = 0;
  if (v >= 0x100 && v < 0x9999) snprintf(to, 8, "%x.%02x", v >> 8, v & 255);
}

int sys_programs(program f, void *who) {
  int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PROC, 0}, bad = -1;
  size_t n = 0;
  if (sysctl(mib, 4, NULL, &n, NULL, 0) || !n) return -1;
  n += n / 4 + 65536; /* some may start meanwhile */
  char *b = malloc(n);
  if (!b) return -1;
  if (!sysctl(mib, 4, b, &n, NULL, 0)) {
    bad = 0;
    for (size_t at = 0; at + sizeof(struct kinfo_proc) <= n;) {
      struct kinfo_proc *k = (struct kinfo_proc *)(b + at);
      app_info a = {0};
      char title[15] = "", name[sizeof k->ki_comm + 1] = "";
      if (k->ki_structsize <= 0) break;
      at += (size_t)k->ki_structsize;
      if (k->ki_stat == SZOMB) continue;
      if (!sceKernelGetAppInfo(k->ki_pid, &a)) memcpy(title, a.title, sizeof a.title);
      memcpy(name, k->ki_comm, sizeof k->ki_comm);
      if (f(who, k->ki_pid, title, name)) break;
    }
  }
  free(b);
  return bad;
}

/* Remote play. The numbers of the settings are Sony's, as ps5-payload-dev/regdump lists them. */
#define PER_USER(base, slot) ((uint32_t)(base) + ((uint32_t)(slot) - 1) * 65536u)
#define USER_ID 125829376
#define USER_ACCOUNT 125830400
#define USER_ALLOWED 125859841
#define REMOTE_PLAY 1098973184u

/* The Makefile ties libSceRegMgr and libSceUserService in, because not every PS5 lets a running payload open them by name.
   So what is loaded already comes first. The folders are for a library that is there under its full path only. */
static void *seek(const char *lib, const char *name) {
  static const char *const at[] = {"/system/common/lib/", "/system/priv/lib/", "/system_ex/common/lib/", "/system_ex/common_ex/lib/", "/system_ex/priv_ex/lib/"};
  char path[96];
  void *f = dlsym(RTLD_DEFAULT, name);
  for (int i = 0; i < 5 && !f; i++) snprintf(path, sizeof path, "%s%s", at[i], lib), f = access(path, F_OK) ? NULL : call(path, name);
  return f ? f : call(lib, name);
}

int sys_remote(conn *c, int what, remote_state *s) {
  enum { GET_INT, GET_BIN, SET_INT, FRONT, ALL, NAMED, COUNT };
  static const char *const names[COUNT] = {"sceRegMgrGetInt", "sceRegMgrGetBin", "sceRegMgrSetInt", "sceUserServiceGetForegroundUser", "sceUserServiceGetLoginUserIdList", "sceUserServiceGetUserName"};
  static void *at[COUNT]; /* looked up once. The caller lets one request in at a time */
  static int remote_ready;
  for (int i = 0; i < COUNT; i++) {
    if (!at[i]) at[i] = seek(i <= SET_INT ? "libSceRegMgr.sprx" : "libSceUserService.sprx", names[i]);
    if (!at[i] && i < NAMED) return fail(c, "This PS5 does not let the helper read its settings (%s).", names[i]);
  }
  int (*get)(uint32_t, int *) = (int (*)(uint32_t, int *))at[GET_INT];
  int (*bin)(uint32_t, void *, size_t) = (int (*)(uint32_t, void *, size_t))at[GET_BIN];
  int (*set)(uint32_t, int) = (int (*)(uint32_t, int))at[SET_INT];
  int (*front)(int *) = (int (*)(int *))at[FRONT];
  int (*all)(int *) = (int (*)(int *))at[ALL];
  int (*named)(int, char *, size_t) = (int (*)(int, char *, size_t))at[NAMED];
  users();

  /* The user in front counts. On the home screen there may be none, and then it is the first one signed in with an account. */
  int ids[17], slot = 0, r;
  for (int i = 0; i < 17; i++) ids[i] = -1;
  if (front(ids)) ids[0] = -1;
  if (all(ids + 1)) ids[1] = -1;
  for (int i = 0; i < 17 && !slot; i++) {
    if (ids[i] <= 0) continue;
    if (!s->user) s->user = ids[i];
    for (int k = 1; k <= 16; k++) {
      int id = 0;
      uint8_t a[8] = {0}, any = 0;
      if (get(PER_USER(USER_ID, k), &id) || id != ids[i] || bin(PER_USER(USER_ACCOUNT, k), a, 8)) continue;
      for (int j = 0; j < 8; j++) any |= a[j];
      if (any) slot = k, s->user = id, memcpy(s->id, a, 8);
      break;
    }
  }
  if (s->user && named && named(s->user, s->name, sizeof s->name - 1)) s->name[0] = 0;
  s->name[sizeof s->name - 1] = 0;
  if ((r = get(REMOTE_PLAY, &s->on))) return fail(c, "The PS5 does not say if Remote Play is on (0x%08x).", (unsigned)r);
  s->on = s->on == 1;
  if (slot && !get(PER_USER(USER_ALLOWED, slot), &s->allowed)) s->allowed = s->allowed == 1; /* newer systems only */
  else s->allowed = -1;
  if (what == REMOTE_LOOK) return 0;
  if (what == REMOTE_DONE && !remote_ready) return 0;
  if (what != REMOTE_DONE && !slot) return fail(c, "The user on the PS5 has no account to link with.");
  if (what == REMOTE_ON) {
    if (!s->on && (r = set(REMOTE_PLAY, 1))) return fail(c, "The PS5 did not turn Remote Play on (0x%08x). Do it in its settings.", (unsigned)r);
    if (!s->allowed && (r = set(PER_USER(USER_ALLOWED, slot), 1))) return fail(c, "The PS5 did not allow this user (0x%08x). Do it in its settings.", (unsigned)r);
    if (get(REMOTE_PLAY, &s->on) || s->on != 1 || (!s->allowed && (get(PER_USER(USER_ALLOWED, slot), &s->allowed) || s->allowed != 1))) return fail(c, "The PS5 did not keep the setting. Turn Remote Play on in its settings.");
    return 0;
  }

  /* sceRemoteplayConfirmDeviceRegist stays unused: asking it while the PC is linking makes the PS5 turn the PC down. */
  static const char rp[] = "libSceRemoteplay.sprx";
  int (*init)(void *, size_t) = (int (*)(void *, size_t))seek(rp, "sceRemoteplayInitialize");
  int (*pin)(uint32_t *) = (int (*)(uint32_t *))seek(rp, "sceRemoteplayGeneratePinCode");
  int (*drop)(int) = (int (*)(int))seek(rp, "sceRemoteplayNotifyPinCodeError");
  if (what == REMOTE_DONE) return drop && drop(1), 0;
  if (!s->on || !s->allowed) return fail(c, "Remote Play is off on the PS5.");
  if (!init || !pin) return fail(c, "This PS5 does not make a code for the helper. Open Link Device in its settings and type the code.");
  if (!remote_ready && (r = init(NULL, 0)) && (unsigned)r != 0x80FC0003) return fail(c, "Remote Play did not start on the PS5 (0x%08x).", (unsigned)r); /* that one means it runs already */
  if (remote_ready && drop) drop(1); /* a code from before */
  remote_ready = 1;
  if ((r = pin(&s->pin))) return fail(c, "The PS5 did not make a code (0x%08x).", (unsigned)r);
  return s->pin && s->pin <= 99999999 ? 0 : fail(c, "The PS5 made a code that can't be right.");
}
