import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, dialog, confirm, ask, job, size, day, run, set } from './core.js';
import { needFtp } from './console.js';
import { copy, count, showCopies } from './copies.js';
import { view as viewPic } from './captures.js';
import { installFiles } from './play.js';
import { ready, needHelper, relocate, unpack } from './helper.js';

let path = '/data', rows = [], sel = new Set(), draw = () => { }, load = async () => { }, word = '';
const PIC = /\.(png|jpe?g|jxr)$/i;
const join = (a, b) => (a === '/' ? '' : a) + '/' + b;
const own = p => /^\/(data|mnt\/(usb|ext)\d+)\/./.test(p);
const free = p => S.settings.unlocked || /^\/(data|mnt\/(usb|ext)\d+)(\/|$)/.test(p);
const PLACES = [['Data', '/data'], ['Homebrew', '/data/homebrew'], ['Our menus', '/data/xyralscripts'], ['BO2 scripts', '/data/DeadOps'], ['USB and storage', '/mnt'], ['Games', '/user/app'], ['Saves', '/user/home'], ['Everything', '/']];

export async function uploadHere(paths) {
  if (!paths.length) return; const to = path;
  const there = paths.map(p => p.replace(/\\+$/, '').split('\\').pop()).filter(n => rows.some(r => r.name === n));
  if (there.length && !await confirm('Replace what is there?', `${there.slice(0, 5).join(', ')}${there.length > 5 ? ` and ${there.length - 5} more` : ''} ${there.length === 1 ? 'is' : 'are'} already in ${to}.`, 'Replace', true)) return;
  await copy({ up: true, paths, to });
}

const TEXT = /\.(txt|log|json|ini|conf|cfg|xml|gsc|csc|lua|js|md|html|css|yml|yaml|lst)$/i;
async function openText(r) {
  const p = join(path, r.name), text = await call('readText', { path: p }), ro = !free(p);
  const t = h('textarea.editor', { value: text, readOnly: ro, spellcheck: false, 'aria-label': r.name });
  const back = text.includes('\r\n') ? s => s.replace(/\r?\n/g, '\r\n') : s => s;
  await dialog(r.name, t, ro ? [['Close']] : [['Close'], ['Save to PS5', async () => { await call('writeText', { path: p, text: back(t.value) }); toast(`${r.name} saved.`); await load(); return true; }, 'main']], { class: 'big', ready: () => { t.focus(); t.setSelectionRange(0, 0); } });
}

