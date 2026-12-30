/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Everything that reads or changes files. Changes are kept to /data, USB and extended storage. */
#include "helper.h"
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/time.h>
#include <unistd.h>

enum { BUF = 1 << 20, DEEP = 60 };
char root[MAXPATH]; /* empty on the PS5, a folder in the tests */

int real(char out[MAXPATH * 2], const char *p) { return snprintf(out, MAXPATH * 2, "%s%s", root, p) >= MAXPATH * 2 ? -1 : 0; }

/* Makes //data/x/ into /data/x, and refuses what is not a full path. */
int clean(conn *c, char *p) {
  size_t n = 0;
  if (p[0] != '/') return fail(c, "That is not a full path on the PS5.");
  for (char *s = p; *s;) {
    while (*s == '/') s++;
    size_t k = strcspn(s, "/");
    if (!k) break;
    if ((k == 1 && s[0] == '.') || (k == 2 && s[0] == '.' && s[1] == '.')) return fail(c, "That is not a full path on the PS5.");
    for (size_t i = 0; i < k; i++) if ((unsigned char)s[i] < 32) return fail(c, "That name has characters a file name cannot have.");
    p[n++] = '/', memmove(p + n, s, k), n += k, s += k;
  }
  if (!n) p[n++] = '/';
  p[n] = 0;
  return 0;
}

/* How much of p is the drive it is on, or 0 when nothing may be changed there. */
static size_t base(const char *p) {
  if (!strncmp(p, "/data/", 6)) return 5;
  if (strncmp(p, "/mnt/usb", 8) && strncmp(p, "/mnt/ext", 8)) return 0;
  size_t n = 8;
  while (isdigit((unsigned char)p[n])) n++;
  return n > 8 && p[n] == '/' ? n : 0;
}

int may_write(conn *c, const char *p) {
  size_t n = base(p);
  if (!n || !p[n + 1]) return fail(c, "The helper only changes things in /data, on USB and on extended storage.");
  /* A link must not lead out of there either, so there may be none on the way. The last part can be one: only the link itself changes then. */
  char r[MAXPATH * 2], up[MAXPATH];
  struct stat st;
  snprintf(up, sizeof up, "%s", p);
  for (size_t i = n + 1; p[i]; i++) {
    if (p[i] != '/') continue;
    up[i] = 0;
    if (real(r, up)) return fail(c, "That path is too long.");
    if (lstat(r, &st)) return errno == ENOENT ? 0 : failno(c, "open", up);
    if (S_ISLNK(st.st_mode)) return fail(c, "%s is a link to a protected place, so it was left alone.", up);
    up[i] = '/';
  }
  return 0;
}

int write_all(int fd, const void *b, size_t n) {
  for (const char *p = b; n;) {
    ssize_t k = write(fd, p, n);
    if (k < 0 && errno == EINTR) continue;
    if (k <= 0) return -1;
    p += k, n -= (size_t)k;
  }
  return 0;
}

int room(conn *c, const char *dir, uint64_t need) {
  char r[MAXPATH * 2], up[MAXPATH];
  struct statvfs v;
  snprintf(up, sizeof up, "%s", dir);
  while (real(r, up) || statvfs(r, &v)) {
    char *s = strrchr(up, '/');
    if (!s || s == up) return 0;
    *s = 0;
  }
  uint64_t left = (uint64_t)v.f_bavail * v.f_frsize;
  return left && left < need ? fail(c, "This needs %.1f GB, and there are %.1f GB free. Make some room, then try again.", need / 1e9, left / 1e9) : 0;
}

int f_mkdirs(conn *c, const char *path) {
  char p[MAXPATH], r[MAXPATH * 2];
  struct stat st;
  if (may_write(c, path)) return -1;
  snprintf(p, sizeof p, "%s", path);
  for (char *s = p + base(p) + 1;; s++) {
    if (*s && *s != '/') continue;
    char was = *s;
    *s = 0;
    if (real(r, p)) return fail(c, "That path is too long.");
    if (mkdir(r, 0777)) {
      int e = errno;
      if (stat(r, &st) || !S_ISDIR(st.st_mode)) return errno = e == EEXIST ? ENOTDIR : e, failno(c, "make", p);
    }
    if (!(*s = was)) return 0;
  }
}

