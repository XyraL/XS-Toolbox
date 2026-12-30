/* SPDX-License-Identifier: GPL-3.0-or-later */
/*
 * The page that opens on the PS5 itself. Only programs on the console can reach it. A website that is open
 * in the PS5's browser could try as well, so a request needs the right host and a word only our page knows.
 */
#include "helper.h"
#include <arpa/inet.h>
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <unistd.h>

#define FILES "/data/xyral/files"
#define QUIET "/data/xyral/quiet"
#define TILE "XYRL00001"
enum { HEAD = 16384, BIGGEST = 128 << 20, AT_ONCE = 12 };
#define HOLD(name, path) __asm__(".section .rodata\n.global " #name "\n.global " #name "_end\n.balign 16\n" #name ":\n.incbin \"" path "\"\n" #name "_end:\n.byte 0\n.previous\n"); extern const char name[], name##_end[]
HOLD(page_html, "page/index.html");
HOLD(page_js, "page/page.js");
HOLD(page_css, "page/page.css");
HOLD(page_font, "page/Archivo.woff2");
HOLD(page_logo, "page/logo.svg");
HOLD(page_icon, "page/icon0.png");

static int port, loader;
static char word[33];
static atomic_int guests;

/* ── Sending a payload to the loader on this PS5 ── */

/* The loader ties what a payload prints to this connection, so somebody has to go on listening. */
static void *listen_on(void *v) {
  int s = (int)(intptr_t)v;
  char b[4096];
  struct timeval t = {0};
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
  while (recv(s, b, sizeof b, 0) > 0) {}
  close(s);
  return NULL;
}
static int may_send(conn *c, const char *path) {
  size_t n = strlen(path);
  if (n < 5 || strcasecmp(path + n - 4, ".elf")) return fail(c, "Only .elf files can be sent.");
  return strncmp(path, "/data/", 6) && strncmp(path, "/mnt/usb", 8) && strncmp(path, "/mnt/ext", 8) ? fail(c, "That file is not in a place the page may use.") : 0;
}
static int send_elf(conn *c, const char *path) {
  char r[MAXPATH * 2], b[65536], said[600] = "";
  struct stat st;
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons((uint16_t)loader), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  if (may_send(c, path)) return -1;
  int fd = real(r, path) ? -1 : open(r, O_RDONLY | O_NONBLOCK), s, bad = 0;
  if (fd < 0) return failno(c, "read", path);
  ssize_t n = fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_size > BIGGEST ? -1 : read(fd, b, sizeof b);
  if (n < 64 || memcmp(b, "\x7f" "ELF", 4)) return close(fd), fail(c, "That file is not a payload, so it was not sent.");
  if ((s = socket(AF_INET, SOCK_STREAM, 0)) < 0) return close(fd), fail(c, "The PS5 has no connection left.");
  struct timeval t = {.tv_sec = 20};
  setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
  if (connect(s, (struct sockaddr *)&a, sizeof a)) return close(fd), close(s), fail(c, "The ELF loader is not running on port %d. Start it, then send again.", loader);
  c->at = 0, c->of = (uint64_t)st.st_size;
  for (; n > 0 && !bad; n = read(fd, b, sizeof b)) {
    bad = put_all(s, b, (size_t)n) ? fail(c, "The loader closed the connection before the whole file was across.") : 0;
    c->at += (uint64_t)n;
  }
  close(fd);
  if (bad || n < 0 || c->at != (uint64_t)st.st_size) return close(s), bad ? -1 : fail(c, "The file could not be read to its end.");
  shutdown(s, SHUT_WR);
  t.tv_sec = 1, setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
  n = recv(s, said, sizeof said - 1, 0);
  if (n > 0 && (strstr(said, "[elfldr.elf] Error") || strstr(said, "[elfldr.elf] Unknown"))) return close(s), said[strcspn(said, "\r\n")] = 0, fail(c, "The loader refused the file: %.200s", said);
  pthread_t th;
  if (n == 0 || pthread_create(&th, NULL, listen_on, (void *)(intptr_t)s)) close(s);
  else pthread_detach(th);
  return 0;
}

