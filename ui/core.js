// The parts every tab uses: talking to the app, building elements, messages, dialogs and jobs.
export const S = { settings: {}, lib: {}, status: null, catalog: [], shared: null, index: new Map(), menus: [], addons: [], rel: {}, games: new Map(), output: [], known: {}, boot: null, jobs: new Map(), folders: {}, version: '' };

let n = 0; const waiting = new Map(), hears = {};
const host = window.chrome?.webview;
export function call(cmd, args = {}, files) {
  const id = ++n;
  return new Promise((ok, no) => {
    waiting.set(id, { ok, no });
    files ? host.postMessageWithAdditionalObjects({ id, cmd, args }, files) : host.postMessage({ id, cmd, args });
  });
}
export const on = (ev, f) => (hears[ev] ??= new Set()).add(f) && (() => hears[ev].delete(f));
export const tell = (ev, d) => hears[ev]?.forEach(f => f(d));
host?.addEventListener('message', e => {
  const m = e.data; if (typeof m === 'string') return tell('media', m); // pictures and sound of remote play
  if (m.ev) return tell(m.ev, m.data);
  const w = waiting.get(m.id); waiting.delete(m.id);
  if (!w) return;
  if (m.ok) w.ok(m.data); else w.no(Object.assign(new Error(m.error), { stopped: m.stopped }));
});

// Text always goes in as text. Names here come from the PS5 and the internet, so none of it is ever read as HTML.
/** Replaces what is inside an element. Nothing, false and lists are fine, as with h. */
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter(x => x != null && x !== false));

export function h(tag, p, ...kids) {
  const svg = tag === 'svg' || tag === 'path';
  const [name, ...cls] = tag.split('.');
  const e = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  if (p && (typeof p !== 'object' || p instanceof Node || Array.isArray(p))) { kids.unshift(p); p = null; }
  for (const [k, v] of Object.entries(p ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.setAttribute('class', [...cls, v].join(' '));
    else if (k === 'style') Object.entries(v).forEach(([a, b]) => e.style.setProperty(a, b));
    else if (k in e && !svg && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false).map(x => x instanceof Node ? x : cls.includes('meta') ? h('span', String(x)) : String(x)));
  return e;
}

const I = {
  community: 'M9 4a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM2.500 20v-1.500a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5V20M15.500 4.400a3.500 3.500 0 0 1 0 6.200M18 13.900a5 5 0 0 1 3.500 4.700V20', heart: 'M12 20 4.500 12.700A4.700 4.700 0 1 1 12 7.100a4.700 4.700 0 1 1 7.500 5.600z',
  temp: 'M10 13.500V5a2 2 0 0 1 4 0v8.500a4.500 4.500 0 1 1-4 0zM12 9v8', layers: 'm12 4 9 5-9 5-9-5zM3 14l9 5 9-5', bubble: 'M4 5h16v11h-8l-5 4v-4H4z', live: 'M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14', shield: 'M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM12 8v5M12 16h.01',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11', rec: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', small: 'M3 5h18v14H3zM12 12h7v5h-7z',
  addons: 'M9 4a2 2 0 1 1 4 0v2h5v5h-2a2 2 0 1 0 0 4h2v5H5v-5h2a2 2 0 1 0 0-4H5V6h4z',
  console: 'M4 5h16v11H4zM8 20h8M12 16v4',
  home: 'M3 11 12 4l9 7v9h-6v-6H9v6H3z', menus: 'M7 8h10a5 5 0 0 1 4.6 7l-1 2.5a2 2 0 0 1-3.4.6L15 15H9l-2.200 3.100a2 2 0 0 1-3.400-.6l-1-2.500A5 5 0 0 1 7 8zM7 10.500v3M5.500 12h3M16.500 11h.01M18.500 13h.01',
  payloads: 'M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10', send: 'M4 12 20 4l-5 16-4-6zM11 14l9-10', files: 'M3 6h6l2 2h10v11H3z', games: 'M5 4h14v16H5zM9 4v6l2-1.500L13 10V4',
  looks: 'M12 3a9 9 0 1 0 0 18c1.500 0 2-1 2-2s-1-1.500-1-2.500 1-1.500 2-1.500h2a4 4 0 0 0 4-4c0-4.500-4-8-9-8zM7.500 11h.01M10 7.500h.01M14.500 7.500h.01', logs: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  tools: 'M4 6h16v12H4zM7 10l2.500 2L7 14M12 14h4', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14', up: 'M12 20V9M7 13l5-5 5 5M5 4h14', refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6', star: 'm12 3 2.700 5.800 6.300.8-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300 7.600 14 3 9.600l6.300-.8z',
  plus: 'M12 5v14M5 12h14', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', folder: 'M3 6h6l2 2h10v11H3z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', back: 'M14 6l-6 6 6 6', x: 'm6 6 12 12M18 6 6 18', ok: 'm5 12 5 5 9-10',
  warn: 'M12 4 2.500 20h19zM12 10v4M12 17h.01', play: 'M8 5v14l11-7z', link: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', edit: 'M4 20h4L20 8l-4-4L4 16z', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', q: 'M9 9a3 3 0 1 1 4 2.800c-.7.3-1 .8-1 1.700M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', next: 'M10 6l6 6-6 6', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.500 4.500', pin: 'M9 4h6l-1 6 4 4H6l4-4zM12 14v6', captures: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10.500a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', pause: 'M9 5v14M15 5v14', moon: 'M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z', power: 'M12 3v9M6.500 7a8 8 0 1 0 11 0', copy: 'M8 8V4h12v12h-4M4 8h12v12H4z', zip: 'M6 3h12v18H6zM12 3v2M12 7v2M12 11v2M10.500 15h3v3h-3z', move: 'M12 5v14M8 9l4-4 4 4M8 15l4 4 4-4'
};
I.themes = I.looks;
export const icon = name => h('svg', { viewBox: '0 0 24 24', class: 'i', 'aria-hidden': 'true' }, h('path', { d: I[name] }));
export const btn = (label, go, o = {}) => h('button', { class: ['btn', o.kind, o.class].filter(Boolean).join(' '), type: 'button', disabled: o.disabled, title: o.title, onclick: e => run(go, e) }, o.icon && icon(o.icon), h('span', label));
export const ibtn = (name, label, go, o = {}) => h('button', { class: 'ibtn ' + (o.class ?? ''), type: 'button', title: label, 'aria-label': label, 'aria-pressed': o.pressed == null ? null : String(o.pressed), disabled: o.disabled, onclick: e => { e.stopPropagation(); run(go, e); } }, icon(name));

/** Runs a button's work. The button waits while it runs, and a problem is shown in words. */
export async function run(f, e) {
  const b = e?.currentTarget; if (b?.dataset.busy) return;
  if (b) b.dataset.busy = '1';
  try { return await f(e); } catch (x) { if (!x.stopped) toast(x.message, 'bad'); console.warn(x.message); } finally { if (b) delete b.dataset.busy; }
}

export function toast(text, kind = 'ok', act) {
  const box = document.getElementById('toasts');
  const t = h('div.toast', { class: kind }, icon(kind === 'bad' ? 'warn' : 'ok'), h('span', text), act && h('button.link', { type: 'button', onclick: () => { t.remove(); run(act[1]); } }, act[0]), ibtn('x', 'Dismiss', () => t.remove()));
  box.append(t); while (box.children.length > 3) box.firstChild.remove();
  let left; const go = () => left = setTimeout(() => t.remove(), kind === 'bad' ? 12000 : 6000); go();
  t.onmouseenter = () => clearTimeout(left); t.onmouseleave = go;
}

export function dialog(title, body, buttons = [['Close']], o = {}) {
  return new Promise(ok => {
    const d = h('dialog', { class: o.class ?? '', 'aria-label': title }, h('form', { method: 'dialog', onsubmit: e => e.preventDefault() },
      h('h2', title), h('div.dbody', body),
      buttons.length > 0 && h('div.dfoot', buttons.map(([label, value, kind]) => h('button', { class: 'btn ' + (kind ?? ''), type: 'button', onclick: async () => {
        const v = typeof value === 'function' ? await run(value) : value;
        if (typeof value === 'function' && v === undefined) return;
        d.close(); ok(v ?? null);
      } }, label)))));
    d.done = v => { d.close(); ok(v); };
    d.addEventListener('cancel', () => ok(null)); d.addEventListener('close', () => d.remove());
    d.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); d.querySelector('.dfoot .main')?.click(); } });
    document.body.append(d); d.showModal(); (d.querySelector('[autofocus]') ?? d.querySelector(d.querySelector('.dfoot .danger') ? '.dfoot .btn' : '.dfoot .btn:last-child'))?.focus(); // Enter never confirms something that can't be undone
    if (o.ready) o.ready(d);
  });
}
export const confirm = (title, text, yes, danger) => dialog(title, typeof text === 'string' ? h('p', text) : text, [['Cancel', false], [yes, true, danger ? 'danger' : 'main']]);
export async function ask(title, label, value = '', yes = 'Save', hint) {
  const i = h('input', { type: 'text', value, autofocus: true, spellcheck: false });
  return dialog(title, h('label.field', h('span', label), i, hint && h('small', hint)), [['Cancel', false], [yes, () => i.value.trim() || undefined, 'main']], { ready: () => i.select() });
}

