// The copy queue: a bar at the bottom while something is copied, and the whole list behind it.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, confirm, dialog, size, when, run, set } from './core.js';

let all = [], live = new Map(), open = false, after = '', was = false;
const box = document.getElementById('copies'), bar = document.getElementById('copybar');
const act = (id, what) => call('copyDo', { id, do: what }), every = what => call('copyDo', { do: what });
const busy = j => j.state !== 'done', secs = ms => Math.max(0, Math.ceil(ms / 1000));
const left = s => s < 0 ? '' : s < 60 ? `${Math.max(1, s)} s left` : s < 3600 ? `${Math.round(s / 60)} min left` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min left`;
const files = n => `${n} ${n === 1 ? 'file' : 'files'}`;
export const copying = () => all.some(j => j.state === 'running');

/** Adds something to the queue. */
export async function copy(what) { await call('copy', { ...what, check: S.settings.check ?? false }); }
export function showCopies(v = !open) { open = v; draw(); if (v) box.querySelector('button')?.focus({ preventScroll: true }); }

function words(j) {
  const p = live.get(j.id);
  if (j.state === 'running') {
    if (!p) return 'Getting ready';
    if (performance.now() - p.t > 6000) return `${size(p.done)} of ${size(p.total)}, waiting for the PS5`;
    return [p.now.startsWith('Checking ') ? 'Checking' : `${size(p.done)} of ${size(p.total)}`, p.speed > 0 && `${size(p.speed)}/s`, left(p.left)].filter(Boolean).join(', ');
  }
  if (j.state === 'lost') { const s = secs(j.next - Date.now()); return s > 0 ? `Connection lost. Goes on in ${s} s.` : 'Connection lost. Trying again.'; }
  if (j.state === 'waiting') return j.done > 0 ? `Waiting, ${size(j.done)} of ${size(j.total)} is there` : 'Waiting';
  if (j.state === 'paused') return j.error ?? (j.total ? `Paused at ${size(j.done)} of ${size(j.total)}` : 'Paused');
  if (j.state === 'failed') return j.error;
  return `${files(j.files)}, ${size(j.total)}, ${when(j.ended)}`;
}
const share = j => j.state === 'done' ? 1 : live.get(j.id)?.k ?? (j.total ? j.done / j.total : 0);
const where = j => j.up ? `To ${j.to} on the PS5` : `To ${j.to}`;

async function drop(j) {
  if (busy(j) && (j.done > 0 || live.has(j.id)) && !await confirm(`Stop copying ${j.name}?`, 'Files that already arrived stay where they are. The unfinished one is removed.', 'Stop it', true)) return;
  await act(j.id, 'remove');
}
const acts = j => [
  j.state === 'waiting' && all.some(x => x !== j && busy(x)) && ibtn('up', 'Do this one now', () => act(j.id, 'first')),
  ['running', 'waiting', 'lost'].includes(j.state) && ibtn('pause', 'Pause', () => act(j.id, 'pause')),
  j.state === 'lost' && ibtn('refresh', 'Try now', () => act(j.id, 'resume')),
  ['paused', 'failed'].includes(j.state) && ibtn('play', 'Continue', () => act(j.id, 'resume')),
  j.state === 'done' && !j.up && ibtn('folder', 'Show in its folder', () => call('showFile', { path: j.local })),
  ibtn('x', busy(j) ? 'Stop and remove' : 'Remove from the list', () => drop(j))];

function tick() {
  for (const j of all) for (const el of document.querySelectorAll(`[data-copy="${j.id}"]`)) {
    const t = el.querySelector('.ct'), n = el.querySelector('.cf'); const w = words(j); if (t.textContent !== w) t.textContent = w;
    if (n) { const p = live.get(j.id), f = j.state === 'done' ? where(j) : p && j.state === 'running' && p.files > 1 ? `${p.ready + 1 > p.files ? p.files : p.ready + 1} of ${files(p.files)}: ${p.now.replace(/^Checking /, '')}` : where(j); if (n.textContent !== f) n.textContent = f; }
    el.querySelector('.meter i').style.transform = `scaleX(${share(j)})`;
  }
}
const row = j => h('div.cp', { class: j.state, 'data-copy': j.id }, icon(j.up ? 'up' : 'down'), h('div.grow', h('b', j.name), h('small.cf')), h('div.cw', h('span.ct'), h('div.meter', h('i'))), h('div.ca', acts(j)));

function draw() {
  const had = document.activeElement?.closest?.('[data-copy]')?.dataset.copy, lab = document.activeElement?.getAttribute?.('aria-label');
  const now = all.find(j => ['running', 'lost'].includes(j.state)) ?? all.find(j => j.state === 'waiting') ?? all.find(busy), rest = all.filter(j => busy(j) && j !== now).length;
  bar.hidden = !now || open; box.hidden = !open;
  if (now && !open) fill(bar, h('div.cp', { class: now.state, 'data-copy': now.id }, icon(now.up ? 'up' : 'down'), h('div.grow', h('b', now.name), h('small.cf')), h('div.cw', h('span.ct'), h('div.meter', h('i'))), h('div.ca', acts(now).slice(0, -1), btn(rest ? `All copies (${rest + 1})` : 'All copies', () => showCopies(true)))));
  if (open) fill(box, h('div.ph', h('h2', 'Copies'),
      all.some(j => ['running', 'waiting', 'lost'].includes(j.state)) && btn('Pause all', () => every('pause'), { icon: 'pause' }), all.some(j => j.state === 'paused') && btn('Continue all', () => every('resume'), { icon: 'play' }),
      all.some(j => j.state === 'done') && btn('Clear finished', () => every('clear')), ibtn('x', 'Close the list', () => showCopies(false))),
    all.length ? h('div.cl', all.map(row)) : h('p.note', 'Nothing here yet. Files you copy to or from the PS5 show up in this list.'),
    moves() && h('label.after', h('span', 'When everything is copied, the PS5 does this'), h('select', { onchange: e => { after = e.target.value; } }, Object.entries(AFTER).filter(([k]) => k !== 'off' || S.status?.helper && !S.status.helper.other).map(([k, t]) => h('option', { value: k, selected: k === after }, t)))),
    h('label.flag', h('input', { type: 'checkbox', checked: S.settings.check ?? false, onchange: e => run(() => set({ check: e.target.checked })) }), h('span', h('b', 'Compare every byte'), h('small', 'Reads each new copy back and compares it. This takes about twice as long. Sizes are always checked.'))));
  tick(); if (had && lab) document.querySelector(`[data-copy="${had}"] [aria-label="${lab}"]`)?.focus();
}

// What the PS5 does once everything has arrived. It is asked for each time, and never remembered.
const AFTER = { '': 'Nothing', rest: 'Rest mode', off: 'Turn off' }, moves = () => all.some(j => ['running', 'waiting', 'lost'].includes(j.state));
async function finish() {
  const what = after; after = ''; draw(); const bad = all.filter(j => ['failed', 'paused'].includes(j.state)).length; if (bad) return toast(`${bad} ${bad === 1 ? 'copy' : 'copies'} did not finish, so the PS5 stays on.`, 'bad');
  let left = 30, stop = false; const say = h('p', ''), tell1 = () => { say.textContent = `The PS5 ${what === 'rest' ? 'goes to rest mode' : 'turns off'} in ${left} s. A game that is running is closed without saving.`; }; tell1();
  const ask = dialog('Everything is copied', say, [['Keep it on', false], ['Do it now', true, 'main']]).then(v => { stop = true; return v; }); const t = setInterval(() => { left--; tell1(); if (left <= 0) document.querySelector('dialog[open] .dfoot .main')?.click(); }, 1000);
  const v = await ask; clearInterval(t); if (!v) return; if (moves()) return toast('Something new is being copied, so the PS5 stays on.'); if (what === 'rest') await call('rest'); else await call('power', { do: 'off' }); toast(what === 'rest' ? 'The PS5 is going to rest mode.' : 'The PS5 is turning off.');
}
on('copies', l => { all = l; const now = moves(); if (was && !now && after) run(finish); was = now; for (const id of live.keys()) if (all.find(j => j.id === id)?.state !== 'running') live.delete(id); draw(); tell('copycount', all.filter(busy).length); });
on('copy', p => { live.set(p.id, { ...p, t: performance.now() }); const j = all.find(j => j.id === p.id); if (j) Object.assign(j, { done: p.done, total: p.total, files: p.files }); tick(); });
on('copydone', j => { if (!open) toast(`${j.name} ${/ more$/.test(j.name) ? 'are' : 'is'} copied${j.up ? ' to the PS5' : ''}.`, 'ok', j.up ? null : ['Show it', () => call('showFile', { path: j.local })]); tell('copied', j); });
setInterval(() => { if (!document.hidden && all.some(j => ['running', 'lost'].includes(j.state))) tick(); }, 1000);
addEventListener('keydown', e => { if (e.key === 'Escape' && open && !document.querySelector('dialog[open]')) showCopies(false); });
export const count = () => all.filter(busy).length;
export async function start() { all = await call('copies'); draw(); tell('copycount', count()); }
