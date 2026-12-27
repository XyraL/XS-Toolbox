/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Unpacks a zip file into a new folder. */
#include "helper.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

typedef struct {
  char name[MAXPATH];
  uint32_t crc;
  uint64_t packed, size, at;
  int method, dir, skip;
} entry;
typedef struct {
  conn *c;
  int in, out;
  uint64_t left, room, done;
  uint32_t crc;
  const char *name;
  int stop, more;
} job;

static uint64_t le(const uint8_t *p, int n) {
  uint64_t v = 0;
  while (n--) v = v << 8 | p[n];
  return v;
}
static int read_at(int fd, void *b, size_t n, uint64_t at) {
  for (char *p = b; n;) {
    ssize_t k = pread(fd, p, n, (off_t)at);
    if (k < 0 && errno == EINTR) continue;
    if (k <= 0) return -1;
    p += k, at += (uint64_t)k, n -= (size_t)k;
  }
  return 0;
}

/* Turns a name from the archive into one that stays inside the new folder. */
static int safe_name(char *out, const uint8_t *in, size_t n, int *dir) {
  size_t o = 0;
  *dir = n && (in[n - 1] == '/' || in[n - 1] == '\\');
  if (!n || n >= MAXPATH - 300) return -1;
  for (size_t i = 0; i < n;) {
    size_t k = i;
    while (k < n && in[k] != '/' && in[k] != '\\') {
      if (in[k] < 32) return -1;
      k++;
    }
    size_t l = k - i;
    if ((l == 2 && in[i] == '.' && in[i + 1] == '.') || l > 240) return -1;
    if (l && !(l == 1 && in[i] == '.')) {
      if (o) out[o++] = '/';
      memcpy(out + o, in + i, l), o += l;
    }
    i = k + 1;
  }
  out[o] = 0;
  return o || *dir ? 0 : -1;
}

/* One line of the list at the end of the archive. Moves *p behind it. */
static int next(const uint8_t **p, const uint8_t *end, entry *e, uint64_t shift, uint64_t size) {
  const uint8_t *h = *p;
  if (end - h < 46 || le(h, 4) != 0x02014b50) return -1;
  size_t n = le(h + 28, 2), x = le(h + 30, 2), m = le(h + 32, 2);
  if ((size_t)(end - h) < 46 + n + x + m) return -1;
  e->method = (int)le(h + 10, 2), e->crc = (uint32_t)le(h + 16, 4);
  e->packed = le(h + 20, 4), e->size = le(h + 24, 4), e->at = le(h + 42, 4);
  int flags = (int)le(h + 8, 2);
  uint32_t mode = le(h + 5, 1) == 3 ? (uint32_t)le(h + 38, 4) >> 16 : 0;
  const uint8_t *q = h + 46 + n, *qe = q + x;
  while (qe - q >= 4) {
    size_t id = le(q, 2), l = le(q + 2, 2);
    q += 4;
    if ((size_t)(qe - q) < l) break;
    if (id == 1) {
      const uint8_t *z = q, *ze = q + l;
      if (e->size == 0xffffffff && ze - z >= 8) e->size = le(z, 8), z += 8;
      if (e->packed == 0xffffffff && ze - z >= 8) e->packed = le(z, 8), z += 8;
      if (e->at == 0xffffffff && ze - z >= 8) e->at = le(z, 8);
    }
    q += l;
  }
  *p = h + 46 + n + x + m;
  if (safe_name(e->name, h + 46, n, &e->dir)) return -2;
  e->skip = (mode & 0170000) == 0120000; /* a link */
  if (flags & 1) return -3;
  if (!e->dir && !e->skip && e->method != 0 && e->method != 8) return -4;
  e->at += shift;
  if (e->at > size || e->packed > size - e->at) return -1;
  return 0;
}

