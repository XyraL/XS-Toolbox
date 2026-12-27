// Add-ons: themes, payload lists and menus by other people, each in one .xyral file. The app checks every line of a file before the page sees it.
import { fill, S, call, on, tell, h, btn, ibtn, icon, confirm, dialog, toast, run, set } from './core.js';
import { mergeMenus, refresh, newer } from './data.js';
import { themes, lookOf, useLook, editTheme, applyLook } from './theme.js';

const many = (n, one) => n === 1 ? `1 ${one}` : `${n} ${one}s`, HELP = 'https://github.com/XyraL/XS-Toolbox/blob/main/docs/ADDONS.md';
export const parts = a => [a.theme && 'theme', a.payloads?.length && many(a.payloads.length, 'payload'), a.menus?.length && many(a.menus.length, 'menu')].filter(Boolean);
const changed = l => { S.addons = l; mergeMenus(); applyLook(); tell('addons'); tell('look'); tell('index'); };

/** Shows what is in an add-on, and adds it when the person agrees. */
export async function offer(a) {
  const old = S.addons.find(x => x.id === a.id), code = [...(a.payloads ?? []), ...(a.menus ?? [])];
  if (old?.mine && !await confirm(`Replace your own ${old.name}?`, 'You made that one here. What you did to it since you shared it is lost.', 'Replace it', true)) return false;
  const ok = await dialog(old ? `Update ${a.name}?` : `Add ${a.name}?`, h('div', h('p.meta', `by ${a.by}`, a.version && `version ${old?.version && old.version !== a.version ? `${old.version} → ` : ''}${a.version}`, ...parts(a)), a.about && h('p', a.about),
    a.theme && h('div.stripe', { style: { background: `linear-gradient(95deg, ${a.theme.a}, ${a.theme.b})` } }),
    code.length > 0 && [h('ul.plain.scrolly', code.map(x => h('li', h('b', x.name), ' ', h('span.mono', x.repo.replace('https://github.com/', ''))))), h('p.warnbox', icon('warn'), `XyraLScripts did not check these. ${a.by} picked them, and a payload gets full control of your PS5. Nothing is downloaded or sent until you press its button.`)]),
    [['Cancel', false], [old ? 'Update' : 'Add it', true, 'main']]); if (!ok) return false;
  changed(await call('addonPut', { addon: { ...a, ...(old?.mine ? { mine: true } : {}) } })); if (code.length) refresh(false).catch(e => console.warn(e.message));
  toast(`${a.name} was ${old ? 'updated' : 'added'}.`, 'ok', a.theme && S.settings.look !== lookOf(a) ? ['Use its theme', () => useLook(lookOf(a))] : a.payloads?.length ? ['Show me', () => tell('go', ['payloads', 'add:' + a.id])] : undefined); return true;
}
export async function addFiles(paths) { for (const path of paths) await offer(await call('addonLook', { path })); }
async function fromLink() {
  const i = h('input', { type: 'text', autofocus: true, spellcheck: false, placeholder: 'https://github.com/name/project/blob/main/list.xyral' });
  const a = await dialog('Add from a link', h('div', h('p', 'Paste the link to a .xyral file on GitHub. The app can then also tell you when there is a newer version of it.'), h('label.field', h('span', 'Link'), i)), [['Cancel', false], ['Look at it', () => call('addonLook', { url: i.value }), 'main']]); if (a) await offer(a);
}
export async function share(a) {
  const to = await call('saveAs', { filter: 'Toolbox add-on|*.xyral', title: 'Save the add-on to share it', name: a.name.replace(/[^\w -]+/g, '').trim().replace(/ +/g, '-').toLowerCase() + '.xyral' }); if (!to) return;
  await call('addonOut', { id: a.id, to }); toast(`${a.name} is ready to share. People drag the file into their Toolbox.`, 'ok', ['Show the file', () => call('showFile', { path: to })]);
}
export async function remove(a) {
  if (!await confirm(`Remove ${a.name}?`, a.mine ? 'You made this one. Without a copy of its file it is gone.' : 'Its theme, payloads and menus leave the app. What is on your PS5 stays there.', 'Remove it', true)) return;
  if (S.settings.look === lookOf(a)) await useLook('vice'); changed(await call('addonDrop', { id: a.id })); toast(`${a.name} was removed.`);
}
/** Puts things that are in this app already into one add-on. */
async function make() {
  const repos = S.settings.repos ?? [], own = themes().filter(a => a.mine), word = (p, v, max) => h('input', { type: 'text', placeholder: p, value: v ?? '', maxLength: max, spellcheck: false }), nm = word('My favourites', '', 60), by = word('Your name', S.settings.maker, 40), about = word('What it is for', '', 400), ticks = new Map();
  const tick = (x, label, what) => { const i = h('input', { type: 'checkbox', checked: false }); ticks.set(i, x); return h('label.flag', i, h('span', h('b', label), h('small', what))); }, pick = own.length > 0 && h('select', h('option', { value: '' }, 'No theme'), own.map(a => h('option', { value: a.id }, a.name)));
  const a = await dialog('Make an add-on', h('div', h('p', 'One file with your theme and the projects you like, for other people to add.'), h('div.cols', h('label.field', h('span', 'Name'), nm), h('label.field', h('span', 'Made by'), by)), h('label.field', h('span', 'About'), about), pick ? h('label.field', h('span', 'Theme'), pick) : h('p.note', 'You have no theme of your own yet. You can make one in Settings.'),
    h('h3', 'Projects you follow'), repos.length ? h('div.scrolly', repos.map(r => tick(r, r.name, r.repo))) : h('p.note', 'You follow none yet. Press “Follow a project” in Payloads, and it can go into an add-on.')), [['Cancel', false], ['Make it', async () => {
    if (!nm.value.trim() || !by.value.trim()) throw new Error('Give it a name, and say who made it.'); const l = [...ticks].filter(([i]) => i.checked).map(([, r]) => r), t = own.find(x => x.id === (pick && pick.value))?.theme; if (!l.length && !t) throw new Error('Pick a theme or at least one project.');
    const x = { xyral: 1, id: 'my-' + Date.now().toString(36), name: nm.value, by: by.value, version: '1', about: about.value, mine: true, theme: t, payloads: l.map(r => ({ id: r.repo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(-48).replace(/^-+/, ''), name: r.name, desc: r.desc === 'From GitHub, added by you.' ? '' : r.desc, repo: r.repo })) };
    changed(await call('addonPut', { addon: x })); S.settings.maker = by.value.trim(); await set({}); return S.addons.find(y => y.id === x.id);
  }, 'main']]); if (a) await share(a);
}
async function lookForNewer() {
  const l = S.addons.filter(a => a.from); let n = 0; if (!l.length) return toast('None of your add-ons came from a link, so there is nowhere to look.');
  for (const a of l) { const x = await call('addonLook', { url: a.from }).catch(e => (toast(`${a.name}: ${e.message}`, 'bad'), null)); if (!x || x.id !== a.id || !(a.version && x.version ? newer(x.version, a.version) : x.version !== a.version)) continue; n++; await offer(x); } if (!n) toast('Your add-ons are up to date.');
}

