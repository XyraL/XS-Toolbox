// Themes for the PS5 itself. What is made here goes over as a .ztheme, and XyraL Themes on the PS5 draws it.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, run, job, dialog, confirm, ask, save } from './core.js';
import { needFtp, port, firmware, name as consoleName } from './console.js';
import { BASE, PLAIN, GROUPS, PAIRS, paint, three, split, plain, explainLog } from './themeset.js';
import { ps5view } from './ps5view.js';
import { pictures } from './looks.js';

const STOCK = { id: null, own: true, name: 'PS5 look', author: '', settings: { ...PLAIN }, files: [] };
let list = null, cur = null, group = 'colour', see = 'home', tool = null, asked = false, undo = [], timer = 0, chain = Promise.resolve(), paintAll = () => { }, repaint = () => { }, bar = () => { };

const full = t => ({ ...BASE, ...t.settings }), fileUrl = t => f => !f || !t.id ? '' : `theme/${t.id}/${/\.(ttf|otf|ttc)$/i.test(f) ? 'fonts' : 'wallpapers'}/${encodeURIComponent(f)}?${t.at ?? ''}`;
const free = n => { const base = n.replace(/ \d+$/, ''), used = new Set(list.map(t => t.name.toLowerCase())); for (let i = 2; ; i++) { const x = i === 2 && !used.has(n.toLowerCase()) ? n : `${base} ${i}`; if (!used.has(x.toLowerCase())) return x; } };
const keep = t => { const i = list.findIndex(x => x.id === t.id); if (i < 0) list.splice(list.filter(x => x.own).length, 0, t); else list[i] = t; };

/** Work on themes happens one after the other, so a save never crosses a copy or a new picture. */
const next = f => chain = chain.catch(() => { }).then(f);
function store() {
  clearTimeout(timer); timer = 0;
  return next(async () => {
    if (!cur.dirty) return; const t = cur;
    if (t.own) { const n = await call('themeCopy', { id: t.id, name: free(t.id ? t.name : 'My theme') }); cur = { ...n, settings: cur.settings, dirty: true }; keep(cur); }
    const sent = cur.settings, n = await call('themeSave', { id: cur.id, name: cur.name, by: cur.author || S.settings.maker || '', settings: sent }); cur = cur.settings === sent ? n : { ...n, settings: cur.settings, dirty: true }; keep(cur); if (cur.dirty) later(); paintAll();
  });
}
const later = () => { clearTimeout(timer); timer = setTimeout(() => run(store), 450); };
/** Changes settings of the theme that is open. Only what differs from the tool's own values is kept. */
function put(o, step = true) {
  if (step) mark(); const n = { ...cur.settings }; for (const [k, v] of Object.entries(o)) if (v === undefined || v === BASE[k]) delete n[k]; else n[k] = v;
  cur = { ...cur, settings: n, dirty: true }; repaint(); later();
}
function mark() { undo.push(cur.settings); if (undo.length > 60) undo.shift(); }
async function open(t) { if (cur?.dirty) await store(); cur = t; undo = []; S.settings.theme = t.id; run(save); paintAll(); }

async function load() { list = await call('themes'); cur = list.find(t => t.id === S.settings.theme) ?? list[0] ?? STOCK; }
async function look() { tool = S.settings.ip ? await call('themeState').catch(() => null) : null; asked = true; bar(); return tool; }

/** A file somebody picked or dropped: a theme, a picture, a video or a font. */
export async function takeFile(f, key) {
  if (!list) await load(); const n = f.name;
  if (/\.ztheme$/i.test(n)) { const [x] = await call('dropped', { paths: [] }, [f]), t = await call('themeOpen', { path: x.path }); keep(t); await open(t); return toast(`${t.name} is open.`); }
  const font = /\.(ttf|otf)$/i.test(n), pic = f.type.startsWith('image/'), k = key ?? (font ? 'systemFont' : 'wallpaper'); if (font ? k !== 'systemFont' : k === 'systemFont' || !pic && !/\.mp4$/i.test(n)) throw new Error(k === 'systemFont' ? 'That is not a font. Take a TTF or OTF file.' : 'Take a picture, an MP4 video, a font or a .ztheme file.');
  mark(); if (cur.own) { cur = { ...cur, dirty: true }; } await store(); const args = { id: cur.id, key: k, name: n };
  if (pic) args.data = await screen(f); else { const [x] = await call('dropped', { paths: [] }, [f]); args.path = x.path; }
  const t = await next(() => call('themeAdd', args)); cur = t; keep(t); group = font ? 'text' : 'back'; see = 'home'; paintAll();
}
/** The picture cut to the size of the screen. A bigger one would only cost the PS5 memory. */
async function screen(f) {
  const i = await createImageBitmap(f).catch(() => { throw new Error('That file is not a picture this app can open. Try a PNG or JPG.'); }), k = Math.max(1920 / i.width, 1080 / i.height), c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, (1920 - i.width * k) / 2, (1080 - i.height * k) / 2, i.width * k, i.height * k);
  return c.toDataURL('image/jpeg', .92).split(',')[1];
}

