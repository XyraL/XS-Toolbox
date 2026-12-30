// The page on the PS5. Its browser is an old one, so nothing newer than 2018 is used here.
'use strict';
const SITE = 'https://xyralscripts.dev', WORD = document.querySelector('meta[name=word]').content, FILES = '/data/xyral/files/';
const $ = id => document.getElementById(id), main = $('main');
let S = { running: [], drives: [] }, menus = null, items = null, saves = null, files = null, games = {}, offline = false, busy = null, view = { at: 'menus' }, asking = null, skip = false;

/* ── Small tools ── */
function h(tag, props) {
  const p = tag.split('.'), e = document.createElement(p[0] || 'div'); if (p.length > 1) e.className = p.slice(1).join(' ');
  for (const k in props || {}) { const v = props[k]; if (v == null || v === false) continue; if (k.slice(0, 2) === 'on') e[k] = v; else if (k === 'class') e.className += ' ' + v; else if (k === 'style') Object.assign(e.style, v); else e.setAttribute(k, v === true ? '' : v); }
  const add = x => { if (Array.isArray(x)) x.forEach(add); else if (x != null && x !== false) e.appendChild(x.nodeType ? x : document.createTextNode(x)); };
  for (let i = 2; i < arguments.length; i++) add(arguments[i]); return e;
}
const btn = (text, go, kind, off) => h('button.f.btn' + (kind ? '.' + kind.split(' ').join('.') : ''), { type: 'button', onclick: () => run(go), disabled: !!off }, text);
const size = n => n >= 1e9 ? (n / 1e9).toFixed(n < 1e10 ? 1 : 0) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const when = t => { const d = new Date(t), now = new Date(), time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), day = new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate()); return day === 0 ? 'Today, ' + time : day > 0 && day < 9e7 ? 'Yesterday, ' + time : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + time; };
let hide; function toast(text, bad) { const t = $('toast'); t.textContent = text; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(hide); hide = setTimeout(() => t.className = '', bad ? 9000 : 5000); }
async function run(f) { try { await f(); } catch (e) { if (e) toast(e.message || String(e), true); } }

/** One request to the helper on this PS5. */
function api(path, args, body, far) {
  const q = Object.keys(args || {}).filter(k => args[k] != null).map(k => k + '=' + encodeURIComponent(args[k])).join('&'), read = /^(state|files|saves|game)$/.test(path);
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest(); x.open(read ? 'GET' : 'POST', '/api/' + path + (q ? '?' + q : '')); x.setRequestHeader('X-XyraL', WORD);
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) { } if (x.status === 403) { let t = 0; try { t = +sessionStorage.again || 0; sessionStorage.again = Date.now(); } catch (e) { t = Date.now(); } if (Date.now() - t > 20000) { location.reload(); return; } } if (x.status === 200 && j) ok(j); else no(new Error(j && j.error || 'XyraL did not answer. Send it again.')); };
    x.onerror = () => no(new Error('XyraL is not running on the PS5 any more. Send it again.')); if (far) x.upload.onprogress = e => far(e.loaded, e.total); x.send(body || null);
  });
}

/* ── The line at the bottom while something is going on ── */
async function job(text, f) {
  if (busy) throw new Error('Wait until this is done.');
  busy = text; $('what').textContent = text; far(0, 0); $('busy').hidden = false; const t = setInterval(async () => { try { const j = (await api('state')).job; if (busy && j[1]) far(j[0], j[1]); } catch (e) { } }, 600);
  try { return await f(); } finally { clearInterval(t); busy = null; $('busy').hidden = true; }
}
function far(at, of) { const p = of ? Math.min(100, at / of * 100) : 0; $('fill').parentNode.className = of ? 'bar' : 'bar wait'; $('fill').style.width = of ? p + '%' : ''; $('far').textContent = of ? Math.floor(p) + '%' : ''; }

