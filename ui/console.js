// The PS5: finding it, keeping an eye on it, and sending things to it.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, dialog, job, set, save, run, confirm } from './core.js';

import { byId } from './data.js';

export const firmware = () => S.status?.firmware ?? S.settings.consoles?.find(c => c.ip === S.settings.ip)?.firmware ?? null;
/** Why a build does not fit the firmware, or null. */
export const warnFw = it => { if (it.share) return fwNote(it.share); const f = firmware()?.split('.')[0]; if (!f) return null; return it.fw && it.fw !== f ? `This build is for firmware ${it.fw}.xx, and yours is ${firmware()}.` : it.notfw === f ? `This build is not for firmware ${f}.xx. Take the ${f}.xx one.` : null; };
const num = v => v.split('.').reduce((a, b) => a * 100 + +b, 0);
/** Why something from the community does not fit the firmware, or null. */
export const fwNote = i => { const f = firmware(); if (!f || !/^\d+\.\d+$/.test(f) || !i.fwFrom && !i.fwTo) return null; const low = i.fwFrom && num(f) < num(i.fwFrom), high = i.fwTo && num(f) > num(i.fwTo); return low || high ? `Your firmware is ${f}. It is made for ${i.fwFrom && i.fwTo ? i.fwFrom === i.fwTo ? i.fwFrom : `${i.fwFrom} to ${i.fwTo}` : i.fwFrom ? `${i.fwFrom} and up` : `${i.fwTo} and lower`}.` : null; };
export const name = () => S.status?.name ?? S.settings.consoles?.find(c => c.ip === S.settings.ip)?.name ?? 'PS5';
export const port = k => S.settings.ports?.[k] ?? { loader: 9021, ftp: 2121, klog: 3232, shell: 2323, themes: 4444 }[k];

let ticking = false, seq = 0;
export async function check() {
  if (!S.settings.ip) { S.status = null; tell('status'); return; }
  const my = ++seq, ip = S.settings.ip; ticking = true;
  try {
    const s = await call('status'); if (my !== seq || ip !== S.settings.ip) return;
    S.status = s;
    const c = S.settings.consoles?.find(c => c.ip === s.ip);
    if (c && ((s.name && c.name !== s.name) || (s.firmware && c.firmware !== s.firmware))) { c.name = s.name ?? c.name; c.firmware = s.firmware ?? c.firmware; save(); }
  } catch (e) { if (my === seq) S.status = { ip, online: false }; } finally { if (my === seq) ticking = false; }
  tell('status');
}
// Out of sight it asks less often, but play time, saves and crashes are still noticed.
let asked = 0; setInterval(() => { if (ticking || !S.settings.ip || document.hidden && Date.now() - asked < 28000) return; asked = Date.now(); check(); }, 7000);

export function use(c) {
  const l = S.settings.consoles ??= []; const o = l.find(x => x.ip === c.ip);
  if (o) Object.assign(o, Object.fromEntries(Object.entries(c).filter(([, v]) => v))); else l.push({ ip: c.ip, name: c.name ?? 'PS5', firmware: c.firmware ?? null });
  S.status = null; S.games.clear(); set({ ip: c.ip }); tell('status'); tell('console'); return check();
}

/** The dialog behind the chip at the top right. */
export function pickConsole() {
  const list = h('div.picks'), say = h('p.say'); let d;
  const ip = h('input', { type: 'text', placeholder: '192.168.1.50', inputMode: 'decimal', spellcheck: false, 'aria-label': 'IP address' });
  const row = c => h('div.pick', { class: c.ip === S.settings.ip ? 'on' : '' },
    h('button.pickgo', { type: 'button', onclick: () => { use(c); d.done(true); } }, h('b', c.name ?? 'PS5'), h('span.mono', c.ip), h('span', c.firmware ? 'firmware ' + c.firmware : 'firmware not known yet')),
    S.settings.consoles?.some(x => x.ip === c.ip) && ibtn('trash', 'Forget this PS5', () => { S.settings.consoles = S.settings.consoles.filter(x => x.ip !== c.ip); if (S.settings.ip === c.ip) { S.settings.ip = null; S.status = null; tell('status'); tell('console'); } save(); draw(S.settings.consoles); }));
  const draw = l => fill(list, ...l.map(row));
  const off = on('finding', t => say.textContent = t + '…');
  const find = async () => {
    say.textContent = 'Looking…';
    const r = await call('find').catch(e => { say.textContent = e.message; throw e; });
    if (r.length === 0) { say.textContent = 'No PS5 answered. Check that it is on and on the same network, or type its address below. The PS5 shows it under Settings, Network, Connection Status.'; return; }
    say.textContent = r.length === 1 ? 'Found one:' : `Found ${r.length}:`;
    const known = S.settings.consoles ?? []; draw([...r.map(x => ({ ...x, name: x.name ?? known.find(k => k.ip === x.ip)?.name })), ...known.filter(k => !r.some(x => x.ip === k.ip))]);
  };
  const p = dialog('Your PS5', h('div', say, list, h('div.row.spread', btn('Look for it', find, { kind: 'main', icon: 'refresh' })),
    h('label.field', h('span', 'Or type its IP address'), h('div.row', ip, btn('Use this one', async () => { const c = await call('checkIp', { ip: ip.value }); use({ ip: c }); d.done(true); })))), [['Close']], { ready: x => { d = x; draw(S.settings.consoles ?? []); if (!S.settings.consoles?.length) run(find); } });
  return p.finally(off);
}

