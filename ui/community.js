// What members shared on xyralscripts.dev and XyraL approved. The app only reads there: liking, reporting and uploading happen on the website.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, confirm, size, day, set, run, empty } from './core.js';
import { send, have, stale, download, firmware, fwNote } from './console.js';
import { shared, loadShared, SITE, runs } from './data.js';
import { installFiles } from './play.js';
import { addFiles as addAddons } from './addons.js';

export const KINDS = { menu: ['Mod menu', 'Mod menus', '#ff6fb0'], homebrew: ['Homebrew', 'Homebrew', '#ffb45c'], payload: ['Payload', 'Payloads', '#ff7d5c'], cheats: ['Cheats', 'Cheats', '#b9ee5a'], theme: ['Theme', 'Themes', '#c2a6ff'], tool: ['PC tool', 'PC tools', '#7ce8ff'], other: ['Other', 'Other', '#d9cfe8'] };
const SORT = { new: ['Newest first', i => i.at], liked: ['Most liked', i => i.likes], got: ['Most downloaded', i => i.downloads] };
let word = '', kind = '', fits = false, sort = 'new', spot = 0;

const web = path => call('url', { url: SITE + path }), page = i => web('/c/' + i.id);
const fw = i => i.fwFrom && i.fwTo && i.fwFrom !== i.fwTo ? `${i.fwFrom} to ${i.fwTo}` : i.fwFrom && !i.fwTo ? `${i.fwFrom} and up` : i.fwFrom ?? (i.fwTo ? `up to ${i.fwTo}` : '');
const said = i => i.works + i.fails, people = n => n === 1 ? '1 person' : `${n} people`;

/** A picture from the website. The engine fetches it when it comes into view, and only then the window can show it. */
const watch = new IntersectionObserver(l => l.forEach(e => { if (e.isIntersecting) { watch.unobserve(e.target); e.target.load(); } }), { rootMargin: '300px' });
const LOOK = { menu: 'menus', homebrew: 'home', payload: 'payloads', cheats: 'star', theme: 'looks', tool: 'tools' };
function picture(id, focus, whole, kind) {
  const el = h('div.cpic', { class: whole ? 'whole' : '' }, icon(LOOK[kind] ?? 'community')); if (!id) return el;
  el.load = async () => { if (!await call('communityPic', { id }).catch(() => false)) return; const i = h('img', { alt: '', src: 'pics/' + id, draggable: false }); i.style.objectPosition = `${focus}% ${focus}%`; el.replaceChildren(i); };
  watch.observe(el); return el;
}