/* ── Questions ── */
function ask(title, text, buttons, input) {
  return new Promise(done => {
    const was = document.activeElement, box = h('div.dialog', { role: 'dialog' }, h('h2', null, title), [].concat(text || []).map(t => h('p', null, t))), field = input != null && h('input.f', { type: 'text', maxlength: 60, value: input, 'aria-label': title });
    if (field) box.appendChild(field);
    const end = v => { if (!asking) return; asking = null; $('ask').hidden = true; $('ask').textContent = ''; if (was && document.contains(was)) focus(was); done(v); };
    const row = h('div.row', null, buttons.map(b => btn(b[0], () => { const v = field && b[1] === true ? field.value : b[1]; skip = true; history.back(); end(v); }, b[2])), btn('Cancel', () => { skip = true; history.back(); end(null); }));
    box.appendChild(row); $('ask').textContent = ''; $('ask').appendChild(box); $('ask').hidden = false; asking = end; history.pushState({ view: view, ask: true }, ''); focus(field || row.firstChild);
  });
}

/* ── Where the controller is ── */
function focus(e) { if (!e) return; e.focus(); const r = e.getBoundingClientRect(), m = main.getBoundingClientRect(); if (main.contains(e)) { const top = r.top - m.top, pad = m.height * .16; if (top < pad) main.scrollTop -= pad - top; else if (r.bottom > m.bottom - pad) main.scrollTop += r.bottom - m.bottom + pad; } }
const spots = () => Array.prototype.filter.call((asking ? $('ask') : document).querySelectorAll('.f'), e => !e.disabled && e.offsetParent !== null);
/** The nearest one in that direction. What lies straight ahead wins over what is a little closer but off to the side. */
function move(dx, dy) {
  const from = document.activeElement, all = spots(); if (!all.length) return; if (all.indexOf(from) < 0) return focus(main.querySelector('.f') || all[0]);
  const a = from.getBoundingClientRect(); let best = null, least = 1e9;
  for (const e of all) {
    if (e === from) continue; const b = e.getBoundingClientRect(), go = dx > 0 ? b.left - a.right : dx < 0 ? a.left - b.right : dy > 0 ? b.top - a.bottom : a.top - b.bottom; if (go < -8) continue;
    const off = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right), mid = dx ? Math.abs((b.top + b.bottom) - (a.top + a.bottom)) / 2 : Math.abs(b.left - a.left);
    const d = Math.max(0, go) + off * 3 + mid * .3 + (dx && off > 0 ? 1e5 : 0); if (d < least) { least = d; best = e; }
  }
  if (best) focus(best); else if (main.contains(from)) main.scrollTop += dy * main.clientHeight * .5;
}
document.addEventListener('keydown', e => {
  const d = { 37: [-1, 0], 38: [0, -1], 39: [1, 0], 40: [0, 1] }[e.keyCode], typing = e.target.tagName === 'INPUT'; document.body.className = 'keys';
  if (typing && e.keyCode === 13) { e.preventDefault(); $('ask').querySelector('.btn').click(); return; }
  if (d && !(typing && d[0])) { e.preventDefault(); move(d[0], d[1]); } else if (e.keyCode === 27) { e.preventDefault(); if (asking || view.id != null) history.back(); }
});
document.addEventListener('mousemove', () => { document.body.className = ''; });

/* ── The picture behind everything ── */
let shown = '', turn = 0;
function back(url) { url = url || ''; if (url === shown) return; shown = url; const a = $(turn ? 'b1' : 'b2'), b = $(turn ? 'b2' : 'b1'); if (!url) { a.className = b.className = ''; return; } turn ^= 1; b.className = ''; a.onload = () => { if (shown === url) a.className = 'on'; }; a.className = ''; a.src = url; }

