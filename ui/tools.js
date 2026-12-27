// The Tools tab: a card for each tool, and the page behind it.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, size, run, confirm, when, set } from './core.js';
import { send, panel, port } from './console.js';
import { byId } from './data.js';
import { needShell, pkgCard, knowGames, joinPieces, installFiles } from './play.js';
import { showUsage } from './usage.js';
import { showRemote } from './remote.js';
import { health, hours } from './health.js';
import { crashes, live, moving } from './watch.js';
import { watches } from './auto.js';
import { addonPage } from './addons.js';

let text = '', past = [];
// eslint-disable-next-line no-control-regex
const plain = t => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\xff[\xfb-\xfe]./g, '').replace(/\r(?!\n)/g, '').replace(/^(\s*S\/N:\s*)\S.*$/m, '$1hidden');
on('shell', t => { text = (text + plain(t)).slice(-200000); });
on('shellClosed', () => { S.shellOn = false; });

function shell(el) {
  let at = past.length; const out = h('pre.term', { tabIndex: 0, 'aria-label': 'Shell output' }), bar = h('div.row.shellbar'); el.append(h('section.panel', out, bar));
  const say = () => { out.textContent = text || 'Not connected.'; out.scrollTop = out.scrollHeight; };
  const connect = async () => { if (!(await call('ports', { ports: [port('shell')] })).length) await send(byId('shsrv')); await call('shell', { on: true }); S.shellOn = true; drawB(); bar.querySelector('input')?.focus(); };
  const drawB = () => {
    if (!S.shellOn) return fill(bar, btn('Start and connect', connect, { kind: 'main', icon: 'play' }));
    const i = h('input', { type: 'text', spellcheck: false, placeholder: 'Type a command', 'aria-label': 'Command', onkeydown: e => {
      if (e.key === 'Enter' && i.value.trim()) { const c = i.value; past.push(c); at = past.length; i.value = ''; text += c + '\n'; say(); run(() => call('shellSend', { text: c })); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); at = Math.max(0, Math.min(past.length, at + (e.key === 'ArrowUp' ? -1 : 1))); i.value = past[at] ?? ''; }
    } });
    fill(bar, i, btn('Disconnect', async () => { await call('shell', { on: false }); S.shellOn = false; drawB(); }));
  };
  drawB(); say(); const off = [on('shell', say), on('shellClosed', () => { drawB(); toast('The shell closed.', 'bad'); })]; return () => off.forEach(f => f());
}
function control(el) {
  let open = [], gone = false; const pages = h('section.panel'); el.append(pages);
  const list = S.catalog.filter(c => c.panel);
const look = async () => { open = await call('ports', { ports: list.map(c => c.panel) }).catch(() => []); if (!gone) drawP(); };
  const drawP = () => fill(pages, h('div.ph', h('h2', 'Payloads with a page of their own'), ibtn('refresh', 'Check again', look)),
    h('div.list', list.map(c => { const up = open.includes(c.panel); return h('div.li', { class: up ? 'up' : '' }, h('i.lamp'), h('div.grow', h('b', c.name), h('small.mono', 'port ' + c.panel)), btn(up ? 'Open' : 'Start and open', () => panel(byId(c.id)).then(look), { icon: up ? 'link' : 'play' })); })));
  drawP(); look(); const off = [on('console', look), on('reload', look)]; return () => { gone = true; off.forEach(f => f()); };
}
function speak(el) {
  const talk = h('section.panel'); el.append(talk);
  const drawT = () => {
    const t = h('input', { type: 'text', maxLength: 300, placeholder: 'Dinner is ready', 'aria-label': 'Message' }), u = h('input', { type: 'text', placeholder: 'xyralscripts.dev', spellcheck: false, 'aria-label': 'Web address' }); const enter = f => e => { if (e.key === 'Enter') run(f); };
    const say1 = async () => { if (!t.value.trim()) throw new Error('Type a message first.'); if (!await needShell()) return; await call('notify', { text: t.value }); toast('The message is on the PS5.'); t.value = ''; }, web = async () => { if (!u.value.trim()) throw new Error('Type a web address first.'); if (!await needShell()) return; await call('browse', { url: u.value }); toast('The PS5 opens its browser.'); };
    t.addEventListener('keydown', enter(say1)); u.addEventListener('keydown', enter(web));
    fill(talk, h('div.field', h('span', 'A message in the corner of the screen'), h('div.row.one', t, btn('Show', say1, { icon: 'send' }))), h('div.field', h('span', 'A web page in the PS5’s browser'), h('div.row.one', u, btn('Open', web, { icon: 'link' }))));
  };
  drawT();
}
function running(el) {
  let procs = null, sys = false, gone = false; const runs = h('section.panel'); el.append(runs);
  const readP = async () => { if (!await needShell()) return; procs = await call('procs'); if (!gone) drawR(); };
  const drawR = () => {
    const l = (procs ?? []).filter(p => sys || p.can).sort((a, b) => b.can - a.can || b.memory - a.memory);
    fill(runs, h('div.ph', h('h2', 'Games and payloads that run'), procs && ibtn('refresh', 'Read again', readP)), !procs ? [h('p.note', 'See what is running on the PS5, and end a game or payload that hangs.'), btn('Show them', readP, { icon: 'play' })]
      : [l.length ? h('div.list.procs', l.map(p => h('div.li', h('div.grow', h('b', p.title ? S.games.get(p.title)?.title ?? p.title : p.name), h('small.mono', [p.title && p.name, `process ${p.pid}`, `${Math.round(p.memory)} MB`].filter(Boolean).join('  '))), p.can && btn('End', async () => { if (!await confirm(`End ${p.name}?`, p.title ? 'The game stops at once and does not save.' : 'The payload stops until you send it again. Ending the ELF loader or a payload that keeps the jailbreak alive can mean you have to jailbreak again.', 'End it', true)) return; await call('end', { pid: p.pid, name: p.name }); toast(`${p.name} was ended.`); await new Promise(r => setTimeout(r, 600)); await readP(); }))))
        : h('p.note', 'No games or payloads were found.'), h('label.flag', h('input', { type: 'checkbox', checked: sys, onchange: e => { sys = e.target.checked; drawR(); } }), h('span', h('b', 'Show the system too'), h('small', 'Parts of the system can be seen here, but not ended.')))]);
  };
  drawR(); return () => { gone = true; };
}
function checkFile(el) {
  let info = null; const chk = h('section.panel'); el.append(chk);
  const drawC = () => fill(chk, h('p.note', 'Shows if a file is a real PS5 payload, and its fingerprint, to compare with the one its maker published. With a .pkg it shows the game, the version, and if it fits your PS5.'), btn('Choose a file', async () => { const p = await call('pick', { title: 'Choose a file' }); if (p.length) { if (/\.pkg$/i.test(p[0])) { await knowGames(); info = { pkg: await call('pkgInfo', { path: p[0] }) }; } else info = await call('inspect', { path: p[0] }); drawC(); } }, { icon: 'file' }),
    info?.pkg && h('div.pkgs', pkgCard(info.pkg), info.pkg.pieces && !info.pkg.pieces.whole && h('p.warnbox', icon('warn'), 'Some of its pieces are missing or not complete.')),
    info && !info.pkg && h('dl.facts', h('dt', 'File'), h('dd', info.name), h('dt', 'Kind'), h('dd', info.kind === 'unknown' ? 'Not a payload' : info.kind), h('dt', 'Size'), h('dd', size(info.size)), h('dt', 'SHA-256'), h('dd.mono.wrap', info.sha256 ?? 'too big')), info?.note && h('p.warnbox', icon('warn'), info.note));
  drawC();
}