/** The page in Tools. */
export function addonPage(el) {
  const box = h('section.panel'); el.append(box);
  const draw = () => fill(box, h('div.row', btn('Add from a file', async () => { const l = await call('pick', { filter: 'Toolbox add-on|*.xyral;*.json', title: 'Choose an add-on', many: true }); await addFiles(l); }, { icon: 'file', kind: S.addons.length ? '' : 'main' }), btn('Add from a link', fromLink, { icon: 'link' }), btn('Make a theme', () => editTheme(), { icon: 'looks' }), btn('Make an add-on', make, { icon: 'plus' }), S.addons.some(a => a.from) && ibtn('refresh', 'Look for newer versions', lookForNewer)),
    S.addons.length ? h('div.list.addons', S.addons.map(a => h('div.li', { 'data-addon': a.id }, h('i.dot', { style: a.theme ? { background: a.theme.pic ? `url("${a.theme.pic}") center / cover` : `linear-gradient(135deg, ${a.theme.a}, ${a.theme.b})` } : {} }, !a.theme && icon(a.menus ? 'menus' : 'payloads')), h('div.grow', h('b', a.name), h('small', [`by ${a.by}`, a.version && !a.mine && `version ${a.version}`, a.mine && 'made here', ...parts(a)].filter(Boolean).join(' · ')), a.about && h('small', a.about)),
      a.theme && (S.settings.look === lookOf(a) ? h('span.good', 'Theme is on') : btn('Use theme', () => useLook(lookOf(a)))), a.payloads && btn('Payloads', () => tell('go', ['payloads', 'add:' + a.id])), a.menus && btn('Menu', () => tell('go', ['menus', a.menus[0].slug])),
      a.theme && a.mine && ibtn('edit', `Change ${a.name}`, () => editTheme(a)), ibtn('up', `Share ${a.name}`, () => share(a)), ibtn('trash', `Remove ${a.name}`, () => remove(a))))) : h('div.empty', h('h3', 'No add-ons yet'), h('p', 'Drag a .xyral file into this window, or make a theme of your own and share it.')),
    h('p.note', 'Add-ons hold lists, words, colours and pictures, and never code. ', h('button.link', { type: 'button', onclick: () => call('url', { url: HELP }) }, 'How to write one')));
  draw(); const off = [on('addons', draw), on('look', draw)]; return () => off.forEach(f => f());
}