static int parents(conn *c, const char *path) {
  char p[MAXPATH];
  snprintf(p, sizeof p, "%s", path);
  char *s = strrchr(p, '/');
  *s = 0;
  return strlen(p) <= base(path) ? 0 : f_mkdirs(c, p);
}

/* The name a file or folder has until it is complete. */
static int part(conn *c, char out[MAXPATH], const char *path) {
  static atomic_uint turn;
  if (snprintf(out, MAXPATH, "%s.%x%x.xspart", path, (unsigned)now_ms() & 0xffffff, atomic_fetch_add(&turn, 1) & 0xfff) >= MAXPATH - 8) return fail(c, "That path is too long.");
  return strlen(strrchr(out, '/') + 1) > 250 ? fail(c, "That name is too long.") : 0;
}

static void set_time(const char *r, int64_t sec) {
  struct timeval t[2] = {{.tv_sec = sec}, {.tv_sec = sec}};
  if (sec > 0) utimes(r, t);
}

int f_put(conn *c, const char *path, int64_t mtime, uint64_t size) {
  char tmp[MAXPATH], r[MAXPATH * 2], to[MAXPATH * 2];
  struct stat st;
  int fd = -1, bad = may_write(c, path) || parents(c, path) || part(c, tmp, path);
  if (!bad && (real(r, tmp) || real(to, path))) bad = fail(c, "That path is too long.");
  if (!bad && !stat(to, &st) && S_ISDIR(st.st_mode)) errno = EISDIR, bad = failno(c, "write", path);
  if (!bad && (fd = open(r, O_WRONLY | O_CREAT | O_EXCL, 0777)) < 0) bad = failno(c, "write", path);
  char *b = malloc(size < BUF ? (size_t)size + 1 : BUF);
  if (!b) {
    if (fd >= 0) close(fd), unlink(r);
    return -2;
  }
  /* After an error the rest is still read, so that the files behind it arrive. */
  while (size) {
    size_t n = size < BUF ? (size_t)size : BUF;
    if (get_all(c->fd, b, n)) {
      if (fd >= 0) close(fd), unlink(r);
      free(b);
      return -2;
    }
    if (!bad && write_all(fd, b, n)) bad = failno(c, "write", path);
    size -= n;
  }
  free(b);
  if (fd >= 0 && close(fd) && !bad) bad = failno(c, "write", path);
  if (!bad) {
    set_time(r, mtime / 1000);
    if (rename(r, to) && (unlink(to), rename(r, to))) bad = failno(c, "write", path);
  }
  if (bad && fd >= 0) unlink(r);
  return bad ? -1 : 0;
}

int f_get(conn *c, const char *path) {
  char r[MAXPATH * 2];
  struct stat st;
  int fd = real(r, path) ? -1 : open(r, O_RDONLY | O_NONBLOCK);
  if (fd < 0) return failno(c, "read", path);
  if (fstat(fd, &st) || !S_ISREG(st.st_mode)) return close(fd), fail(c, "%s is not a file.", path);
  uint64_t size = (uint64_t)st.st_size, h[4] = {0, size + 16, size, (uint64_t)st.st_mtime * 1000};
  uint32_t m[2] = {0x31485958, OK};
  memcpy(h, m, 8);
  char *b = malloc(BUF);
  int bad = !b || put_all(c->fd, h, sizeof h);
  while (size && !bad) {
    ssize_t n = read(fd, b, size < BUF ? (size_t)size : BUF);
    /* The length was promised, so a file that gets shorter meanwhile ends the connection. */
    bad = n <= 0 || put_all(c->fd, b, (size_t)n);
    if (!bad) size -= (uint64_t)n;
  }
  free(b), close(fd);
  return bad ? -2 : 1;
}

/* ── Going through folders ── */

/*
 * Calls f for everything below path: folders before what is in them, and again after it. Links are not
 * followed. The names are read first, because some drives lose their place when files are deleted meanwhile.
 */