/** Work with progress, shown at the bottom of the window with a way to stop it. */
export async function job(label, cmd, args = {}) {
  const id = 'j' + (++n); const j = { id, label, at: 0, of: 0, what: '' };
  j.fill = h('i'); j.text = h('span.jt', 'Starting');
  j.el = h('div.job', h('div.jl', h('b', label), j.text), h('div.meter', j.fill), ibtn('x', 'Stop', () => call('cancel', { job: id })));
  S.jobs.set(id, j); document.getElementById('jobs').append(j.el); j.since = performance.now();
  try { return await call(cmd, { ...args, job: id }); } finally { S.jobs.delete(id); j.el.remove(); }
}
on('progress', p => {
  const j = S.jobs.get(p.job); if (!j) return;
  const k = p.of > 0 ? p.at / p.of : 0; j.fill.style.transform = `scaleX(${k})`;
  const s = (performance.now() - j.since) / 1000;
  j.text.textContent = p.of > 5000 ? `${size(p.at)} of ${size(p.of)}` + (s > 1.5 && p.at > 1e6 ? `, ${size(p.at / s)}/s` : '') : `${p.at} of ${p.of}`; j.text.title = p.what ?? '';
});

export const size = b => b < 1000 ? b + ' B' : b < 1e6 ? (b / 1e3).toFixed(0) + ' KB' : b < 1e9 ? (b / 1e6).toFixed(1) + ' MB' : (b / 1e9).toFixed(2) + ' GB';
export const day = t => t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
export const when = t => { const m = (Date.now() - t) / 6e4; return m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : day(t); };
export const save = () => call('settings', { settings: S.settings });
export const set = o => { Object.assign(S.settings, o); return save(); };
export const empty = (title, text, ...acts) => h('div.empty', h('h3', title), h('p', text), acts.length > 0 && h('div.row', acts));
export const head = (title, sub, ...right) => h('div.head', h('div', h('h1', title), sub && h('p', sub)), h('div.row', right));