/* ── What there is ── */
async function site(force) {
  if (menus && !force) return; let j = null;
  try { const r = await fetch(SITE + '/api/ps5'); if (!r.ok) throw 0; j = await r.json(); offline = !j.menus; if (j.menus && j.items) try { localStorage.site = JSON.stringify(j); } catch (e) { } } catch (e) { offline = true; }
  let old = null; try { old = JSON.parse(localStorage.site || 'null'); } catch (e) { }
  menus = j && j.menus || old && old.menus || []; items = j && j.items || old && old.items || [];
  const ids = {}; for (const m of menus) for (const s of m.setups) ids[s.titleId] = 1;
  await Promise.all(Object.keys(ids).map(t => api('game', { title: t }).then(g => { games[t] = g; }, () => { })));
}
async function look() { try { const s = await api('state'); if (S.said !== s.said && s.said) toast(s.said, true); else if (S.armed && !s.armed && !s.said && !S.stopped) toast('It was sent.'); S = s; facts(); } catch (e) { } }
function facts() {
  const f = $('facts'); f.textContent = '';
  if (S.game) f.appendChild(h('span', null, 'Running: ', h('b', null, S.game.name || S.game.title))); if (S.cpu > 0) f.appendChild(h('span', null, h('b', null, S.cpu + ' °C'))); if (S.firmware) f.appendChild(h('span', null, 'Firmware ', h('b', null, S.firmware)));
}
const num = v => { const p = String(v || '').split('.'); return +p[0] * 100 + +(p[1] || 0); }, runs = t => !!S.game && S.game.title === t;
/** The copy of the game that this menu is about here: the one that runs, or that is installed, or the first. */
const setup = m => m.setups.find(s => runs(s.titleId)) || m.setups.find(s => games[s.titleId] && games[s.titleId].there) || m.setups[0];
function fit(m) {
  const s = setup(m), g = games[s.titleId], fw = S.firmware, open = m.setups.some(x => runs(x.titleId)), l = [], fine = m.range ? num(fw) >= num(m.range[0]) && num(fw) <= num(m.range[1]) : m.setups.some(x => x.firmware === fw);
  if (fw) l.push([fine, fine ? 'Made for your firmware, ' + fw : 'Your firmware is ' + fw + '. This was tested on ' + (m.range ? m.range.join(' to ') : s.firmware) + '.']);
  if (g) l.push([g.there, g.there ? 'The game is installed' : 'This game is not on your PS5, or it is another copy of it.']);
  if (g && g.there && g.version) { const v = s.versions.indexOf(g.version) >= 0; l.push([v, v ? 'Right game version, ' + g.version : 'Your game is version ' + g.version + '. This is made for ' + s.versions.join(' or ') + '.']); }
  if (S.knows) l.push(m.when === 'closed' ? [!open, open ? 'Close the game first, then send.' : 'The game is closed, as it should be'] : [open, open ? m.when === 'menu' ? 'The game runs. Send at its main menu.' : 'The game is running' : 'Open the game first, then come back here.', true]);
  return l;
}
const fits = i => { const fw = S.firmware; return !fw || !i.fwFrom && !i.fwTo ? null : (!i.fwFrom || num(fw) >= num(i.fwFrom)) && (!i.fwTo || num(fw) <= num(i.fwTo)); };
const range = i => !i.fwFrom && !i.fwTo ? 'Any firmware' : i.fwFrom === i.fwTo || !i.fwTo ? 'Firmware ' + i.fwFrom + (i.fwTo ? '' : ' and up') : !i.fwFrom ? 'Firmware up to ' + i.fwTo : 'Firmware ' + i.fwFrom + ' to ' + i.fwTo;

