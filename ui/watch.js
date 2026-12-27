// The pages for live folders, crash reports and moving the app to another PC. What works behind them is in auto.js.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, confirm, dialog, run, set, size, when } from './core.js';
import { send, port, needFtp } from './console.js';
import { byId } from './data.js';
import { watches, setWatches, listen } from './auto.js';

// ── Live folder ──
async function add(kind) {
  const path = kind === 'folder' ? await call('pickFolder', { title: 'Pick the folder you work in' }) : (await call('pick', { filter: 'Payloads|*.elf;*.bin;*.self', title: 'Choose the payload that your build writes' }))[0]; if (!path) return;
  if (watches().some(w => w.path.toLowerCase() === path.toLowerCase())) return toast('That one is on the list already.'); const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop(); let to = null;
  if (kind === 'folder') {
    const i = h('input', { type: 'text', value: '/data/' + name.replace(/[^\w.-]+/g, '_'), spellcheck: false, autofocus: true });
    to = await dialog('Where does it go?', h('div', h('p', `What you save in ${name} goes into this folder on the PS5, with the same folders inside.`), h('label.field', h('span', 'Folder on the PS5'), i, h('small', 'Only changes are sent, not what is there already. A file you delete here stays on the PS5.'))), [['Cancel', false], ['Watch it', () => { const v = i.value.trim().replace(/\/+$/, ''); if (!/^\/(data|mnt\/(usb|ext)\d+)\/.+/.test(v)) throw new Error('Pick a folder under /data, or on USB or extended storage.'); return v; }, 'main']]); if (!to) return;
  } else if (!await confirm(`Send ${name} each time it changes?`, h('div', h('p', 'The app sends it as soon as your build has written it. It runs on the PS5 right away.'), h('p', 'A payload that is still running there is not stopped first.')), 'Watch it')) return;
  const bad = await setWatches([...watches(), { id: 'w' + Date.now().toString(36), path, name, to }]); const why = Object.values(bad)[0]; toast(why ?? `${name} is watched now.`, why ? 'bad' : 'ok');
}
export function live(el) {
  const box = h('section.panel'); el.append(box);
  const draw = () => { const l = watches(); fill(box, h('div.row', btn('Watch a folder', () => add('folder'), { kind: l.length ? '' : 'main', icon: 'folder' }), btn('Watch a payload', () => add('file'), { icon: 'file' })),
    l.length ? h('div.list', l.map(w => { const s = S.live.get(w.id) ?? {}, on = w.on !== false; return h('div.li', { class: on && !s.why ? 'up' : '' }, h('i.lamp'), h('div.grow', h('b', { title: w.path }, w.name), h('small', w.to ? `To ${w.to}` : 'Sent as a payload'), s.why ? h('small.badline', s.why) : h('small', !on ? 'Paused' : s.now ?? (s.at ? `${s.n} sent, last ${s.last ?? w.name} ${when(s.at)}` : 'Waiting for you to save something'))),
        w.to && on && btn('Send all now', async () => { if (await confirm(`Send all of ${w.name}?`, `Everything in the folder is copied to ${w.to.replace(/\/[^/]+$/, '') || '/'}. Files with the same name are replaced.`, 'Send all')) await sendAll(w); }, { icon: 'up' }), ibtn(on ? 'pause' : 'play', on ? 'Pause' : 'Go on', () => setWatches(watches().map(x => x.id === w.id ? { ...x, on: !on } : x))), ibtn('x', 'Stop watching', () => setWatches(watches().filter(x => x.id !== w.id)))); })) : h('p.note', 'Nothing is watched yet. Good for mod scripts in /data, or for a payload you are building.'),
    needFtp('its folders') && l.some(w => w.to) && h('p.warnbox', icon('warn'), 'Folders need the file server on the PS5. ', h('button.link', { type: 'button', onclick: () => run(() => send(byId('ftpsrv'))) }, 'Start it'))); };
  draw(); const off = [on('live', draw), on('status', draw)]; return () => off.forEach(f => f());
}
async function sendAll(w) { const { copy } = await import('./copies.js'); const l = await call('inside', { path: w.path }); if (!l.length) return toast('The folder is empty.'); await copy({ up: true, to: w.to, paths: l }); toast('Everything is on its way. See the bar at the bottom.'); }