/** The words of the maker. Lines that start with a dash become a list, and nothing in it is ever read as HTML. */
const prose = t => t.split(/\n{2,}/).map(part => {
  const rows = part.split('\n').map(r => r.replace(/^\s*#{1,6}\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1').trimEnd()).filter(r => r.trim());
  return !rows.length ? null : rows.every(r => /^\s*[-*•]\s+/.test(r)) ? h('ul.plain', rows.map(r => h('li', r.replace(/^\s*[-*•]\s+/, '')))) : h('p', rows.flatMap((r, i) => i ? [h('br'), r] : [r]));
});

/** Gets the file. Before the first time it says who it is from, unless XyraL tried it. */
async function get(it, i, ask) {
  if (ask && !i.checked && !have(it) && !await confirm(`Download ${i.name}?`, `${i.by} shared this${i.credit ? `, and ${i.credit} made it` : ''}. XyraL looked at it before it went online, but has not tried it on a PS5. It gets full control of your PS5, like every payload.`, 'Download it')) return null;
  return download(it);
}
const file = it => have(it).path;
const show = it => call('showFile', { path: file(it) });

/** What can be done with a file, by its type: [label, work, icon]. */
function actions(it, i) {
  const got = have(it), up = stale(it), menu = S.menus.find(m => !m.addon && m.repo?.toLowerCase().replace(/^https:\/\/github\.com\//, '') === i.repo.toLowerCase()), again = got && !up;
  if (menu) return [[`Open in Mod menus`, () => tell('go', ['menus', menu.slug]), 'menus']];
  if (i.repo.toLowerCase() === 'xyral/xs-toolbox') return [];
  if (i.flag) return got && runs(got) ? [['Send the one on this PC', () => send(it), 'send']] : [];
  const fresh = up && [`Update to ${i.tag}`, () => get(it, i), 'down'];
  if (runs(i)) return [[got ? 'Send to PS5' : 'Download and send', async () => {
    const no = fwNote(i); if (no && !await confirm('This may not work', no, 'Send anyway', true)) return;
    if (!got && !await get(it, i, true)) return; return send(it);
  }, 'send'], fresh];
  if (i.type === 'pkg') return [[again ? 'Install on the PS5' : 'Download and install', async () => {
    const no = fwNote(i); if (no && !await confirm('This may not work', no, 'Install anyway', true)) return;
    if (!again && !await get(it, i, true)) return; return installFiles([file(it)]);
  }, 'down'], again && ['Show the file', () => show(it), 'folder']];
  if (i.type === 'xyral') return [['Add to the Toolbox', async () => { if (!again) await get(it, i); return addAddons([file(it)]); }, 'plus']];
  return [again ? ['Show the file', () => show(it), 'folder'] : ['Download', async () => { await get(it, i); toast(`${i.name} is in your Documents, under XyraL Toolbox.`, 'ok', ['Show the file', () => show(it)]); }, 'down']];
}
const after = i => ({ exe: 'This is a Windows program. The app downloads it and never opens it for you.', msi: 'This is a Windows program. The app downloads it and never opens it for you.', pkg: 'Installing works when your jailbreak can install packages.', zip: 'You get the .zip file. Unpack it on your PC, or copy it over in Files and unpack it there with the XyraL Helper.' })[i.type] ?? (i.kind === 'cheats' ? 'Copy the file to the folder of your cheat menu in Files.' : null);

const tags = i => [i.checked && h('span.tag.ok', icon('ok'), 'Tried by XyraL'), i.game && h('span.tag', i.game), fw(i) && h('span.tag', 'FW ' + fw(i))];
function card(it, pick) {
  const i = it.share, got = have(it);
  return h('button.ccard', { type: 'button', 'data-shared': i.id, style: { '--k': KINDS[i.kind][2] }, onclick: () => { spot = document.getElementById('main').scrollTop; tell('go', ['community', i.id]); } }, picture(i.cover, i.focus, false, i.kind),
    h('div.cin', h('div.ctop', h('span.ck', pick ? `Pick of the week, ${KINDS[i.kind][0].toLowerCase()}` : KINDS[i.kind][0]), h('span.cnum', said(i) > 0 && h('span', { title: `Worked for ${i.works} of ${said(i)}` }, icon('ok'), `${i.works}/${said(i)}`), h('span', { title: 'Likes' }, icon('heart'), String(i.likes)))),
      h('h3', i.name), h('p', i.summary), h('div.cfoot', h('span.cby', got ? stale(it) ? 'Update is out' : 'On this PC' : i.by), tags(i))));
}

function list(el) {
  const head = h('div.top'), chips = h('div.chips', { role: 'group', 'aria-label': 'What to show' }), grid = h('div.cgrid'), find = h('input.search', { type: 'search', placeholder: 'Name, game or maker', value: word, 'aria-label': 'Search the community', oninput: () => { word = find.value; draw(); } });
  const order = h('select.sortby', { 'aria-label': 'Order', onchange: () => { sort = order.value; draw(); } }, Object.entries(SORT).map(([k, [t]]) => h('option', { value: k, selected: k === sort }, t)));
  fill(head, h('div', h('h1', 'Community'), h('p', 'Shared by members. XyraL looks at every upload before it goes online.')), find, order, ibtn('refresh', 'Look again', () => loadShared(true)), btn('Upload yours', () => web('/share'), { icon: 'up' })); el.append(head, chips, grid);
  const draw = () => {
    const all = shared(), mine = firmware(), chip = (on, t, n, go) => h('button', { type: 'button', 'aria-pressed': String(on), onclick: () => { go(); draw(); } }, t, n != null && h('em', String(n)));
    if (kind && !all.some(x => x.share.kind === kind)) kind = ''; if (!mine) fits = false; chips.hidden = !all.length;
    fill(chips, chip(!kind, 'All', all.length, () => { kind = ''; }), Object.entries(KINDS).map(([k, [, t]]) => { const n = all.filter(x => x.share.kind === k).length; return n > 0 && chip(kind === k, t, n, () => { kind = k; }); }), mine && h('label.fits', h('input', { type: 'checkbox', checked: fits, onchange: e => { fits = e.target.checked; draw(); } }), `Made for my firmware, ${mine}`));
    const w = word.trim().toLowerCase(), l = all.filter(({ share: i }) => (!kind || i.kind === kind) && (!fits || (fw(i) && !fwNote(i))) && w.split(/\s+/).every(x => `${i.name} ${i.summary} ${i.game} ${i.by}`.toLowerCase().includes(x))).sort((a, b) => SORT[sort][1](b.share) - SORT[sort][1](a.share) || b.share.at - a.share.at);
    const plain = !w && !kind && !fits && sort === 'new', top = plain && l.find(x => x.share.id === S.shared?.pick); if (top) l.unshift(...l.splice(l.indexOf(top), 1));
    fill(grid, l.length ? l.map(x => card(x, x === top)) : S.shared == null && !S.sharedBad ? h('p.note', 'Asking the website…') : !all.length && S.sharedBad ? empty('The community could not be reached', S.sharedBad, btn('Try again', () => loadShared(true), { kind: 'main', icon: 'refresh' }))
      : !all.length ? empty('Nothing here yet', 'Made a menu, a payload or a homebrew app? Upload it on the website, and it shows up here once XyraL has looked at it.', btn('Upload yours', () => web('/share'), { kind: 'main', icon: 'up' })) : empty('Nothing found', fits ? 'Try another word, or show other firmware too.' : 'Try another word or another kind.', btn('Show everything', () => { word = find.value = kind = ''; fits = false; draw(); })));
  };
  draw(); document.getElementById('main').scrollTop = spot; const seen = Math.max(0, ...shared().map(x => x.share.at)); if (seen > (S.settings.sharedSeen ?? 0)) run(() => set({ sharedSeen: seen })).then(() => tell('shared-seen'));
  let was = firmware(); const off = [on('shared', draw), on('lib', draw), on('status', () => { if (was !== firmware()) { was = firmware(); draw(); } }), on('reload', () => run(() => loadShared(true)))]; run(() => loadShared(false)); return () => off.forEach(f => f());
}

function one(el, id) {
  const it0 = shared().find(x => x.share.id === id); let i = null, bad = null, at = 0, gone = false; el.append(btn('All uploads', () => tell('go', ['community']), { icon: 'back', class: 'backto' })); const box = h('div.menu.shared'); el.append(box);
  const it = () => ({ id: 'c-' + id, comm: id, group: 'comm', name: i.name, desc: i.summary, by: i.by, version: i.tag, sha256: i.sha256, date: i.at, source: 'https://github.com/' + i.repo, share: i });
  const line = (ok, text) => h('li', { class: ok == null ? 'un' : ok ? 'yes' : 'no' }, icon(ok == null ? 'q' : ok ? 'ok' : 'x'), h('span', text));
  const draw = () => {
    if (gone) return; const c = i ?? it0?.share; if (bad && !i) return fill(box, empty('This upload cannot be shown', bad, btn('Try again', load, { kind: 'main', icon: 'refresh' }))); if (!c) return fill(box, h('p.note', 'Asking the website…'));
    box.style.setProperty('--k', KINDS[c.kind][2]); const pics = i?.images?.length ? i.images : c.cover ? [c.cover] : [], me = i && it(), acts = i ? actions(me, i).filter(Boolean) : [], mine = firmware(), no = fwNote(c), n = said(c), own = i?.repo.toLowerCase() === 'xyral/xs-toolbox';
    fill(box, h('div.mmain',
      pics.length > 0 && h('div.stage', picture(pics[at], at ? 50 : c.focus, at > 0)), pics.length > 1 && h('div.thumbs', pics.map((p, k) => h('button', { type: 'button', 'aria-label': `Picture ${k + 1}`, 'aria-pressed': String(k === at), onclick: () => { at = k; draw(); } }, picture(p, 50)))),
      h('span.ck', KINDS[c.kind][0]), h('h1', c.name), h('p.lead', c.summary),
      i?.flag && h('p.warnbox', icon('warn'), i.flag === 'gone' ? 'The maker took the file off GitHub, so there is nothing to download right now.' : 'The file on GitHub is not the one XyraL approved, so it cannot be downloaded until XyraL looks at the new one.'),
      h('div.row.acts', own ? h('span.good', `This is the app you are using now, version ${S.version}.`) : acts.map(([t, go, ic], k) => btn(t, go, { kind: k ? 'big' : 'main big', icon: ic })), h('span.cby', `Shared by ${c.by}`, i?.credit && `, made by ${i.credit}`)),
      i && !own && after(i) && h('p.note', after(i)), h('div.row.ctags', tags(c)),
      i && [i.about && [h('h2', 'About it'), h('div.prose', prose(i.about))], i.steps.length > 0 && [h('h2', 'How to use it'), h('ol.steps', i.steps.map(s => h('li', s)))], i.notes && h('details', h('summary', `What is new in ${i.tag}`), h('div.prose', prose(i.notes)))]),
      h('div.stack', h('aside.panel.fit', h('h2', 'Will it work on mine?'), h('ul.checks', c.kind !== 'tool' && line(fw(c) && mine ? !no : null, no ?? (fw(c) ? mine ? `Made for your firmware, ${mine}` : `Made for firmware ${fw(c)}. Yours is not known yet.` : 'The maker did not say which firmware it is for.')), c.game && line(null, `Made for ${c.game}${c.gameVersion ? `, version ${c.gameVersion}` : ''}`), line(c.checked || null, c.checked ? 'XyraL tried it' : 'XyraL approved it, but did not try it'), line(n ? c.works >= c.fails : null, n ? `Worked for ${c.works} of ${people(n)}` : 'Nobody has said yet if it works')),
        i?.on.length > 0 && h('dl.facts', i.on.map(o => [h('dt', o.fw), h('dd', `worked for ${o.yes} of ${o.yes + o.no}`)])), btn('Tell others if it worked', () => page(c), { icon: 'link' })),
      i && h('aside.panel', h('h2', 'The file'), h('dl.facts', [['Name', i.file], ['Size', size(i.size)], ['Version', i.tag], ['On this PC', have(me)?.version], ['Licence', i.license], ['Downloads', String(i.downloads)], ['Updated', day(i.at)]].filter(x => x[1]).map(([a, b]) => [h('dt', a), h('dd', b)])), h('p.note', i.sha256 ? 'The app only keeps it when it is exactly the file XyraL approved.' : 'GitHub has no fingerprint for this file, so the app can only compare its size.'), h('div.row', btn('Web page', () => page(i), { icon: 'link' }), btn('Source', () => call('url', { url: 'https://github.com/' + i.repo }), { icon: 'link' }), have(me) && !own && ibtn('trash', 'Forget the download', async () => { S.lib = await call('forget', { id: me.id }); tell('lib'); })))));
  };
  const load = async () => { try { i = await call('communityItem', { id }); if (it0 && (i.at !== it0.share.at || i.tag !== it0.share.tag)) i = await call('communityItem', { id, force: true }).catch(() => i); bad = null; } // the list may already know of a newer version
     catch (e) { bad = e.message; if (i || it0) toast(e.message, 'bad'); } draw(); };
  draw(); load(); let was = firmware(); const off = [on('lib', draw), on('status', () => { if (was !== firmware()) { was = firmware(); draw(); } })]; return () => { gone = true; off.forEach(f => f()); };
}

export default { id: 'community', label: 'Community', view: (el, id) => id ? one(el, +id) : list(el) };
