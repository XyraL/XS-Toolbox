/* SPDX-License-Identifier: GPL-3.0-or-later */
/*
 * Several saves of one game, kept on the PS5. A save stays sealed here, so it only fits the user and the
 * console it came from. The PS5 has its own list with a line for every save file, and this never touches
 * that list. So nothing is deleted, and a file that the list does not know is not added either.
 */
#include "helper.h"
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#define HOME "/data/xyral/saves"
enum { MOST = 4000, AUTOS = 5, SLOTS = 100 };
static const char *const kinds[] = {"savedata_prospero", "savedata_prospero_meta/user", "savedata", "savedata_meta/user"};
static pthread_mutex_t one = PTHREAD_MUTEX_INITIALIZER;

int is_user(const char *s) { return strlen(s) == 8 && strspn(s, "0123456789abcdefABCDEF") == 8; }
int is_title(const char *s) {
  if (strlen(s) != 9) return 0;
  for (int i = 0; i < 9; i++) if (i < 4 ? !isupper((unsigned char)s[i]) : !isdigit((unsigned char)s[i])) return 0;
  return strncmp(s, "NPXS", 4) != 0;
}
static int is_id(const char *s) { return strlen(s) == 12 && strspn(s, "0123456789abcdef") == 12; }

/* ── The files of a save ── */

typedef struct { int kind; uint64_t size; int64_t time; char sha[65]; char rel[300]; } file; /* rel is below its kind */
typedef struct { file *f; int n, have; uint64_t size; int64_t newest; } files;
typedef struct { conn *c; files *l; int kind; } gather;

static int push(conn *c, files *l, const file *f) {
  if (l->n >= MOST) return fail(c, "This save has too many files.");
  if (l->n == l->have) {
    file *m = realloc(l->f, sizeof *m * (size_t)(l->have = l->have * 2 + 16));
    if (!m) return fail(c, "The PS5 has no memory left for this.");
    l->f = m;
  }
  l->f[l->n++] = *f, l->size += f->size;
  if (f->time > l->newest) l->newest = f->time;
  return 0;
}
static int is_half(const char *rel) { size_t n = strlen(rel); return n > 7 && !strcmp(rel + n - 7, ".xspart"); }
static int gather_one(void *v, const char *path, const char *rel, const struct stat *st, int after) {
  gather *g = v;
  if (after || S_ISDIR(st->st_mode) || is_half(rel)) return 0;
  if (!S_ISREG(st->st_mode)) return fail(g->c, "%s is a link, so this save was left alone.", path);
  file f = {.kind = g->kind, .size = (uint64_t)st->st_size, .time = st->st_mtime};
  if (strlen(rel) >= sizeof f.rel || strchr(rel, '\n')) return fail(g->c, "A file name in this save is too long.");
  strcpy(f.rel, rel);
  return push(g->c, g->l, &f);
}
static void where(char p[MAXPATH], const char *user, int kind, const char *title, const char *rel) {
  snprintf(p, MAXPATH, "/user/home/%s/%s/%s%s%s", user, kinds[kind], title, rel ? "/" : "", rel ? rel : "");
}
/* 0 when something that is not a link is there and is a folder */
static int no_folder(const char *path) {
  char r[MAXPATH * 2];
  struct stat st;
  return real(r, path) || lstat(r, &st) || !S_ISDIR(st.st_mode);
}
/* What the game has now. An empty list is no error. */
static int current(conn *c, const char *user, const char *title, files *l) {
  char p[MAXPATH];
  for (int k = 0; k < 4; k++) {
    gather g = {c, l, k};
    where(p, user, k, title, NULL);
    if (!no_folder(p) && each_in(c, p, gather_one, &g)) return -1;
  }
  return 0;
}
/* A save file that the PS5's own list has a line for. The PS5's backups of them are not on it. */
static int listed(const file *f) { return !(f->kind & 1) && !strncmp(f->rel, "sdimg_", 6) && strncmp(f->rel, "sdimg_sce_bu_", 13); }
static file *find(files *l, const file *f) {
  for (int i = 0; i < l->n; i++) if (l->f[i].kind == f->kind && !strcmp(l->f[i].rel, f->rel)) return &l->f[i];
  return NULL;
}

/* ── Slots ── */

