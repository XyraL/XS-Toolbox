// What takes the room on the PS5: every game, folder and file that counts, the biggest first.
import { fill, S, call, on, h, btn, ibtn, icon, job, tell, run, size } from './core.js';
import { needFtp } from './console.js';

const LABEL = 'Counting what takes the room'; let last = null, going = null; // { ip, at, list }, and the count that runs now
const mine = () => [...S.jobs.values()].find(j => j.label === LABEL);
async function count() {
  const ip = S.settings.ip; if (![...S.games.values()].some(g => !g.partial)) await call('games').catch(() => { });
  try { const list = await job(LABEL, 'usage'); last = { ip, at: Date.now(), list }; } catch (e) { last = null; if (!e.stopped) throw e; }
}
const room = b => b >= 1e12 ? (b / 1e12).toFixed(2) + ' TB' : b >= 1e11 ? Math.round(b / 1e9) + ' GB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : size(b);
const GAME = ['Game', 'Update', 'Add-ons'];
/** Parts of one game on the same drive count together. */
export function groups(l) {
  const m = new Map(); for (const x of l) { const k = GAME.includes(x.kind) ? `g ${x.title} ${x.where}` : x.kind === 'Saves' ? 's' : x.path, g = m.get(k); if (g) { g.parts.push(x); g.size += Math.max(0, x.size); } else m.set(k, { ...x, size: x.size, parts: [x] }); }
  return [...m.values()].sort((a, b) => (b.size < 0) - (a.size < 0) || b.size - a.size);
}
export async function showUsage() {
  if (needFtp('your storage')) throw new Error('Start the file server first. The button is on Home.');
  const body = h('div.usage'), d = h('dialog.wide', { 'aria-label': 'What takes the room' }, h('div.ph', h('h2', 'What takes the room'), ibtn('refresh', 'Count again', () => read()), ibtn('x', 'Close', () => d.close())), body); let where = '', more = false; const say = h('p.meta'), bar = h('i'), off = on('progress', p => { if (p.job !== mine()?.id) return; say.textContent = p.what || 'Almost done'; bar.style.transform = `scaleX(${p.of ? p.at / p.of : 0})`; });
  const goTo = (...a) => { d.close(); tell('go', a); };
  const open = g => GAME.includes(g.kind) ? goTo('games', g.title) : g.kind === 'Captures' ? goTo('captures') : g.kind === 'Saves' ? goTo('games') : goTo('files', g.dir ? g.path : g.path.replace(/\/[^/]+$/, ''));
  const draw = () => {
    if (going) return fill(body, h('p.note', 'Counting every file. This can take a few minutes with big folders. You can close this window, and it goes on.'), h('div.meter', bar), say, btn('Stop', () => { const j = mine(); if (j) return call('cancel', { job: j.id }); }, { icon: 'x' }));
    if (!last) return fill(body, h('p.note', 'It was stopped, so there is nothing to show.'), btn('Count again', read, { icon: 'refresh' }));
    const l = groups(last.list), places = [...new Set(l.map(g => g.where))], s = l.filter(g => !where || g.where === where), top = Math.max(1, ...s.map(g => g.size)), all = s.reduce((a, g) => a + Math.max(0, g.size), 0), show = more ? s : s.slice(0, 25), rest = s.slice(show.length);
    fill(body, h('div.row', h('p.note', `${room(all)} counted. The PS5's own system and shared game data are not in here.`), places.length > 1 && h('div.seg', [['', 'All'], ...places.map(p => [p, p])].map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === where), onclick: () => { where = v; draw(); } }, t)))),
      h('div.ulist', show.map(g => { const game = g.title && S.games.get(g.title), k = Math.max(0, g.size) / top; return h('button.use', { type: 'button', title: g.path, onclick: () => run(() => open(g)) }, game?.icon ? h('img', { src: 'icons/' + encodeURIComponent(game.icon), alt: '' }) : h('div.noicon', icon(GAME.includes(g.kind) ? 'games' : g.kind === 'Captures' ? 'captures' : g.dir ? 'folder' : 'file')),
        h('div.grow', h('b', game?.title ?? g.name), h('small', [GAME.includes(g.kind) ? g.parts.map(p => `${p.kind} ${room(p.size)}`).join(', ') : g.kind === 'Folder' || g.kind === 'File' ? g.path : g.kind === 'Saves' ? 'Of every user' : null, g.where].filter(Boolean).join(', ')), h('div.meter', h('i', { style: { transform: `scaleX(${k})` } }))), h('span', g.size < 0 ? 'Too many files to count' : room(g.size))); })),
      rest.length > 0 && btn(`Show ${rest.length} smaller, ${room(rest.reduce((a, g) => a + Math.max(0, g.size), 0))} together`, () => { more = true; draw(); }));
  };
  async function read() { going ??= count().finally(() => { going = null; }); draw(); try { await going; } finally { if (d.isConnected) draw(); } }
  d.addEventListener('close', () => { off(); d.remove(); }); document.body.append(d); d.showModal(); if (last?.ip === S.settings.ip && Date.now() - last.at < 3e5) draw(); else { last = null; run(read); }
}