export default {
  id: 'files', label: 'Files',
  view(el, to) {
    if (to) path = to;
    const side = h('nav.side', { 'aria-label': 'Places' }), top = h('div.top.ftop'), body = h('div.fbody', { tabIndex: 0 }); let state = '', seq = 0, last = null, found = null; sel.clear();
    el.append(side, h('div.col', top, body));
    const go = p => { path = p; word = ''; found = null; sel.clear(); last = null; return load(); };
    load = async () => {
      const my = ++seq, wait = needFtp('your files'); if (wait) { state = 'wait'; rows = []; return draw(wait); }
      try { const r = await call('ls', { path }); if (my !== seq) return; rows = r; state = 'ok'; draw(); }
      catch (e) { if (my !== seq) return; rows = []; state = 'bad'; draw(h('div.empty', h('h3', 'This folder did not open'), h('p', e.message), h('div.row', btn('Go to /data', () => go('/data')), btn('Try again', load, { icon: 'refresh' })))); }
    };
    const shown = () => rows.filter(r => !word || r.name.toLowerCase().includes(word.toLowerCase()));
    const pins = () => S.settings.pins ?? [], pin = () => set({ pins: pins().includes(path) ? pins().filter(p => p !== path) : [...pins(), path] }).then(() => draw());
    const hunt = async () => { const w = word.trim(), at = path; if (w.length < 2) throw new Error('Type at least two letters.'); const r = await job(`Searching ${at} for ${w}`, 'search', { path: at, word: w }); if (path !== at) return; found = { ...r, word: w }; sel.clear(); draw(); };
    const mv = async (copy) => {
      const l = picked(), at = path, to = await ask(`${copy ? 'Copy' : 'Move'} ${l.length === 1 ? l[0].name : l.length + ' items'}`, 'To this folder on the PS5', path, copy ? 'Copy' : 'Move', copy || ready() ? 'It can be on another drive. The PS5 does it by itself, so nothing goes over the network.' : 'The folder has to be there already, and on the same drive. With the XyraL Helper it can be on another one.'); if (!to || to === at) return; const d = '/' + to.split('/').filter(Boolean).join('/'), there = await call('ls', { path: d });
      const twice = l.filter(r => there.some(x => x.name === r.name)); if (twice.length) throw new Error(`${twice[0].name} is already in ${d}. Nothing was ${copy ? 'copied' : 'moved'}.`); if (l.some(r => r.dir && (d + '/').startsWith(join(at, r.name) + '/'))) throw new Error('A folder cannot go into itself.');
      if (copy && !own(join(d, 'x'))) throw new Error('A copy on the PS5 itself can only go to /data, USB or extended storage.'); if (copy && !await needHelper('The file server cannot copy on the PS5 itself.')) return;
      try { for (const r of l) { const a = join(at, r.name), b = join(d, r.name); copy || ready() && own(a) && own(b) ? await relocate(`${copy ? 'Copying' : 'Moving'} ${r.name}`, a, b, !copy) : await call('rename', { from: a, to: b }); } toast(`${copy ? 'Copied' : 'Moved'} to ${d}.`, 'ok', ['Go there', () => tell('go', ['files', d])]); } finally { if (path === at) { sel.clear(); await load(); } }
    };
    const unz = async () => { const at = path; try { await unpack(join(at, picked()[0].name)); } finally { if (path === at) await load(); } };
    const picked = () => rows.filter(r => sel.has(r.name));
    const get = async ask1 => { const into = ask1 ? await call('pickFolder', { title: 'Where should it go?' }) : ''; if (into === null) return; await copy({ up: false, items: picked().map(r => ({ path: join(path, r.name), dir: r.dir, size: r.size })), to: into }); };
    const del = async () => {
      const l = picked(), at = path; let n = l.filter(r => !r.dir).length, z = l.filter(r => !r.dir).reduce((a, r) => a + r.size, 0);
      for (const r of l.filter(r => r.dir)) { const m = await call('measure', { path: join(at, r.name) }); n += m.files; z += m.size; }
      if (!await confirm(l.length === 1 ? `Delete ${l[0].name}?` : `Delete ${l.length} items?`, h('div', h('p', `${n} ${n === 1 ? 'file' : 'files'}, ${size(z)}, from ${at} on your PS5.`), h('p', 'This cannot be undone.')), 'Delete', true)) return;
      for (const r of l) await job(`Deleting ${r.name}`, 'rm', { path: join(at, r.name), dir: r.dir }); toast('Deleted.'); sel.clear(); await load();
    };
    const ren = async () => { const r = picked()[0], n = await ask('Rename', 'New name', r.name, 'Rename'); if (!n || n === r.name) return; if (n.includes('/')) throw new Error('A name cannot have a / in it.'); if (rows.some(x => x.name === n)) throw new Error(`${n} is already there.`); await call('rename', { from: join(path, r.name), to: join(path, n) }); sel.clear(); await load(); };
    const mk = async () => { const n = await ask('New folder', 'Name', '', 'Make it'); if (!n) return; if (n.includes('/')) throw new Error('A name cannot have a / in it.'); await call('mkdir', { path: join(path, n) }); await load(); };
    const up = async folder => { const p = folder ? await call('pickFolder', { title: 'Choose a folder to copy' }) : await call('pick', { many: true, title: 'Choose files to copy' }); await uploadHere(folder ? (p ? [p] : []) : p); };
    const click = (e, r) => {
      const rows = shown(), i = rows.indexOf(r);
      if (e.shiftKey && last != null) { sel = new Set(rows.slice(Math.min(i, last), Math.max(i, last) + 1).map(x => x.name)); }
      else if (e.ctrlKey) { sel.has(r.name) ? sel.delete(r.name) : sel.add(r.name); last = i; } else { sel = new Set([r.name]); last = i; }
      paint();
    };
    const open = r => r.dir ? go(join(path, r.name)) : TEXT.test(r.name) && r.size < 2e6 ? openText(r) : PIC.test(r.name) ? viewPic({ ...r, path: join(path, r.name) }, shown().filter(x => PIC.test(x.name)).map(x => ({ ...x, path: join(path, x.name) }))) : (sel = new Set([r.name]), paint(), toast('Use Copy to PC to open this kind of file.'));
    function paint() { body.querySelectorAll('[data-n]').forEach(x => x.setAttribute('aria-selected', sel.has(x.dataset.n))); tools(); }
    const filter = h('input.search', { type: 'search', placeholder: 'Filter, Enter searches inside', 'aria-label': 'Filter this folder', oninput: () => { word = filter.value; found = null; last = null; if (sel.size) { sel.clear(); tools(); } table(); }, onkeydown: e => { if (e.key === 'Enter') run(hunt); if (e.key === 'Escape') e.stopPropagation(); } });
    function tools() {
      const parts = path.split('/').filter(Boolean), n = sel.size, w = free(path), under = w && path !== '/data' || path === '/data';
      fill(top, h('div.crumbs', { role: 'navigation', 'aria-label': 'Folder' }, ibtn('back', 'Up one folder', () => go('/' + parts.slice(0, -1).join('/')), { disabled: !parts.length }), h('button', { type: 'button', onclick: () => go('/') }, 'PS5'), parts.map((p, i) => [h('i', '/'), h('button', { type: 'button', onclick: () => go('/' + parts.slice(0, i + 1).join('/')) }, p)]), ibtn('refresh', 'Read again', load), path !== '/' && ibtn('pin', pins().includes(path) ? 'Take out of the list on the left' : 'Keep in the list on the left', pin, { pressed: pins().includes(path), class: 'star' })),
        h('div.row', n ? [h('span.meta', `${n} selected`), btn('Copy to PC', () => get(false), { kind: 'main', icon: 'down' }), btn('Copy to…', () => get(true)), n === 1 && ibtn('edit', 'Rename', ren, { disabled: !w }), ibtn('move', 'Move to another folder', () => mv(), { disabled: !w }), ibtn('copy', 'Copy to another folder on the PS5', () => mv(true)), n === 1 && /\.zip$/i.test(picked()[0]?.name) && !picked()[0].dir && btn('Unpack', unz, { icon: 'zip' }), ibtn('trash', 'Delete', del, { disabled: !w })]
          : [filter, btn('Copy files here', () => up(false), { kind: 'main', icon: 'up', disabled: !under || !w }), btn('Copy a folder', () => up(true), { disabled: !w }), btn('New folder', mk, { icon: 'plus', disabled: !w })]));
    }
    draw = msg => {
      fill(side, ...PLACES.map(([t, p]) => h('button', { type: 'button', 'aria-current': p === path ? 'true' : null, onclick: () => go(p) }, t)), pins().filter(p => !PLACES.some(x => x[1] === p)).map(p => h('button', { type: 'button', title: p, 'aria-current': p === path ? 'true' : null, onclick: () => go(p) }, p.split('/').pop(), icon('pin'))), h('hr'), h('button', { type: 'button', onclick: () => showCopies() }, 'Copies', h('em', count() || '')), h('p.note', S.settings.unlocked ? 'Protection is off. Be careful outside /data.' : 'Only /data, USB and extended storage can be changed here. The rest is look and copy only.'));
      top.hidden = state === 'wait'; if (filter.value !== word) filter.value = word; tools(); table(msg);
    };
    function table(msg) {
      const rows = shown();
      if (found && !msg) return fill(body, h('div.ph', h('h3', `${found.found.length}${found.more ? ' or more' : ''} found for “${found.word}” in ${path}`), btn('Back to the folder', () => { found = null; word = ''; draw(); }, { icon: 'back' })), found.found.length ? h('table', h('tbody', found.found.map(r => h('tr', { ondblclick: () => go(r.dir ? r.path : r.path.replace(/\/[^/]+$/, '') || '/') }, h('td', icon(r.dir ? 'folder' : 'file'), h('span', r.path)), h('td', r.dir ? '' : size(r.size)), h('td', btn('Go there', () => go(r.path.replace(/\/[^/]+$/, '') || '/'))))))) : h('p.note', 'Nothing with that name in here.'));
      fill(body, msg ?? (rows.length ? h('table', { role: 'grid', 'aria-multiselectable': 'true' }, h('thead', h('tr', h('th', 'Name'), h('th', 'Size'), h('th', 'Changed'))), h('tbody', rows.map(r => h('tr', { 'data-n': r.name, 'aria-selected': String(sel.has(r.name)), tabIndex: -1, onclick: e => click(e, r), ondblclick: () => run(() => open(r)) }, h('td', icon(r.dir ? 'folder' : 'file'), h('span', r.name)), h('td', r.dir ? '' : size(r.size)), h('td', day(r.mtime))))))
        : h('div.empty', h('h3', word ? 'No match in this folder' : 'This folder is empty'), h('p', word ? 'Press Enter to search the folders inside it too.' : free(path) ? 'Drop files here to copy them over.' : ''))));
    }
    body.addEventListener('click', e => { if (!e.target.closest('tr')) { sel.clear(); paint(); } });
    body.addEventListener('keydown', e => {
      const rows = shown(); if (found || !rows.length) return; const one = picked()[0];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const i = Math.max(0, Math.min(rows.length - 1, (last ?? -1) + (e.key === 'ArrowDown' ? 1 : -1))); last = i; sel = new Set([rows[i].name]); paint(); body.querySelector(`[aria-selected=true]`)?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter' && one) run(() => open(one)); else if (e.key === 'Backspace') run(() => go('/' + path.split('/').filter(Boolean).slice(0, -1).join('/')));
      else if (e.key === 'Escape') { sel.clear(); last = null; paint(); } else if (e.key === 'Delete' && sel.size && free(path)) run(del); else if (e.key === 'F2' && sel.size === 1 && free(path)) run(ren); else if (e.key === 'a' && e.ctrlKey) { e.preventDefault(); sel = new Set(rows.map(r => r.name)); paint(); }
    });
    draw(needFtp('your files') ?? h('p.note', 'Reading…')); load(); let was = S.status?.ftp;
    const off = [on('status', () => { if (was !== S.status?.ftp || state === 'wait') { was = S.status?.ftp; load(); } }), on('console', load), on('reload', load), on('copied', j => { if (j.up && (path === j.to || path.startsWith(j.to + '/'))) load(); }), on('copycount', n => { const e = side.querySelector('em'); if (e) e.textContent = n || ''; })];
    return () => { seq++; draw = () => { }; load = async () => { }; off.forEach(f => f()); };
  }
};
