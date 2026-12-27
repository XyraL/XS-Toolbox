// Starting and closing games, storage, temperatures and rest mode. All of it goes through the shell payload.
import { S, call, h, btn, icon, toast, confirm, size, tell, job } from './core.js';
import { check, port, send } from './console.js';
import { byId } from './data.js';
import { copying } from './copies.js';
import { ready, power } from './helper.js';

const real = id => /^(?!NPXS)[A-Z]{4}\d{5}$/.test(id ?? '');
const up = async () => (await call('ports', { ports: [port('shell')] })).length > 0;

/** The helper behind all of this. Asked for once, because sending something to the PS5 is the person's call. */
export async function needShell() {
  if (await up()) return true;
  if (!await confirm('This needs the shell', 'Starting games, storage and rest mode go through a payload called shsrv. It stays on your PS5 until the console restarts.', 'Start the shell')) return false;
  await send(byId('shsrv')); return up();
}

export async function startGame(id, title) {
  if (!await needShell()) return false;
  const now = S.status?.titleId; if (now === id) { toast(`${title} is already running.`); return true; }
  if (real(now)) {
    if (!await confirm(`${S.status.titleName ?? now} is running`, `It is closed first, without saving. Save in the game before you continue.`, `Close it and start ${title}`, true)) return false;
    await call('close', { title: now }); await new Promise(r => setTimeout(r, 1500));
  }
  await call('launch', { title: id }); toast(`${title} is starting on the PS5.`); setTimeout(check, 2500); return true;
}
export async function closeGame(id, title) {
  if (!await needShell()) return false;
  if (!await confirm(`Close ${title}?`, 'The game stops at once and does not save. Save in the game first. The PS5 may show an error message about it.', 'Close the game', true)) return false;
  await call('close', { title: id }); toast(`${title} is closed.`); await check(); return true;
}
/** Installs .pkg files from this PC, one after another. */
export async function installFiles(paths) {
  paths ??= await call('pick', { many: true, filter: 'PlayStation packages|*.pkg', title: 'Choose .pkg files to install' }); if (!paths.length) return;
  const l = []; for (const path of paths) l.push(await call('pkgInfo', { path }));
  if (!ready() && !await needShell()) return;
  if (!await confirm(l.length === 1 ? 'Install this on the PS5?' : `Install ${l.length} files on the PS5?`, h('div', h('div.list', l.map(p => h('div.li', h('div.grow', h('b', p.name), h('small', [`${p.kind} package`, size(p.size), p.titleId].filter(Boolean).join(', ')))))),
    h('p', 'The PS5 fetches it from this PC, so keep the app open until the bar at the bottom is done. Windows may ask to allow the app in the firewall. Allow it for private networks.'), h('p', 'It only works when your jailbreak can install packages. The PS5 shows the result itself.')), 'Install')) return;
  for (const p of l) { await job(`Installing ${p.name}`, 'install', { path: p.path }); toast(`The PS5 has all of ${p.name} and finishes the install by itself.`); }
}
export async function rest() {
  if (!ready() && !await needShell()) return;
  if (!await confirm('Put the PS5 in rest mode?', h('div', h('p', 'Save in your game first.'), h('p', 'After it wakes, payloads and menus may have to be sent again. With some jailbreaks you have to jailbreak again too.'), copying() && h('p', 'The copy that is running stops, and goes on when the PS5 is back.')), 'Rest mode')) return;
  await call('rest'); toast('The PS5 is going to rest mode.'); setTimeout(check, 4000);
}

export const room = b => b >= 1e12 ? (b / 1e12).toFixed(2) + ' TB' : b >= 1e11 ? Math.round(b / 1e9) + ' GB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : size(b);
const LABEL = p => p === '/user' || p === '/data' ? 'Internal storage' : /^\/mnt\/ext\d+$/.test(p) ? 'Extended storage' : /^\/mnt\/usb\d+$/.test(p) ? `USB drive ${+p.slice(8) + 1}` : null;
/** The panel on Home. */
export function machine(info, up, look) {
  const pw = [btn('Rest mode', rest, { icon: 'moon' }), ready() && btn('Restart', () => power('restart'), { icon: 'refresh' }), ready() && btn('Turn off', () => power('off'), { icon: 'power' })];
  const go = () => tell('go', ['files']);
  if (up == null) return [h('div.ph', h('h2', 'Storage and power')), h('p.note', 'Reading…')];
  if (!up) return [h('div.ph', h('h2', 'Storage and power')), h('p.note', 'See how much room is left, and start and close games from here.'), h('div.row', btn('Start the shell', async () => { if (await needShell()) await look(); }, { icon: 'play', disabled: !S.status?.online }), ready() && pw)];
  const seen = new Set(), l = (info?.mounts ?? []).map(m => ({ ...m, label: LABEL(m.path) })).filter(m => m.label && m.size > 0 && !seen.has(m.label) && seen.add(m.label));
  return [h('div.ph', h('h2', 'Storage and power')),
    !ready() && info?.cpu != null && h('div.temps', h('span', 'Processor ', h('b', `${info.cpu} °C`)), info.chip != null && h('span', 'Chip ', h('b', `${info.chip} °C`))),
    l.length ? h('div.disks', l.map(m => { const k = Math.min(1, Math.max(0, 1 - m.free / m.size)); return h('div.disk', { class: k > .92 ? 'full' : '' }, h('div.dl', h('b', m.label), h('span', `${room(m.free)} free of ${room(m.size)}`)), h('div.meter', { role: 'img', 'aria-label': `${Math.round(k * 100)} percent used` }, h('i', { style: { transform: `scaleX(${k})` } }))); })) : h('p.note', info ? 'The PS5 did not say how much room is left.' : 'Reading…'),
    h('div.row', btn('Open the files', go, { icon: 'files' }), pw)];
}
