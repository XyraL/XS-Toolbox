/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The server: one thread for each connection, and nobody gets in without the key of the PC that sent it. */
#include "helper.h"
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

enum { MAGIC = 0x31485958, SMALL = 8192, MOST = 24, IDLE = 600 };
/* The Toolbox writes its key behind this mark before it sends the file. */
struct slot { char mark[16]; uint8_t key[32]; };
__attribute__((used, section(".data"))) volatile struct slot slot = {{'X', 'Y', 'R', 'A', 'L', '-', 'H', 'E', 'L', 'P', 'E', 'R', '-', 'K', 'E', 'Y'}, {0}};
static uint8_t key[32];
static const uint8_t replace[32] = "XYRAL-HELPER: a newer one starts", show[32] = "XYRAL-HELPER: open your own page";
atomic_int quitting, working;
_Atomic uint64_t job_at, job_of;
static atomic_int open_now;
static int port = PORT, page_port = PAGE_PORT, loader_port = 9021, alone; /* alone: started without a PC, so only the page is there */
static int64_t started_at;

int64_t now_ms(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

int fail(conn *c, const char *fmt, ...) {
  va_list a;
  va_start(a, fmt), vsnprintf(c->why, sizeof c->why, fmt, a), va_end(a);
  return -1;
}
int failno(conn *c, const char *what, const char *path) {
  int e = errno;
  switch (e) {
  case ENOENT: return fail(c, "%s is not there.", path);
  case ENOSPC: return fail(c, "The drive is full. Make some room, then try again.");
  case EROFS: return fail(c, "%s is on a drive that cannot be changed.", path);
  case EACCES: case EPERM: return fail(c, "The PS5 does not allow that for %s.", path);
  case EFBIG: return fail(c, "%s is too big for that drive. Drives with FAT32 only take files up to 4 GB.", path);
  case EIO: case ENXIO: return fail(c, "The drive with %s has a problem or was taken out.", path);
  case ENOTDIR: return fail(c, "%s is a file, not a folder.", path);
  case EISDIR: return fail(c, "%s is a folder, not a file.", path);
  default: return fail(c, "The PS5 could not %s %s (%s).", what, path, strerror(e));
  }
}

int put_all(int fd, const void *b, size_t n) {
  for (const char *p = b; n;) {
    ssize_t k = send(fd, p, n, MSG_NOSIGNAL);
    if (k < 0 && errno == EINTR) continue;
    if (k <= 0) return -1;
    p += k, n -= (size_t)k;
  }
  return 0;
}
int get_all(int fd, void *b, size_t n) {
  for (char *p = b; n;) {
    ssize_t k = recv(fd, p, n, 0);
    if (k < 0 && errno == EINTR) continue;
    if (k <= 0) return -1;
    p += k, n -= (size_t)k;
  }
  return 0;
}
int reply(conn *c, uint32_t op, const void *b, uint64_t n) {
  uint32_t h[4] = {MAGIC, op, (uint32_t)n, (uint32_t)(n >> 32)};
  return put_all(c->fd, h, sizeof h) || (n && put_all(c->fd, b, (size_t)n)) ? -1 : 0;
}

/* The PC cancels by closing the connection. */
static int gone(conn *c) {
  struct pollfd p = {.fd = c->fd, .events = POLLIN};
  char b;
  if (poll(&p, 1, 0) <= 0) return 0;
  return p.revents & (POLLERR | POLLHUP | POLLNVAL) || recv(c->fd, &b, 1, MSG_PEEK) <= 0;
}
int step(conn *c, uint64_t add, const char *name) {
  if (c->page) return c->at += add, atomic_store(&job_of, c->of), atomic_store(&job_at, c->at), atomic_load(&quitting) ? fail(c, "The helper is stopping.") : 0;
  if (c->fd < 0) return 0;
  c->at += add;
  if (atomic_load(&quitting)) return fail(c, "The helper is stopping.");
  int64_t t = now_ms();
  if (t - c->told < 150) return 0;
  c->told = t;
  uint8_t b[17 + 512];
  size_t n = strlen(name);
  if (n > 512) name += n - 512, n = 512;
  memcpy(b, &c->at, 8), memcpy(b + 8, &c->of, 8), memcpy(b + 16, name, n);
  return gone(c) || reply(c, PROGRESS, b, 16 + n) ? fail(c, "Stopped.") : 0;
}

static int info(conn *c) {
  int cpu = -1, soc = -1, duty = -1, t, own, want;
  char note[200], b[800];
  sys_stats(&cpu, &soc, &duty), fan_state(&t, &own, &want, note, sizeof note);
  int n = snprintf(b, sizeof b, "{\"version\":\"%s\",\"up\":%lld,\"busy\":%d,\"cpu\":%d,\"soc\":%d,\"duty\":%d,\"target\":%d,\"own\":%d,\"want\":%d,\"note\":\"%s\"}", VERSION,
                   (long long)(now_ms() - started_at), atomic_load(&working), cpu, soc, duty, t < 0 ? -1 : t / 256, own < 0 ? -1 : own / 256, want, note);
  return reply(c, OK, b, (uint64_t)n) ? -2 : 1;
}

/* What remote play needs to link a PC: the user's account ID, and a PIN that the PS5 makes itself. */
static int remote(conn *c, int what) {
  static pthread_mutex_t one = PTHREAD_MUTEX_INITIALIZER;
  static const char hex[] = "0123456789abcdef";
  remote_state s = {.allowed = -1};
  char id[17] = "", name[64], b[300];
  pthread_mutex_lock(&one);
  int r = sys_remote(c, what, &s);
  pthread_mutex_unlock(&one);
  if (r) return -1;
  size_t k = 0;
  for (const char *p = s.name; *p && k < sizeof name - 1; p++) if ((uint8_t)*p >= 32 && *p != '"' && *p != '\\') name[k++] = *p;
  name[k] = 0;
  for (int i = 0; i < 8; i++) id[i * 2] = hex[s.id[i] >> 4], id[i * 2 + 1] = hex[s.id[i] & 15];
  int n = snprintf(b, sizeof b, "{\"user\":%d,\"name\":\"%s\",\"id\":\"%s\",\"on\":%d,\"allowed\":%d,\"pin\":%u}", s.user, name, strspn(id, "0") == 16 ? "" : id, s.on, s.allowed, s.pin);
  return reply(c, OK, b, (uint64_t)n) ? -2 : 1;
}

/* Takes a text with its length in front out of the request. */
static int text(conn *c, const uint8_t **p, const uint8_t *end, char out[MAXPATH]) {
  uint32_t n;
  if (end - *p < 4) return fail(c, "That request is not complete.");
  memcpy(&n, *p, 4), *p += 4;
  if (n >= MAXPATH || (size_t)(end - *p) < n || memchr(*p, 0, n)) return fail(c, "That path is too long.");
  memcpy(out, *p, n), out[n] = 0, *p += n;
  return 0;
}

/* 0 fine, 1 fine and already answered, -1 c->why says what is wrong, -2 the connection is of no use any more. */
static int serve(conn *c, uint32_t op, uint64_t len) {
  uint8_t b[SMALL];
  char x[MAXPATH], y[MAXPATH];
  c->at = c->of = 0, c->told = now_ms(), c->why[0] = 0;
  if (op == PUT) {
    int64_t t;
    uint32_t n;
    if (len < 12 || get_all(c->fd, b, 12)) return -2;
    memcpy(&t, b, 8), memcpy(&n, b + 8, 4), len -= 12;
    if (n >= MAXPATH || n > len || get_all(c->fd, x, n)) return -2;
    x[n] = 0;
    if (memchr(x, 0, n) || clean(c, x)) x[0] = 0; /* f_put refuses it, and still reads the rest */
    return f_put(c, x, t, len - n);
  }
  if (len > sizeof b || get_all(c->fd, b, (size_t)len)) return -2;
  const uint8_t *p = b, *end = b + len;
  switch (op) {
  case INFO: return info(c);
  case GET: return text(c, &p, end, x) || clean(c, x) ? -1 : f_get(c, x);
  case WALK: return text(c, &p, end, x) || clean(c, x) ? -1 : f_walk(c, x);
  case COPY: case MOVE: return text(c, &p, end, x) || text(c, &p, end, y) || clean(c, x) || clean(c, y) ? -1 : f_copy(c, x, y, op == MOVE);
  case UNZIP: return text(c, &p, end, x) || text(c, &p, end, y) || clean(c, x) || clean(c, y) ? -1 : f_unzip(c, x, y);
  case DEL: return text(c, &p, end, x) || clean(c, x) ? -1 : f_delete(c, x);
  case MKDIR: return text(c, &p, end, x) || clean(c, x) ? -1 : f_mkdirs(c, x);
  case HASH: {
    uint8_t h[32];
    return text(c, &p, end, x) || clean(c, x) || f_hash(c, x, h) ? -1 : reply(c, OK, h, 32) ? -2 : 1;
  }
  case POWER:
    if (len != 1 || b[0] < 1 || b[0] > 3) break;
    if (atomic_load(&working) > 1) return fail(c, "The PS5 is still busy with another job. Let it finish first.");
    fan_leave(), sync();
    return sys_power(c, b[0]);
  case FAN: {
    uint32_t v;
    if (len != 4) break;
    memcpy(&v, b, 4);
    return fan_want(c, v > 200 ? 200 : (int)v) ? -1 : info(c);
  }
  case INSTALL: {
    uint32_t code = 0;
    if (text(c, &p, end, x) || sys_install(c, x, &code)) return -1;
    return reply(c, OK, &code, 4) ? -2 : 1;
  }
  case FORGET: {
    uint32_t code = 0;
    if (text(c, &p, end, x) || clean(c, x) || f_forget(c, x, &code)) return -1;
    return reply(c, OK, &code, 4) ? -2 : 1;
  }
  case REMOTE: return len == 1 && b[0] <= REMOTE_DONE ? remote(c, b[0]) : fail(c, "That request is not complete.");
  case CALL: {
    out o = {0};
    int bad = text(c, &p, end, x) || api(c, x, &o) || (o.bad ? fail(c, "The PS5 has no memory left for this.") : 0) ? -1 : reply(c, OK, o.b, o.n) ? -2 : 1;
    free(o.b);
    return bad;
  }
  case QUIT: atomic_store(&quitting, 1); return 0;
  }
  return fail(c, "This helper does not know that. Send the newest one.");
}

static void wait_in(int fd, int sec) {
  struct timeval t = {.tv_sec = sec};
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
  t.tv_sec = 60, setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
}

typedef struct { int fd; int local; } guest;
static void *talk(void *v) {
  guest g = *(guest *)v;
  conn c = {.fd = g.fd};
  uint8_t hello[24] = "XYRLHLP1", a[32], good[32];
  int bad = 0, one = 1, rnd = open("/dev/urandom", O_RDONLY);
  free(v);
  setsockopt(c.fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one), setsockopt(c.fd, SOL_SOCKET, SO_KEEPALIVE, &one, sizeof one);
  wait_in(c.fd, 8);
  if (rnd < 0 || read(rnd, hello + 8, 16) != 16 || put_all(c.fd, hello, 24) || get_all(c.fd, a, 32)) goto out;
  if (g.local && !memcmp(a, replace, 32)) {
    atomic_store(&quitting, 1);
    goto out;
  }
  if (g.local && !memcmp(a, show, 32)) {
    out o = {0};
    if (api(&c, "/api/open", &o)) reply(&c, ERR, c.why, strlen(c.why));
    else reply(&c, OK, NULL, 0);
    free(o.b);
    goto out;
  }
  if (alone) {
    fail(&c, "This helper was started without a PC. Start it again from here."), reply(&c, ERR, c.why, strlen(c.why));
    goto out;
  }
  hmac256(key, hello + 8, 16, good);
  for (int i = 0; i < 32; i++) bad |= good[i] ^ a[i];
  if (bad) {
    fail(&c, "This helper was started by another PC. Start it again from here."), reply(&c, ERR, c.why, strlen(c.why));
    goto out;
  }
  if (reply(&c, OK, NULL, 0)) goto out;
  for (int64_t last = now_ms(); !atomic_load(&quitting);) {
    struct pollfd p = {.fd = c.fd, .events = POLLIN};
    uint32_t h[4];
    if (poll(&p, 1, 500) <= 0) {
      if (now_ms() - last > IDLE * 1000) break;
      continue;
    }
    wait_in(c.fd, 60);
    if (get_all(c.fd, h, 16) || h[0] != MAGIC) break;
    int count = h[1] != INFO;
    if (count) atomic_fetch_add(&working, 1);
    int r = serve(&c, h[1], h[2] | (uint64_t)h[3] << 32);
    if (count) atomic_fetch_sub(&working, 1);
    if (r == -2 || (r == 0 && reply(&c, OK, NULL, 0)) || (r == -1 && reply(&c, ERR, c.why, strlen(c.why)))) break;
    last = now_ms();
  }
out:
  if (rnd >= 0) close(rnd);
  close(c.fd), atomic_fetch_sub(&open_now, 1);
  return NULL;
}

/* Asks the helper that runs already for something. Only a program on the PS5 itself can do that. 1 when it said yes. */
static int tell(const uint8_t what[32]) {
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  uint8_t b[24] = {0};
  uint32_t h[4] = {0};
  int s = socket(AF_INET, SOCK_STREAM, 0);
  if (s < 0) return 0;
  wait_in(s, 5);
  if (!connect(s, (struct sockaddr *)&a, sizeof a) && !get_all(s, b, 24) && !memcmp(b, "XYRLHLP1", 8) && !put_all(s, what, 32)) get_all(s, h, 16);
  close(s);
  return h[0] == MAGIC && h[1] == OK;
}
static int listen_on(void) {
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port), .sin_addr.s_addr = htonl(alone ? INADDR_LOOPBACK : INADDR_ANY)};
  int s = socket(AF_INET, SOCK_STREAM, 0), one = 1;
  if (s < 0) return -1;
  setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  if (bind(s, (struct sockaddr *)&a, sizeof a) || listen(s, 32)) return close(s), -1;
  return s;
}
static void on_stop(int n) { (void)n, atomic_store(&quitting, 1); }