static int each(conn *c, char *path, size_t cut, int deep, seen f, void *who) {
  char r[MAXPATH * 2], *names = NULL;
  size_t n = strlen(path), used = 0, have = 0;
  if (deep > DEEP) return fail(c, "That folder goes too deep.");
  DIR *d = real(r, path) ? NULL : opendir(r);
  if (!d) return failno(c, "read", path);
  int bad = 0;
  for (struct dirent *e; !bad && (errno = 0, e = readdir(d));) {
    if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
    size_t k = strlen(e->d_name) + 1;
    if (used + k > have) {
      char *more = realloc(names, have = (used + k) * 2 + 4096);
      if (!more) {
        bad = fail(c, "The PS5 has no memory left for this.");
        break;
      }
      names = more;
    }
    memcpy(names + used, e->d_name, k), used += k;
  }
  if (!bad && errno) bad = failno(c, "read", path);
  closedir(d);
  for (size_t at = 0; at < used && !bad; at += strlen(names + at) + 1) {
    struct stat st;
    if (n + strlen(names + at) + 20 >= MAXPATH) bad = fail(c, "A path in there is too long.");
    else {
      sprintf(path + n, "%s%s", n == 1 ? "" : "/", names + at);
      if (!real(r, path) && !lstat(r, &st)) { /* or it is gone meanwhile */
        bad = f(who, path, path + cut, &st, 0);
        if (!bad && S_ISDIR(st.st_mode)) bad = each(c, path, cut, deep + 1, f, who) || f(who, path, path + cut, &st, 1);
      }
      path[n] = 0;
    }
  }
  free(names);
  return bad ? -1 : 0;
}
static size_t cut_of(const char *p) { return strcmp(p, "/") ? strlen(p) + 1 : 1; }
int each_in(conn *c, const char *path, seen f, void *who) {
  char p[MAXPATH];
  snprintf(p, sizeof p, "%s", path);
  return each(c, p, cut_of(p), 0, f, who);
}

typedef struct { conn *c; char *b; size_t n; uint64_t count; } walk;
static int walk_send(walk *w) {
  int r = w->n && reply(w->c, DATA, w->b, w->n);
  w->n = 0;
  return r;
}
static int walk_one(void *v, const char *path, const char *rel, const struct stat *st, int after) {
  walk *w = v;
  (void)path;
  if (after) return 0;
  uint8_t kind = S_ISDIR(st->st_mode) ? 1 : S_ISREG(st->st_mode) ? 0 : 2;
  uint64_t size = kind == 0 ? (uint64_t)st->st_size : 0;
  int64_t t = (int64_t)st->st_mtime * 1000;
  uint16_t l = (uint16_t)strlen(rel);
  if (w->n + 19 + l > 65536 && walk_send(w)) return -1;
  char *b = w->b + w->n;
  b[0] = (char)kind, memcpy(b + 1, &size, 8), memcpy(b + 9, &t, 8), memcpy(b + 17, &l, 2), memcpy(b + 19, rel, l);
  w->n += 19u + l, w->count++;
  return atomic_load(&quitting) ? fail(w->c, "The helper is stopping.") : 0;
}
int f_walk(conn *c, const char *path) {
  char p[MAXPATH];
  walk w = {c, malloc(65536), 0, 0};
  if (!w.b) return -2;
  snprintf(p, sizeof p, "%s", path);
  int bad = each(c, p, cut_of(p), 0, walk_one, &w) || walk_send(&w);
  free(w.b);
  return bad ? -1 : reply(c, OK, &w.count, 8) ? -2 : 1;
}

typedef struct { conn *c; uint64_t size, files, other; } sum;
static int sum_one(void *v, const char *path, const char *rel, const struct stat *st, int after) {
  sum *s = v;
  (void)path, (void)rel;
  if (after || S_ISDIR(st->st_mode)) return 0;
  if (S_ISREG(st->st_mode)) s->size += (uint64_t)st->st_size, s->files++;
  else s->other++;
  return 0;
}