/* ── Sending it when the game starts ── */

static struct { pthread_mutex_t m; char path[MAXPATH], title[10], said[400]; int wait, busy; int64_t until; unsigned turn; } armed = {.m = PTHREAD_MUTEX_INITIALIZER};
typedef struct { const char *title; int on; out *o; int n; char big[10]; } looking;
static int look(void *v, int pid, const char *title, const char *name) {
  looking *l = v;
  size_t n = strlen(name);
  (void)pid;
  if (l->title && !strcmp(title, l->title)) l->on = 1;
  if (is_title(title) && (!strncmp(title, "PPSA", 4) || !strncmp(title, "CUSA", 4))) strcpy(l->big, title);
  if (l->o && n > 4 && !strcasecmp(name + n - 4, ".elf")) add(l->o, l->n++ ? "," : ""), add_text(l->o, name);
  return 0;
}
static void *waiting(void *v) {
  unsigned mine = (unsigned)(uintptr_t)v;
  char path[MAXPATH], title[10];
  int wait, on = 0;
  int64_t until, since = 0;
  pthread_mutex_lock(&armed.m), strcpy(path, armed.path), strcpy(title, armed.title), wait = armed.wait, until = armed.until, pthread_mutex_unlock(&armed.m);
  for (;;) {
    pthread_mutex_lock(&armed.m);
    int stop = armed.turn != mine;
    pthread_mutex_unlock(&armed.m);
    if (stop || atomic_load(&quitting)) return NULL;
    looking l = {.title = title};
    if (sys_programs(look, &l)) l.on = 0;
    if (l.on && !on) since = now_ms();
    on = l.on;
    if ((on && now_ms() - since >= wait * 1000) || now_ms() > until) break;
    usleep(500000);
  }
  conn c = {.fd = -1};
  int late = !on, bad = late ? fail(&c, "The game was not started, so nothing was sent.") : send_elf(&c, path);
  pthread_mutex_lock(&armed.m);
  if (armed.turn == mine) armed.busy = 0, snprintf(armed.said, sizeof armed.said, "%s", bad ? c.why : "");
  pthread_mutex_unlock(&armed.m);
  if (!late) sys_say(bad ? c.why : "XyraL sent it. Have fun.");
  return NULL;
}
static int arm(conn *c, const char *path, const char *title, int wait) {
  char r[MAXPATH * 2];
  struct stat st;
  pthread_t t;
  int bad = 0;
  if (path[0] && (may_send(c, path) || !is_title(title) || real(r, path) || stat(r, &st))) return c->why[0] ? -1 : fail(c, "That file or game is not there.");
  pthread_mutex_lock(&armed.m);
  armed.turn++, armed.busy = 0, armed.said[0] = 0;
  if (path[0]) {
    snprintf(armed.path, sizeof armed.path, "%s", path), snprintf(armed.title, sizeof armed.title, "%s", title);
    armed.wait = wait < 0 ? 0 : wait > 600 ? 600 : wait, armed.until = now_ms() + 30 * 60000, armed.busy = 1;
    if (pthread_create(&t, NULL, waiting, (void *)(uintptr_t)armed.turn)) armed.busy = 0, bad = fail(c, "The PS5 has no memory left for this.");
    else pthread_detach(t);
  }
  pthread_mutex_unlock(&armed.m);
  return bad;
}

/* ── What the page asks ── */

static int value(int x) { return x <= '9' ? x - '0' : (x | 32) - 'a' + 10; }
/* One value out of ?a=b&c=d, or an empty text. Not 0 when it is too long or odd. */
static int part_of(conn *c, const char *target, const char *key, char *to, size_t n) {
  size_t k = strlen(key), at = 0;
  const char *p = strchr(target, '?');
  to[0] = 0;
  while (p && (strncmp(p + 1, key, k) || p[1 + k] != '=')) p = strchr(p + 1, '&');
  if (!p) return 0;
  for (p += k + 2; *p && *p != '&'; p++) {
    int x = (unsigned char)*p;
    if (x == '%') {
      if (!isxdigit((unsigned char)p[1]) || !isxdigit((unsigned char)p[2])) return to[0] = 0, fail(c, "That request is not complete.");
      x = value(p[1]) * 16 + value(p[2]), p += 2;
    } else if (x == '+') x = ' ';
    if (!x || at + 1 >= n) return to[0] = 0, fail(c, "That request is too long.");
    to[at++] = (char)x, to[at] = 0;
  }
  return 0;
}

