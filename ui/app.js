import { fill, S, call, on, tell, h, icon, run, toast, set, dialog } from './core.js';
import { check, pickConsole, firmware, name, send, stale } from './console.js';
import { allItems, refresh, menuTick, current, mergeMenus, shared } from './data.js';
import home, { hero } from './home.js';
import menus from './menus.js';
import community from './community.js';
import payloads from './payloads.js';
import sendTab, { addFiles } from './send.js';
import files, { uploadHere } from './files.js';
import games from './games.js';
import captures from './captures.js';
import { openPalette, setTabs } from './palette.js';
import { installFiles } from './play.js';
import { showRemote } from './remote.js';
import { arm } from './auto.js';
import { takePicture } from './looks.js';
import themes, { takeFile, games as onePicture } from './themes.js';
import logs from './logs.js';
import tools from './tools.js';
import { updates } from './boot.js';
import settings from './settings.js';
import { applyLook, themeArt } from './theme.js';
import { addFiles as addAddons } from './addons.js';
import { tellDiscord } from './discord.js';
import { start as startCopies } from './copies.js';

const NAV = [['', [home]], ['Play', [games, captures]], ['Mods', [menus, community, payloads, sendTab]], ['Your PS5', [themes, files, logs, tools]], ['', [settings]]], TABS = NAV.flatMap(([, l]) => l);
const main = document.getElementById('main'), bar = document.getElementById('tabs'); let now, leave;

export function go(id, arg, more) {
  const t = TABS.find(t => t.id === id) ?? home;
  leave?.(); leave = null; now = t; document.body.dataset.tab = t.id;
  bar.querySelectorAll('[role=tab]').forEach(b => { const me = b.dataset.id === t.id; b.setAttribute('aria-selected', me); b.tabIndex = me ? 0 : -1; });
  const page = h('div.page', { class: 'p-' + t.id }); fill(main, page); main.scrollTop = 0;
  leave = t.view(page, arg, more); drawArt();
}
on('go', a => go(...a)); on('hint', t => toast(t, 'bad')); setTabs(TABS); document.getElementById('find').onclick = openPalette;

const tab = t => h('button', { type: 'button', role: 'tab', 'data-id': t.id, title: t.label, onclick: () => go(t.id) }, icon(t.id), h('span', t.label), h('em.count'));
bar.append(...NAV.flatMap(([name, l], i) => [name && h('div.navh', { 'aria-hidden': 'true' }, name), i === 4 && h('div.navgap'), ...l.map(tab), name === 'Play' && h('button', { id: 'navplay',  type: 'button', title: 'Remote play', onclick: e => run(() => showRemote(), e) }, icon('play'), h('span', 'Remote play'))]).filter(Boolean));
bar.addEventListener('keydown', e => {
  const l = [...bar.querySelectorAll('[role=tab]')], i = l.indexOf(document.activeElement); const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key];
  if (to == null || i < 0) return; e.preventDefault(); const b = l[(to + l.length) % l.length]; go(b.dataset.id); b.focus();
});
addEventListener('keydown', e => {
  if (e.ctrlKey && /^[0-9]$/.test(e.key)) { e.preventDefault(); go(TABS[(+e.key + 9) % 10].id); }
  if (e.key === 'F5') { e.preventDefault(); run(check); tell('reload'); }
});

// Behind everything is the art of the game that is running, or of the menu that was picked last.
const art = document.getElementById('art'); let shown;
function drawArt() {
  const pick = S.settings.background ?? 'auto', m = pick === 'plain' ? null : themeArt() ?? S.menus.find(x => x.slug === pick) ?? current(), src = m?.art ?? null;
  if (src === shown) return; shown = src;
  for (const c of ['glow', 'shot']) {
    const old = art.querySelector(`.${c}:not(.out)`), n = h('div', { class: c }); if (src) n.style.backgroundImage = `url("${src}")`; n.style.setProperty('--pos', m?.pos ?? '50% 30%');
    art.insertBefore(n, art.querySelector('.shot')); if (c === 'shot') art.append(n); old?.classList.add('out'); setTimeout(() => old?.remove(), 700);
  }
}
['status', 'menu', 'look', 'index', 'art', 'addons'].forEach(e => on(e, drawArt));