// ── Over to the PS5 ──
const nap = ms => new Promise(r => setTimeout(r, ms));
async function log() { const l = await call('themeLog'); return l && { ...l, ...explainLog(l.text) }; }
function showLog(l, title = 'What the theme tool wrote') {
  return dialog(title, h('div.tlog', h('p.mean', { class: l.kind }, icon(l.kind === 'ok' ? 'ok' : 'warn'), h('span', l.say, l.at && h('small', l.at))), h('pre.term', { tabIndex: 0 }, l.lines.map(x => h('span', { class: /CRASH|FAILED|HIDDEN| E  /.test(x) ? 'hot' : / W  /.test(x) ? 'warm' : '' }, x + '\n'))), h('p.note', 'The whole log is saved on this PC. If you ask for help, send that file.')), [['Show the file', async () => { await call('folder', { which: 'logs' }); }], ['Close', true, 'main']], { class: 'wide' });
}
const wrong = async () => { const l = await log(); if (!l) return toast('There is no log on this PS5 yet. The theme tool writes one when it starts.', 'bad'); await showLog(l); };

async function startTool() {
  if (!S.settings.themesRan) {
    const old = parseFloat(firmware() ?? '0') >= 14; if (!await confirm('Start the theme tool?', h('div.dbody', h('p', 'It changes the home screen while it runs. Nothing on the PS5 is replaced, so a restart brings the normal look back. Close your game and the web browser on the PS5 first, because it waits for that.'), old && h('p.warnbox', icon('warn'), firmware() === '14.40' ? 'It ran on firmware 14.40 in our first test. If the home screen acts up, restart the PS5.' : `Nobody tried this on firmware ${firmware()} yet. The tool looks first, and stops if your PS5 hides the code it needs.`)), 'Start it')) return false;
  }
  const before = (await log().catch(() => null))?.text.length ?? 0; await job('Theme tool', 'themeStart', { on: true });
  let said = false; for (let i = 0; i < 40; i++) {
    await nap(i < 4 ? 1500 : 2500); if (await look()) { if (!S.settings.themesRan) { S.settings.themesRan = true; run(save); } return true; }
    if (i % 3 === 2) { const l = await log().catch(() => null); if (l && l.text.length !== before && l.kind === 'bad') { await showLog(l, 'The theme did not start'); return false; } if (l && !said && /waits until the web browser/.test(l.say)) { said = true; toast('Close the web browser on your PS5. The theme tool waits for that.'); } }
  }
  const l = await log().catch(() => null); if (l) await showLog(l, 'The theme tool does not answer'); else toast('The theme tool does not answer. Look at your TV for a message.', 'bad'); return false;
}
async function putOn() {
  await store(); const t = cur; await look();
  if (!t.id) { await call('themeOff'); await look(); return toast('Your PS5 has its own look again.'); }
  const send = () => job(t.name, 'themeSend', { id: t.id }), how = await send(); if (how !== 'now') { if (!await startTool()) return; if (how === 'start') await send(); }
  if (tool?.active !== t.name) { await look(); if (tool && tool.active !== t.name) await call('themeUse', { name: t.name }); }
  await look(); toast(`${t.name} is on your PS5.`);
}