/* ── Getting and sending ── */
function fetchFile(url, name) {
  return new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onprogress = e => far(e.loaded, e.total * 1.15); x.onerror = () => no(new Error('The download did not work. Check the internet connection of the PS5.')); x.onload = () => { if (x.status === 200) return ok(x.response); let w = ''; try { w = JSON.parse(String.fromCharCode.apply(null, new Uint8Array(x.response))).error; } catch (e) { } no(new Error(w || name + ' could not be downloaded.')); }; x.send(); });
}
/** The file on this PS5. It is only downloaded when that very one is not there yet. */
async function have(what) {
  if (!what.file) throw new Error('There is no download for this right now.'); const path = FILES + what.file.name, key = 'have:' + what.file.name; files = (await api('files')).files;
  if (files.some(f => f.path === path && f.size === what.file.size) && localStorage[key] === what.file.sha256) return path;
  const b = await fetchFile(SITE + '/api/ps5/file?' + (what.slug ? 'menu=' + encodeURIComponent(what.slug) : 'id=' + what.id), what.name); await api('get', { name: what.file.name, sha256: what.file.sha256 }, b); try { localStorage[key] = what.file.sha256; } catch (e) { } files = null; return path;
}
async function send(what) {
  const bad = (what.slug ? fit(what).filter(x => !x[0]).map(x => x[1]) : fits(what) === false ? ['This was made for ' + range(what).toLowerCase() + '. Yours is ' + S.firmware + '.'] : []);
  if (bad.length && !await ask('Send it anyway?', bad.concat('It may not work, or the game may crash.'), [['Send anyway', true, 'main']])) return;
  await job('Sending ' + what.name, async () => { await api('send', { path: await have(what) }); }); toast(what.name + ' was sent.'); await look(); draw();
}
async function wait(m) { const s = setup(m); await job('Getting ' + m.name + ' ready', async () => { await api('arm', { path: await have(m), title: s.titleId, wait: 10 }); }); toast('Start the game now. The menu follows 10 seconds later.'); S.stopped = false; await look(); draw(); }
async function stop() { S.stopped = true; await api('arm'); toast('Not waiting any more.'); await look(); draw(); }

/* ── Pages ── */
const TABS = [['menus', 'Mod menus'], ['community', 'Community'], ['saves', 'Saves'], ['ps5', 'This PS5']];
function go(v) { history.pushState({ view: v }, ''); return open(v); }
async function open(v, keep) { view = v; $('toast').className = ''; tabs(); main.scrollTop = 0; draw(); if (!keep) focus(main.querySelector('.f') || $('tabs').querySelector('.on')); if (v.at === 'menus' || v.at === 'community') { if (!menus) { await site(); if (view === v) { draw(); if (!main.contains(document.activeElement)) focus(main.querySelector('.f')); } } } else if (v.at === 'saves') { saves = await api('saves'); if (view === v) draw(); } else { files = (await api('files')).files; if (view === v) draw(); } }
function tabs() { const t = $('tabs'), had = t.contains(document.activeElement); t.textContent = ''; for (const x of TABS) t.appendChild(h('button.f', { type: 'button', class: x[0] === view.at ? 'on' : '', onclick: () => { if (view.at !== x[0] || view.id != null) run(() => go({ at: x[0] })); } }, x[1])); if (had) t.querySelector('.on').focus(); }
/** Draws the page again and leaves the controller where it was. */
function draw() {
  const l = Array.prototype.slice.call(main.querySelectorAll('.f')), at = l.indexOf(document.activeElement), y = main.scrollTop; main.textContent = ''; ({ menus: view.id != null ? menuPage : menuList, community: view.id != null ? itemPage : itemList, saves: savesPage, ps5: ps5Page })[view.at]();
  if (at >= 0) { main.scrollTop = y; const n = main.querySelectorAll('.f'); if (n.length) n[Math.min(at, n.length - 1)].focus(); }
}
const put = function () { for (let i = 0; i < arguments.length; i++) if (arguments[i]) main.appendChild(arguments[i]); };
const empty = (title, text, b) => put(h('div.empty', null, h('h1', null, title), h('p', null, text), b && h('div.row', null, b)));
const again = () => btn('Try again', async () => { menus = null; draw(); await site(true); draw(); focus(main.querySelector('.f')); }, 'main');

