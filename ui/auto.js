// Things that happen by themselves while the app is open.
import { S, call, on, tell, toast, job, set, run } from './core.js';
import { port, firmware, send } from './console.js';

const real = id => /^(?!NPXS)[A-Z]{4}\d{5}$/.test(id ?? ''), title = id => S.games.get(id)?.title ?? (S.status?.titleId === id ? S.status.titleName : null) ?? id;
let last = null, busy = false;
/** Copies a game's save to this PC when the game is closed. */
on('status', () => {
  const s = S.status; if (!s?.online || s.standby) return; const now = s.titleId ?? null, was = last; last = now;
  if (!was || was === now || !S.settings.autoSaves || !s.ftp || /^NPXS/.test(was)) return; setTimeout(() => run(() => saveNow(was)), 5000);
});
on('console', () => { last = null; });
async function saveNow(title) {
  if (busy || !S.status?.ftp || S.status.titleId === title) return; busy = true; const name = S.games.get(title)?.title ?? title;
  try { let n = 0; for (const s of (await call('saves')).filter(s => s.title === title)) if (await job(`Copying the ${name} save`, 'autoBackup', { user: s.user, title, name })) n++; if (n) { toast(`The ${name} save was copied to this PC.`, 'ok', ['Open folder', () => call('folder', { which: 'saves' })]); document.dispatchEvent(new Event('saved')); } } finally { busy = false; }
}
export const setAuto = v => set({ autoSaves: v });

// ── Temperatures and play time ──
S.temps = []; let seen = 0, playing = null, sum = 0;
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const flush = () => { const n = Math.round(sum), id = playing; sum = 0; if (n > 0 && real(id) && S.settings.time !== false) return call('played', { day: today(), title: id, name: title(id), seconds: Math.min(600, n) }).then(() => tell('time')).catch(() => { }); };
on('status', () => {
  const s = S.status, t = Date.now(), h = s?.helper; if (h?.cpu > 0) { S.temps.push({ t, cpu: h.cpu, soc: h.soc, fan: h.duty }); if (S.temps.length > 4000) S.temps.shift(); tell('temps'); }
  const id = s?.online && !s.standby && real(s.titleId) ? s.titleId : null, gap = (t - seen) / 1000; seen = t; if (id !== playing) { flush(); playing = id; return; } if (!id) return;
  if (gap < 90) sum += gap; if (sum >= 30) flush(); // a longer gap means this PC slept, and nobody knows what the PS5 did
});
on('console', () => { S.temps.length = 0; playing = null; sum = 0; });