typedef struct { char name[100]; int64_t made; int by_itself; files l; } slot_t;
static void slot_path(char p[MAXPATH], const char *user, const char *title, const char *id, const char *rest) {
  snprintf(p, MAXPATH, HOME "/%s-%s%s%s%s%s", user, title, id ? "/" : "", id ? id : "", rest ? "/" : "", rest ? rest : "");
}
static void in_slot(char p[MAXPATH], const char *user, const char *title, const char *id, const file *f) {
  char r[340];
  snprintf(r, sizeof r, "%s/%s", kinds[f->kind], f->rel), slot_path(p, user, title, id, r);
}
static int write_slot(conn *c, const char *dir, const slot_t *s) {
  char p[MAXPATH], r[MAXPATH * 2], t[MAXPATH * 2];
  out o = {0};
  add(&o, "XYRAL SAVE 1\nname %s\nmade %lld\nauto %d\n", s->name, (long long)s->made, s->by_itself);
  for (int i = 0; i < s->l.n; i++) add(&o, "f %s %llu %lld %s/%s\n", s->l.f[i].sha, (unsigned long long)s->l.f[i].size, (long long)s->l.f[i].time, kinds[s->l.f[i].kind], s->l.f[i].rel);
  add(&o, "end\n");
  if (o.bad || snprintf(p, sizeof p, "%s/slot.txt", dir) >= MAXPATH - 8 || real(r, p)) return free(o.b), fail(c, "The PS5 has no memory left for this.");
  snprintf(t, sizeof t, "%s.xspart", r);
  int fd = open(t, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0666), bad = fd < 0 || write_all(fd, o.b, o.n) || (fsync(fd) && errno != EINVAL);
  if (fd >= 0) bad |= close(fd) != 0;
  if (bad || rename(t, r)) bad = failno(c, "write", p), unlink(t);
  free(o.b);
  return bad ? -1 : 0;
}
static int read_slot(conn *c, const char *user, const char *title, const char *id, slot_t *s) {
  char p[MAXPATH], *b, *save = NULL;
  enum { ROOM = 2 << 20 };
  memset(s, 0, sizeof *s), slot_path(p, user, title, id, "slot.txt");
  if (!(b = malloc(ROOM))) return fail(c, "The PS5 has no memory left for this.");
  int n = read_small(p, b, ROOM), ended = 0, bad = n < 13 || strncmp(b, "XYRAL SAVE 1\n", 13);
  for (char *line = bad ? NULL : strtok_r(b + 13, "\n", &save); line && !bad && !ended; line = strtok_r(NULL, "\n", &save)) {
    if (!strncmp(line, "name ", 5)) snprintf(s->name, sizeof s->name, "%s", line + 5);
    else if (!strncmp(line, "made ", 5)) s->made = atoll(line + 5);
    else if (!strncmp(line, "auto ", 5)) s->by_itself = line[5] == '1';
    else if (!strcmp(line, "end")) ended = 1;
    else if (!strncmp(line, "f ", 2)) {
      file f = {.kind = -1};
      unsigned long long size = 0;
      long long t = 0;
      int at = 0;
      if (sscanf(line, "f %64[0-9a-f] %llu %lld %n", f.sha, &size, &t, &at) != 3 || !at || strlen(f.sha) != 64) bad = 1;
      else {
        /* The longer names come first in nobody's way: a kind is only taken with the slash behind it. */
        for (int k = 0; k < 4 && f.kind < 0; k++) {
          size_t m = strlen(kinds[k]);
          if (!strncmp(line + at, kinds[k], m) && line[at + (int)m] == '/') f.kind = k, at += (int)m + 1;
        }
        char whole[MAXPATH] = "/";
        f.size = size, f.time = t;
        bad = f.kind < 0 || !line[at] || strlen(line + at) >= sizeof f.rel || line[at] == '/';
        if (!bad) strcpy(f.rel, line + at), strcat(whole, f.rel), bad = clean(c, whole) || strcmp(whole + 1, f.rel) || push(c, &s->l, &f);
      }
    }
  }
  free(b);
  if (bad || !ended || !s->l.n || !s->name[0]) return free(s->l.f), s->l.f = NULL, s->l.n = 0, fail(c, "That slot is damaged, so it was left alone.");
  return 0;
}