/** One thing that can be sent: from the payload list, one of the menus, or a file. */
/** Where it answers. The three helpers follow the ports in the settings. */
export const portOf = it => ({ ftpsrv: port('ftp'), klogsrv: port('klog'), shsrv: port('shell') })[it.id] ?? it.port;
export const have = it => S.lib[it.id];
export const stale = it => it.sha256 && it.comm ? !!have(it) && have(it).sha256 !== it.sha256 : !!(have(it) && it.version && have(it).version !== it.version);
export async function download(it) {
  if (it.comm) { const r = await job(`Downloading ${it.name}`, 'communityGet', { id: it.comm }); S.lib = r.library; tell('lib'); return r; } // the engine asks the website which file was approved
  // Whatever button was pressed, the first download from an add-on asks. After that it is on the list of what this person uses.
  if (it.addon && !have(it) && !await confirm(`Download ${it.name}?`, `It comes from the add-on ${it.addon} by ${it.by}, and from the project ${it.source?.replace('https://github.com/', '')}. Nobody at XyraLScripts has tried it. It gets full control of your PS5, like every payload.`, 'Download it')) throw Object.assign(new Error('Not downloaded.'), { stopped: true });
  if (!it.url) throw new Error(`There is no download for ${it.name} right now. Check for updates and try again.`);
  S.lib = await job(`Downloading ${it.name}`, 'get', { id: it.id, name: it.name, version: it.version, url: it.url, file: it.file, sha256: it.sha256 }); tell('lib');
}
const recent = r => { S.settings.recent = [{ ...r, at: Date.now() }, ...(S.settings.recent ?? []).filter(x => (x.id ?? x.path) !== (r.id ?? r.path))].slice(0, 12); save(); tell('recent'); };

export async function send(it, quiet) {
  if (!S.settings.ip) { await pickConsole(); if (!S.settings.ip) return false; }
  if (it.path) await job(`Sending ${it.name}`, 'send', { path: it.path, label: it.name });
  else {
    if (!have(it)) await download(it);
    await job(`Sending ${it.name}`, 'send', { id: it.id, label: it.name });
  }
  recent({ id: it.id, path: it.path, name: it.name });
  if (quiet) return true;
  const at = portOf(it);
  if (at) {
    // Only say that it runs once it really answers.
    for (let i = 0; i < 6; i++) {
      await new Promise(r => setTimeout(r, 900));
      if ((await call('ports', { ports: [at] })).length) { toast(`${it.name} is running.`); tell('service', at); check(); return true; }
    }
    toast(`${it.name} was sent, but it has not answered on port ${at} yet. Look at the PS5 for a message.`, 'bad'); check(); return true;
  }
  if (it.panel) toast(`${it.name} was sent. Its page takes a few seconds to start.`, 'ok', ['Open its page', () => panel(it)]);
  else toast(`${it.name} was sent. The PS5 shows its own message when it is ready.`);
  return true;
}

export async function panel(it) {
  const p = it.panel ?? portOf(it);
  if (!(await call('ports', { ports: [p] })).length) {
    if (!await confirm(`${it.name} is not running`, `Nothing answers on port ${p} yet. Send it to the PS5 now, then open its page?`, 'Send and open')) return;
    await send(it, true);
    for (let i = 0; i < 10 && !(await call('ports', { ports: [p] })).length; i++) await new Promise(r => setTimeout(r, 900));
  }
  await call('panel', { port: p, title: it.name });
}

/** Starts the file server when a tab needs it. */
export function needFtp(what) {
  const it = byId('ftpsrv');
  if (!S.settings.ip) return h('div.empty', h('h3', 'Which PS5?'), h('p', `Pick your PS5, and then you can reach ${what} from here.`), h('div.row', btn('Find my PS5', pickConsole, { kind: 'main' })));
  if (S.status?.ftp) return null;
  if (S.status === null) return h('div.empty', h('h3', 'Asking the PS5'), h('p', 'One moment.'));
  return h('div.empty', h('h3', 'The file server is not running'), h('p', `To reach ${what}, the PS5 needs a small payload called ftpsrv. It stays until the PS5 restarts.`),
    h('div.row', btn('Start the file server', () => send(it), { kind: 'main', icon: 'play' }), btn('Check again', check, { icon: 'refresh' })));
}