// ── The page ──
const file = (accept, got) => { const i = h('input', { type: 'file', accept, onchange: () => i.files[0] && run(() => got(i.files[0])) }); i.click(); };
const art = () => (S.menus.find(m => m.titleId === tiles()[0]?.id) ?? S.menus[0])?.art ?? '';
const tiles = () => { const g = [...S.games.values()].filter(x => x.icon).map(x => ({ id: x.id, name: x.title, src: 'icons/' + encodeURIComponent(x.icon) })), m = S.menus.filter(x => x.art && !g.some(y => y.id === x.titleId)).map(x => ({ id: x.titleId, name: { 'GTA 6': 'Grand Theft Auto VI' }[x.short] ?? x.name.replace(/ (Mod )?Menu$/, ''), src: x.art })); return [...g, ...m]; };

function control(c, s, redraw) {
  const on = c.when == null || (typeof c.when === 'function' ? c.when(s) : s[c.when]); if (!on) return null; const twin = v => c.twin ? { [c.twin]: v } : {}, show = () => { if (c.see && see !== c.see) { see = c.see; bar(); } };
  if (c.t === 'h') return h('h4', c.name);
  if (c.t === 'pairs') return pairs(s, redraw);
  if (c.t === 'file') { const v = s[c.k], has = v && (!c.on || s[c.on]); return h('div.tfile', h('b', c.name), h('p.note', has ? v : c.note), h('div.row', btn(has ? 'Take another one' : 'Choose a file', () => file(c.font ? '.ttf,.otf' : 'image/png,image/jpeg,image/webp,video/mp4', f => takeFile(f, c.k)), { icon: c.font ? 'edit' : 'captures' }), has && btn('Without', () => { put({ [c.k]: undefined, ...(c.on ? { [c.on]: undefined } : {}) }); redraw(); }))); }
  if (c.t === 'flag') { const yes = c.yes ?? !c.not, no = c.no ?? !!c.not; return h('label.tflag', h('span', c.name, c.note && h('small', c.note)), h('input', { type: 'checkbox', role: 'switch', checked: s[c.k] === yes, onchange: e => { show(); put({ [c.k]: e.target.checked ? yes : no, ...(c.also ? Object.fromEntries(Object.entries(c.also).map(([k, v]) => [k, e.target.checked ? v : undefined])) : {}) }); redraw(); } })); }
  if (c.t === 'pick') return h('label.tpick', h('span', c.name), h('select', { onchange: e => { put({ [c.k]: c.list[e.target.selectedIndex][0] }); redraw(); } }, c.list.some(([v]) => v === s[c.k]) ? null : h('option', { selected: true, disabled: true }, 'Something else'), c.list.map(([v, n]) => h('option', { selected: v === s[c.k] }, n))));
  if (c.t === 'num') {
    const max = typeof c.max === 'function' ? c.max(s) : c.max, word = v => c.zero && +v === 0 ? c.zero : c.unit === '%' ? Math.round(v * 100) + '%' : `${+(+v).toFixed(2)}${c.unit === 'px' ? '' : c.unit}`, out = h('em', word(s[c.k])); let first = true;
    return h('label.tnum', { title: c.note }, h('span', c.name, c.say && h('small', c.note)), out, h('input', { type: 'range', min: c.min, max, step: c.step, value: s[c.k], oninput: e => { const v = +e.target.value; if (first) { show(); mark(); first = false; } out.textContent = word(v); put({ [c.k]: v, ...twin(v) }, false); }, onchange: () => { first = true; if ((c.t === 'num') && GROUPS.some(g => g.list.some(x => x.when === c.k))) redraw(); } }));
  }
  const set = c.three ? s[c.k + 'ColorOn'] : !!s[c.k] && s[c.k] !== BASE[c.k], v = c.three ? s[c.k + 'ColorOn'] ? three(s, c.k) : c.or : plain(s[c.k], c.or); let first = true;
  return h('div.tcol', h('label', h('input', { type: 'color', value: v, 'aria-label': c.name, oninput: e => { if (first) { show(); mark(); first = false; } const x = e.target.value; put(c.three ? split(c.k, x) : { [c.k]: x, ...c.also, ...twin(x) }, false); }, onchange: () => { first = true; redraw(); } }), h('span', c.name)), set && ibtn('back', `${c.name} like before`, () => { put(c.three ? Object.fromEntries(['ColorOn', 'R', 'G', 'B'].map(x => [c.k + x, undefined])) : { [c.k]: undefined, ...twin(undefined) }); redraw(); }));
}
function pairs(s, redraw) {
  const a = three(s, 'focusLine'), b = three(s, 'focusGlow'), mine = s.focusLineColorOn && s.focusGlowColorOn, mix = [mine ? a : '#8fd8ff', mine ? b : '#3d7bff'], go = (x, y) => { put(paint(x, y)); redraw(); }; let first = true;
  const own = i => h('input', { type: 'color', value: mix[i], 'aria-label': i ? 'Second colour' : 'First colour', oninput: e => { if (first) { mark(); first = false; } mix[i] = e.target.value; put(paint(...mix), false); }, onchange: () => { first = true; redraw(); } });
  return h('div.tpairs', h('p.note', 'Pick one, and the whole PS5 takes it: frame, tabs, menus, Settings and its background.'), h('div.tdots', PAIRS.map(([n, x, y]) => h('button', { type: 'button', title: n, 'aria-label': n, 'aria-pressed': String(mine && a === x && b === y), style: { '--x': x, '--y': y }, onclick: () => go(x, y) }))), h('div.tmix', own(0), own(1), h('span', 'Or mix your own')));
}