function menuList() {
  if (!menus) return empty('Looking for menus…', 'One moment.'); if (!menus.length) return empty('No connection to xyralscripts.dev', 'Check the internet connection of the PS5. Your saves and the files on USB work without it.', again());
  const first = menus.find(m => m.setups.some(s => runs(s.titleId))) || menus.find(m => m.setups.some(s => games[s.titleId] && games[s.titleId].there)) || menus[0], here = m => { const g = games[setup(m).titleId]; return g ? g.there ? 'Installed' : 'Not on this PS5' : ''; };
  back(SITE + first.cover); const live = m => () => back(SITE + m.cover);
  put(h('div.hero', null, h('span.tag', null, first.setups.some(s => runs(s.titleId)) ? 'The game is running' : first.mode), h('h1', null, first.name), h('p', null, first.tagline), h('div.row', null, btn('Open', () => go({ at: 'menus', id: first.slug }), 'main'), offline && h('span.dim', null, 'No connection. This is the list from last time.'))),
    h('h2', null, 'All menus'), h('div.cards', null, menus.map(m => card(SITE + m.cover, m.short + ' ' + m.mode, m.version + (here(m) ? ', ' + here(m).toLowerCase() : ''), () => go({ at: 'menus', id: m.slug }), live(m)))));
}
function card(pic, name, small, go_, on) { return h('button.f.card', { type: 'button', onclick: () => run(go_), onfocus: on }, h('span.pic', null, pic && h('img', { src: pic, alt: '', onerror: function () { this.style.display = 'none'; } })), h('span.in', null, h('b', null, name), h('small', null, small))); }
const lines = l => h('ul.lines', null, l.map(x => h('li', null, h('i', { class: x[0] ? 'ok' : 'no' }, x[0] ? '✓' : '!'), x[1])));
const steps = l => h('ul.lines', null, l.map((x, i) => h('li', null, h('i', null, i + 1), x)));
function menuPage() {
  const m = (menus || []).find(x => x.slug === view.id); if (!m) return empty('One moment…', 'Looking for this menu.'); back(SITE + m.cover); const s = setup(m), waits = S.armed && S.armed.path === FILES + (m.file || {}).name;
  put(h('div.item', null, h('div.text', null, h('span.tag', null, m.mode + ', ' + m.version), h('h1', null, m.name), h('p', null, m.tagline),
    h('div.row', null, btn('Send', () => send(m), 'main', !m.file), m.when === 'open' && (waits ? btn('Stop waiting', stop) : btn('Send when the game starts', () => wait(m), '', !m.file)), btn('Saves', () => { pick = s.titleId; go({ at: 'saves' }); })),
    m.warning && h('div.box', null, h('p', null, m.warning)), h('div.box', null, h('h3', null, 'How it goes'), steps(m.steps), m.after && h('p.dim', { style: { marginTop: '1.2rem' } }, m.after))),
    h('div.side', null, h('div.box', null, h('h3', null, 'Does it fit?'), lines(fit(m))), m.controls.length > 0 && h('div.box', null, h('h3', null, 'Buttons'), h('table.pads', null, m.controls.map(c => h('tr', null, h('td', null, c[0].join(' + ')), h('td', null, c[1]))))))));
}

function itemList() {
  if (!items) return empty('Looking at the community…', 'One moment.'); back('');
  if (!items.length) return offline ? empty('No connection to xyralscripts.dev', 'Check the internet connection of the PS5.', again()) : empty('Nothing here yet', 'Members share menus, payloads and homebrew on xyralscripts.dev/share. What XyraL approved shows up here.');
  put(h('h2', null, 'Shared by members'), h('div.cards', null, items.map(i => card(i.cover && SITE + i.cover, i.name, i.kind + ' by ' + i.by + (fits(i) === false ? ', other firmware' : ''), () => go({ at: 'community', id: i.id }), () => back(i.cover && SITE + i.cover)))));
}
function itemPage() {
  const i = (items || []).find(x => x.id === view.id); if (!i) return empty('One moment…', 'Looking for this upload.'); back(i.cover && SITE + i.cover); const f = fits(i), l = [];
  if (f != null) l.push([f, f ? 'Made for your firmware, ' + S.firmware : 'Made for ' + range(i).toLowerCase() + '. Yours is ' + S.firmware + '.']); l.push([i.checked, i.checked ? 'XyraL tried it' : 'XyraL looked at it, but did not try it.']); if (i.works + i.fails) l.push([i.works >= i.fails, 'It worked for ' + i.works + ' of ' + (i.works + i.fails)]);
  put(h('div.item', null, h('div.text', null, h('span.tag', null, i.kind + ' by ' + i.by + ', ' + i.tag), h('h1', null, i.name), h('p', null, i.summary), h('div.row', null, btn('Send', () => send(i), 'main')), i.steps.length > 0 && h('div.box', null, h('h3', null, 'How it goes'), steps(i.steps)), i.about && h('div.box', null, i.about.split(/\n+/).map(t => h('p', null, t)))),
    h('div.side', null, h('div.box', null, h('h3', null, 'Does it fit?'), lines(l)), h('div.box', null, h('p', null, range(i)), i.game && h('p', null, i.game + (i.gameVersion ? ', version ' + i.gameVersion : '')), i.credit && h('p', null, 'Made by ' + i.credit), h('p.dim', null, i.file.name + ', ' + size(i.file.size))))));
}

