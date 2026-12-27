import { fill, S, call, on, h, btn, ibtn, icon, toast, size, run, confirm } from './core.js';
import { send, panel, port } from './console.js';
import { byId } from './data.js';
import { needShell } from './play.js';

let text = '', past = [];
// eslint-disable-next-line no-control-regex
const plain = t => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\xff[\xfb-\xfe]./g, '').replace(/\r(?!\n)/g, '').replace(/^(\s*S\/N:\s*)\S.*$/m, '$1hidden');
on('shell', t => { text = (text + plain(t)).slice(-200000); });
on('shellClosed', () => { S.shellOn = false; });

export default {
  id: 'tools', label: 'Tools',
  view(el) {
    let open = [], info = null, gone = false, at = past.length; const pages = h('section.panel'), chk = h('section.panel'), runs = h('section.panel'), talk = h('section.panel'), out = h('pre.term', { tabIndex: 0, 'aria-label': 'Shell output' }), bar = h('div.row.shellbar');
    el.append(h('div.split', h('div.stack', h('section.panel', h('h2', 'Shell'), h('p.note', 'Commands run on the PS5 with full rights, so only type what you know.'), out, bar), runs), h('div.stack', talk, pages, chk)));
    let procs = null, sys = false;
    const list = S.catalog.filter(c => c.panel);
    const look = async () => { open = await call('ports', { ports: list.map(c => c.panel) }).catch(() => []); if (!gone) drawP(); };
    const drawP = () => fill(pages, h('div.ph', h('h2', 'Control pages'), ibtn('refresh', 'Check again', look)), h('p.note', 'Some payloads have a page of their own. They open in a window here.'),
      h('div.list', list.map(c => { const up = open.includes(c.panel); return h('div.li', { class: up ? 'up' : '' }, h('i.lamp'), h('div.grow', h('b', c.name), h('small.mono', 'port ' + c.panel)), btn(up ? 'Open' : 'Start and open', () => panel(byId(c.id)).then(look), { icon: up ? 'link' : 'play' })); })));
    const drawT = () => {
      const t = h('input', { type: 'text', maxLength: 300, placeholder: 'Dinner is ready', 'aria-label': 'Message' }), u = h('input', { type: 'text', placeholder: 'xyralscripts.dev', spellcheck: false, 'aria-label': 'Web address' }); const enter = f => e => { if (e.key === 'Enter') run(f); };
      const say1 = async () => { if (!t.value.trim()) throw new Error('Type a message first.'); if (!await needShell()) return; await call('notify', { text: t.value }); toast('The message is on the PS5.'); t.value = ''; }, web = async () => { if (!u.value.trim()) throw new Error('Type a web address first.'); if (!await needShell()) return; await call('browse', { url: u.value }); toast('The PS5 opens its browser.'); };
      t.addEventListener('keydown', enter(say1)); u.addEventListener('keydown', enter(web));
      fill(talk, h('h2', 'Show it on the PS5'), h('div.field', h('span', 'A message in the corner of the screen'), h('div.row.one', t, btn('Show', say1, { icon: 'send' }))), h('div.field', h('span', 'A web page in the PS5’s browser'), h('div.row.one', u, btn('Open', web, { icon: 'link' }))));
    };
    const readP = async () => { if (!await needShell()) return; procs = await call('procs'); if (!gone) drawR(); };
    const drawR = () => {
      const l = (procs ?? []).filter(p => sys || p.can).sort((a, b) => b.can - a.can || b.memory - a.memory);
      fill(runs, h('div.ph', h('h2', 'Games and payloads that run'), procs && ibtn('refresh', 'Read again', readP)), !procs ? [h('p.note', 'See what is running on the PS5, and end a game or payload that hangs.'), btn('Show them', readP, { icon: 'play' })]
        : [l.length ? h('div.list.procs', l.map(p => h('div.li', h('div.grow', h('b', p.title ? S.games.get(p.title)?.title ?? p.title : p.name), h('small.mono', [p.title && p.name, `process ${p.pid}`, `${Math.round(p.memory)} MB`].filter(Boolean).join('  '))), p.can && btn('End', async () => { if (!await confirm(`End ${p.name}?`, p.title ? 'The game stops at once and does not save.' : 'The payload stops until you send it again. Ending the ELF loader or a payload that keeps the jailbreak alive can mean you have to jailbreak again.', 'End it', true)) return; await call('end', { pid: p.pid, name: p.name }); toast(`${p.name} was ended.`); await new Promise(r => setTimeout(r, 600)); await readP(); }))))
          : h('p.note', 'No games or payloads were found.'), h('label.flag', h('input', { type: 'checkbox', checked: sys, onchange: e => { sys = e.target.checked; drawR(); } }), h('span', h('b', 'Show the system too'), h('small', 'Parts of the system can be seen here, but not ended.')))]);
    };
    const drawC = () => fill(chk, h('h2', 'Check a file'), h('p.note', 'Shows if a file is a real PS5 payload, and its fingerprint, to compare with the one its maker published.'), btn('Choose a file', async () => { const p = await call('pick', { title: 'Choose a file' }); if (p.length) { info = await call('inspect', { path: p[0] }); drawC(); } }, { icon: 'file' }),
      info && h('dl.facts', h('dt', 'File'), h('dd', info.name), h('dt', 'Kind'), h('dd', info.kind === 'unknown' ? 'Not a payload' : info.kind), h('dt', 'Size'), h('dd', size(info.size)), h('dt', 'SHA-256'), h('dd.mono.wrap', info.sha256 ?? 'too big')), info?.note && h('p.warnbox', icon('warn'), info.note));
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
    drawP(); drawC(); drawT(); drawR(); drawB(); say(); look();
    const off = [on('shell', say), on('shellClosed', () => { drawB(); toast('The shell closed.', 'bad'); }), on('console', look), on('reload', look)]; return () => { gone = true; off.forEach(f => f()); };
  }
};