static int delete_one(void *v, const char *path, const char *rel, const struct stat *st, int after) {
  conn *c = v;
  char r[MAXPATH * 2];
  if (S_ISDIR(st->st_mode) && !after) return 0;
  if (real(r, path)) return fail(c, "That path is too long.");
  if (S_ISDIR(st->st_mode) ? rmdir(r) : unlink(r)) return failno(c, "delete", path);
  return S_ISDIR(st->st_mode) ? 0 : step(c, 1, rel);
}
int remove_tree(conn *c, const char *path) {
  char p[MAXPATH], r[MAXPATH * 2];
  struct stat st;
  snprintf(p, sizeof p, "%s", path);
  if (real(r, p) || lstat(r, &st)) return failno(c, "delete", path);
  if (!S_ISDIR(st.st_mode)) return unlink(r) ? failno(c, "delete", path) : 0;
  if (each(c, p, cut_of(p), 0, delete_one, c)) return -1;
  return rmdir(r) ? failno(c, "delete", path) : 0;
}
int f_delete(conn *c, const char *path) {
  char p[MAXPATH];
  sum s = {.c = c};
  if (may_write(c, path)) return -1;
  snprintf(p, sizeof p, "%s", path);
  char r[MAXPATH * 2];
  struct stat st;
  if (!real(r, p) && !lstat(r, &st) && S_ISDIR(st.st_mode) && each(c, p, cut_of(p), 0, sum_one, &s)) return -1;
  c->of = s.files + s.other;
  return remove_tree(c, path);
}

/* A screenshot or clip. The PS5 deletes it by itself, so that its gallery knows. Nothing outside of its two folders gets there. */
int f_forget(conn *c, const char *path, uint32_t *code) {
  static const char *homes[] = {"/user/av_contents/photo/", "/user/av_contents/video/"}, *ends[2][5] = {{".jxr", ".jpg", ".jpeg", ".png", NULL}, {".mp4", ".webm", NULL}};
  int fits = 0;
  size_t n = strlen(path);
  for (int k = 0; k < 2; k++)
    for (int i = 0; !strncmp(path, homes[k], strlen(homes[k])) && ends[k][i]; i++)
      fits |= n > strlen(homes[k]) + strlen(ends[k][i]) && !strcasecmp(path + n - strlen(ends[k][i]), ends[k][i]);
  if (!fits) return fail(c, "That is not a screenshot or clip.");
  char r[MAXPATH * 2];
  struct stat st;
  if (real(r, path)) return fail(c, "That path is too long.");
  if (lstat(r, &st)) return failno(c, "delete", path);
  if (!S_ISREG(st.st_mode)) return fail(c, "That is not a screenshot or clip.");
  if (sys_forget(c, path, code)) return -1;
  if (!*code && !lstat(r, &st)) return fail(c, "The PS5 said it deleted %s, but it is still there.", path);
  return 0;
}

int f_hash(conn *c, const char *path, uint8_t out[32]) {
  char r[MAXPATH * 2];
  struct stat st;
  int fd = real(r, path) ? -1 : open(r, O_RDONLY | O_NONBLOCK), bad = 0;
  if (fd < 0) return failno(c, "read", path);
  if (fstat(fd, &st) || !S_ISREG(st.st_mode)) return close(fd), fail(c, "%s is not a file.", path);
  char *b = malloc(BUF);
  sha256 s;
  sha_start(&s), c->of = (uint64_t)st.st_size;
  if (!b) bad = fail(c, "The PS5 has no memory left for this.");
  while (!bad) {
    ssize_t n = read(fd, b, BUF);
    if (n < 0) bad = failno(c, "read", path);
    if (n <= 0) break;
    sha_add(&s, b, (size_t)n), bad = step(c, (uint64_t)n, strrchr(path, '/') + 1);
  }
  free(b), close(fd), sha_end(&s, out);
  return bad ? -1 : 0;
}

/* ── Copying on the PS5 itself ── */

/* The next piece is read while the last one is written, because both drives are slow in their own way. */
typedef struct {
  int fd, err;
  char *b[2];
  ssize_t n[2];
  int full[2], stop;
  pthread_mutex_t m;
  pthread_cond_t cv;
} pump;
static void *reader(void *v) {
  pump *p = v;
  for (int i = 0;; i ^= 1) {
    pthread_mutex_lock(&p->m);
    while (p->full[i] && !p->stop) pthread_cond_wait(&p->cv, &p->m);
    int stop = p->stop;
    pthread_mutex_unlock(&p->m);
    if (stop) return NULL;
    ssize_t n = read(p->fd, p->b[i], BUF * 4);
    int e = errno;
    pthread_mutex_lock(&p->m);
    p->n[i] = n, p->full[i] = 1;
    if (n < 0) p->err = e;
    pthread_cond_signal(&p->cv);
    pthread_mutex_unlock(&p->m);
    if (n <= 0) return NULL;
  }
}