/* The ids of the slots of one game, the newest first. They start with the time, so their names are in order. */
static int by_name(const void *a, const void *b) { return strcmp(b, a); }
static int slot_ids(const char *folder, char (**ids)[13]) {
  char p[MAXPATH], r[MAXPATH * 2];
  int n = 0, have = 0;
  *ids = NULL;
  snprintf(p, sizeof p, HOME "/%s", folder);
  DIR *d = real(r, p) ? NULL : opendir(r);
  for (struct dirent *e; d && (e = readdir(d));) {
    if (!is_id(e->d_name)) continue;
    if (n == have) {
      void *m = realloc(*ids, sizeof **ids * (size_t)(have = have * 2 + 8));
      if (!m) break;
      *ids = m;
    }
    memcpy((*ids)[n++], e->d_name, 13);
  }
  if (d) closedir(d);
  if (n) qsort(*ids, (size_t)n, sizeof **ids, by_name);
  return n;
}

/* ── Is the game closed? ── */

typedef struct { const char *title; int on; } looking;
static int look(void *v, int pid, const char *title, const char *name) {
  looking *l = v;
  (void)pid, (void)name;
  if (!strcmp(title, l->title)) l->on = 1;
  return 0;
}
static int closed(conn *c, const char *title) {
  looking l = {title, 0};
  if (sys_programs(look, &l)) return fail(c, "The PS5 does not say which games run, so the save was left alone.");
  return l.on ? fail(c, "Close the game first. Resting in the background counts as running too.") : 0;
}

/* ── Keeping one ── */

static int copy_in(conn *c, const char *user, const char *title, const char *name, int by_itself, char id[13]) {
  char half[13 + 8], p[MAXPATH], from[MAXPATH], to[MAXPATH], r[MAXPATH * 2], up[MAXPATH];
  slot_t s = {.by_itself = by_itself};
  files again = {0};
  struct stat st;
  struct timeval now;
  static atomic_uint turn;
  uint64_t at = c->at;
  snprintf(s.name, sizeof s.name, "%s", name);
  if (current(c, user, title, &s.l)) return free(s.l.f), -1;
  if (!s.l.n) return free(s.l.f), fail(c, "This game has no save for this user yet.");
  gettimeofday(&now, NULL), s.made = (int64_t)now.tv_sec * 1000 + now.tv_usec / 1000;
  snprintf(id, 13, "%011llx%x", (unsigned long long)s.made & 0xfffffffffffULL, atomic_fetch_add(&turn, 1) & 15);
  snprintf(half, sizeof half, "%s.xspart", id), slot_path(p, user, title, half, NULL);
  c->of += s.l.size * 3;
  int bad = room(c, HOME, s.l.size) || f_mkdirs(c, p);
  for (int i = 0; i < s.l.n && !bad; i++) {
    file *f = &s.l.f[i];
    uint8_t h[32];
    where(from, user, f->kind, title, f->rel), in_slot(to, user, title, half, f);
    snprintf(up, sizeof up, "%s", to), *strrchr(up, '/') = 0;
    if ((bad = f_mkdirs(c, up) || real(r, from))) break;
    if (lstat(r, &st) || (uint64_t)st.st_size != f->size) { bad = fail(c, "The save changed while it was copied. Close the game, then try again."); break; }
    conn quiet = {.fd = -1};
    bad = copy_file(c, from, to, f->rel, &st) || same_file(c, from, to, f->rel);
    if (!bad && f_hash(&quiet, to, h)) bad = fail(c, "%s", quiet.why);
    if (!bad) bad = step(c, f->size, f->rel);
    for (int k = 0; k < 32 && !bad; k++) sprintf(f->sha + k * 2, "%02x", h[k]);
  }
  /* A game that wrote meanwhile leaves other times or sizes behind. */
  if (!bad && !(bad = current(c, user, title, &again)))
    for (int i = 0; i < s.l.n && !bad; i++) {
      file *f = find(&again, &s.l.f[i]);
      if (again.n != s.l.n || !f || f->size != s.l.f[i].size || f->time != s.l.f[i].time) bad = fail(c, "The save changed while it was copied. Close the game, then try again.");
    }
  if (!bad) bad = write_slot(c, p, &s);
  if (!bad) {
    char a[MAXPATH * 2], b[MAXPATH * 2];
    slot_path(to, user, title, id, NULL);
    if (real(a, p) || real(b, to) || rename(a, b)) bad = failno(c, "write", to);
  }
  if (bad) {
    conn quiet = {.fd = -1};
    remove_tree(&quiet, p);
  } else c->at = at + s.l.size * 3;
  free(s.l.f), free(again.f);
  return bad ? -1 : 0;
}