static void drive(out *o, int *n, const char *path, const char *name) {
  char r[MAXPATH * 2];
  struct statvfs v;
  if (real(r, path) || statvfs(r, &v) || !v.f_blocks) return;
  add(o, "%s{\"name\":\"%s\",\"all\":%llu,\"free\":%llu}", (*n)++ ? "," : "", name, (unsigned long long)v.f_blocks * v.f_frsize, (unsigned long long)v.f_bavail * v.f_frsize);
}
static int state(conn *c, out *o) {
  int cpu = -1, soc = -1, duty = -1, n = 0;
  char fw[8] = "", r[MAXPATH * 2];
  struct stat st;
  looking l = {.o = o};
  (void)c;
  sys_stats(&cpu, &soc, &duty), sys_firmware(fw);
  add(o, "{\"version\":\"%s\",\"firmware\":\"%s\",\"cpu\":%d,\"soc\":%d,\"duty\":%d,\"job\":[%llu,%llu],\"running\":[", VERSION, fw, cpu, soc, duty, (unsigned long long)atomic_load(&job_at), (unsigned long long)atomic_load(&job_of));
  int told = sys_programs(look, &l);
  add(o, "],\"knows\":%s,\"game\":", told ? "false" : "true");
  if (l.big[0]) add(o, "{\"title\":\"%s\"", l.big), add_game(o, l.big), add(o, "}");
  else add(o, "null");
  add(o, ",\"drives\":["), drive(o, &n, "/data", "PS5");
  char p[MAXPATH] = "/mnt/ext1";
  if (!real(r, p) && !stat(r, &st)) {
    struct stat up;
    if (!real(r, "/mnt") && !stat(r, &up) && up.st_dev != st.st_dev) drive(o, &n, p, "Extended");
  }
  pthread_mutex_lock(&armed.m);
  add(o, "],\"armed\":");
  if (armed.busy) add(o, "{\"path\":"), add_text(o, armed.path), add(o, ",\"title\":\"%s\"}", armed.title);
  else add(o, "null");
  add(o, ",\"said\":"), add_text(o, armed.said);
  pthread_mutex_unlock(&armed.m);
  add(o, ",\"tile\":%s", !real(r, "/user/app/" TILE "/sce_sys/param.json") && !stat(r, &st) ? "true" : "false");
  add(o, ",\"quiet\":%s}", !real(r, QUIET) && !stat(r, &st) ? "true" : "false");
  return 0;
}

static void files_in(out *o, int *n, const char *dir, const char *place) {
  char r[MAXPATH * 2], p[MAXPATH], f[MAXPATH * 2];
  DIR *d = real(r, dir) ? NULL : opendir(r);
  struct stat st;
  for (struct dirent *e; d && *n < 200 && (e = readdir(d));) {
    size_t k = strlen(e->d_name);
    if (k < 5 || e->d_name[0] == '.' || strcasecmp(e->d_name + k - 4, ".elf") || snprintf(p, sizeof p, "%s/%s", dir, e->d_name) >= (int)sizeof p || real(f, p) || stat(f, &st) || !S_ISREG(st.st_mode)) continue;
    add(o, "%s{\"path\":", (*n)++ ? "," : ""), add_text(o, p), add(o, ",\"name\":"), add_text(o, e->d_name);
    add(o, ",\"size\":%llu,\"at\":%lld,\"place\":\"%s\"}", (unsigned long long)st.st_size, (long long)st.st_mtime * 1000, place);
  }
  if (d) closedir(d);
}
static int files(out *o) {
  static const char *const below[] = {"", "/xyral", "/payloads"};
  char p[60], place[8];
  int n = 0;
  add(o, "{\"files\":["), files_in(o, &n, FILES, "PS5"), files_in(o, &n, "/data/payloads", "PS5");
  for (int u = 0; u < 8; u++)
    for (int i = 0; i < 3; i++) snprintf(p, sizeof p, "/mnt/usb%d%s", u, below[i]), snprintf(place, sizeof place, "USB %d", u + 1), files_in(o, &n, p, place);
  add(o, "]}");
  return 0;
}