let pick = null, who = null;
function savesPage() {
  back(''); if (!saves) return empty('Reading your saves…', 'One moment.'); if (!saves.saves.length) return empty('No saves yet', 'Once a game has saved on this PS5, it shows up here.');
  const many = saves.users.length > 1, name = g => g.name || g.title, l = saves.saves.slice().sort((a, b) => b.at - a.at); let g = l.find(x => x.title === pick && (!who || x.user === who)) || l[0]; pick = g.title; who = g.user;
  const user = u => (saves.users.find(x => x.id === u) || { name: u }).name, mine = saves.slots.filter(s => s.title === g.title && s.user === g.user), open_ = runs(g.title), reread = async () => { saves = await api('saves'); draw(); };
  const act = (what, text, args, said) => async () => { const r = await job(text, () => api('save', Object.assign({ do: what, user: g.user, title: g.title }, args))); toast(typeof said === 'function' ? said(r) : said); await reread(); };
  const keep = async () => { const n = await ask('Keep this save', 'Pick a name, or type your own.', [['Keep', true, 'main']], ['Main save', 'Before mods', '100 percent', 'Second run'].find(x => !mine.some(s => s.name === x)) || 'Save ' + (mine.length + 1)); if (n != null) await act('keep', 'Keeping your ' + name(g) + ' save', { name: n }, 'Kept as "' + n.trim() + '".')(); };
  const load = async s => { if (await ask('Load "' + s.name + '"?', ['Your save from now is kept in a slot of its own first, so you can go back.', 'Close the game before you continue.'], [['Load it', true, 'main']])) await act('load', 'Loading "' + s.name + '"', { id: s.id }, r => 'Loaded. Start the game to check it.' + (r.stay ? ' ' + r.stay + (r.stay === 1 ? ' other save file' : ' other save files') + ' of the game stayed as they were.' : ''))(); };
  const rename = async s => { const n = await ask('A new name', null, [['Save', true, 'main']], s.name); if (n != null) await act('rename', 'Renaming', { id: s.id, name: n }, 'Renamed.')(); }, drop = async s => { if (await ask('Delete "' + (s.name || 'this slot') + '"?', 'Only this slot is deleted. The save in the game stays.', [['Delete it', true, 'bad']])) await act('delete', 'Deleting', { id: s.id }, 'Deleted.')(); };
  put(h('div.saves', null, h('div.games', null, l.map(x => h('button.f.game', { type: 'button', class: x === g ? 'on' : '', onclick: () => { pick = x.title; who = x.user; draw(); } }, h('span.none', null, name(x).charAt(0), h('img', { src: '/game?title=' + x.title, alt: '', onerror: function () { this.style.display = 'none'; } })), h('span', null, h('b', null, name(x)), h('small', null, (many ? user(x.user) + ', ' : '') + (x.at ? when(x.at) : 'no save now')))))),
    h('div.slots', null, h('h1', null, name(g)), h('p', null, g.at ? 'The save in the game now: ' + when(g.at) + ', ' + size(g.size) + '.' : 'The PS5 has no save for this game right now. Start the game and let it save once, then you can load a slot.'), open_ && h('p.tag.no', null, 'The game is open. Close it to keep or load a save.'), h('div.row', null, btn('Keep this save', keep, 'main', !g.at)),
      mine.map(s => h('div.slot', null, h('span', null, h('b', null, s.damaged ? 'Damaged slot' : s.name), h('small', null, s.damaged ? 'It can only be deleted.' : [when(s.made) + ', ' + size(s.size) + (s.auto ? ', made by itself' : ''), s.now && [' ', h('em', null, 'In the game now')]])), !s.damaged && btn('Load', () => load(s), 'slim main', s.now || !g.at), !s.damaged && btn('Rename', () => rename(s), 'slim'), btn('Delete', () => drop(s), 'slim bad'))),
      !mine.length && h('p.dim', null, 'No slots yet. Keep your save now, then you can play on, try something, and come back to it.'), h('p.dim', { style: { marginTop: '1.6rem' } }, 'Slots only work on this PS5 and for the same user.'))));
}

