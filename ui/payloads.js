import { fill, S, call, on, h, btn, ibtn, icon, toast, dialog, confirm, day, set, when, run } from './core.js';
import { send, have, stale, download, panel, warnFw } from './console.js';
import { GROUPS, item, mine, added, community, allItems, refresh, checkedAt } from './data.js';
import { drawOn, drawBoot, keep, fresh, scan, updates } from './boot.js';

let group = 'start', word = '';
const favs = () => S.settings.favs ?? [];

async function sendIt(it) {
  const w = warnFw(it); if (w && !await confirm('Wrong firmware', w, 'Send anyway', true)) return;
  if (it.group === 'all' && !have(it) && !await confirm(`Send ${it.name}?`, `This one comes from the public list. ${it.by} made it, and nobody here has tried it. It gets full control of your PS5, like every payload.`, 'Download and send')) return;
  return send(it);
}

const row = it => {
  const l = have(it), up = stale(it), fav = favs().includes(it.id);
  return h('article.pay', { class: up ? 'stale' : l ? 'got' : '' },
    ibtn('star', fav ? 'Take out of favourites' : 'Add to favourites', () => set({ favs: fav ? favs().filter(x => x !== it.id) : [...favs(), it.id] }).then(() => document.dispatchEvent(new Event('favs'))), { pressed: fav, class: 'star' }),
    h('div.grow', h('h3', it.name), h('p', it.desc), h('p.meta', it.by && `by ${it.by}`, it.version ? h('span.mono', up ? `${l.version} → ${it.version}` : l?.version ?? it.version) : 'version not known yet', it.date && day(it.date), warnFw(it) && h('span.badfw', warnFw(it)))),
    h('div.row', it.panel && btn('Page', () => panel(it), { icon: 'link', title: 'Open its page on the PS5' }), up && btn('Update', () => download(it), { icon: 'down' }), btn(l ? 'Send' : 'Get and send', () => sendIt(it), { kind: l && !up ? 'main' : '', icon: 'send' }), ibtn('q', 'Details', () => details(it))));
};

function details(it) {
  const l = have(it);
  return dialog(it.name, h('div', h('p', it.desc),
    h('dl.facts', h('dt', 'Made by'), h('dd', it.by ?? 'unknown'), h('dt', 'Newest version'), h('dd.mono', it.version ?? 'not known'), h('dt', 'On this PC'), h('dd.mono', l ? l.version : 'no'), h('dt', 'File'), h('dd.mono', it.file ?? 'not known'),
      h('dt', 'Fingerprint'), h('dd.mono.wrap', it.sha256 ?? l?.sha256 ?? 'none published'), l && [h('dt', 'Checked'), h('dd', l.checked ? 'The download matched the published fingerprint.' : 'No fingerprint was published, so it could not be compared.')]),
    h('div.row', it.source && btn('Project page', () => call('url', { url: it.source }), { icon: 'link' }), !it.menu && (l || it.url) && btn('Put on the PS5', async e => { e.currentTarget?.closest('dialog')?.done(null); await keep(it); }, { icon: 'pin' }), !l && it.url && btn('Only download', () => download(it).then(() => toast(`${it.name} is on this PC.`)), { icon: 'down' }))),
    [...(l ? [['Delete from this PC', async () => { S.lib = await call('forget', { id: it.id }); document.dispatchEvent(new Event('favs')); return true; }]] : []), ...(it.group === 'mine' ? [['Stop following', async () => { await set({ repos: S.settings.repos.filter(r => r.id !== it.id) }); document.dispatchEvent(new Event('favs')); return true; }]] : []), ['Close']]);
}

async function follow() {
  const repo = h('input', { type: 'text', placeholder: 'name/project', autofocus: true, spellcheck: false });
  const ok = await dialog('Follow a GitHub project', h('div', h('p', 'Its newest .elf then shows up here, with updates. Only add projects you trust: a payload gets full control of the PS5.'), h('label.field', h('span', 'Project, or a link to it'), repo)),
    [['Cancel', false], ['Follow', async () => {
      const r = await call('release', { repo: repo.value.trim(), force: true });
      if (!r) throw new Error('That project has no release with an .elf file in it.');
      const id = 'gh-' + r.repo.replace('/', '-').toLowerCase(); if ((S.settings.repos ?? []).some(x => x.id === id)) throw new Error('You already follow that one.');
      S.rel[r.repo + '|'] = r; await set({ repos: [...(S.settings.repos ?? []), { id, repo: r.repo, name: r.repo.split('/')[1], desc: 'From GitHub, added by you.' }] }); return true;
    }, 'main']]);
  if (ok) { group = 'mine'; document.dispatchEvent(new Event('favs')); }
}