// ── The crash catcher ──
const CRASH = /\bpanic\b|crashed|core ?dump|SIGSEGV|SIGILL|SIGBUS|SIGABRT|segfault|fatal (error|trap|signal|exception)|page fault|unhandled exception/i, KEEP = 400; let ring = [], due = null, rest = 0, tried = 0;
const clean = t => t.replace(/((?:S\/N|serial(?: ?(?:no|number|num))?)\W+)\S+/gi, '$1(hidden)').replace(/\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, '(hidden)');
async function report(why) {
  due = null; const s = S.status, t = Date.now(), lines = ring.slice(-KEEP), sent = (S.settings.recent ?? []).filter(r => t - r.at < 15 * 60e3), id = real(crash.game) ? crash.game : null, tmp = S.temps.at(-1), name = id ? title(id) : 'PS5';
  const head = [`${why}`, '', `When: ${new Date().toLocaleString()}`, `Firmware: ${firmware() ?? 'not known'}`, `Game: ${id ? `${name} (${id})${S.games.get(id)?.version ? ` ${S.games.get(id).version}` : ''}` : 'none'}`, `Sent in the 15 minutes before: ${sent.length ? sent.map(r => `${r.name} at ${new Date(r.at).toLocaleTimeString()}`).join(', ') : 'nothing'}`, tmp && t - tmp.t < 6e4 && `Temperatures: processor ${tmp.cpu} °C, chip ${tmp.soc} °C`, `App: XyraL Toolbox ${S.version}`, '', `The last ${lines.length} lines of the PS5's log:`, ''].filter(x => x !== false && x != null);
  const f = await call('crashSave', { game: name, text: clean([...head, ...lines].join('\r\n')) }); tell('crashes'); toast(s?.online === false ? 'The PS5 stopped. What it said last is kept.' : 'Something crashed. What the PS5 said is kept.', 'bad', ['Look at it', () => tell('go', ['tools', 'crashes', f])]);
}
const crash = { game: null };
on('klogin', l => {
  if (!S.settings.crashes) return; ring.push(...l); if (ring.length > KEEP * 2) ring.splice(0, ring.length - KEEP);
  if (due || Date.now() < rest || !l.some(t => CRASH.test(t))) return; crash.game = S.status?.titleId; rest = Date.now() + 60e3; due = setTimeout(() => run(() => report('Something crashed on the PS5.')), 4000);
});
on('klogClosed', async () => {
  S.klogOn = false; if (!S.settings.crashes || !ring.length || due) return; const g = S.status?.titleId; await new Promise(r => setTimeout(r, 5000)); if (Date.now() < rest) return;
  const s = await call('status').catch(() => null); if (s?.online) return; crash.game = g; rest = Date.now() + 60e3; await report('The PS5 stopped answering all at once, as it does after a system crash or when it is turned off.').catch(e => console.warn(e.message)); ring = [];
});
/** Listens to the log as soon as it is there. */
export async function listen(force) {
  if (!S.settings.crashes || S.klogOn || S.klogStop && !force || !S.status?.online || S.status.standby || Date.now() - tried < 15e3 && !force) return !!S.klogOn; tried = Date.now();
  if (!(await call('ports', { ports: [port('klog')] }).catch(() => [])).length) return false; await call('klog', { on: true }); S.klogOn = true; S.klogStop = false; tell('listening'); return true;
}
on('status', () => listen().catch(() => { })); on('console', () => { ring = []; });

// ── Live files and folders ──
S.live = new Map(); const wq = new Map();
export const watches = () => S.settings.watches ?? [];
export async function setWatches(l) { await set({ watches: l }); return arm(); }
export async function arm() { const l = watches().filter(w => w.on !== false), bad = await call('watch', { list: l.map(w => ({ id: w.id, path: w.path })) }); for (const w of watches()) { const s = S.live.get(w.id) ?? {}; S.live.set(w.id, { ...s, why: bad[w.id] ?? null }); } tell('live'); return bad; }
const note = (id, o) => { S.live.set(id, { ...S.live.get(id), ...o }); tell('live'); };
on('watched', ({ id, files, why }) => { const w = watches().find(w => w.id === id); if (!w) return; if (why) return note(id, { why }); const q = wq.get(id); if (q) { files.forEach(f => q.add(f)); return; } const s = new Set(files); wq.set(id, s); go(w, s); });
async function go(w, s) {
  try {
    while (s.size) {
      const files = [...s]; s.clear(); if (!S.settings.ip) throw new Error('No PS5 is picked.');
      if (w.to) { note(w.id, { now: `Sending ${files.length === 1 ? files[0] : files.length + ' files'}…`, why: null }); const n = await call('push', { root: w.path, to: w.to, files }); note(w.id, { now: null, at: Date.now(), n: (S.live.get(w.id)?.n ?? 0) + n, last: files.at(-1) }); tell('pushed', w); }
      else { note(w.id, { now: 'Sending…', why: null }); await send({ path: w.path, name: w.name }, true); note(w.id, { now: null, at: Date.now(), n: (S.live.get(w.id)?.n ?? 0) + 1 }); toast(`${w.name} changed and was sent again.`); }
    }
  } catch (e) { note(w.id, { now: null, why: e.message }); toast(`${w.name}: ${e.message}`, 'bad'); } finally { wq.delete(w.id); if (s.size) { wq.set(w.id, s); go(w, s); } }
}