const chip = document.getElementById('console'); chip.onclick = () => run(pickConsole);
function drawHead() {
  const s = S.status, link = !S.settings.ip ? 'none' : !s ? 'asking' : !s.online ? 'off' : s.standby ? 'rest' : 'on';
  document.body.dataset.link = link;
  const line = { none: 'Pick your PS5', asking: 'Asking…', off: 'Not answering', rest: 'In rest mode', on: firmware() ? 'Firmware ' + firmware() : 'Connected' }[link];
  fill(chip, h('i.lamp'), h('span', h('b', S.settings.ip ? name() : 'No PS5 yet'), h('small', line)));
  const el = document.getElementById('hero'); if (el) hero(el);
  const up = new Set([...allItems().filter(stale).map(i => i.id), ...updates().map(u => u.x.key ?? u.x.path)]).size, c = bar.querySelector('[data-id=payloads] .count'); c.textContent = up || ''; c.title = up ? `${up} updates` : '';
  const seen = S.settings.sharedSeen, nw = seen == null ? 0 : shared().filter(x => x.share.at > seen).length, d = bar.querySelector('[data-id=community] .count'); d.textContent = nw || ''; d.title = nw ? `${nw} new` : '';
}
['status', 'lib', 'index', 'shared', 'shared-seen', 'console', 'armed', 'menu', 'boot'].forEach(e => on(e, drawHead));
on('status', menuTick);

document.querySelectorAll('[data-win]').forEach(b => b.onclick = () => call('window', { do: b.dataset.win }));
on('window', w => document.body.classList.toggle('max', w.max));
on('output', o => { S.output.push({ ...o, at: Date.now() }); if (S.output.length > 400) S.output.shift(); tell('out'); });
on('game', g => { S.games.set(g.id, g); tell('gamelist'); });

on('look', applyLook);

// Files can be dropped anywhere. What happens depends on the tab that is open.
const drop = document.getElementById('drop'); let over = 0;
const say = () => now.id === 'files' && S.status?.ftp ? ['Copy to the PS5', 'into the folder that is open'] : now.id === 'themes' ? onePicture ? ['Use this picture', 'as your new background or icon'] : ['Use it in this theme', 'a picture, a video, a font or a .ztheme'] : ['Drop your payload', 'and choose when to send it'];
addEventListener('dragenter', e => { if (!e.dataTransfer?.types.includes('Files')) return; over++; const [a, b] = say(); drop.querySelector('b').textContent = a; drop.querySelector('span').textContent = b; drop.classList.add('on'); });
addEventListener('dragleave', () => { if (over && --over === 0) drop.classList.remove('on'); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); over = 0; drop.classList.remove('on'); const f = [...e.dataTransfer.files]; if (!f.length) return;
  if (now.id === 'themes' && onePicture) return run(() => takePicture(f[0]));
  if (now.id === 'themes' || /\.ztheme$/i.test(f[0].name)) return run(async () => { if (now.id !== 'themes') go('themes'); await takeFile(f[0]); });
  run(async () => {
    const l = await call('dropped', { paths: [] }, f); if (l.length && l.every(x => /\.xyral$/i.test(x.path))) return addAddons(l.map(x => x.path));
    if (now.id === 'files' && S.status?.ftp) return uploadHere(l.map(x => x.path));
    if (now.id !== 'files' && l.length && l.every(x => /\.pkg$/i.test(x.path))) return installFiles(l.map(x => x.path));
    const only = l.filter(x => !x.dir).map(x => x.path); if (!only.length) return toast('Drop a file to send. To copy a whole folder, open Files first.', 'bad');
    go('send'); await addFiles(only);
  });
});

const i = await call('init'); S.helper = i.helper; S.known = i.known ?? {};
Object.assign(S, { version: i.version, settings: i.settings, lib: i.library, folders: i.folders, addons: i.addons ?? [] });
applyLook();
const j = async f => (await fetch(f)).json(); [S.catalog, S.menus] = await Promise.all([j('catalog.json'), j('menus.json')]); mergeMenus();
drawHead(); go('home');
if (/\.xyral$/i.test(i.start ?? '')) run(() => addAddons([i.start])); else if (i.start) { go('send'); run(() => addFiles([i.start])); }
// After an update, once: what is new. A first start has nothing to compare with.
const NEWS = ['Themes: change how the whole PS5 looks. Colours, backgrounds, the game row, menus, Settings, fonts and more, and you see it before it goes over', 'Community: everything members shared on xyralscripts.dev and XyraL approved, with one button to send it to your PS5', 'Discord status: your profile can show the game that runs on your PS5. Turn it on in Settings. You no longer need an app ID', 'Make your own theme, with your colours and your picture', 'Add-ons: share themes and payload lists as one small file, or add one that somebody else made'];
if (S.settings.seen !== S.version) { const old = S.settings.seen || S.settings.ip; run(() => set({ seen: S.version })); if (old) toast(`XyraL Toolbox is now on ${S.version}.`, 'ok', ['What’s new', () => dialog(`New in ${S.version}`, h('ul.news', NEWS.map(t => h('li', t))), [['Close', true, 'main']])]); }
run(tellDiscord); run(startCopies); run(check); if (S.settings.watches?.length) run(arm); if (S.settings.autoCheck !== false) refresh(false).catch(e => console.warn(e.message));
document.body.classList.add('awake');
