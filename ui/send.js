import { fill, S, call, on, h, btn, ibtn, icon, toast, dialog, set, size, confirm } from './core.js';
import { send, port } from './console.js';
import { allItems, byId } from './data.js';

let chosen = null; // the file that is ready to go
let draw = () => { };
export async function addFiles(paths) {
  for (const p of paths) { const f = await call('inspect', { path: p }); chosen = f; const l = (S.settings.files ?? []).filter(x => x.path !== p); await set({ files: [{ path: p, name: f.name, size: f.size }, ...l].slice(0, 20) }); }
  draw();
}
async function sendFile(f) {
  const i = await call('inspect', { path: f.path });
  if (!i.ok && !await confirm('This is not a payload', i.note, 'Send anyway', true)) return;
  return send({ path: i.path, name: i.name });
}

let running = null;
export async function runSetup(x) {
  if (running) throw new Error('Another setup is still running.');
  running = { x, at: 0 }; draw();
  try {
    for (let i = 0; i < x.steps.length; i++) {
      const s = x.steps[i]; running.at = i; draw();
      const it = s.id ? byId(s.id) : s; if (!it) throw new Error(`${s.name} is not in the list any more. Take it out of the setup.`);
      await send(it, true); if (i < x.steps.length - 1) await new Promise(r => setTimeout(r, (s.wait ?? 3) * 1000)); if (!running) return;
    }
    toast(`${x.name} is done. ${x.steps.length} sent.`);
  } finally { running = null; draw(); }
}

async function editSetup(x) {
  const name = h('input', { type: 'text', value: x?.name ?? 'After the jailbreak', autofocus: true }), steps = structuredClone(x?.steps ?? []), list = h('div.list');
  const opts = [...allItems().map(i => ({ id: i.id, name: i.name })), ...(S.settings.files ?? []).map(f => ({ path: f.path, name: f.name }))];
  const add = h('select', { 'aria-label': 'Add a payload', onchange: () => { const o = opts[+add.value]; if (o) steps.push({ ...o, wait: 3 }); add.value = ''; show(); } }, h('option', { value: '' }, 'Add a payload…'), opts.map((o, i) => h('option', { value: String(i) }, o.name)));
  const show = () => fill(list, ...steps.map((s, i) => h('div.li', h('span.num', String(i + 1)), h('div.grow', h('b', s.name)),
    h('label.wait', 'then wait', h('input', { type: 'number', min: 0, max: 120, value: s.wait, onchange: e => s.wait = Math.min(120, Math.max(0, +e.target.value || 0)) }), 's'),
    ibtn('up', 'Move up', () => { if (i) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; show(); }, { disabled: !i }), ibtn('x', 'Take out', () => { steps.splice(i, 1); show(); }))));
  show();
  const r = await dialog(x ? 'Change setup' : 'New setup', h('div', h('label.field', h('span', 'Name'), name), list, add), [['Cancel', false], ...(x ? [['Delete', 'del']] : []), ['Save', () => { if (!steps.length) throw new Error('Add at least one payload.'); return 'ok'; }, 'main']], { class: 'wide' });
  const all = S.settings.setups ?? [];
  if (r === 'del') await set({ setups: all.filter(s => s !== x) });
  if (r === 'ok') { const n = { name: name.value.trim() || 'Setup', steps }; await set({ setups: x ? all.map(s => s === x ? n : s) : [...all, n] }); }
  draw();
}

export default {
  id: 'send', label: 'Send',
  view(el) {
    const main = h('div.stack'), side = h('div.stack'), out = h('pre.term', { tabIndex: 0, 'aria-label': 'What payloads print' });
    el.append(h('div.split', main, side));
    const pick = async () => { const p = await call('pick', { filter: 'Payloads|*.elf;*.bin;*.self|All files|*.*', title: 'Choose a payload' }); if (p.length) await addFiles(p); };
    draw = () => {
      if (!el.isConnected) return; const c = chosen, files = S.settings.files ?? [], sets = S.settings.setups ?? [];
      fill(main, 
        c ? h('section.chosen', { class: c.ok ? '' : 'bad' }, h('div.grow', h('h1', c.name), h('p.meta', c.kind === 'unknown' ? 'Not a payload' : c.kind, size(c.size), h('span.mono', { title: c.sha256 }, c.sha256?.slice(0, 16))), c.note && h('p', c.note)), h('div.row', btn('Send to PS5', () => sendFile(c), { kind: 'main big', icon: 'send' }), btn('Other file', pick, { kind: 'big' })))
          : h('button.zone', { type: 'button', onclick: () => pick().catch(e => toast(e.message, 'bad')) }, icon('down'), h('h1', 'Drop an .elf here'), h('p', `or click to choose one. It goes to ${S.settings.ip ?? 'your PS5'}, port ${port('loader')}.`)),
        h('section.panel', h('div.ph', h('h2', 'What it prints'), S.output.length > 0 && ibtn('trash', 'Clear', () => { S.output.length = 0; draw(); })), out),
        files.length > 0 && h('section.panel', h('div.ph', h('h2', 'Your files')), h('div.list', files.map(f => h('div.li', h('div.grow', h('b', f.name), h('small', { title: f.path }, `${size(f.size)} in ${f.path.split('\\').slice(-2, -1)}`)), btn('Send', () => sendFile(f), { icon: 'send' }), ibtn('x', 'Take off the list', () => set({ files: files.filter(x => x !== f) }).then(() => { if (chosen?.path === f.path) chosen = null; draw(); })))))));
      fill(side, h('section.panel', h('div.ph', h('h2', 'Setups'), btn('New', () => editSetup(), { icon: 'plus' })),
        sets.length ? h('div.list', sets.map(x => h('div.li.set', h('div.grow', h('b', x.name), h('ol', x.steps.map((s, i) => h('li', { class: running?.x === x ? (i < running.at ? 'done' : i === running.at ? 'now' : '') : '' }, s.name)))), h('div.row', running?.x === x ? btn('Stop', () => { running = null; draw(); }) : btn('Run', () => runSetup(x), { kind: 'main', icon: 'play', disabled: !!running }), ibtn('edit', 'Change', () => editSetup(x))))))
          : h('p.note', 'A setup sends several payloads in a row with one click. For example the file server, then the system log, then Home Screen Manager, right after you jailbreak.')));
      text();
    };
    const text = () => { fill(out, ...(S.output.length ? S.output.map(o => h('span', h('b', o.label + '  '), o.text.endsWith('\n') ? o.text : o.text + '\n')) : [h('span.dim', 'Nothing yet. Many payloads print here while they start.')])); out.scrollTop = out.scrollHeight; };
    draw(); const off = [on('out', text), on('index', () => draw()), on('console', () => draw())]; return () => off.forEach(f => f());
  }
};
