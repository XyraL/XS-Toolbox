import { fill, S, call, on, h, btn, ibtn, icon, toast, size, run } from './core.js';
import { send, panel, port } from './console.js';
import { byId } from './data.js';

let text = '', past = [];
// eslint-disable-next-line no-control-regex
const plain = t => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\xff[\xfb-\xfe]./g, '').replace(/\r(?!\n)/g, '');
on('shell', t => { text = (text + plain(t)).slice(-200000); });
on('shellClosed', () => { S.shellOn = false; });

export default {
  id: 'tools', label: 'Tools',
  view(el) {
    let open = [], info = null, gone = false, at = past.length; const pages = h('section.panel'), chk = h('section.panel'), out = h('pre.term', { tabIndex: 0, 'aria-label': 'Shell output' }), bar = h('div.row.shellbar');
    el.append(h('div.split', h('section.panel', h('h2', 'Shell'), h('p.note', 'Commands run on the PS5 with full rights, so only type what you know.'), out, bar), h('div.stack', pages, chk)));
    const list = S.catalog.filter(c => c.panel);
    const look = async () => { open = await call('ports', { ports: list.map(c => c.panel) }).catch(() => []); if (!gone) drawP(); };
    const drawP = () => fill(pages, h('div.ph', h('h2', 'Control pages'), ibtn('refresh', 'Check again', look)), h('p.note', 'Some payloads have a page of their own. They open in a window here.'),
      h('div.list', list.map(c => { const up = open.includes(c.panel); return h('div.li', { class: up ? 'up' : '' }, h('i.lamp'), h('div.grow', h('b', c.name), h('small.mono', 'port ' + c.panel)), btn(up ? 'Open' : 'Start and open', () => panel(byId(c.id)).then(look), { icon: up ? 'link' : 'play' })); })));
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
    drawP(); drawC(); drawB(); say(); look();
    const off = [on('shell', say), on('shellClosed', () => { drawB(); toast('The shell closed.', 'bad'); }), on('console', look), on('reload', look)]; return () => { gone = true; off.forEach(f => f()); };
  }
};