/** Every tool: a card on the overview, and either a page of its own or something that opens. */
const TOOLS = [
  ['On the PS5', [
    { id: 'remote', icon: 'play', name: 'Remote play', what: 'See and play the PS5 on this PC', go: () => showRemote() },
    { id: 'room', icon: 'search', name: 'What takes the room', what: 'The biggest games, folders and files', go: () => showUsage() },
    { id: 'health', icon: 'temp', name: 'Console health', what: 'Temperatures and play time', state: () => { const t = S.temps.at(-1); return t && Date.now() - t.t < 3e4 ? `${t.cpu} °C` : hours(); }, view: health },
    { id: 'running', icon: 'layers', name: 'Running now', what: 'Games and payloads, and end one that hangs', view: running },
    { id: 'speak', icon: 'bubble', name: 'Show something', what: 'A message or a web page on the PS5', view: speak },
    { id: 'pages', icon: 'link', name: 'Control pages', what: 'Payloads with a page of their own', view: control },
    { id: 'shell', icon: 'tools', name: 'Shell', what: 'Type commands on the PS5', state: () => S.shellOn && 'Connected', view: shell, note: 'Commands run on the PS5 with full rights, so only type what you know.' }]],
  ['For making mods', [
    { id: 'live', icon: 'live', name: 'Live folder', what: 'Save a file here, and it is on the PS5', state: () => { const n = watches().filter(w => w.on !== false).length; return n > 0 && `${n} on`; }, view: live, note: 'Pick a folder or a payload you work on. Each time you save, the app sends what changed.' },
    { id: 'crashes', icon: 'shield', name: 'Crash catcher', what: 'Keeps what the PS5 said when something crashed', state: () => S.settings.crashes && (S.klogOn ? 'Listening' : 'On'), view: crashes, note: 'The PS5 forgets its log when it restarts. This keeps the last lines on this PC.' },
    { id: 'check', icon: 'ok', name: 'Check a file', what: 'Is it a payload, a package, and does it fit?', view: checkFile }]],
  ['Packages', [
    { id: 'install', icon: 'plus', name: 'Install a .pkg', what: 'From this PC, straight to the PS5', go: () => installFiles() },
    { id: 'join', icon: 'payloads', name: 'Join .pkg pieces', what: 'One file from _0, _1, _2 and so on', go: () => joinPieces() }]],
  ['This app', [
    { id: 'addons', icon: 'addons', name: 'Add-ons', what: 'Themes, payload lists and menus by others', state: () => S.addons.length > 0 && String(S.addons.length), view: addonPage, note: 'One small file can bring a theme, a list of payloads or a menu. Make your own and share it.' },
    { id: 'moving', icon: 'copy', name: 'Move the Toolbox', what: 'Take your settings and setups to another PC', view: moving, note: 'One small file with your settings, consoles, setups and play time. Downloads and links for remote play are not in it.' }]],
];
export const allTools = () => TOOLS.flatMap(([, l]) => l);
export const openTool = (t, arg) => t.go ? t.go() : tell('go', ['tools', t.id, arg]);

