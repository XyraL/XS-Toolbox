/* SPDX-License-Identifier: GPL-3.0-or-later */
/* XyraL Helper: a small server on the PS5 for the XyraL Toolbox. GPL-3.0-or-later, see ../LICENSE. */
#pragma once
#include <stdatomic.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>

#define VERSION "0.4"
#define PORT 9855
#define MAXPATH 1024

enum { INFO = 1, PUT, GET, WALK, COPY, MOVE, HASH, UNZIP, DEL, MKDIR, POWER, FAN, INSTALL, QUIT, FORGET, REMOTE, OK = 100, ERR, PROGRESS, DATA };

/* One connection. The reason of a failure is kept in why, in words for the user. */
typedef struct {
  int fd;
  char why[400];
  uint64_t at, of; /* progress */
  int64_t told;
} conn;

extern atomic_int quitting, working;

/* main.c */
int fail(conn *c, const char *fmt, ...) __attribute__((format(printf, 2, 3)));
int failno(conn *c, const char *what, const char *path);
int put_all(int fd, const void *b, size_t n);
int get_all(int fd, void *b, size_t n);
int reply(conn *c, uint32_t op, const void *b, uint64_t n);
int step(conn *c, uint64_t add, const char *name); /* tells how far it is; not 0 when it has to stop */
int64_t now_ms(void);

/* files.c: every path here is one of the PS5, like /data/x */
extern char root[MAXPATH];
int clean(conn *c, char *p);
int may_write(conn *c, const char *p);
int f_put(conn *c, const char *path, int64_t mtime, uint64_t size);
int f_get(conn *c, const char *path);
int f_walk(conn *c, const char *path);
int f_copy(conn *c, const char *from, const char *to, int move);
int f_hash(conn *c, const char *path, uint8_t out[32]);
int f_delete(conn *c, const char *path);
int f_mkdirs(conn *c, const char *path);
int f_forget(conn *c, const char *path, uint32_t *code);
int real(char out[MAXPATH * 2], const char *path);
int room(conn *c, const char *dir, uint64_t need);
int remove_tree(conn *c, const char *path);
int write_all(int fd, const void *b, size_t n);

/* unzip.c, inflate.c */
int f_unzip(conn *c, const char *from, const char *to);
typedef int (*more_in)(void *who, uint8_t *b, size_t n);        /* bytes read, 0 at the end, -1 */
typedef int (*more_out)(void *who, const uint8_t *b, size_t n); /* not 0 to stop */
int inflate_all(more_in in, more_out out, void *who);           /* 0, -1 damaged, -2 stopped, -3 no memory */
uint32_t crc32_of(uint32_t crc, const uint8_t *b, size_t n);

/* sha256.c */
typedef struct { uint32_t h[8]; uint64_t n; uint8_t b[64]; } sha256;
void sha_start(sha256 *s);
void sha_add(sha256 *s, const void *b, size_t n);
void sha_end(sha256 *s, uint8_t out[32]);
void hmac256(const uint8_t key[32], const void *m, size_t n, uint8_t out[32]);

/* fan.c */
int fan_want(conn *c, int celsius); /* 0 gives it back to the PS5 */
void fan_state(int *target, int *own, int *want, char *note, size_t n);
void fan_leave(void);

/* sys_ps5.c, or sys_pc.c in the tests */
int sys_start(void);
void sys_stats(int *cpu, int *soc, int *duty);
int sys_fan(int set, uint8_t b[32]);
int sys_power(conn *c, int how); /* 1 rest, 2 restart, 3 off */
int sys_install(conn *c, const char *url, uint32_t *code);
int sys_forget(conn *c, const char *path, uint32_t *code);

/* Remote play. on: the setting of the PS5. allowed: the one of this user, -1 when this PS5 has no such setting. */
typedef struct { int user, on, allowed; char name[64]; uint8_t id[8]; uint32_t pin; } remote_state;
enum { REMOTE_LOOK, REMOTE_ON, REMOTE_PIN, REMOTE_DONE }; /* only REMOTE_ON changes a setting */
int sys_remote(conn *c, int what, remote_state *s);
