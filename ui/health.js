// Console health: how warm the PS5 is while the app is open, and how long each game ran.
import { fill, S, call, on, h, btn, icon, toast, confirm, run, set } from './core.js';
import { ready, needHelper } from './helper.js';
import { today } from './auto.js';

const svg = (tag, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(a ?? {})) e.setAttribute(k, v); e.append(...kids.filter(x => x != null)); return e; };
export const span = s => s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.round(s % 3600 / 60) % 60).padStart(2, '0')} min`;
let week = 0; const sum = d => Object.values(d ?? {}).reduce((a, b) => a + b, 0), days = n => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n + 1 + i); return d; });
const count = async () => { const t = await call('time').catch(() => null); if (t) week = days(7).reduce((a, d) => a + sum(t.days[today(d)]), 0); };
export const hours = () => week >= 60 && `${span(week)} this week`; on('time', count); setTimeout(count, 1500);
const LINES = [['cpu', 'Processor'], ['soc', 'Chip']], RANGES = [[10, '10 minutes'], [60, '1 hour'], [360, '6 hours']]; let mins = 60;

/** Two lines over time, with one readout for the moment under the pointer. */
function temps(box) {
  const W = 760, H = 220, L = 38, R = 12, T = 12, B = 26, end = Date.now(), from = end - mins * 60e3, l = S.temps.filter(p => p.t >= from), t0 = Math.max(from, l[0]?.t ?? from), wide = Math.max(end - t0, 60e3), vals = l.flatMap(p => [p.cpu, p.soc]).filter(v => v > 0), lo = Math.floor((Math.min(...vals) - 3) / 10) * 10, hi = Math.max(lo + 20, Math.ceil((Math.max(...vals) + 3) / 10) * 10);
  const x = t => L + (t - t0) / wide * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B), clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), step = hi - lo > 40 ? 20 : 10, g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `Temperatures between ${Math.min(...vals)} and ${Math.max(...vals)} °C`, tabindex: 0 });
  for (let v = lo; v <= hi; v += step) g.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `${v}°`));
  [0, .5, 1].forEach(k => g.append(svg('text', { x: L + k * (W - L - R), y: H - 6, 'text-anchor': ['start', 'middle', 'end'][k * 2] }, k === 1 ? 'now' : clock(t0 + k * wide))));
  // Where nothing was measured the line has a gap.
  for (const [k] of LINES) { let d = '', was = null; for (const p of l) { if (!(p[k] > 0)) { was = null; continue; } d += `${was && p.t - was < 45e3 ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p[k]).toFixed(1)}`; was = p.t; } g.append(svg('path', { d, class: 'line ' + k })); }
  const hair = svg('line', { y1: T, y2: H - B, class: 'hair' }), dots = LINES.map(([k]) => svg('circle', { r: 4.5, class: 'dot ' + k })), tip = h('div.tip', { hidden: true }); g.append(hair, ...dots); g.classList.add('idle'); let at = -1;
  const show = i => { const p = l[at = Math.max(0, Math.min(l.length - 1, i))]; g.classList.remove('idle'); hair.setAttribute('x1', x(p.t)); hair.setAttribute('x2', x(p.t)); LINES.forEach(([k], j) => { dots[j].setAttribute('cx', x(p.t)); dots[j].setAttribute('cy', y(p[k])); }); tip.hidden = false; fill(tip, h('small', clock(p.t)), LINES.map(([k, n]) => h('div', h('i', { class: k }), h('b', `${p[k]} °C`), h('span', n))), p.fan >= 0 && h('div', h('i'), h('b', `${p.fan}%`), h('span', 'Fan'))); const k = x(p.t) / W; tip.style.left = k * 100 + '%'; tip.style.translate = k > .6 ? 'calc(-100% - 14px) 0' : '14px 0'; }, hide = () => { g.classList.add('idle'); tip.hidden = true; at = -1; };
  g.addEventListener('pointermove', e => { const r = g.getBoundingClientRect(), t = t0 + ((e.clientX - r.x) / r.width * W - L) / (W - L - R) * wide; let b = 0; l.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(l[b].t - t)) b = i; }); show(b); }); g.addEventListener('pointerleave', hide); g.addEventListener('blur', hide); g.addEventListener('focus', () => { if (g.matches(':focus-visible')) show(l.length - 1); }); g.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(at + (e.key === 'ArrowLeft' ? -1 : 1)); } });
  box.dataset.hot = '1'; fill(box, h('div.plot', g, tip)); return () => at >= 0;
}

export function health(el) {
  const top = h('section.panel'), time = h('section.panel'); el.append(h('div.stack', top, time)); let busy = () => false, gone = false, table = false, back = 14, drawn = 0;
  const stat = (n, v) => h('div.stat', h('small', n), h('b', v));
  const drawT = () => {
    if (gone || busy()) return; drawn = Date.now(); const l = S.temps, now = l.at(-1), all = l.filter(p => p.t >= Date.now() - mins * 60e3);
    if (!ready() && !l.length) return fill(top, h('h2', 'Temperatures'), h('p.note', 'The XyraL Helper reads them on the PS5.'), btn('Start the helper', async () => { if (await needHelper('It reads the temperatures.')) drawT(); }, { icon: 'play', disabled: !S.status?.online }));
    const plot = h('div'); fill(top, h('div.ph', h('h2', 'Temperatures'), h('div.seg', RANGES.map(([m, t]) => h('button', { type: 'button', 'aria-pressed': String(m === mins), onclick: () => { mins = m; busy = () => false; drawT(); } }, t)))),
      now && h('div.stats', stat('Processor', `${now.cpu} °C`), stat('Chip', `${now.soc} °C`), now.fan >= 0 && stat('Fan', `${now.fan}%`), all.length > 1 && stat('Warmest', `${Math.max(...all.flatMap(p => [p.cpu, p.soc]))} °C`)),
      all.length > 2 ? [h('div.legend', LINES.map(([k, n]) => h('span', h('i', { class: k }), n))), plot] : h('p.note', 'The line starts after a few readings.'), h('p.note', 'Measured while this app is open. Nothing is kept when you close it.'));
    if (all.length > 2) busy = temps(plot);
  };
  const drawP = async () => {
    const t = await call('time'); if (gone) return; const ds = days(back), per = ds.map(d => sum(t.days[today(d)])), max = Math.max(...per, 3600), tot = {}; for (const d of ds) for (const [id, s] of Object.entries(t.days[today(d)] ?? {})) tot[id] = (tot[id] ?? 0) + s; const l = Object.entries(tot).sort((a, b) => b[1] - a[1]), on = S.settings.time !== false, short = d => d.toLocaleDateString([], { day: 'numeric', month: 'short' });
    fill(time, h('div.ph', h('h2', 'Play time'), h('div.seg', [[7, '7 days'], [14, '14 days'], [30, '30 days']].map(([n, x]) => h('button', { type: 'button', 'aria-pressed': String(n === back), onclick: () => { back = n; run(drawP); } }, x)))),
      l.length ? [h('div.stats', stat('Together', span(per.reduce((a, b) => a + b, 0))), stat('Most on one day', span(Math.max(...per))), stat('Most played', S.games.get(l[0][0])?.title ?? t.names[l[0][0]] ?? l[0][0])),
        table ? h('table', h('tr', h('th', 'Day'), h('th', 'Time')), ds.map((d, i) => per[i] > 0 && h('tr', h('td', d.toLocaleDateString()), h('td', span(per[i]))))) : h('div.days', { style: { '--n': back } }, ds.map((d, i) => h('div.day', { tabIndex: 0, role: 'img', 'aria-label': `${short(d)}: ${span(per[i])}` }, h('div.dbar', h('i', { style: { height: per[i] ? `max(3px, ${per[i] / max * 100}%)` : '0' } })), (back <= 14 || i % 5 === 4) && h('small', back <= 7 ? d.toLocaleDateString([], { weekday: 'short' }) : String(d.getDate())), h('div.tip', h('small', short(d)), h('div', h('b', per[i] ? span(per[i]) : 'Not played')))))),
        h('div.list', l.slice(0, 12).map(([id, s]) => { const g = S.games.get(id); return h('div.li.pt', g?.icon ? h('img', { src: 'icons/' + encodeURIComponent(g.icon), alt: '' }) : h('div.noicon', icon('games')), h('div.grow', h('b', g?.title ?? t.names[id] ?? id), h('div.hbar', h('i', { style: { width: `${s / l[0][1] * 100}%` } }))), h('span.state', span(s))); }))] : h('p.note', on ? 'Nothing yet. Play something while the app is open.' : 'Play time is not written down.'),
      h('div.row', l.length > 0 && btn(table ? 'Show the chart' : 'Show a table', () => { table = !table; return drawP(); }), l.length > 0 && btn('Clear it', async () => { if (!await confirm('Clear the play time?', 'All days and games are removed from this PC. This can’t be undone.', 'Clear it', true)) return; await call('timeClear'); await count(); await drawP(); }, { icon: 'trash' })),
      h('label.flag', h('input', { type: 'checkbox', checked: on, onchange: e => run(async () => { await set({ time: e.target.checked }); await drawP(); }) }), h('span', h('b', 'Write down play time'), h('small', 'Counts while this app is open and sees the game running. It stays on this PC.'))));
  };
  drawT(); run(drawP); const off = [on('temps', () => { if (Date.now() - drawn > 6000) drawT(); }), on('status', () => { if (!S.temps.length) drawT(); }), on('time', () => { if (!time.contains(document.activeElement)) run(drawP); })]; return () => { gone = true; off.forEach(f => f()); };
}
