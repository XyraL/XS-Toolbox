// Starting and closing games, storage, temperatures and rest mode. All of it goes through the shell payload.
import { S, call, h, btn, icon, toast, confirm, dialog, size, tell, job } from './core.js';
import { check, port, send } from './console.js';
import { byId, setups } from './data.js';
import { copying } from './copies.js';
import { ready, power } from './helper.js';
import { showUsage } from './usage.js';
import { showRemote } from './remote.js';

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
// Big packages often come in pieces: NAME_0.pkg, NAME_1.pkg and so on. The engine finds the set that one of them belongs to.
const PKG = 'PlayStation packages|*.pkg', bit = p => p.ok ? size(p.size) : !p.here ? `Missing, ${size(p.want)}` : p.size === p.want ? 'This is another package' : `Not complete: ${size(p.size)} of ${size(p.want)}`;
const pieceList = s => h('div.list.pieces', s.pieces.map(p => h('div.li', { class: p.ok ? 'yes' : 'no' }, icon(p.ok ? 'ok' : 'x'), h('b', { title: p.name }, `…_${p.n}.pkg`), h('small', bit(p)))));
/** Shows what is missing until the set is complete. Gives back the package, or null when the person stops. */
async function complete(p) {
  while (p.pieces && !p.pieces.whole) {
    const no = p.pieces.pieces.filter(x => !x.ok).length;
    if (!await dialog(no === 1 ? 'One piece is not there yet' : `${no} pieces are not there yet`, h('div', h('p', `${p.name} has ${p.pieces.pieces.length} pieces, _0 to _${p.pieces.pieces.length - 1}, ${size(p.size)} together. Put all of them in the same folder and keep their names.`), pieceList(p.pieces)), [['Close', false], ['Look again', true, 'main']])) return null;
    p = await call('pkgInfo', { path: p.path });
  }
  return p;
}
/** Joins the pieces of a package into one file, or installs them as they are. One piece is enough to find the others, and picking all of them is fine too. */
export async function joinPieces(paths) {
  paths ??= await call('pick', { many: true, filter: PKG, title: 'Choose the pieces. One is enough, the others are found in the same folder' }); if (!paths.length) return;
  const all = []; for (const path of paths) all.push(await call('pkgInfo', { path }));
  const sets = [...new Map(all.filter(p => p.pieces).map(p => [p.path.replace(/[^\\/]+$/, '') + p.name, p])).values()]; // a delta package or another whole one in between is left alone
  if (sets.length > 1) return toast('These are pieces of different packages. Choose the pieces of one package.', 'bad');
  const p = await complete(sets[0] ?? all[0]); if (!p) return;
  if (!p.pieces) return toast(`${p.name} is already one whole package. You can install it as it is.`);
  await knowGames(); const what = await dialog('All pieces are there', h('div', h('div.pkgs', pkgCard(p)), pieceList(p.pieces), h('p', 'Installing works straight from the pieces and needs no extra room on this PC. Join them when you want one file, for example for a USB drive. The pieces stay where they are.')), [['Cancel', null], ['Join into one file', 'join'], ['Install on the PS5', 'install', 'main']]);
  if (what === 'install') return installFiles([p.path]); if (what !== 'join') return;
  const to = await call('saveAs', { filter: PKG, title: 'Save the joined package', name: p.name }); if (!to) return;
  await job(`Joining ${p.name}`, 'join', { path: p.path, to }); toast(`${to.split(/[\\/]/).pop()} is ready.`, 'ok', ['Install it', () => installFiles([to])]);
}
const plainName = t => (t ?? '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase(), num = v => (v ?? '').split('.').map(Number), newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const PART = { update: 'Update', 'add-on': 'Add-on', game: 'Game' };
/** What this PS5 and a package have to say about each other: [text, does it stop working]. Only says what is known for sure. */
export function pkgNotes(p) {
  const o = [], g = S.games.get(p.titleId), all = [...S.games.values()].filter(x => !x.partial), m = S.menus.find(m => setups(m).some(x => x.titleId === p.titleId));
  if (all.length && !g && p.titleId && (p.part === 'update' || p.part === 'add-on')) {
    const same = all.find(x => plainName(x.title) === plainName(p.title));
    o.push([same ? `This is for ${p.titleId}. Your copy of ${same.title} is ${same.id}, so it does not fit. Get the one for ${same.id}.` : `This ${p.part} is for ${p.titleId}, and that game is not on your PS5.`, true]);
  }
  if (g?.version && p.version && p.part === 'update') { if (!newer(p.version, g.version)) o.push([newer(g.version, p.version) ? `Your game is on ${g.version} already, which is newer.` : `Your game is on ${g.version} already.`]); }
  if (m?.gameVersion && p.part === 'update' && p.version && setups(m).every(x => newer(p.version, x.gameVersion))) o.push([`Our ${m.name} is made for version ${setups(m).map(x => x.gameVersion).join(' and ')}. It will not load on ${p.version}.`]);
  return o;
}
export const pkgCard = p => h('div.pkg', p.icon || S.games.get(p.titleId)?.icon ? h('img', { alt: '', src: p.icon ?? 'icons/' + encodeURIComponent(S.games.get(p.titleId).icon) }) : h('div.noicon', icon('games')), h('div.grow', h('b', p.title ?? p.name), h('small', [`${p.kind} ${PART[p.part]?.toLowerCase() ?? 'package'}`, p.version && `version ${p.version}`, p.titleId, size(p.size), p.pieces && `${p.pieces.pieces.length} pieces`].filter(Boolean).join(', ')), p.title && h('small.mono', { title: p.name }, p.name), pkgNotes(p).map(([t, bad]) => h('p.warnbox', { class: bad ? 'bad' : '' }, icon('warn'), t))));
/** The games on the PS5 have to be known before a package can be compared with them. */
export const knowGames = async () => { if (S.status?.ftp && ![...S.games.values()].some(g => !g.partial)) await call('games').catch(() => { }); };
/** Installs .pkg files from this PC, one after another. */
export async function installFiles(paths) {
  paths ??= await call('pick', { many: true, filter: PKG, title: 'Choose .pkg files to install' }); if (!paths.length) return;
  const l = [], sets = new Set();
  for (const path of paths) { let p = await call('pkgInfo', { path }); const k = p.pieces && path.replace(/[^\\/]+$/, '') + p.name; if (k && sets.has(k)) continue; sets.add(k); p = await complete(p); if (!p) return; l.push(p); }
  if (!ready() && !await needShell()) return; await knowGames(); const wrong = l.some(p => pkgNotes(p).some(n => n[1]));
  if (!await confirm(l.length === 1 ? 'Install this on the PS5?' : `Install ${l.length} files on the PS5?`, h('div', h('div.pkgs', l.map(pkgCard)),
    h('p', 'The PS5 fetches it from this PC, so keep the app open until the bar at the bottom is done. Windows may ask to allow the app in the firewall. Allow it for private networks.'), h('p', 'It only works when your jailbreak can install packages. The PS5 shows the result itself.')), wrong ? 'Install anyway' : 'Install', wrong)) return;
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
  if (!up) return [h('div.ph', h('h2', 'Storage and power')), h('p.note', 'See how much room is left, and start and close games from here.'), h('div.row', btn('Start the shell', async () => { if (await needShell()) await look(); }, { icon: 'play', disabled: !S.status?.online }), btn('Remote play', () => showRemote(), { icon: 'play' }), ready() && pw)];
  const seen = new Set(), l = (info?.mounts ?? []).map(m => ({ ...m, label: LABEL(m.path) })).filter(m => m.label && m.size > 0 && !seen.has(m.label) && seen.add(m.label));
  return [h('div.ph', h('h2', 'Storage and power')),
    !ready() && info?.cpu != null && h('div.temps', h('span', 'Processor ', h('b', `${info.cpu} °C`)), info.chip != null && h('span', 'Chip ', h('b', `${info.chip} °C`))),
    l.length ? h('div.disks', l.map(m => { const k = Math.min(1, Math.max(0, 1 - m.free / m.size)); return h('div.disk', { class: k > .92 ? 'full' : '' }, h('div.dl', h('b', m.label), h('span', `${room(m.free)} free of ${room(m.size)}`)), h('div.meter', { role: 'img', 'aria-label': `${Math.round(k * 100)} percent used` }, h('i', { style: { transform: `scaleX(${k})` } }))); })) : h('p.note', info ? 'The PS5 did not say how much room is left.' : 'Reading…'),
    h('div.row', btn('Remote play', () => showRemote(), { icon: 'play' }), btn('What takes the room', () => showUsage(), { icon: 'search' }), btn('Open the files', go, { icon: 'files' }), pw)];
}