export default {
  id: 'tools', label: 'Tools',
  view(el, id, arg) {
    const t = allTools().find(t => t.id === id && t.view);
    if (t) { el.append(h('div.thead', ibtn('back', 'All tools', () => tell('go', ['tools'])), h('div', h('h1', t.name), h('p', t.note ?? t.what)))); const box = h('div.tool'); el.append(box); return t.view(box, arg); }
    const draw = () => { const had = document.activeElement?.dataset?.tool; fill(el, h('div.top', h('div', h('h1', 'Tools'), h('p', 'Everything that has no tab of its own'))), TOOLS.map(([name, l]) => h('section.tgroup', h('h2', name), h('div.tgrid', l.map(t => { const s = t.state?.(); return h('button.tcard', { type: 'button', 'data-tool': t.id, onclick: e => run(() => openTool(t), e) }, icon(t.icon), h('b', t.name), h('small', t.what), s && h('em', s)); }))))); if (had) el.querySelector(`[data-tool="${had}"]`)?.focus(); };
    draw(); let k = ''; const off = ['temps', 'live', 'listening', 'time', 'addons'].map(e => on(e, () => { const n = allTools().map(t => t.state?.() || '').join(); if (n !== k) { k = n; draw(); } })); return () => off.forEach(f => f());
  }
};
