/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Answers as JSON, and the names of games. */
#include "helper.h"
#include <fcntl.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int grow(out *o, size_t more) {
  if (o->bad) return -1;
  if (o->n + more + 1 <= o->have) return 0;
  size_t want = (o->n + more + 1) * 2 + 1024;
  char *b = want < 64u << 20 ? realloc(o->b, want) : NULL;
  if (!b) return o->bad = 1, -1;
  return o->b = b, o->have = want, 0;
}
void add(out *o, const char *fmt, ...) {
  va_list a, b;
  va_start(a, fmt), va_copy(b, a);
  int n = vsnprintf(NULL, 0, fmt, a);
  if (n >= 0 && !grow(o, (size_t)n)) vsnprintf(o->b + o->n, (size_t)n + 1, fmt, b), o->n += (size_t)n;
  va_end(a), va_end(b);
}

/* How many bytes the character at s has, or 0 when it is not proper UTF-8. */
static int utf8(const uint8_t *s) {
  if (s[0] < 0x80) return 1;
  int n = s[0] >= 0xc2 && s[0] < 0xe0 ? 2 : (s[0] & 0xf0) == 0xe0 ? 3 : s[0] >= 0xf0 && s[0] < 0xf5 ? 4 : 0;
  for (int i = 1; i < n; i++) if ((s[i] & 0xc0) != 0x80) return 0;
  if ((s[0] == 0xe0 && s[1] < 0xa0) || (s[0] == 0xed && s[1] > 0x9f) || (s[0] == 0xf0 && s[1] < 0x90) || (s[0] == 0xf4 && s[1] > 0x8f)) return 0;
  return n;
}
void add_text(out *o, const char *s) {
  if (grow(o, strlen(s) * 6 + 2)) return;
  char *p = o->b + o->n;
  *p++ = '"';
  for (const uint8_t *q = (const uint8_t *)s; *q;) {
    int n = utf8(q);
    if (*q == '"' || *q == '\\') *p++ = '\\', *p++ = (char)*q++;
    else if (*q < 32 || *q == 127 || !n) p += sprintf(p, "\\u%04x", n ? *q : 0xfffd), q++;
    else memcpy(p, q, (size_t)n), p += n, q += n;
  }
  *p++ = '"', *p = 0, o->n = (size_t)(p - o->b);
}

/* One line without odd characters, cut between two characters when it is too long. */
int tidy(conn *c, char *to, size_t n, const char *from) {
  size_t k = 0;
  for (const uint8_t *s = (const uint8_t *)from; *s;) {
    int l = utf8(s);
    if (!l) return fail(c, "That name has characters that can't be used.");
    if (*s < 32 || *s == 127) l = 1;
    if (k + (size_t)l >= n) break;
    if (*s <= 32 || *s == 127) {
      if (k && to[k - 1] != ' ') to[k++] = ' ';
    } else memcpy(to + k, s, (size_t)l), k += (size_t)l;
    s += l;
  }
  while (k && to[k - 1] == ' ') k--;
  to[k] = 0;
  return k ? 0 : fail(c, "Give it a name.");
}

int read_small(const char *path, char *b, size_t n) {
  char r[MAXPATH * 2];
  int fd = real(r, path) ? -1 : open(r, O_RDONLY | O_NONBLOCK | O_NOFOLLOW);
  size_t k = 0;
  if (fd < 0) return -1;
  for (ssize_t m; k < n - 1 && (m = read(fd, b + k, n - 1 - k)) > 0;) k += (size_t)m;
  close(fd), b[k] = 0;
  return (int)k;
}

/* ── The name of a game ── */

/* The text behind "key": from p on, still written the way JSON writes it. NULL when there is none or it is odd. */
static char *behind(char *p, const char *key, char keep[400]) {
  char k[80];
  snprintf(k, sizeof k, "\"%s\"", key);
  if (!p || !(p = strstr(p, k))) return NULL;
  p += strlen(k), p += strspn(p, " \t\r\n");
  if (*p++ != ':') return NULL;
  p += strspn(p, " \t\r\n");
  if (*p == '{') return keep[0] = 0, p;
  if (*p++ != '"') return NULL;
  size_t n = 0;
  while (*p != '"') {
    int l = *p == '\\' ? (p[1] == 'u' && strspn(p + 2, "0123456789abcdefABCDEF") >= 4 ? 6 : p[1] && strchr("\"\\/bfnrt", p[1]) ? 2 : 0) : (uint8_t)*p < 32 ? 0 : utf8((uint8_t *)p);
    if (!l || n + (size_t)l >= 400) return NULL;
    memcpy(keep + n, p, (size_t)l), n += (size_t)l, p += l;
  }
  return keep[n] = 0, p;
}
static uint32_t le(const char *b, int n) {
  uint32_t v = 0;
  for (int i = 0; i < n; i++) v |= (uint32_t)(uint8_t)b[i] << (8 * i);
  return v;
}
int add_game(out *o, const char *title) {
  char p[120], name[400] = "", version[400] = "", lang[400] = "";
  enum { MOST = 1 << 20 };
  char *b = malloc(MOST), *l;
  int found = 0;
  if (!b) return 0;
  snprintf(p, sizeof p, "/user/appmeta/%s/param.json", title);
  if (read_small(p, b, MOST) > 0) {
    found = 1;
    if (!behind(b, "contentVersion", version)) version[0] = 0;
    char *all = strstr(b, "\"localizedParameters\"");
    static const char *const first[] = {"en-US", "en-GB"};
    for (int i = 0; i < 2 && !name[0]; i++) if ((l = behind(all, first[i], lang)) && *l == '{' && !behind(l, "titleName", name)) name[0] = 0;
    if (!name[0] && behind(all, "defaultLanguage", lang) && lang[0] && strlen(lang) < 20) {
      char which[20];
      strcpy(which, lang);
      /* The first time the language is named is as the value above, so the search goes on behind it. */
      for (l = all; (l = strstr(l, which)); l += strlen(which)) {
        char *q = l - 1;
        if (*q != '"' || !(l = behind(q, which, lang)) || *l != '{') { l = q + 1; continue; }
        if (!behind(l, "titleName", name)) name[0] = 0;
        break;
      }
    }
    if (name[0]) add(o, ",\"name\":\"%s\"", name);
    if (version[0]) add(o, ",\"version\":\"%s\"", version);
  } else {
    snprintf(p, sizeof p, "/user/appmeta/%s/param.sfo", title);
    int n = read_small(p, b, MOST);
    if (n > 20 && le(b, 4) == 0x46535000) {
      uint32_t keys = le(b + 8, 4), data = le(b + 12, 4), count = le(b + 16, 4);
      found = 1;
      for (uint32_t i = 0; i < count && 36 + i * 16 <= (uint32_t)n; i++) {
        const char *e = b + 20 + i * 16;
        uint64_t k = (uint64_t)keys + le(e, 2), d = (uint64_t)data + le(e + 12, 4), len = le(e + 4, 4);
        if (le(e + 2, 2) != 0x0204 || k + 8 >= (uint64_t)n || d + len > (uint64_t)n || !len || len > 390) continue;
        char *to = !strcmp(b + k, "TITLE") ? name : !strcmp(b + k, "APP_VER") ? version : NULL;
        if (to) memcpy(to, b + d, len), to[len] = 0;
      }
      if (name[0]) add(o, ",\"name\":"), add_text(o, name);
      if (version[0]) add(o, ",\"version\":"), add_text(o, version);
    }
  }
  free(b);
  return found;
}
