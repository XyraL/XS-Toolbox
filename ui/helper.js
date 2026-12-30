// Our own payload on the PS5: fast copies, work on the console itself, the fan and the power.
import { S, call, h, btn, toast, confirm, ask, tell, job } from './core.js';
import { check } from './console.js';
import { copying } from './copies.js';

export const has = () => S.status?.helper ?? null;
export const ready = () => !!has() && !has().other;
export const old = () => ready() && has().version !== S.helper;
const WHAT = 'Our own helper copies many small files much faster, moves and unpacks things on the PS5 itself, keeps several saves of a game, controls the fan and the power, and has a page you can open on the PS5. It stays until the PS5 restarts.';

export async function startHelper() { await job('Starting the XyraL Helper', 'helperStart'); await check(); toast('The XyraL Helper is running.'); }
/** newest: an older one that still runs is not enough. */
export async function needHelper(why, newest) {
  const fine = () => ready() && !(newest && old()); if (fine()) return true; await check(); if (fine()) return true;
  if (!await confirm(old() ? 'This needs the newest XyraL Helper' : 'This needs the XyraL Helper', h('div', h('p', why), h('p', has()?.other ? 'One is running already, but another PC started it. Starting it from here takes it over.' : WHAT)), old() ? 'Update the helper' : 'Start the helper')) return false;
  await startHelper(); return ready();
}
/** Its line in the list on Home. */
export function line() {
  const u = has(), on = S.status?.online;
  return h('div.li', { class: ready() ? 'up' : '' }, h('i.lamp'), h('div.grow', h('b', 'XyraL Helper'), h('small', u?.other ? 'Started by another PC' : 'Fast copies, save slots, fan and power')),
    old() ? btn('Update', startHelper, { icon: 'refresh', kind: 'main' }) : ready() ? btn('Open on the PS5', openPage, { icon: 'console', title: 'Opens the XyraL page in the browser of the PS5' }) : btn(u?.other ? 'Take over' : 'Start', startHelper, { icon: 'play', disabled: !on }));
}

/** Our page on the PS5 itself: mod menus, community and saves with the controller, without this PC. */
export async function openPage() {
  if (!await needHelper('Our page on the PS5 comes from the helper.', true)) return;
  if (S.status?.titleId && !/^NPXS/.test(S.status.titleId) && !await confirm('Save in your game first', `The page opens in the PS5's browser. ${S.status.titleName ?? 'Your game'} may have to close for that.`, 'Open the page')) return;
  await call('openPage'); toast('XyraL is open on the PS5. Use your controller there.');
}

export async function power(what) {
  const off = what === 'off'; if (!await needHelper(off ? 'The shell has no way to turn the PS5 off.' : 'The shell has no way to restart the PS5.')) return;
  if (!await confirm(off ? 'Turn the PS5 off?' : 'Restart the PS5?', h('div', h('p', 'Save in your game first. It is closed without saving.'), h('p', 'The jailbreak and every payload are gone afterwards, so you have to jailbreak again.'), copying() && h('p', 'The copy that is running stops, and goes on when the PS5 is back.')), off ? 'Turn it off' : 'Restart', true)) return;
  await call('power', { do: what }); toast(off ? 'The PS5 is turning off.' : 'The PS5 is restarting.'); setTimeout(check, 4000);
}

let picked = null;
/** The panel about the fan. The app only offers what makes the console cooler. */
export function fan(redraw) {
  const u = has(); if (!ready()) return null;
  const temps = h('div.temps', u.cpu > 0 && h('span', 'Processor ', h('b', `${u.cpu} °C`)), u.soc > 0 && h('span', 'Chip ', h('b', `${u.soc} °C`)), u.duty >= 0 && h('span', 'Fan ', h('b', `${u.duty}%`)));
  const box = (...k) => [h('div.ph', h('h2', 'Fan')), temps, u.note && h('p.warnbox', u.note), ...k];
  if (u.target < 0 || u.own <= 60) return box(h('p.note', 'The fan of this PS5 does not answer the way this app knows, so it is left alone.'));
  const top = u.own - 1, v = Math.min(top, Math.max(60, picked ?? (u.want || Math.max(60, u.own - 12)))), go = async t => { S.status.helper = await call('fan', { target: t }); picked = null; toast(t ? `The fan now aims for ${t} °C.` : 'The PS5 runs the fan by itself again.'); redraw(); };
  const say = h('b', `${v} °C`), set = btn(u.want ? 'Change' : 'Use this', () => go(+r.value), { kind: 'main', disabled: u.want === v }), r = h('input', { type: 'range', min: 60, max: top, value: v, 'aria-label': 'Temperature the fan aims for', oninput: () => { picked = +r.value; say.textContent = `${r.value} °C`; set.disabled = u.want === picked; } });
  return box(h('p', u.want ? `You set it to ${u.want} °C. The PS5 would aim for ${u.own} °C.` : `The PS5 runs it by itself and aims for ${u.own} °C.`), h('div.fan', r, say),
    h('p.note', 'Lower means a cooler and louder console. You can only go below what the PS5 chose, never above it. It lasts until the PS5 restarts.'), h('div.row', set, u.want > 0 && btn('Back to automatic', () => go(0))));
}

/** Copies or moves on the PS5 itself. */
export const relocate = (label, from, to, move) => job(label, 'relocate', { from, to, move });
export async function unpack(from) {
  if (!await needHelper('The file server cannot unpack anything.')) return null;
  const name = from.replace(/\.zip$/i, ''), to = await ask('Unpack this .zip', 'Into this new folder on the PS5', /^\/(data|mnt\/(usb|ext)\d+)\//.test(name) ? name : '/data/' + name.split('/').pop(), 'Unpack', 'An archive that holds a single folder keeps that folder’s own name. The .zip stays.'); if (!to) return null;
  const r = await job(`Unpacking ${from.split('/').pop()}`, 'unzip', { from, to }); const dir = r.path.replace(/\/[^/]+$/, '');
  toast(`Unpacked to ${r.path}.` + (r.skipped ? ` ${r.skipped} ${r.skipped === 1 ? 'link was' : 'links were'} left out.` : ''), 'ok', ['Go there', () => tell('go', ['files', r.path])]); return dir;
}
