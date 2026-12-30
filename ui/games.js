import { fill, S, call, on, h, btn, ibtn, icon, toast, confirm, ask, job, size, when, run, tell } from './core.js';
import { needFtp } from './console.js';
import { startGame, closeGame, installFiles, joinPieces, room } from './play.js';
import { setAuto } from './auto.js';
import { setups } from './data.js';
import { has, ready, old, needHelper } from './helper.js';

let saves = null, slots = null, backups = [], reading = false, word = '', order = 'name', wide = new Map(), sizes = new Map();
const total = id => sizes.get(id)?.reduce((a, p) => a + p.size, 0);
export default {
  id: 'games', label: 'Games',
  view(el, to) {
    let gone = false; const top = h('div.top'), grid = h('div.games'), side = h('aside.panel.saves'); el.append(h('div.col', top, grid), side); let pick = to ?? S.status?.titleId ?? null, turn = 0, measuring = false;
    const find = h('input.search', { type: 'search', placeholder: 'Search games', value: word, 'aria-label': 'Search games', oninput: () => { word = find.value; list(); } });
    const read = async () => {
      if (needFtp('your games')) return draw(); if (reading) return; reading = true; draw();
      try { const old = new Set(S.games.keys()); [saves] = await Promise.all([call('saves'), call('games').then(() => { })]); more(); } finally { reading = false; if (!gone) draw(); }
    };
    const copy = async s => { const g = S.games.get(s.title); if (S.status?.titleId === s.title && !await confirm('The game is running', 'A save that is copied while the game writes it can be damaged. Close the game first if you can.', 'Copy anyway')) return; await job(`Copying the ${g?.title ?? s.title} save`, 'backup', { user: s.user, title: s.title, name: g?.title ?? s.title }); await books(); toast('Save copied to this PC.', 'ok', ['Open folder', () => call('folder', { which: 'saves' })]); };
    const all = async () => { let n = 0; const bad = []; for (const s of saves) { if (s.title === S.status?.titleId) { bad.push(S.games.get(s.title)?.title ?? s.title); continue; } await job(`Copying ${S.games.get(s.title)?.title ?? s.title}`, 'backup', { user: s.user, title: s.title, name: S.games.get(s.title)?.title ?? s.title }).then(() => n++, e => { if (e.stopped) throw e; bad.push(S.games.get(s.title)?.title ?? s.title); }); } await books(); bad.length ? toast(`${n} copied. Not copied: ${bad.join(', ')}.`, 'bad') : toast(`${n} saves copied to this PC.`); };
    const back = async b => {
      if (!await confirm('Put this save back?', h('div', h('p', `The ${b.name} save on the PS5 is replaced with your copy from ${new Date(b.made).toLocaleString()}.`), h('p', 'The save that is there now is copied to this PC first, so you can go back. Close the game before you continue. Nothing is deleted.'), h('p', 'A copy only works on the same PS5 and the same user it came from.')), 'Put it back', true)) return;
      const r = await job(`Putting the ${b.name} save back`, 'restore', { dir: b.dir }); await books(); toast('The save is back. Start the game to check it.' + left(r.stay)); run(seeSlots);
    };
    const label = async b => { const n = await ask('Name this copy', 'Name', b.label ?? '', 'Save', 'So you find it again. A named copy is never removed by itself.'); if (n == null) return; await call('backupName', { dir: b.dir, name: n }); await books(); };

    // Several saves of one game on the PS5 itself. The helper keeps them, and asks nothing of this PC.
    const left = n => n > 0 ? ` ${n} save ${n === 1 ? 'file that is' : 'files that are'} not in it stayed too.` : '';
    const seeSlots = async () => { if (!ready() || old()) { slots = null; } else { const s = await call('slots').catch(e => ({ why: e.message })); if (gone) return; slots = s; } if (!gone) detail(); };
    const slot = async (what, s, name) => { const g = S.games.get(s.title)?.title ?? s.title, l = { keep: `Keeping the ${g} save`, load: `Loading “${s.name}”`, rename: 'Renaming the slot', delete: 'Deleting the slot' }[what]; try { return await job(l, 'slotDo', { do: what, user: s.user, title: s.title, id: s.id, name }); } finally { await seeSlots(); } };
    const keep = async s => { const n = await ask('Keep this save on the PS5', 'Name of the slot', new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), 'Keep it', 'Close the game first. The save goes on as it is, and the slot is a copy of it.'); if (n == null) return; await slot('keep', s, n); toast(`“${n}” is kept on the PS5.`); };
    const load = async s => {
      if (!await confirm(`Load “${s.name}”?`, h('div', h('p', `The save the game has now is replaced with this slot from ${new Date(s.made).toLocaleString()}.`), h('p', 'The one it has now is kept as a slot first, so you can go back. The newest five of those stay. Close the game before you continue.')), 'Load it', true)) return;
      const r = await slot('load', s); toast('Loaded. Start the game to check it.' + left(r.stay));
    };
    const rename = async s => { const n = await ask('Rename this slot', 'Name', s.name, 'Rename'); if (n == null || n === s.name) return; await slot('rename', s, n); };
    const drop = async s => { if (!await confirm(s.damaged ? 'Delete this damaged slot?' : `Delete “${s.name}”?`, 'This slot is gone for good. The save in the game stays as it is.', 'Delete it', true)) return; await slot('delete', s); toast('The slot was deleted.'); };
    function slotList() {
      const top = h('div.ph', h('h3', 'Save slots on the PS5'));
      if (!ready() || old()) return [top, h('p.note', 'Keep several saves of one game and switch between them. The XyraL Helper does it on the PS5.'), btn(old() ? 'Update the helper' : 'Start the helper', async () => { if (await needHelper('Save slots are kept by the helper on the PS5.', true)) await seeSlots(); }, { icon: 'play' })];
      if (!slots) return [top, h('p.note', 'Reading the slots…')]; if (slots.why) return [top, h('p.note', slots.why), btn('Try again', seeSlots, { icon: 'refresh' })];
      const mine = slots.saves.filter(s => s.title === pick); if (!mine.length) return [top, h('p.note', 'This game has no save on the PS5 yet.')];
      return [top, mine.map(s => {
        const l = slots.slots.filter(x => x.title === pick && x.user === s.user);
        return h('div.slots', h('div.ph', h('b', slots.users.find(u => u.id === s.user)?.name ?? s.user), btn('Keep this save', () => keep(s), { icon: 'plus', disabled: !s.files })),
          l.length ? h('div.list', l.map(x => h('div.li.slot', h('div.grow', h('b', { title: x.name }, x.damaged ? 'Damaged slot' : x.name), h('small', x.damaged ? 'It can’t be loaded any more' : [when(x.made), size(x.size), x.auto && 'made by itself'].filter(Boolean).join(', '))), x.now && h('span.state', 'In the game now'),
            h('div.row', !x.damaged && btn('Load', () => load(x), { disabled: x.now || !s.files, icon: 'up' }), !x.damaged && ibtn('edit', `Rename ${x.name}`, () => rename(x)), ibtn('trash', x.damaged ? 'Delete the damaged slot' : `Delete ${x.name}`, () => drop(x)))))) : h('p.note', 'No slots yet.'));
      })];
    }
    const books = async () => { backups = await call('backups'); if (!gone) detail(); };
    // Art and size of the picked game, asked for once.
    async function more() {
      const id = pick, my = ++turn; if (!id || !S.games.has(id) || !S.status?.ftp) return; await new Promise(r => setTimeout(r, 250)); if (my !== turn || gone) return;
      if (!wide.has(id)) { wide.set(id, await call('art', { title: id }).catch(() => null)); if (gone || pick !== id) return; detail(); }
      if (!sizes.has(id)) { const l = await call('gameSize', { title: id }).catch(() => null); if (l) sizes.set(id, l); if (!gone) { list(); if (pick === id) detail(); } }
    }
    async function measure() {
      if (measuring) return; measuring = true;
      try { for (const g of [...S.games.values()].filter(g => !g.partial && !sizes.has(g.id))) { if (gone || order !== 'size') return; const l = await call('gameSize', { title: g.id }).catch(() => null); if (l) sizes.set(g.id, l); if (!gone) list(); } } finally { measuring = false; }
    }
    function list() {
      const w = word.trim().toLowerCase(), l = [...S.games.values()].filter(g => !g.partial && (!w || `${g.title} ${g.id}`.toLowerCase().includes(w))).sort((a, b) => (b.id === S.status?.titleId) - (a.id === S.status?.titleId) || (order === 'size' ? (total(b.id) ?? -1) - (total(a.id) ?? -1) : 0) || a.title.localeCompare(b.title));
      fill(grid, ...(l.length ? l.map(g => h('button.game', { type: 'button', 'aria-pressed': String(g.id === pick), onclick: () => { pick = g.id; list(); detail(); more(); }, ondblclick: () => run(() => startGame(g.id, g.title)) }, g.icon ? h('img', { src: 'icons/' + encodeURIComponent(g.icon), alt: '', loading: 'lazy' }) : h('div.noicon', icon('games')), h('b', g.title), h('small.mono', [g.id, g.version].filter(Boolean).join('  ')), total(g.id) > 0 && h('small', room(total(g.id))), g.id === S.status?.titleId && h('em', 'Running'), S.menus.some(m => m.titleId === g.id) && h('em.has', 'Has a menu')))
        : [h('p.note', reading ? 'Reading your games…' : w ? 'No game with that name.' : 'No installed games were found.')]));
    }
    function detail() {
      const g = S.games.get(pick), ss = (saves ?? []).filter(s => s.title === pick), bs = backups.filter(b => !pick || b.title === pick), m = S.menus.find(m => setups(m).some(x => x.titleId === pick));
      const parts = sizes.get(pick), art = wide.get(pick), house = parts?.find(p => p.what === 'Game' || p.what === 'Folder');
      fill(side, g && art && h('div.gart', { style: { 'background-image': `url("shots/${encodeURIComponent(art)}")` } }), h('h2', g ? g.title : 'Saves'), g && h('p.meta', g.ps5 ? 'PS5' : 'PS4', h('span.mono', g.id), g.version && `version ${g.version}`), !g && h('p.note', 'Pick a game to copy its save.'),
        g && (g.id === S.status?.titleId ? btn('Close the game', () => closeGame(g.id, g.title), { icon: 'power' }) : btn('Start the game', () => startGame(g.id, g.title), { kind: 'main', icon: 'play' })),
        g && h('div.row', m && btn('Mod menu', () => tell('go', ['menus', m.slug]), { icon: 'menus' }), btn('Captures', () => tell('go', ['captures', g.id]), { icon: 'captures' }), house && btn('Files', () => tell('go', ['files', house.path]), { icon: 'folder' })),
        g && S.status?.ftp && (parts ? parts.length ? h('dl.facts.sizes', parts.map(p => [h('dt', p.what), h('dd', `${room(p.size)}, ${p.where.toLowerCase()}`)]), parts.length > 1 && [h('dt', 'Together'), h('dd', room(total(pick)))]) : h('p.note', 'Its files were not found, so the size is not known.') : h('p.note', 'Measuring…')),
        g && h('h3', 'Save'),
        g && (ss.length ? h('div.list', ss.map(s => h('div.li', h('div.grow', h('b', s.userName), h('small', s.mtime ? 'Changed ' + when(s.mtime) : 'Save on the PS5')), btn('Copy to PC', () => copy(s), { icon: 'down' })))) : h('p.note', saves ? 'This game has no save on the PS5.' : 'Reading saves…')),
        g && slotList(),
        h('div.ph', h('h3', 'Copies on this PC'), ibtn('folder', 'Open the folder', () => call('folder', { which: 'saves' }))),
        bs.length ? h('div.list', bs.slice(0, 30).map(b => h('div.li.kept', h('div.grow', h('b', { title: b.label }, b.label ?? (pick ? when(b.made) : b.name)), h('small', [b.label && !pick && b.name, (b.label || !pick) && when(b.made), size(b.size), b.auto && 'before restore', b.own && 'automatic'].filter(Boolean).join(', '))), h('div.row', btn('Put back', () => back(b), { disabled: !S.status?.ftp }), ibtn('edit', 'Name this copy', () => label(b)))))) : h('p.note', 'None yet. A copy is worth having before you use a mod menu.'),
        h('label.flag', h('input', { type: 'checkbox', checked: !!S.settings.autoSaves, onchange: e => run(() => setAuto(e.target.checked)) }), h('span', h('b', 'Copy saves by itself'), h('small', 'When you close a game while this app is open. The newest ten per game are kept.'))));
    }
    function draw() {
      const wait = needFtp('your games'); el.classList.toggle('alone', !!wait && !backups.length);
      if (wait) { fill(top, h('div', h('h1', 'Games')), btn('Join .pkg pieces', () => joinPieces(), { icon: 'payloads' })); fill(grid, wait); } else { fill(top, h('div', h('h1', 'Games'), h('p', reading ? 'Reading…' : `${[...S.games.values()].filter(g => !g.partial).length} installed`)), find, h('select.sort', { 'aria-label': 'Order', onchange: e => { order = e.target.value; list(); if (order === 'size') run(measure); } }, [['name', 'By name'], ['size', 'By size']].map(([v, t]) => h('option', { value: v, selected: v === order }, t))), btn('Install a .pkg', () => installFiles(), { icon: 'plus' }), btn('Join .pkg pieces', () => joinPieces(), { icon: 'payloads' }), btn('Copy all saves', all, { icon: 'down', disabled: !saves?.length }), ibtn('refresh', 'Read again', () => Promise.all([read(), seeSlots()]))); list(); }
      detail();
    }
    draw(); books(); more(); seeSlots(); let help = JSON.stringify([has()?.version, has()?.other]); document.addEventListener('saved', books); if (S.games.size === 0 || [...S.games.values()].some(g => g.partial) || !saves) run(read);
    let was = S.status?.ftp, title = S.status?.titleId;
    const off = [on('status', () => { const k = JSON.stringify([has()?.version, has()?.other]); if (k !== help) { help = k; run(seeSlots); } if (was !== S.status?.ftp) { was = S.status?.ftp; run(read); draw(); } else if (title !== S.status?.titleId) { title = S.status?.titleId; if (was) { list(); detail(); } } }), on('gamelist', () => { if (!gone && S.status?.ftp) list(); }), on('console', () => { saves = null; slots = null; pick = null; sizes.clear(); wide.clear(); draw(); run(read); }), on('reload', () => { sizes.clear(); run(read); run(seeSlots); })];
    return () => { gone = true; document.removeEventListener('saved', books); off.forEach(f => f()); };
  }
};