/* Is a menu's game there, and which version? */
static int game(conn *c, const char *title, out *o) {
  if (!is_title(title)) return fail(c, "That is not a game.");
  add(o, "{\"title\":\"%s\"", title);
  int there = add_game(o, title);
  add(o, ",\"there\":%s}", there ? "true" : "false");
  return 0;
}

static int write_file(conn *c, const char *path, const void *b, size_t n) {
  char r[MAXPATH * 2];
  int fd = real(r, path) ? -1 : open(r, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return failno(c, "write", path);
  int bad = write_all(fd, b, n);
  return close(fd) || bad ? failno(c, "write", path) : 0;
}
/* The icon on the home screen. It only opens this page. */
static int tile(conn *c) {
  char b[400], r[MAXPATH * 2];
  static const char *const dirs[] = {"/user/app/" TILE, "/user/app/" TILE "/sce_sys"};
  for (int i = 0; i < 2; i++) if (real(r, dirs[i]) || (mkdir(r, 0755) && errno != EEXIST)) return failno(c, "make", dirs[i]);
  int n = snprintf(b, sizeof b, "{\"titleId\":\"" TILE "\",\"applicationCategoryType\":65536,\"deeplinkUri\":\"http://127.0.0.1:%d/\",\"localizedParameters\":{\"defaultLanguage\":\"en-US\",\"en-US\":{\"titleName\":\"XyraL\"}}}", port);
  if (write_file(c, "/user/app/" TILE "/sce_sys/icon0.png", page_icon, (size_t)(page_icon_end - page_icon)) || write_file(c, "/user/app/" TILE "/sce_sys/param.json", b, (size_t)n)) return -1;
  if (sys_tile(c, TILE, "/user/app/")) {
    /* Without its param.json the page offers it again. */
    if (!real(r, "/user/app/" TILE "/sce_sys/param.json")) unlink(r);
    return -1;
  }
  return 0;
}

int api(conn *c, const char *target, out *o) {
  char what[20], user[12], title[12], id[16], name[400], path[MAXPATH], wait[8];
  size_t n = strcspn(target, "?");
  int bad;
#define IS(x) (n == strlen(x) && !strncmp(target, x, n))
  if (part_of(c, target, "do", what, sizeof what) || part_of(c, target, "user", user, sizeof user) || part_of(c, target, "title", title, sizeof title) || part_of(c, target, "id", id, sizeof id) || part_of(c, target, "name", name, sizeof name) ||
      part_of(c, target, "path", path, sizeof path) || part_of(c, target, "wait", wait, sizeof wait)) return -1;
  if (IS("/api/state")) return state(c, o);
  if (IS("/api/files")) return files(o);
  if (IS("/api/saves")) return saves_list(c, o);
  if (IS("/api/game")) return game(c, title, o);
  if (IS("/api/open")) {
    char url[60];
    snprintf(url, sizeof url, "http://127.0.0.1:%d/", port), bad = sys_open(c, url);
  } else if (IS("/api/save")) {
    if (!strcmp(what, "keep")) return saves_keep(c, user, title, name, o);
    if (!strcmp(what, "load")) return saves_load(c, user, title, id, o);
    bad = !strcmp(what, "rename") ? saves_rename(c, user, title, id, name) : !strcmp(what, "delete") ? saves_delete(c, user, title, id) : fail(c, "This helper does not know that.");
  } else if (IS("/api/send")) bad = clean(c, path) || send_elf(c, path);
  else if (IS("/api/arm")) bad = (path[0] && clean(c, path)) || arm(c, path, title, atoi(wait));
  else if (IS("/api/drop")) bad = clean(c, path) || (strncmp(path, FILES "/", sizeof FILES) || strchr(path + sizeof FILES, '/') ? fail(c, "Only files this page downloaded can be deleted here.") : f_delete(c, path));
  else if (IS("/api/tile")) bad = tile(c);
  else if (IS("/api/quiet")) {
    char r[MAXPATH * 2];
    bad = !strcmp(what, "on") ? f_mkdirs(c, "/data/xyral") || write_file(c, QUIET, "", 0) : !real(r, QUIET) && unlink(r) && errno != ENOENT ? failno(c, "delete", QUIET) : 0;
  } else return fail(c, "This helper does not know that. Send the newest one.");
  if (bad) return -1;
  add(o, "{}");
  return 0;
#undef IS
}

/* ── HTTP ── */

static int give(int fd, int code, const char *type, const void *b, size_t n, const char *more) {
  char h[900];
  int k = snprintf(h, sizeof h,
                   "HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCache-Control: %s\r\n"
                   "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https://xyralscripts.dev; connect-src 'self' https://xyralscripts.dev; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n\r\n",
                   code, code == 200 ? "OK" : code == 404 ? "Not Found" : code == 403 ? "Forbidden" : "Bad Request", type, n, more ? more : "no-store");
  return put_all(fd, h, (size_t)k) || (n && put_all(fd, b, n));
}
static void answer(conn *c, int bad, out *o) {
  if (bad || o->bad) {
    o->n = 0, o->bad = 0;
    add(o, "{\"error\":"), add_text(o, c->why[0] ? c->why : "The PS5 has no memory left for this."), add(o, "}");
  }
  give(c->fd, bad ? 400 : 200, "application/json; charset=utf-8", o->b ? o->b : "{}", o->b ? o->n : 2, NULL), free(o->b);
}
/* A file that the page downloaded. It is kept when it is the one the website named. */
static int take(conn *c, const char *target, uint64_t size, const char *early, size_t have) {
  char name[200], sha[70], path[MAXPATH], half[MAXPATH], r[MAXPATH * 2], t[MAXPATH * 2], x[65];
  uint8_t h[32], *b;
  sha256 s;
  if (part_of(c, target, "name", name, sizeof name) || part_of(c, target, "sha256", sha, sizeof sha)) return -1;
  size_t n = strlen(name);
  if (n < 5 || name[0] == '.' || strpbrk(name, "/\\:*?\"<>|") || strcasecmp(name + n - 4, ".elf")) return fail(c, "That file name can't be used.");
  for (size_t i = 0; i < n; i++) if ((unsigned char)name[i] < 32) return fail(c, "That file name can't be used.");
  if (strlen(sha) != 64 || size < 64 || size > BIGGEST) return fail(c, "That file is not one the page can take.");
  snprintf(path, sizeof path, FILES "/%s", name), snprintf(half, sizeof half, FILES "/%s.%x.xspart", name, (unsigned)now_ms() & 0xffffff);
  if (f_mkdirs(c, FILES) || room(c, FILES, size) || real(r, path) || real(t, half)) return -1;
  int fd = open(t, O_WRONLY | O_CREAT | O_EXCL, 0644), bad = 0;
  if (fd < 0) return failno(c, "write", path);
  if (!(b = malloc(1 << 18))) bad = fail(c, "The PS5 has no memory left for this.");
  sha_start(&s);
  for (uint64_t at = 0; at < size && !bad;) {
    size_t k = size - at < 1 << 18 ? (size_t)(size - at) : 1 << 18;
    if (have) k = have < k ? have : k, memcpy(b, early, k), early += k, have -= k;
    else if (get_all(c->fd, b, k)) { bad = fail(c, "The download stopped."); break; }
    if (!at && memcmp(b, "\x7f" "ELF", k < 4 ? k : 4)) bad = fail(c, "That file is not a payload, so it was thrown away.");
    else if (write_all(fd, b, k)) bad = failno(c, "write", path);
    sha_add(&s, b, k), at += k;
  }
  free(b), sha_end(&s, h);
  for (int k = 0; k < 32; k++) sprintf(x + k * 2, "%02x", h[k]);
  int kept = !fsync(fd) || errno == EINVAL;
  if ((close(fd) || !kept) && !bad) bad = failno(c, "write", path);
  if (!bad && strcasecmp(x, sha)) bad = fail(c, "That file is not the one it should be, so it was thrown away.");
  if (!bad && rename(t, r)) bad = failno(c, "write", path);
  if (bad) unlink(t);
  return bad ? -1 : 0;
}

static const char *header(const char *h, const char *name, size_t *n) {
  size_t k = strlen(name);
  for (const char *p = strstr(h, "\r\n"); p && p[2]; p = strstr(p + 2, "\r\n"))
    if (!strncasecmp(p + 2, name, k) && p[2 + k] == ':') return p += 3 + k, p += strspn(p, " \t"), *n = strcspn(p, "\r"), p;
  return NULL;
}
static int same(const char *v, size_t n, const char *want) { return v && n == strlen(want) && !memcmp(v, want, n); }

static void *guest(void *v) {
  conn c = {.fd = (int)(intptr_t)v, .page = 1};
  char *h = malloc(HEAD + 1), *end = NULL, target[MAXPATH * 3 + 200], host[2][32];
  size_t n = 0, k = 0, skip;
  struct timeval t = {.tv_sec = 15};
  int post;
  setsockopt(c.fd, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t), t.tv_sec = 60, setsockopt(c.fd, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
  while (h && !end && n < HEAD) {
    ssize_t m = recv(c.fd, h + n, HEAD - n, 0);
    if (m <= 0) goto done;
    n += (size_t)m, h[n] = 0;
    end = strstr(h, "\r\n\r\n"); /* what is behind it can hold zeros, the head itself can't */
    if (!end && strlen(h) < n) goto done;
  }
  if (!end) goto done;
  end[2] = 0, end += 4;
  post = !strncmp(h, "POST ", 5);
  if (!post && strncmp(h, "GET ", 4)) goto done;
  k = strcspn(h + 4 + post, " \r"), skip = 4 + (size_t)post;
  if (k >= sizeof target || strncmp(h + skip + k, " HTTP/1.", 8)) goto done;
  memcpy(target, h + skip, k), target[k] = 0;
  snprintf(host[0], 32, "127.0.0.1:%d", port), snprintf(host[1], 32, "localhost:%d", port);
  const char *x = header(h, "Host", &k);
  if (!same(x, k, host[0]) && !same(x, k, host[1])) { give(c.fd, 403, "text/plain", "No.", 3, NULL); goto done; }
  size_t p = strcspn(target, "?");
  if (strncmp(target, "/api/", 5)) {
    char title[12], file[80], r[MAXPATH * 2];
    struct { const char *path, *type, *b, *end; } own[] = {{"/page.js", "text/javascript; charset=utf-8", page_js, page_js_end}, {"/page.css", "text/css; charset=utf-8", page_css, page_css_end}, {"/font.woff2", "font/woff2", page_font, page_font_end}, {"/logo.svg", "image/svg+xml", page_logo, page_logo_end}, {"/icon.png", "image/png", page_icon, page_icon_end}};
    if (post) { give(c.fd, 404, "text/plain", "", 0, NULL); goto done; }
    if (p == 1) {
      /* The word goes into the page. Other websites can't read it from there. */
      const char *hole = strstr(page_html, "@WORD@");
      out o = {0};
      add(&o, "%.*s%s%s", (int)(hole - page_html), page_html, word, hole + 6);
      give(c.fd, 200, "text/html; charset=utf-8", o.b, o.n, NULL), free(o.b);
      goto done;
    }
    for (size_t i = 0; i < sizeof own / sizeof *own; i++) if (p == strlen(own[i].path) && !strncmp(target, own[i].path, p)) { give(c.fd, 200, own[i].type, own[i].b, (size_t)(own[i].end - own[i].b), "no-cache"); goto done; }
    if (p == 5 && !strncmp(target, "/game", 5) && !part_of(&c, target, "title", title, sizeof title) && is_title(title)) {
      char *b = malloc(6 << 20);
      snprintf(file, sizeof file, "/user/appmeta/%s/icon0.png", title);
      int fd = real(r, file) ? -1 : open(r, O_RDONLY | O_NONBLOCK), got = 0;
      if (fd >= 0) close(fd), got = b ? read_small(file, b, 6 << 20) : 0;
      if (got > 8 && !memcmp(b, "\x89PNG", 4)) give(c.fd, 200, "image/png", b, (size_t)got, "max-age=600");
      else give(c.fd, 404, "text/plain", "", 0, NULL);
      free(b);
      goto done;
    }
    give(c.fd, 404, "text/plain", "", 0, NULL);
    goto done;
  }
  x = header(h, "X-XyraL", &k);
  int bad = 0;
  if (x && k == 32) for (int i = 0; i < 32; i++) bad |= x[i] ^ word[i];
  if (!x || k != 32 || bad) { give(c.fd, 403, "text/plain", "No.", 3, NULL); goto done; }
  out o = {0};
  int reads = !strcmp(target, "/api/state") || !strcmp(target, "/api/files") || !strcmp(target, "/api/saves") || !strncmp(target, "/api/game?", 10);
  if (reads == post) { give(c.fd, 404, "text/plain", "", 0, NULL); goto done; }
  if (reads) c.page = 0, c.why[0] = 0;
  if (!reads) atomic_fetch_add(&working, 1), atomic_store(&job_at, 0), atomic_store(&job_of, 0);
  t.tv_sec = 60, setsockopt(c.fd, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
  if (p == 8 && !strncmp(target, "/api/get", 8)) {
    x = header(h, "Content-Length", &k);
    size_t have = n - (size_t)(end - h);
    uint64_t size = x ? strtoull(x, NULL, 10) : 0;
    if (have > size) have = (size_t)size;
    bad = take(&c, target, size, end, have);
    if (!bad) add(&o, "{}");
  } else bad = api(&c, target, &o);
  if (!reads) atomic_store(&job_of, 0), atomic_store(&job_at, 0), atomic_fetch_sub(&working, 1);
  answer(&c, bad, &o);
done:
  free(h), shutdown(c.fd, SHUT_WR);
  for (char b[4096]; recv(c.fd, b, sizeof b, 0) > 0;) {} /* closing with something unread would cut the answer off */
  close(c.fd), atomic_fetch_sub(&guests, 1);
  return NULL;
}

static int door(void) {
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  int s = socket(AF_INET, SOCK_STREAM, 0), one = 1;
  if (s < 0) return -1;
  setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  return bind(s, (struct sockaddr *)&a, sizeof a) || listen(s, 32) ? close(s), -1 : s;
}
static void *serve(void *v) {
  int s = (int)(intptr_t)v;
  pthread_attr_t at;
  pthread_attr_init(&at), pthread_attr_setdetachstate(&at, PTHREAD_CREATE_DETACHED), pthread_attr_setstacksize(&at, 2 << 20);
  while (!atomic_load(&quitting)) {
    pthread_t t;
    int fd = s < 0 ? -1 : accept(s, NULL, NULL);
    if (fd < 0) {
      if (s >= 0 && (errno == EINTR || errno == ECONNABORTED)) continue;
      if (s >= 0) close(s);
      sleep(1), s = door(); /* rest mode takes the network away */
      continue;
    }
    if (atomic_fetch_add(&guests, 1) >= AT_ONCE * 2 || pthread_create(&t, &at, guest, (void *)(intptr_t)fd)) atomic_fetch_sub(&guests, 1), close(fd);
  }
  if (s >= 0) close(s);
  return NULL;
}
int page_start(int p, int l) {
  uint8_t b[16];
  int rnd = open("/dev/urandom", O_RDONLY), s = -1, bad = rnd < 0 || read(rnd, b, 16) != 16;
  pthread_t t;
  if (rnd >= 0) close(rnd);
  if (bad) return -1;
  for (int i = 0; i < 16; i++) sprintf(word + i * 2, "%02x", b[i]);
  port = p, loader = l;
  for (int i = 0; i < 50 && (s = door()) < 0; i++) usleep(100000);
  if (s < 0 || pthread_create(&t, NULL, serve, (void *)(intptr_t)s)) return s >= 0 ? close(s), -1 : -1;
  return pthread_detach(t);
}