static int bring(void *v, uint8_t *b, size_t n) {
  job *j = v;
  if (n > j->left) n = (size_t)j->left;
  if (!n) return 0;
  ssize_t k = read(j->in, b, n);
  if (k <= 0) return failno(j->c, "read", j->name), -1;
  j->left -= (uint64_t)k;
  return (int)k;
}
static int put(void *v, const uint8_t *b, size_t n) {
  job *j = v;
  if (n > j->room - j->done) return j->more = 1;
  if (write_all(j->out, b, n)) return failno(j->c, "write", j->name), j->stop = 1;
  j->crc = crc32_of(j->crc, b, n), j->done += n;
  return j->stop = step(j->c, n, j->name) != 0;
}

static int one(conn *c, int in, const entry *e, const char *dir) {
  char p[MAXPATH], r[MAXPATH * 2];
  uint8_t h[30], *b;
  struct stat st;
  if (e->skip) return 0;
  if (!e->name[0]) return 0;
  if (snprintf(p, sizeof p, "%s/%s", dir, e->name) >= (int)sizeof p || real(r, p)) return fail(c, "A path in there is too long.");
  if (e->dir) return f_mkdirs(c, p);
  char *s = strrchr(p, '/');
  *s = 0;
  if (f_mkdirs(c, p)) return -1;
  *s = '/';
  if (!lstat(r, &st)) return fail(c, "The archive has two files called %s.", e->name);
  if (read_at(in, h, 30, e->at) || le(h, 4) != 0x04034b50) return fail(c, "The archive is damaged at %s.", e->name);
  if (lseek(in, (off_t)(e->at + 30 + le(h + 26, 2) + le(h + 28, 2)), SEEK_SET) < 0) return failno(c, "read", e->name);
  job j = {.c = c, .in = in, .left = e->packed, .room = e->size, .name = e->name};
  if ((j.out = open(r, O_WRONLY | O_CREAT | O_EXCL, 0777)) < 0) return failno(c, "write", p);
  int bad = 0;
  c->why[0] = 0;
  if (e->method == 8) bad = inflate_all(bring, put, &j);
  else if (!(b = malloc(1 << 20))) bad = -3;
  else {
    for (int n; !bad && (n = bring(&j, b, 1 << 20));) bad = n < 0 ? -1 : put(&j, b, (size_t)n) ? -2 : 0;
    free(b);
  }
  if (close(j.out) && !bad) bad = failno(c, "write", p);
  if (bad == -3) return fail(c, "The PS5 has no memory left for this.");
  if (bad && c->why[0] && !j.more) return -1;
  if (bad || j.done != e->size || j.crc != e->crc) return fail(c, "The archive is damaged at %s.", e->name);
  return 0;
}

static int end_of(int fd, uint64_t size, uint64_t *at, uint64_t *len, uint64_t *count, uint64_t *shift) {
  size_t n = size < 65557 ? (size_t)size : 65557;
  uint8_t *b = malloc(n + 1), z[56];
  int64_t i = b && n >= 22 && !read_at(fd, b, n, size - n) ? (int64_t)n - 22 : -1;
  while (i >= 0 && !(le(b + i, 4) == 0x06054b50 && (size_t)i + 22 + le(b + i + 20, 2) <= n)) i--;
  if (i < 0) return free(b), -1;
  uint64_t pos = size - n + (uint64_t)i;
  *count = le(b + i + 10, 2), *len = le(b + i + 12, 4), *at = le(b + i + 16, 4);
  int many = (int)le(b + i + 4, 2);
  if (pos >= 20 && !read_at(fd, z, 20, pos - 20) && le(z, 4) == 0x07064b50) {
    uint64_t where = le(z + 8, 8);
    /* Something may have been put in front of the archive, so it is also looked for right before this. */
    if (where > size || size - where < 56 || read_at(fd, z, 56, where) || le(z, 4) != 0x06064b50) where = pos - 76;
    if (pos >= 76 && !read_at(fd, z, 56, where) && le(z, 4) == 0x06064b50) *count = le(z + 32, 8), *len = le(z + 40, 8), *at = le(z + 48, 8), pos = where, many = 0;
  }
  free(b);
  if (many && many != 0xffff) return -2;
  if (*len > pos || *at > pos - *len) return -1;
  *shift = pos - *len - *at, *at += *shift;
  return 0;
}