int copy_file(conn *c, const char *from, const char *to, const char *rel, const struct stat *st) {
  char a[MAXPATH * 2], b[MAXPATH * 2];
  if (real(a, from) || real(b, to)) return fail(c, "That path is too long.");
  int in = open(a, O_RDONLY | O_NONBLOCK), out = -1, bad = 0;
  if (in < 0) return failno(c, "read", from);
  if ((out = open(b, O_WRONLY | O_CREAT | O_EXCL, 0777)) < 0) return bad = failno(c, "write", to), close(in), bad;
  int big = st->st_size > BUF * 4; /* a small file is not worth a second thread, or a wait for the drive */
  pump p = {.fd = in, .m = PTHREAD_MUTEX_INITIALIZER, .cv = PTHREAD_COND_INITIALIZER};
  pthread_t t;
  uint64_t done = 0;
  p.b[0] = malloc(big ? BUF * 4 : BUF), p.b[1] = big ? malloc(BUF * 4) : NULL;
  if (!p.b[0] || (big && !p.b[1])) bad = fail(c, "The PS5 has no memory left for this.");
  else if (!big) {
    for (ssize_t n; !bad && (n = read(in, p.b[0], BUF));) {
      if (n < 0) bad = failno(c, "read", from);
      else if (write_all(out, p.b[0], (size_t)n)) bad = failno(c, "write", to);
      else done += (uint64_t)n, bad = step(c, (uint64_t)n, rel);
    }
  } else if (pthread_create(&t, NULL, reader, &p)) bad = fail(c, "The PS5 has no memory left for this.");
  else {
    for (int i = 0; !bad; i ^= 1) {
      pthread_mutex_lock(&p.m);
      while (!p.full[i]) pthread_cond_wait(&p.cv, &p.m);
      ssize_t n = p.n[i];
      int e = p.err;
      pthread_mutex_unlock(&p.m);
      if (n < 0) errno = e, bad = failno(c, "read", from);
      if (n <= 0) break;
      if (write_all(out, p.b[i], (size_t)n)) bad = failno(c, "write", to);
      done += (uint64_t)n;
      if (!bad) bad = step(c, (uint64_t)n, rel);
      pthread_mutex_lock(&p.m), p.full[i] = 0, pthread_cond_signal(&p.cv), pthread_mutex_unlock(&p.m);
    }
    pthread_mutex_lock(&p.m), p.stop = 1, pthread_cond_signal(&p.cv), pthread_mutex_unlock(&p.m);
    pthread_join(t, NULL);
  }
  free(p.b[0]), free(p.b[1]), close(in);
  if (!bad && done != (uint64_t)st->st_size) bad = fail(c, "%s changed while it was copied. Close what is using it, then try again.", rel);
  if (!bad && big && fsync(out) && errno != EINVAL && errno != ENOTSUP) bad = failno(c, "write", to);
  if (close(out) && !bad) bad = failno(c, "write", to);
  if (!bad) set_time(b, st->st_mtime);
  return bad;
}

/* Reads both again and compares them. */
int same_file(conn *c, const char *x, const char *y, const char *rel) {
  char a[MAXPATH * 2], b[MAXPATH * 2];
  if (real(a, x) || real(b, y)) return fail(c, "That path is too long.");
  int f = open(a, O_RDONLY), g = open(b, O_RDONLY), bad = 0;
  char *p = malloc(BUF), *q = malloc(BUF);
  if (f < 0 || g < 0 || !p || !q) bad = failno(c, "read", f < 0 ? x : y);
  while (!bad) {
    ssize_t n = read(f, p, BUF), m = 0;
    if (n < 0) bad = failno(c, "read", x);
    while (n > 0 && m < n) {
      ssize_t k = read(g, q + m, (size_t)(n - m));
      if (k <= 0) break;
      m += k;
    }
    if (bad) break;
    if (n == 0) {
      if (read(g, q, 1) == 0) break;
      m = -1;
    }
    if (m != n || memcmp(p, q, (size_t)n)) bad = fail(c, "%s came out different, so nothing was moved. Check that drive.", rel);
    else bad = step(c, (uint64_t)n, rel);
  }
  free(p), free(q);
  if (f >= 0) close(f);
  if (g >= 0) close(g);
  return bad;
}