/* Only the ones that were made by itself go away again. */
static void trim(const char *user, const char *title) {
  char folder[30], p[MAXPATH], (*ids)[13];
  conn quiet = {.fd = -1};
  snprintf(folder, sizeof folder, "%s-%s", user, title);
  int n = slot_ids(folder, &ids), autos = 0;
  for (int i = 0; i < n; i++) {
    slot_t s;
    if (read_slot(&quiet, user, title, ids[i], &s)) continue;
    free(s.l.f);
    if (s.by_itself && ++autos > AUTOS) slot_path(p, user, title, ids[i], NULL), remove_tree(&quiet, p);
  }
  free(ids);
}

static int start(conn *c, const char *user, const char *title, const char *id) {
  if (!is_user(user) || !is_title(title) || (id && !is_id(id))) return fail(c, "That is not a save the helper knows.");
  if (pthread_mutex_trylock(&one)) return fail(c, "Another save is being moved right now. Wait until it is done.");
  return 0;
}

int saves_keep(conn *c, const char *user, const char *title, const char *name, out *o) {
  char id[13], folder[30], n[sizeof(((slot_t *)0)->name)], (*ids)[13];
  if (tidy(c, n, sizeof n, name) || start(c, user, title, NULL)) return -1;
  snprintf(folder, sizeof folder, "%s-%s", user, title);
  int have = slot_ids(folder, &ids), bad = have >= SLOTS ? fail(c, "This game has %d slots already. Delete some first.", have) : closed(c, title) || copy_in(c, user, title, n, 0, id);
  free(ids), sync(), pthread_mutex_unlock(&one);
  if (!bad) add(o, "{\"id\":\"%s\"}", id);
  return bad ? -1 : 0;
}

/* ── Putting one back ── */