function view(el, arg) {
  if (arg) group = GROUPS.some(g => g.id === arg) ? arg : group;
  const screenEl = h('div.tv.pvtv'), cards = h('div.tcards', { role: 'group', 'aria-label': 'Themes' }), under = h('div.tunder'), headEl = h('div.ttop'), grid = h('div.tgroups', { role: 'group', 'aria-label': 'What to change' }), body = h('div.tcon'), state = h('p.tstate'), acts = h('div.row'); let small = [];
  const v = ps5view({ url: f => fileUrl(cur)(f), games: tiles, art, pick: g => { group = g; const x = GROUPS.find(y => y.id === g); if (see !== x.see && !(g === 'text' && see === 'page')) see = x.see; side(); draw(); } }); screenEl.append(v.el);
  el.append(h('div.col', h('div.top', h('div', h('h1', 'Themes'), state), acts), which('ps5'), h('div.tvroom', screenEl), under, cards), h('aside.panel.tctl', headEl, grid, body));

  const draw = () => { v.draw(full(cur), see); under.querySelectorAll('[data-see]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.see === see))); const u = under.querySelector('.tundo'); if (u) u.disabled = !undo.length; };
  const controls = () => { const y = body.scrollTop, g = GROUPS.find(x => x.id === group), s = full(cur); fill(body, g.list.map(c => control(c, s, () => { controls(); draw(); })), h('p.note.tby', 'The PS5 side is XyraL Themes, a modified version of ', h('button.link', { type: 'button', onclick: () => run(() => call('url', { url: 'https://github.com/itsRealZhi/ZhiThemes' })) }, 'ZhiThemes by Zhi'), '. This picture is a guide, and the PS5 can place things a little differently.')); body.scrollTop = y; };
  const side = () => { grid.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.g === group))); body.scrollTop = 0; controls(); };
  grid.append(...GROUPS.map(g => h('button', { type: 'button', 'data-g': g.id, onclick: () => { group = g.id; see = g.see; side(); draw(); } }, icon(g.icon), h('span', g.name))));
  under.append(h('div.seg', { role: 'group', 'aria-label': 'Screen' }, [['home', 'Home'], ['menu', 'Options menu'], ['page', 'Game page'], ['sys', 'Settings']].map(([k, n]) => h('button', { type: 'button', 'data-see': k, onclick: () => { see = k; draw(); } }, n))), h('span.note', 'Click anything on the screen to change it.'), h('button.btn.tundo', { type: 'button', onclick: () => { if (!undo.length) return; cur = { ...cur, settings: undo.pop(), dirty: true }; later(); controls(); draw(); } }, icon('back'), h('span', 'Undo')));

  const drawCards = () => {
    small.forEach(x => x.stop()); small = [STOCK, ...list].map(t => { const p = ps5view({ url: fileUrl(t), games: tiles, art, pick: () => { }, still: true }); p.t = t; return p; });
    fill(cards, small.map(p => h('button', { type: 'button', 'aria-pressed': String(p.t.id === cur.id), onclick: () => run(() => open(p.t)) }, h('div.tshot', p.el), h('span', p.t.name))), h('button.tnew', { type: 'button', onclick: () => file('.ztheme', takeFile) }, h('div.tshot', icon('plus')), h('span', 'Open a file')));
    small.forEach(p => p.draw(full(p.t), 'home')); cards.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const drawHead = () => {
    const t = cur, can = !tool && needFtp('your themes');
    fill(headEl, h('div.tname', h('div', h('h3', t.name), h('p.note', t.own ? t.id ? `By ${t.author || 'XyraL'}. Change something, and you get your own copy.` : 'How a PS5 looks by itself. Change something to start your own theme.' : t.author ? `By ${t.author}` : 'Your theme')),
      t.id && h('div.row', !t.own && ibtn('edit', 'Change the name', rename), ibtn('copy', 'Make a copy', copy), ibtn('down', 'Save it as a file', out), !t.own && ibtn('trash', 'Delete', drop))), can ? h('div.tneed', can) : btn(t.id ? 'Put it on the PS5' : 'Back to the PS5 look', putOn, { kind: 'main', icon: 'send', class: 'tgo' }));
  };
  bar = () => {
    if (!el.isConnected) return; const on = S.settings.ip && tool;
    fill(state, h('i.lamp', { class: on ? 'lit' : '' }), !S.settings.ip ? 'Pick your PS5 to put a theme on it.' : !asked ? 'Asking the PS5' : !tool ? `The theme tool is not running on ${consoleName()}.` : tool.other ? 'Another theme tool is running on your PS5.' : tool.active ? `On your PS5 now: ${tool.active}` : 'The theme tool is running. Your PS5 has its own look.');
    fill(acts, tool && btn('All settings', () => call('panel', { port: port('themes'), title: 'XyraL Themes' }), { icon: 'link', title: 'The full editor of the theme tool, with everything it can do' }), S.status?.ftp && btn('Something went wrong?', wrong, { icon: 'warn' })); drawHead(); draw();
  };
  const rename = async () => { const n = await ask('Change the name', 'Name', cur.name, 'Save'); if (!n) return; cur = { ...cur, name: n, dirty: true }; await store(); };
  const copy = async () => { await store(); const t = await next(() => call('themeCopy', { id: cur.id, name: free(cur.name) })); keep(t); await open(t); };
  const out = async () => { await store(); const to = await call('saveAs', { name: cur.name + '.ztheme', filter: 'PS5 theme|*.ztheme', title: 'Save the theme' }); if (!to) return; await call('themeOut', { id: cur.id, to }); toast(`${cur.name} is saved.`); };
  const drop = async () => { if (!await confirm(`Delete ${cur.name}?`, 'It goes away on this PC. A theme that is already on your PS5 stays there.', 'Delete', true)) return; const id = cur.id; clearTimeout(timer); await next(() => call('themeDrop', { id })); list = list.filter(t => t.id !== id); cur = list[0] ?? STOCK; undo = []; paintAll(); };

  paintAll = () => { if (!el.isConnected) return; drawCards(); side(); bar(); }; repaint = () => { if (!el.isConnected) return; draw(); const p = small.find(x => x.t.id === cur.id); if (p && !cur.own) p.draw(full(cur), 'home'); };
  run(async () => { if (!list) await load(); paintAll(); await look(); }); let was = S.status?.ftp;
  const off = [on('status', () => { if (was !== S.status?.ftp) { was = S.status?.ftp; run(look); } else bar(); }), on('gamelist', () => draw())];
  const keys = e => { if (e.ctrlKey && e.key === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName) || e.ctrlKey && e.key === 'z' && document.activeElement?.type === 'range') { e.preventDefault(); under.querySelector('.tundo').click(); } }; addEventListener('keydown', keys);
  return () => { off.forEach(f => f()); removeEventListener('keydown', keys); if (cur?.dirty) run(store); v.stop(); small.forEach(x => x.stop()); paintAll = repaint = bar = () => { }; };
}

const which = at => h('div.which', { role: 'group', 'aria-label': 'What to change' }, [['ps5', 'The whole PS5'], ['game', 'Behind one game']].map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(k === at), onclick: () => tell('go', ['themes', k === 'game' ? 'game' : 'colour']) }, n)));
export let games = false;
export default { id: 'themes', label: 'Themes', view(el, arg) { games = arg === 'game'; el.classList.toggle('p-looks', games); return games ? pictures(el, which('game')) : view(el, arg); } };
