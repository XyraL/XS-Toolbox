/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Unpacks deflate data (RFC 1951), and the CRC-32 of zip files. */
#include "helper.h"
#include <pthread.h>
#include <stdlib.h>
#include <string.h>

enum { FAST = 10, WINDOW = 32768, ROOM = 1 << 18, INPUT = 1 << 16 };
typedef struct { uint16_t fast[1 << FAST], count[16], symbol[288]; } codes;
typedef struct {
  more_in in;
  more_out out;
  void *who;
  uint64_t bits;
  int have, end, over, bad; /* over: made-up bytes after the end */
  size_t ip, in_n, pos, sent;
  codes len, dist;
  uint8_t ib[INPUT], ob[WINDOW + ROOM];
} state;

static void fill(state *s) {
  while (s->have <= 56) {
    if (s->ip == s->in_n && !s->end) {
      int n = s->in(s->who, s->ib, INPUT);
      if (n < 0) s->bad = 1;
      if (n <= 0) s->end = 1, n = 0;
      s->ip = 0, s->in_n = (size_t)n;
    }
    uint64_t b = 0;
    if (s->ip < s->in_n) b = s->ib[s->ip++];
    else s->over++;
    s->bits |= b << s->have, s->have += 8;
  }
}
/* True once bits were used that were never there. */
static int past(state *s) { return s->bad || s->over * 8 > s->have; }
static uint32_t take(state *s, int n) {
  if (s->have < n) fill(s);
  uint32_t v = (uint32_t)(s->bits & ((1u << n) - 1));
  s->bits >>= n, s->have -= n;
  return v;
}

static int flush(state *s) {
  if (s->pos > s->sent && s->out(s->who, s->ob + s->sent, s->pos - s->sent)) return -2;
  if (s->pos > WINDOW) memmove(s->ob, s->ob + s->pos - WINDOW, WINDOW), s->pos = WINDOW;
  s->sent = s->pos;
  return 0;
}

static int build(codes *h, const uint8_t *lens, int n) {
  uint16_t offs[16], next[16];
  memset(h, 0, sizeof *h);
  for (int i = 0; i < n; i++) h->count[lens[i]]++;
  int used = n - h->count[0], left = 1;
  h->count[0] = 0;
  for (int i = 1; i < 16; i++) {
    left = left * 2 - h->count[i];
    if (left < 0) return -1;
  }
  /* A set with gaps is only allowed when it has one code of one bit, or none at all. */
  if (left > 0 && !(used == 0 || (used == 1 && h->count[1] == 1))) return -1;
  offs[1] = 0;
  int code = 0;
  for (int i = 1; i < 16; i++) {
    next[i] = (uint16_t)code;
    code = (code + h->count[i]) << 1;
    if (i < 15) offs[i + 1] = offs[i] + h->count[i];
  }
  for (int i = 0; i < n; i++) {
    int l = lens[i];
    if (!l) continue;
    h->symbol[offs[l]++] = (uint16_t)i;
    int v = next[l]++, r = 0;
    if (l > FAST) continue;
    for (int k = 0; k < l; k++) r |= (v >> k & 1) << (l - 1 - k);
    for (; r < 1 << FAST; r += 1 << l) h->fast[r] = (uint16_t)(i << 4 | l);
  }
  return 0;
}

static int decode(state *s, const codes *h) {
  if (s->have < 15) fill(s);
  int e = h->fast[s->bits & ((1 << FAST) - 1)];
  if (e) {
    s->bits >>= e & 15, s->have -= e & 15;
    return e >> 4;
  }
  int code = 0, first = 0, index = 0;
  for (int l = 1; l < 16; l++) {
    code |= (int)(s->bits >> (l - 1) & 1);
    int n = h->count[l];
    if (code - n < first) {
      s->bits >>= l, s->have -= l;
      return h->symbol[index + code - first];
    }
    index += n, first = (first + n) << 1, code <<= 1;
  }
  return -1;
}