static void sweep_name(char p[MAXPATH], const char *user, const char *title, const file *f) {
  where(p, user, f->kind, title, f->rel), strncat(p, ".xspart", MAXPATH - strlen(p) - 1);
}
int saves_load(conn *c, const char *user, const char *title, const char *id, out *o) {
  char p[MAXPATH], q[MAXPATH], a[MAXPATH * 2], b[MAXPATH * 2], safe[13] = "", name[100], missing[200] = "";
  slot_t s;
  files now = {0};
  int bad, stay = 0, lack = 0, moved = 0;
  if (start(c, user, title, id)) return -1;
  if ((bad = closed(c, title) || read_slot(c, user, title, id, &s))) return pthread_mutex_unlock(&one), -1;
  if (!(bad = current(c, user, title, &now)) && !now.n) bad = fail(c, "The PS5 has no save for this game and user right now. Start the game, let it save once, close it, then try again.");
  for (int i = 0; i < s.l.n && !bad; i++)
    if (listed(&s.l.f[i]) && !find(&now, &s.l.f[i])) {
      size_t n = strlen(missing);
      if (lack++ < 3) snprintf(missing + n, sizeof missing - n, "%s%.40s", n ? ", " : "", s.l.f[i].rel + 6);
    }
  if (lack) bad = fail(c, "This slot has %d save file%s that the PS5 does not have now (%s%s). Save in the same places in the game first, then try again. Nothing was changed.", lack, lack == 1 ? "" : "s", missing, lack > 3 ? ", …" : "");
  for (int i = 0; i < now.n && !bad; i++) stay += listed(&now.f[i]) && !find(&s.l, &now.f[i]);
  c->of = s.l.size * 2;

  /* 1. The slot has to be what it was. */
  for (int i = 0; i < s.l.n && !bad; i++) {
    uint8_t h[32];
    char x[65];
    conn quiet = {.fd = -1};
    in_slot(p, user, title, id, &s.l.f[i]);
    if (f_hash(&quiet, p, h)) { bad = fail(c, "That slot is damaged, so nothing was changed."); break; }
    for (int k = 0; k < 32; k++) sprintf(x + k * 2, "%02x", h[k]);
    bad = strcmp(x, s.l.f[i].sha) ? fail(c, "That slot is damaged, so nothing was changed.") : step(c, s.l.f[i].size, s.l.f[i].rel);
  }
  /* 2. What is there now goes into a slot of its own. */
  if (!bad) {
    snprintf(name, sizeof name, "Before \"%.80s\"", s.name);
    conn odd = {.fd = -1};
    char tidied[100];
    bad = copy_in(c, user, title, tidy(&odd, tidied, sizeof tidied, name) ? "Before a load" : tidied, 1, safe);
  }
  /* 3. The new files are made next to the old ones. */
  int made = 0;
  if (!bad) {
    where(p, user, s.l.f[0].kind, title, NULL), bad = room(c, p, s.l.size);
    for (; made < s.l.n && !bad; made++) {
      file *f = &s.l.f[made];
      struct stat st, was;
      in_slot(p, user, title, id, f), sweep_name(q, user, title, f);
      char dir[MAXPATH], top[MAXPATH];
      where(top, user, f->kind, title, NULL), snprintf(dir, sizeof dir, "%s", q), *strrchr(dir, '/') = 0;
      if (no_folder(top)) { bad = fail(c, "The PS5 has no folder for a part of this save. Save once in the game, then try again."); break; }
      if (real(b, dir) || (mkdir(b, 0777) && errno != EEXIST) || no_folder(dir)) { bad = failno(c, "make", dir); break; }
      if (real(a, q) || real(b, p)) { bad = fail(c, "That path is too long."); break; }
      unlink(a); /* a half one from a power cut */
      if (lstat(b, &st)) { bad = failno(c, "read", p); break; }
      if ((bad = copy_file(c, p, q, f->rel, &st) || same_file(c, p, q, f->rel))) { made++; break; }
      /* The same owner and rights as the file it replaces, or as its folder. */
      where(p, user, f->kind, title, f->rel);
      int old = !real(b, p) && !lstat(b, &was);
      if (old && !S_ISREG(was.st_mode)) bad = fail(c, "%s is not a file, so nothing was changed.", p);
      else if (old || (!real(b, dir) && !lstat(b, &was))) {
        if (chown(a, was.st_uid, was.st_gid) || chmod(a, was.st_mode & (old ? 07777 : 0666))) bad = failno(c, "change", q);
      }
    }
  }
  /* 4. The game may have been started meanwhile. */
  if (!bad) sync(), bad = closed(c, title);
  /* 5. Now they change places. */
  for (; moved < s.l.n && !bad; moved++) {
    sweep_name(q, user, title, &s.l.f[moved]), where(p, user, s.l.f[moved].kind, title, s.l.f[moved].rel);
    if (real(a, q) || real(b, p) || rename(a, b)) { bad = failno(c, "write", p); break; }
  }
  for (int i = moved; i < made && i < s.l.n; i++) {
    sweep_name(q, user, title, &s.l.f[i]);
    if (!real(a, q)) unlink(a);
  }
  sync();
  if (bad && moved) {
    char why[200];
    snprintf(why, sizeof why, "%s", c->why);
    fail(c, "%.180s The save may be half replaced. The one from before is in the newest slot, so load that one.", why);
  }
  if (!bad) trim(user, title), add(o, "{\"kept\":\"%s\",\"stay\":%d}", safe, stay);
  free(s.l.f), free(now.f), pthread_mutex_unlock(&one);
  return bad ? -1 : 0;
}

int saves_rename(conn *c, const char *user, const char *title, const char *id, const char *name) {
  char n[sizeof(((slot_t *)0)->name)], p[MAXPATH];
  slot_t s;
  if (tidy(c, n, sizeof n, name) || start(c, user, title, id)) return -1;
  int bad = read_slot(c, user, title, id, &s);
  /* One that got a name is meant to stay. */
  if (!bad) strcpy(s.name, n), s.by_itself = 0, slot_path(p, user, title, id, NULL), bad = write_slot(c, p, &s), free(s.l.f);
  pthread_mutex_unlock(&one);
  return bad ? -1 : 0;
}
int saves_delete(conn *c, const char *user, const char *title, const char *id) {
  char p[MAXPATH];
  if (start(c, user, title, id)) return -1;
  slot_path(p, user, title, id, NULL);
  int bad = no_folder(p) ? fail(c, "That slot is gone already.") : remove_tree(c, p);
  pthread_mutex_unlock(&one);
  return bad ? -1 : 0;
}

/* ── The list ── */