typedef struct { conn *c; const char *to; int check; } copying;
static int copy_one(void *v, const char *path, const char *rel, const struct stat *st, int after) {
  copying *k = v;
  char p[MAXPATH], r[MAXPATH * 2];
  if (snprintf(p, sizeof p, "%s/%s", k->to, rel) >= (int)sizeof p || real(r, p)) return fail(k->c, "A path in there is too long.");
  if (S_ISDIR(st->st_mode)) {
    if (!after && !k->check && mkdir(r, 0777)) return failno(k->c, "make", p);
    if (after && !k->check) set_time(r, st->st_mtime);
    return 0;
  }
  if (!S_ISREG(st->st_mode)) return 0;
  return k->check ? same_file(k->c, path, p, rel) : copy_file(k->c, path, p, rel, st);
}

int f_copy(conn *c, const char *from, const char *to, int move) {
  char a[MAXPATH * 2], b[MAXPATH * 2], t[MAXPATH * 2], tmp[MAXPATH], p[MAXPATH];
  struct stat st, x;
  if (may_write(c, to) || (move && may_write(c, from))) return -1;
  if (real(a, from) || real(b, to)) return fail(c, "That path is too long.");
  if (lstat(a, &st)) return failno(c, "read", from);
  if (!S_ISDIR(st.st_mode) && !S_ISREG(st.st_mode)) return fail(c, "%s is not a file or folder.", from);
  if (!lstat(b, &x)) return fail(c, "%s is already there, so nothing was changed.", to);
  if (parents(c, to)) return -1;
  /* The folders themselves are compared, because the same one can have two names. */
  snprintf(p, sizeof p, "%s", to);
  for (char *cut; S_ISDIR(st.st_mode) && (cut = strrchr(p, '/')) && cut != p;) {
    *cut = 0;
    if (!real(t, p) && !stat(t, &x) && x.st_dev == st.st_dev && x.st_ino == st.st_ino) return fail(c, "A folder cannot go into itself.");
  }
  if (move) {
    if (!rename(a, b)) return 0;
    if (errno != EXDEV) return failno(c, "move", from);
  }
  sum s = {.c = c, .size = (uint64_t)st.st_size, .files = 1};
  snprintf(p, sizeof p, "%s", from);
  if (S_ISDIR(st.st_mode)) {
    s.size = s.files = 0;
    if (each(c, p, cut_of(p), 0, sum_one, &s)) return -1;
  }
  if (move && s.other) return fail(c, "There are links in that folder, which another drive cannot hold. Copy it instead.");
  if (room(c, to, s.size) || part(c, tmp, to) || real(t, tmp)) return -1;
  c->of = s.size * (move ? 2 : 1);
  int bad = 0;
  for (int turn = 0; turn <= move && !bad; turn++) {
    copying k = {c, tmp, turn};
    if (S_ISDIR(st.st_mode)) {
      if (!turn && mkdir(t, 0777)) return failno(c, "make", tmp);
      bad = each(c, p, cut_of(p), 0, copy_one, &k);
    } else {
      const char *name = strrchr(from, '/') + 1;
      bad = turn ? same_file(c, from, tmp, name) : copy_file(c, from, tmp, name, &st);
    }
  }
  if (!bad && rename(t, b)) bad = failno(c, "write", to);
  if (bad) {
    conn quiet = {.fd = -1};
    remove_tree(&quiet, tmp);
    return -1;
  }
  if (move) {
    sync(), sleep(1), sync(); /* the new one has to be on the drive before the old one goes */
    c->of = c->at = 0;
    conn quiet = {.fd = -1};
    if (remove_tree(&quiet, from)) return fail(c, "The copy is complete, but the old one could not be deleted: %s", quiet.why);
  }
  return s.other ? fail(c, "It was copied, except for %llu links.", (unsigned long long)s.other) : 0;
}