int f_unzip(conn *c, const char *from, const char *to) {
  char a[MAXPATH * 2], b[MAXPATH * 2], t[MAXPATH * 2], tmp[MAXPATH], last[MAXPATH], top[MAXPATH] = "";
  struct stat st;
  uint64_t at = 0, len = 0, count = 0, shift = 0, all = 0;
  int single = 1, skipped = 0;
  if (may_write(c, to)) return -1;
  if (real(a, from) || real(b, to) || snprintf(tmp, sizeof tmp, "%s.%x.xspart", to, (unsigned)now_ms()) >= (int)sizeof tmp - 8 || real(t, tmp)) return fail(c, "That path is too long.");
  if (!lstat(b, &st)) return fail(c, "%s is already there, so nothing was changed.", to);
  int fd = open(a, O_RDONLY | O_NONBLOCK);
  if (fd < 0) return failno(c, "read", from);
  if (fstat(fd, &st) || !S_ISREG(st.st_mode)) return close(fd), fail(c, "%s is not a file.", from);
  uint64_t size = (uint64_t)st.st_size;
  int r = end_of(fd, size, &at, &len, &count, &shift);
  if (r) return close(fd), fail(c, r == -2 ? "This archive is split into parts, which cannot be unpacked here." : "This is not a zip file, or it is damaged.");
  uint8_t *list = len <= 512u << 20 ? malloc(len + 1) : NULL;
  entry *e = malloc(sizeof *e);
  int bad = 0;
  if (!list || !e) bad = fail(c, "The PS5 has no memory left for this.");
  else if (read_at(fd, list, len, at)) bad = failno(c, "read", from);
  /* All of it is checked before the first file is written. */
  for (int turn = 0; turn < 2 && !bad; turn++) {
    const uint8_t *p = list;
    if (turn && (room(c, to, all) || f_mkdirs(c, tmp))) bad = -1;
    c->of = all;
    for (uint64_t i = 0; i < count && !bad; i++) {
      r = next(&p, list + len, e, shift, size);
      if (r) bad = fail(c, r == -2 ? "The archive has a file name that is not safe, so nothing was unpacked." : r == -3 ? "The archive has a password, which cannot be used here." : r == -4 ? "%s is packed in a way that is not supported. Unpack the archive on your PC." : "This zip file is damaged.", e->name);
      else if (turn) bad = one(c, fd, e, tmp);
      else {
        size_t k = strcspn(e->name, "/");
        if (!e->dir && !e->skip) {
          if (e->size > UINT64_MAX / 2 - all) bad = fail(c, "This zip file is damaged.");
          else all += e->size;
        }
        skipped += e->skip;
        if (!e->name[0]) continue;
        if (!top[0]) memcpy(top, e->name, k), top[k] = 0;
        if (strncmp(top, e->name, k) || top[k] || (!e->name[k] && !e->dir)) single = 0;
      }
    }
  }
  /* An archive that holds one folder becomes that folder, and not a folder in a folder. */
  snprintf(last, sizeof last, "%s", to);
  if (!bad && single && top[0]) {
    char x[MAXPATH * 2];
    size_t cut = (size_t)(strrchr(to, '/') - to) + 1;
    if (snprintf(last, sizeof last, "%.*s%s", (int)cut, to, top) < (int)sizeof last && !real(b, last) && lstat(b, &st) && strlen(t) + strlen(top) + 2 < sizeof x) {
      sprintf(x, "%s/%s", t, top);
      if (rename(x, b)) bad = failno(c, "write", last);
      else rmdir(t);
    } else snprintf(last, sizeof last, "%s", to), real(b, to), single = 0;
  } else single = 0;
  if (!bad && !single && rename(t, b)) bad = failno(c, "write", to);
  free(list), free(e), close(fd);
  if (bad) {
    conn quiet = {.fd = -1};
    if (!lstat(t, &st)) remove_tree(&quiet, tmp);
    return -1;
  }
  char say[MAXPATH + 40];
  int n = snprintf(say, sizeof say, "%d\n%s", skipped, last);
  return reply(c, OK, say, (uint64_t)n) ? -2 : 1;
}