/* The same files with the same sizes and times: that is how a slot looks right after it was kept or loaded. */
static int in_use(files *now, files *l) {
  int same = 0, all = 0;
  for (int i = 0; i < now->n; i++) all += listed(&now->f[i]);
  for (int i = 0; i < l->n; i++) {
    if (!listed(&l->f[i])) continue;
    file *f = find(now, &l->f[i]);
    if (!f || f->size != l->f[i].size || f->time != l->f[i].time) return 0;
    same++;
  }
  return same > 0 && same == all;
}
static int list_slots(out *l, int before, const char *user, const char *title, files *now) {
  char folder[30], (*ids)[13];
  conn quiet = {.fd = -1};
  snprintf(folder, sizeof folder, "%s-%s", user, title);
  int n = slot_ids(folder, &ids), used = 0;
  for (int i = 0; i < n; i++) {
    slot_t s;
    add(l, "%s{\"id\":\"%s\",\"user\":\"%s\",\"title\":\"%s\"", before + i ? "," : "", ids[i], user, title);
    if (read_slot(&quiet, user, title, ids[i], &s)) { add(l, ",\"damaged\":true}"); continue; }
    int is_now = now && !used && in_use(now, &s.l);
    used |= is_now;
    add(l, ",\"size\":%llu,\"made\":%lld,\"auto\":%s,\"now\":%s,\"name\":", (unsigned long long)s.l.size, (long long)s.made, s.by_itself ? "true" : "false", is_now ? "true" : "false");
    add_text(l, s.name), add(l, "}"), free(s.l.f);
  }
  free(ids);
  return n;
}
/* Slots of a game whose save is gone are still shown, so nobody thinks they are lost. */
static int is_there(const char *user, const char *title) {
  files now = {0};
  conn quiet = {.fd = -1};
  int n = current(&quiet, user, title, &now) ? 0 : now.n;
  free(now.f);
  return n;
}
int saves_list(conn *c, out *o) {
  char p[MAXPATH], r[MAXPATH * 2], name[64];
  int users = 0, saves = 0, slots = 0;
  out u = {0}, s = {0}, l = {0};
  DIR *d = real(r, "/user/home") ? NULL : opendir(r);
  if (!d) return failno(c, "read", "/user/home");
  for (struct dirent *e; (e = readdir(d));) {
    char user[9], seen_titles[600][10];
    int n = 0;
    if (!is_user(e->d_name)) continue;
    strcpy(user, e->d_name), snprintf(p, sizeof p, "/user/home/%s/username.dat", user);
    if (read_small(p, name, 33) <= 0 || !name[0]) strcpy(name, user);
    int before = saves;
    for (int k = 0; k < 4; k += 2) {
      snprintf(p, sizeof p, "/user/home/%s/%s", user, kinds[k]);
      DIR *t = real(r, p) ? NULL : opendir(r);
      for (struct dirent *x; t && (x = readdir(t));) {
        int again = 0;
        if (!is_title(x->d_name) || n >= 600) continue;
        for (int i = 0; i < n; i++) again |= !strcmp(seen_titles[i], x->d_name);
        if (again) continue;
        strcpy(seen_titles[n++], x->d_name);
        files now = {0};
        conn quiet = {.fd = -1};
        if (current(&quiet, user, x->d_name, &now) || !now.n) { free(now.f); continue; }
        add(&s, "%s{\"user\":\"%s\",\"title\":\"%s\",\"size\":%llu,\"at\":%lld,\"files\":%d", saves++ ? "," : "", user, x->d_name, (unsigned long long)now.size, (long long)now.newest * 1000, now.n);
        add_game(&s, x->d_name), add(&s, "}");
        slots += list_slots(&l, slots, user, x->d_name, &now), free(now.f);
      }
      if (t) closedir(t);
    }
    if (saves > before) add(&u, "%s{\"id\":\"%s\",\"name\":", users++ ? "," : "", user), add_text(&u, name), add(&u, "}");
  }
  closedir(d);
  if ((d = real(r, HOME) ? NULL : opendir(r))) {
    for (struct dirent *e; (e = readdir(d));) {
      char user[9] = "", *title = e->d_name + 9;
      if (strlen(e->d_name) != 18 || e->d_name[8] != '-') continue;
      memcpy(user, e->d_name, 8);
      if (is_user(user) && is_title(title) && !is_there(user, title)) {
        int n = list_slots(&l, slots, user, title, NULL);
        if (n) add(&s, "%s{\"user\":\"%s\",\"title\":\"%s\",\"size\":0,\"at\":0,\"files\":0", saves++ ? "," : "", user, title), add_game(&s, title), add(&s, "}");
        slots += n;
      }
    }
    closedir(d);
  }
  add(o, "{\"users\":[%s],\"saves\":[%s],\"slots\":[%s]}", u.b ? u.b : "", s.b ? s.b : "", l.b ? l.b : "");
  o->bad |= u.bad | s.bad | l.bad;
  free(u.b), free(s.b), free(l.b);
  return 0;
}