function ps5Page() {
  back(''); const own = f => f.path.indexOf(FILES) === 0;
  const sendFile = async f => { if (!await ask('Send ' + f.name + '?', own(f) ? null : 'XyraL did not check this file. Only send files from people you trust.', [['Send', true, 'main']])) return; await job('Sending ' + f.name, () => api('send', { path: f.path })); toast(f.name + ' was sent.'); await look(); draw(); };
  const drop = async f => { if (await ask('Delete ' + f.name + '?', 'You can download it again.', [['Delete it', true, 'bad']])) { await api('drop', { path: f.path }); files = (await api('files')).files; toast('Deleted.'); draw(); } };
  const tile = async () => { if (!await ask('Put XyraL on the home screen?', ['The PS5 gets an icon that opens this page. It works while XyraL is running, so send XyraL again after each jailbreak, or put it in your start-up list.', 'You can delete the icon like any other app.'], [['Add the icon', true, 'main']])) return; await job('Adding the icon', () => api('tile')); toast('Done. Look for XyraL on the home screen.'); await look(); draw(); };
  const quiet = async () => { await api('quiet', { do: S.quiet ? 'off' : 'on' }); await look(); draw(); };
  put(h('div.two', null, h('div', null, h('h2', null, 'Right now'), h('div.box', null, h('div.nums', null, S.cpu > 0 && h('div', null, h('b', null, S.cpu + ' °C'), 'Processor'), S.soc > 0 && h('div', null, h('b', null, S.soc + ' °C'), 'Chip'), S.duty >= 0 && h('div', null, h('b', null, S.duty + '%'), 'Fan'))),
    h('div.box', null, S.drives.map(d => [h('p', null, d.name + ': ' + size(d.free) + ' free of ' + size(d.all)), h('div.meter', null, h('i', { style: { width: (d.all ? (1 - d.free / d.all) * 100 : 0) + '%' } }))])), h('div.box', null, h('h3', null, 'Payloads that run'), S.running.length ? S.running.map(x => h('p', null, x.replace(/\.elf$/i, ''))) : h('p.dim', null, S.knows === false ? 'The PS5 does not say.' : 'None.')),
    h('h2', null, 'This page'), h('div.row', { style: { marginTop: 0 } }, btn(S.tile ? 'Add the icon again' : 'Put XyraL on the home screen', tile, S.tile ? '' : 'main'), btn(S.quiet ? 'Open by itself after sending: off' : 'Open by itself after sending: on', quiet)), h('p.dim', null, 'XyraL ' + (S.version || ''))),
    h('div.files', null, h('h2', null, 'Payloads you can send'), files ? files.length ? files.map(f => h('div.slot', null, h('span', null, h('b', null, f.name), h('small', null, f.place + ', ' + size(f.size))), btn('Send', () => sendFile(f), 'slim main'), own(f) && btn('Delete', () => drop(f), 'slim bad'))) : h('p.dim', null, 'None. Put .elf files on a USB drive, or send a menu once.') : h('p.dim', null, 'Looking…'))));
}

window.onpopstate = e => { if (skip) { skip = false; return; } if (asking) { asking(null); return; } run(() => open(e.state && e.state.view || { at: 'menus' })); };
history.replaceState({ view: view }, ''); document.body.className = 'keys';
run(async () => { await look(); await open(view); }); let was = '';
setInterval(async () => { if (busy || asking || document.hidden) return; await look(); const now = JSON.stringify([S.game && S.game.title, S.armed, S.running, view.at === 'ps5' && [S.cpu, S.soc, S.duty]]); if (now !== was) { was = now; if (!asking) draw(); } }, 4000);
