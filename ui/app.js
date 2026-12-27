import { fill, S, call, on, tell, h, icon, run, toast, set } from './core.js';
import { check, pickConsole, firmware, name, send, stale } from './console.js';
import { allItems, refresh, menuTick, current } from './data.js';
import home, { hero } from './home.js';
import menus from './menus.js';
import payloads from './payloads.js';
import sendTab, { addFiles } from './send.js';
import files, { uploadHere } from './files.js';
import games from './games.js';
import captures from './captures.js';
import { openPalette, setTabs } from './palette.js';
import { installFiles } from './play.js';
import './auto.js';
import looks, { takePicture } from './looks.js';
import logs from './logs.js';
import tools from './tools.js';
import { updates } from './boot.js';
import settings from './settings.js';
import { start as startCopies } from './copies.js';

const TABS = [home, menus, payloads, sendTab, files, games, captures, looks, logs, tools, settings];
const main = document.getElementById('main'), bar = document.getElementById('tabs'); let now, leave;

export function go(id, arg) {
  const t = TABS.find(t => t.id === id) ?? home;
  leave?.(); leave = null; now = t; document.body.dataset.tab = t.id;
  bar.querySelectorAll('button').forEach(b => { const me = b.dataset.id === t.id; b.setAttribute('aria-selected', me); b.tabIndex = me ? 0 : -1; });
  const page = h('div.page', { class: 'p-' + t.id }); fill(main, page); main.scrollTop = 0;
  leave = t.view(page, arg); drawArt();
}
on('go', ([id, arg]) => go(id, arg)); on('hint', t => toast(t, 'bad')); setTabs(TABS); document.getElementById('find').onclick = openPalette;

bar.append(...TABS.map(t => h('button', { type: 'button', role: 'tab', 'data-id': t.id, onclick: () => go(t.id) }, icon(t.id), h('span', t.label), h('em.count'))));
bar.addEventListener('keydown', e => {
  const l = [...bar.children], i = l.indexOf(document.activeElement); const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: l.length - 1 }[e.key];
  if (to == null || i < 0) return; e.preventDefault(); const b = l[(to + l.length) % l.length]; go(b.dataset.id); b.focus();
});
addEventListener('keydown', e => {
  if (e.ctrlKey && /^[0-9]$/.test(e.key)) { e.preventDefault(); go(TABS[(+e.key + 9) % 10].id); }
  if (e.key === 'F5') { e.preventDefault(); run(check); tell('reload'); }
});

// Behind everything is the art of the game that is running, or of the menu that was picked last.
const art = document.getElementById('art'); let shown;
function drawArt() {
  const pick = S.settings.background ?? 'auto', m = pick === 'plain' ? null : S.menus.find(x => x.slug === pick) ?? current(), src = m?.art ?? null;
  if (src === shown) return; shown = src;
  for (const c of ['glow', 'shot']) {
    const old = art.querySelector(`.${c}:not(.out)`), n = h('div', { class: c }); if (src) n.style.backgroundImage = `url("${src}")`; n.style.setProperty('--pos', m?.pos ?? '50% 30%');
    art.insertBefore(n, art.querySelector('.shot')); if (c === 'shot') art.append(n); old?.classList.add('out'); setTimeout(() => old?.remove(), 700);
  }
}
['status', 'menu', 'look', 'index'].forEach(e => on(e, drawArt));

const chip = document.getElementById('console'); chip.onclick = () => run(pickConsole);
function drawHead() {
  const s = S.status, link = !S.settings.ip ? 'none' : !s ? 'asking' : !s.online ? 'off' : s.standby ? 'rest' : 'on';
  document.body.dataset.link = link;
  const line = { none: 'Pick your PS5', asking: 'Asking…', off: 'Not answering', rest: 'In rest mode', on: firmware() ? 'Firmware ' + firmware() : 'Connected' }[link];
  fill(chip, h('i.lamp'), h('span', h('b', S.settings.ip ? name() : 'No PS5 yet'), h('small', line)));
  const el = document.getElementById('hero'); if (el) hero(el);
  const up = new Set([...allItems().filter(stale).map(i => i.id), ...updates().map(u => u.x.key ?? u.x.path)]).size, c = bar.querySelector('[data-id=payloads] .count'); c.textContent = up || ''; c.title = up ? `${up} updates` : '';
}
['status', 'lib', 'index', 'console', 'armed', 'menu', 'boot'].forEach(e => on(e, drawHead));
on('status', menuTick);

document.querySelectorAll('[data-win]').forEach(b => b.onclick = () => call('window', { do: b.dataset.win }));
on('window', w => document.body.classList.toggle('max', w.max));
on('output', o => { S.output.push({ ...o, at: Date.now() }); if (S.output.length > 400) S.output.shift(); tell('out'); });
on('game', g => { S.games.set(g.id, g); tell('gamelist'); });

export function applyLook() { document.body.dataset.look = S.settings.look ?? 'vice'; document.body.classList.toggle('still', S.settings.motion === false); }
on('look', applyLook);

// Files can be dropped anywhere. What happens depends on the tab that is open.
const drop = document.getElementById('drop'); let over = 0;
const say = () => now.id === 'files' && S.status?.ftp ? ['Copy to the PS5', 'into the folder that is open'] : now.id === 'looks' ? ['Use this picture', 'as your new background or icon'] : ['Drop your payload', 'and choose when to send it'];
addEventListener('dragenter', e => { if (!e.dataTransfer?.types.includes('Files')) return; over++; const [a, b] = say(); drop.querySelector('b').textContent = a; drop.querySelector('span').textContent = b; drop.classList.add('on'); });
addEventListener('dragleave', () => { if (over && --over === 0) drop.classList.remove('on'); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); over = 0; drop.classList.remove('on'); const f = [...e.dataTransfer.files]; if (!f.length) return;
  if (now.id === 'looks') return run(() => takePicture(f[0]));
  run(async () => {
    const l = await call('dropped', { paths: [] }, f);
    if (now.id === 'files' && S.status?.ftp) return uploadHere(l.map(x => x.path));
    if (now.id !== 'files' && l.length && l.every(x => /\.pkg$/i.test(x.path))) return installFiles(l.map(x => x.path));
    const only = l.filter(x => !x.dir).map(x => x.path); if (!only.length) return toast('Drop a file to send. To copy a whole folder, open Files first.', 'bad');
    go('send'); await addFiles(only);
  });
});

const i = await call('init'); S.helper = i.helper; S.known = i.known ?? {};
Object.assign(S, { version: i.version, settings: i.settings, lib: i.library, folders: i.folders });
applyLook();
const j = async f => (await fetch(f)).json(); [S.catalog, S.menus] = await Promise.all([j('catalog.json'), j('menus.json')]);
drawHead(); go('home');
if (i.start) { go('send'); run(() => addFiles([i.start])); }
run(startCopies); run(check); if (S.settings.autoCheck !== false) refresh(false).catch(e => console.warn(e.message));
document.body.classList.add('awake');