export default {
  id: 'payloads', label: 'Payloads',
  view(el, arg) {
    if (arg) { group = arg; word = ''; }
    const side = h('nav.side', { 'aria-label': 'Groups' }), list = h('div.pays'), top = h('div.top');
    const find = h('input.search', { type: 'search', placeholder: 'Search payloads', value: word, 'aria-label': 'Search payloads', oninput: () => { word = find.value; draw(); } });
    el.append(side, h('div.col', top, list));
    const upAll = async () => { const l = allItems().filter(stale); for (const it of l) await download(it); toast(`${l.length} updated.`); };
    function draw() {
      const own = S.catalog.map(item), my = [...mine(), ...added(), ...allItems().filter(i => i.comm)], com = community(), up = allItems().filter(stale); if (group === 'up' && !up.length) group = 'start'; const ons = updates().length, here = !word && { on: drawOn, boot: drawBoot }[group];
      const gs = [['fav', 'Favourites', [...own, ...my, ...com].filter(i => favs().includes(i.id))], ['up', 'Updates', up], ...S.addons.filter(a => a.payloads).map(a => ['add:' + a.id, a.name, my.filter(i => i.group === 'add:' + a.id)]), ...Object.keys(GROUPS).map(g => [g, GROUPS[g], g === 'mine' || g === 'comm' ? (g === 'comm' ? allItems() : my).filter(i => i.group === g) : g === 'all' ? com : own.filter(i => i.group === g)])];
      const nav = (k, t, i, n) => h('button', { type: 'button', 'aria-current': !word && group === k ? 'true' : null, onclick: () => { group = k; word = find.value = ''; draw(); list.scrollTop = 0; } }, h('span.sn', icon(i), t), n > 0 && h('em.hot2', { title: `${n} ${n === 1 ? 'update' : 'updates'}` }, String(n)));
      fill(side, nav('on', 'On your PS5', 'console', ons), nav('boot', 'Start-up', 'power', 0), h('hr'), ...gs.filter(([k, , l]) => l.length || k === 'mine' || (k === 'fav')).map(([k, t, l]) => h('button', { type: 'button', 'aria-current': !word && group === k ? 'true' : null, onclick: () => { group = k; word = find.value = ''; draw(); list.scrollTop = 0; } }, t, h('em', String(l.length)))));
      if (here) { fresh(); const y = list.scrollTop; list.classList.add('here'); here(top, list); list.scrollTop = y; return; } list.classList.remove('here');
      const w = word.trim().toLowerCase(), cur = gs.find(g => g[0] === group) ?? gs[2];
      const show = w ? [...own, ...my, ...com].filter(i => `${i.name} ${i.desc} ${i.by}`.toLowerCase().includes(w)) : cur[2];
      fill(top, h('div', h('h1', w ? `“${word.trim()}”` : cur[1]), h('p', checkedAt() ? `Checked for updates ${when(checkedAt())}` : 'Not checked for updates yet')), find,
        up.length > 0 && btn(`Update all ${up.length}`, upAll, { kind: 'main', icon: 'down' }), ibtn('refresh', 'Check for updates', () => refresh(true).then(() => toast('Checked for updates.'))), btn('Follow a project', follow, { icon: 'plus' }));
      if (document.activeElement !== find && w) find.focus();
      fill(list, ...(!w && cur[0].startsWith('add:') ? [h('p.warnbox', icon('warn'), 'This list comes from an add-on. XyraLScripts did not check what is on it. Look at the project page before you send something you do not know.')] : !w && group === 'all' ? [h('p.warnbox', icon('warn'), 'This is a public list of what others made, sorted by nobody here. Look at the project page before you send something you do not know.')] : []),
        ...(show.length ? show.map(row) : [h('div.empty', h('h3', w ? 'Nothing found' : group === 'fav' ? 'No favourites yet' : 'Nothing here yet'), h('p', w ? 'Try another word, or follow the project from GitHub.' : group === 'fav' ? 'Press the star next to a payload to keep it here.' : 'Follow a GitHub project, and its newest .elf shows up here.'))]));
    }
    draw(); const off = [on('lib', draw), on('index', draw), on('shared', draw), on('boot', draw), on('status', () => { if (['on', 'boot'].includes(group) && !S.boot) draw(); }), on('reload', () => { if (['on', 'boot'].includes(group)) run(scan); })]; document.addEventListener('favs', draw); if (!S.index.size) run(() => refresh(false));
    return () => { off.forEach(f => f()); document.removeEventListener('favs', draw); };
  }
};