// ── Crash reports ──
export function crashes(el, open) {
  const box = h('section.panel'), page = h('section.panel', { hidden: true }); el.append(h('div.stack', box, page)); let gone = false, up = null;
  const read = async f => { const t = await call('crash', { name: f }); if (gone) return; page.hidden = false; fill(page, h('div.ph', h('h2', f.replace(/\.txt$/, '')), ibtn('x', 'Close', () => { page.hidden = true; })), h('pre.term.tall', { tabIndex: 0 }, t), h('p.warnbox', icon('warn'), 'Look through it before you share it. Serial numbers are taken out, but a log can hold names of users and files.')); page.scrollIntoView({ block: 'nearest' }); };
  const draw = async () => {
    const l = await call('crashes'); up = S.klogOn || S.status?.online && (await call('ports', { ports: [port('klog')] }).catch(() => [])).length > 0; if (gone) return; const on = !!S.settings.crashes;
    fill(box, h('label.flag', h('input', { type: 'checkbox', checked: on, onchange: e => run(async () => { await set({ crashes: e.target.checked }); if (e.target.checked) await listen(true); tell('listening'); await draw(); }) }), h('span', h('b', 'Catch crashes'), h('small', 'While this app is open it listens to the PS5’s log. When something crashes, the last 400 lines are kept with the time, the game and what you sent before.'))),
      on && (S.klogOn ? h('p.mean.ok', icon('ok'), 'Listening.') : up ? h('div.row', h('p.note', 'Not listening right now.'), btn('Listen', () => listen(true).then(draw), { icon: 'play' })) : h('div.row', h('p.note', 'It needs the system log payload on the PS5.'), btn('Start it', async () => { await send(byId('klogsrv')); await listen(true); await draw(); }, { icon: 'play', disabled: !S.status?.online }))),
      h('div.ph', h('h3', 'Reports'), ibtn('folder', 'Open the folder', () => call('folder', { which: 'crashes' }))), l.length ? h('div.list', l.map(c => h('div.li', h('div.grow', h('b', c.name.replace(/^\S+ \S+ |\.txt$/g, '')), h('small', `${when(c.made)}, ${size(c.size)}`)), btn('Read', () => read(c.name), { icon: 'logs' }), ibtn('trash', 'Delete', async () => { if (!await confirm('Delete this report?', c.name, 'Delete', true)) return; await call('crashDrop', { name: c.name }); page.hidden = true; await draw(); })))) : h('p.note', 'None, which is good.'));
  };
  run(draw); if (open) run(() => read(open)); const off = [on('crashes', () => run(draw)), on('listening', () => run(draw)), on('klogClosed', () => run(draw))]; return () => { gone = true; off.forEach(f => f()); };
}

// ── Another PC ──
export function moving(el) {
  el.append(h('section.panel', h('div.row', btn('Save to a file', async () => { if (await call('keepSetup')) toast('Saved. Open it in the Toolbox on the other PC.'); }, { kind: 'main', icon: 'down' }), btn('Load from a file', async () => {
    const path = (await call('pick', { filter: 'Toolbox backup|*.json', title: 'Choose the file you saved' }))[0]; if (!path) return; const i = await call('readSetup', { path });
    if (!await confirm('Use these settings?', h('div', h('p', `The file is from version ${i.version}, with ${i.consoles} ${i.consoles === 1 ? 'console' : 'consoles'} and ${i.setups} ${i.setups === 1 ? 'setup' : 'setups'}.`), h('p', 'It replaces the settings and play time on this PC. The protection of system folders is turned on, and live folders are left out.')), 'Use them', true)) return; await call('readSetup', { path, use: true }); location.reload();
  }, { icon: 'up' }))));
}