int main(int argc, char **argv) {
  for (int i = 0; i < 32; i++) key[i] = slot.key[i];
#ifndef __PROSPERO__
  if (argc > 3) { /* the tests: port, folder, key */
    port = atoi(argv[1]), snprintf(root, sizeof root, "%s", argv[2]);
    for (int i = 0; i < 32; i++) sscanf(argv[3] + i * 2, "%2hhx", &key[i]);
    page_port = argc > 4 ? atoi(argv[4]) : 0, loader_port = argc > 5 ? atoi(argv[5]) : 0;
  }
#endif
  (void)argc, (void)argv;
  int any = 0;
  for (int i = 0; i < 32; i++) any |= key[i];
  signal(SIGPIPE, SIG_IGN), signal(SIGTERM, on_stop), signal(SIGINT, on_stop), signal(SIGHUP, SIG_IGN);
  umask(0), started_at = now_ms();
  alone = !any;
  if (sys_start()) return 1;
  if (alone && tell(show)) return puts("XyraL is running already, so its page was opened."), fflush(stdout), 0;
  tell(replace), usleep(300000);
  int s = -1;
  for (int i = 0; i < 100 && (s = listen_on()) < 0; i++) usleep(100000);
  if (s < 0) return printf("XyraL Helper: port %d is taken.\n", port), 1;
  printf("XyraL Helper %s is ready on port %d.\n", VERSION, port), fflush(stdout);
  if (page_port && page_start(page_port, loader_port)) printf("XyraL Helper: its page could not start on port %d.\n", page_port), fflush(stdout);
  else if (alone) {
    char r[MAXPATH * 2];
    conn c = {.fd = -1};
    out o = {0};
    if (!real(r, "/data/xyral/quiet") && access(r, F_OK) && api(&c, "/api/open", &o)) printf("XyraL: %s\n", c.why), fflush(stdout), sys_say("XyraL is running. Its page could not be opened.");
    free(o.b);
  }
  pthread_attr_t at;
  pthread_attr_init(&at), pthread_attr_setdetachstate(&at, PTHREAD_CREATE_DETACHED), pthread_attr_setstacksize(&at, 2 << 20);
  while (!atomic_load(&quitting)) {
    struct pollfd p = {.fd = s, .events = POLLIN};
    struct sockaddr_in who;
    socklen_t n = sizeof who;
    int r = s < 0 ? -1 : poll(&p, 1, 300);
    if (r == 0 || (r < 0 && errno == EINTR && s >= 0)) continue;
    int fd = r > 0 ? accept(s, (struct sockaddr *)&who, &n) : -1;
    if (fd < 0) {
      if (r > 0 && (errno == EINTR || errno == ECONNABORTED)) continue;
      /* Rest mode takes the network away. */
      if (s >= 0) close(s);
      sleep(1), s = listen_on();
      continue;
    }
    guest *g = malloc(sizeof *g);
    pthread_t t;
    if (g) g->fd = fd, g->local = who.sin_addr.s_addr == htonl(INADDR_LOOPBACK);
    if (!g || atomic_fetch_add(&open_now, 1) >= MOST || pthread_create(&t, &at, talk, g)) {
      if (g) atomic_fetch_sub(&open_now, 1), free(g);
      close(fd);
    }
  }
  if (s >= 0) close(s);
  fan_leave();
  for (int i = 0; i < 80 && atomic_load(&open_now); i++) usleep(100000);
  fflush(stdout);
  _exit(0);
}