static int packed(state *s) {
  static const uint16_t lb[29] = {3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258};
  static const uint8_t le[29] = {0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
  static const uint16_t db[30] = {1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577};
  static const uint8_t de[30] = {0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};
  for (;;) {
    if (sizeof s->ob - s->pos < 258) {
      int r = flush(s);
      if (r) return r;
    }
    int v = decode(s, &s->len);
    if (v < 0 || past(s)) return -1;
    if (v < 256) {
      s->ob[s->pos++] = (uint8_t)v;
      continue;
    }
    if (v == 256) return 0;
    if ((v -= 257) >= 29) return -1;
    size_t n = lb[v] + take(s, le[v]);
    int d = decode(s, &s->dist);
    if (d < 0 || d >= 30) return -1;
    size_t back = db[d] + take(s, de[d]);
    if (past(s) || back > s->pos) return -1;
    uint8_t *to = s->ob + s->pos, *from = to - back;
    s->pos += n;
    if (back >= n) memcpy(to, from, n);
    else while (n--) *to++ = *from++;
  }
}

static int tables(state *s) {
  static const uint8_t order[19] = {16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15};
  uint8_t l[320] = {0};
  int nl = (int)take(s, 5) + 257, nd = (int)take(s, 5) + 1, nc = (int)take(s, 4) + 4, i = 0;
  if (nl > 286 || nd > 30) return -1;
  for (; i < nc; i++) l[order[i]] = (uint8_t)take(s, 3);
  if (build(&s->len, l, 19)) return -1;
  memset(l, 0, sizeof l);
  for (i = 0; i < nl + nd;) {
    int v = decode(s, &s->len), n, was = 0;
    if (v < 0 || past(s)) return -1;
    if (v < 16) {
      l[i++] = (uint8_t)v;
      continue;
    }
    if (v == 16) {
      if (!i) return -1;
      was = l[i - 1], n = 3 + (int)take(s, 2);
    } else n = v == 17 ? 3 + (int)take(s, 3) : 11 + (int)take(s, 7);
    if (i + n > nl + nd) return -1;
    while (n--) l[i++] = (uint8_t)was;
  }
  if (past(s) || !l[256]) return -1;
  return build(&s->len, l, nl) || build(&s->dist, l + nl, nd) ? -1 : 0;
}

static int run(state *s) {
  for (int last = 0; !last;) {
    last = (int)take(s, 1);
    int kind = (int)take(s, 2), r = 0;
    if (past(s)) return -1;
    if (kind == 0) {
      take(s, s->have & 7);
      uint32_t n = take(s, 16), m = take(s, 16);
      if (past(s) || (n ^ m) != 0xffff) return -1;
      while (n) {
        if (sizeof s->ob - s->pos < 258 && (r = flush(s))) return r;
        s->ob[s->pos++] = (uint8_t)take(s, 8), n--;
        if (past(s)) return -1;
      }
      continue;
    }
    if (kind == 1) {
      uint8_t l[288];
      for (int i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
      if (build(&s->len, l, 288)) return -1;
      memset(l, 5, 32);
      if (build(&s->dist, l, 32)) return -1;
    } else if (kind == 3 || tables(s)) return -1;
    if ((r = packed(s))) return r;
  }
  return flush(s);
}

int inflate_all(more_in in, more_out out, void *who) {
  state *s = malloc(sizeof *s);
  if (!s) return -3;
  memset(s, 0, offsetof(state, ib));
  s->in = in, s->out = out, s->who = who;
  int r = run(s);
  free(s);
  return r;
}

static uint32_t T[8][256];
static void crc_tables(void) {
  for (uint32_t i = 0; i < 256; i++) {
    uint32_t c = i;
    for (int k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >> 1 : c >> 1;
    T[0][i] = c;
  }
  for (int t = 1; t < 8; t++) for (int i = 0; i < 256; i++) T[t][i] = T[t - 1][i] >> 8 ^ T[0][T[t - 1][i] & 255];
}
uint32_t crc32_of(uint32_t crc, const uint8_t *b, size_t n) {
  static pthread_once_t once = PTHREAD_ONCE_INIT;
  pthread_once(&once, crc_tables);
  crc = ~crc;
  for (; n >= 8; b += 8, n -= 8) {
    uint32_t x, y;
    memcpy(&x, b, 4), memcpy(&y, b + 4, 4), x ^= crc;
    crc = T[7][x & 255] ^ T[6][x >> 8 & 255] ^ T[5][x >> 16 & 255] ^ T[4][x >> 24] ^ T[3][y & 255] ^ T[2][y >> 8 & 255] ^ T[1][y >> 16 & 255] ^ T[0][y >> 24];
  }
  while (n--) crc = crc >> 8 ^ T[0][(crc ^ *b++) & 255];
  return ~crc;
}
