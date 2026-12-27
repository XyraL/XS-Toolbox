// Screenshots and clips from the PS5: a wall of pictures, a big view, and copies on this PC.
import { fill, S, call, on, h, btn, ibtn, icon, toast, job, size, run, confirm } from './core.js';
import { needFtp } from './console.js';
import { copy } from './copies.js';
import { ready, old, startHelper } from './helper.js';

let all = null, kind = 'all', game = '', sel = new Set();
const small = new Map(); // finished little pictures, so going back to the tab shows them at once
const some = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const titleOf = c => c.title ? S.games.get(c.title)?.title ?? c.title : 'Other';
const dayOf = c => c.mtime ? new Date(c.mtime).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : 'No date';
export const pic = (c, little) => call('picture', { path: c.path, size: c.size, mtime: c.mtime ?? 0, small: !!little });

let keep = true;
/** Asks, and deletes them from the PS5, with a copy on this PC first when that is wanted. Gives back the ones that are gone. */
async function drop(l, plain) {
  const box = h('input', { type: 'checkbox', checked: keep }), clips = l.filter(c => c.video).length, shots = l.length - clips;
  if (!await confirm(l.length === 1 ? `Delete ${l[0].name}?` : `Delete ${l.length} captures?`, h('div', h('p', `${[shots && some(shots, 'screenshot'), clips && some(clips, 'clip')].filter(Boolean).join(' and ')}, ${size(l.reduce((a, c) => a + c.size, 0))}. ${l.length === 1 ? 'It is' : 'They are'} deleted from your PS5, and that cannot be undone.`),
    h('label.flag', box, h('span', h('b', 'Copy to this PC first'), h('small', 'Each one is only deleted once its copy is complete.'))),
    plain ? h('p.warnbox', icon('warn'), 'This only takes the file away. The PS5’s own gallery may keep showing an empty picture for it.') : !(ready() && !old()) && h('p.note', `The PS5 deletes them by itself, so they also leave its gallery. That needs the ${old() ? 'newest ' : ''}XyraL Helper, which is started for you.`)), plain ? 'Delete only the file' + (l.length > 1 ? 's' : '') : 'Delete', true)) return [];
  if (!plain && !(ready() && !old())) { await startHelper(); if (!ready()) throw new Error('The XyraL Helper did not start, so nothing was deleted.'); }
  keep = box.checked; const r = await job(l.length === 1 ? `Deleting ${l[0].name}` : `Deleting ${l.length} captures`, 'dropCaptures', { items: l.map(c => ({ path: c.path, size: c.size })), keep, plain: !!plain });
  const n = r.gone.length, gone = new Set(r.gone); if (all) all = all.filter(c => !gone.has(c.path)); r.gone.forEach(x => { sel.delete(x); small.delete(x); });
  const out = l.filter(c => gone.has(c.path)), names = r.bad.map(x => x.split('/').pop());
  // Not every firmware may offer this to a payload. The other way is there, but only when the person wants it.
  if (r.refused) { const rest = l.filter(c => !gone.has(c.path)); return await confirm('The PS5 refused', h('div', h('p', `It answered ${r.refused} and did not delete ${names[0]}.${n ? ` ${n} deleted before that.` : ''}`), h('p', 'You can delete them in the PS5’s Media Gallery. Or take only the files away from here, but then the gallery may keep showing empty pictures.')), 'Files only…') ? [...out, ...await drop(rest, true)] : out; }
  if (r.bad.length) toast(`${n} deleted. Still on the PS5: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}. ${r.why}`, 'bad'); else if (r.left) toast(`Stopped. ${n} deleted, ${r.left} still on the PS5.`);
  else toast(`${n === 1 ? l[0].name + ' is' : n + ' captures are'} deleted from the PS5.${r.kept.length ? r.kept.length === 1 ? ' The copy is on this PC.' : ' The copies are on this PC.' : ''}`, 'ok', r.kept.length ? [r.kept.length === 1 ? 'Show it' : 'Show them', () => call('showFile', { path: r.kept[0] })] : null);
  return out;
}

/** One picture, big, with the ones around it a key away. "after" is there where pictures can be deleted, and hears about it. */
export function view(c, list = [c], after) {
  let i = Math.max(0, list.indexOf(c)), turn = 0; const img = h('img', { alt: '' }), say = h('p.note'), name = h('b'), d = h('dialog.viewer', { 'aria-label': 'Picture', tabIndex: -1 });
  const show = async () => {
    const my = ++turn, x = list[i]; name.textContent = x.name; say.textContent = 'Getting it from the PS5…'; img.hidden = true;
    // A button that turns grey while it is in use would take the arrow keys with it.
    if ((i === 0 && document.activeElement === prev) || (i === list.length - 1 && document.activeElement === next)) d.focus();
    prev.disabled = i === 0; next.disabled = i === list.length - 1;
    try { const n = await pic(x); if (my !== turn) return; img.src = 'shots/' + encodeURIComponent(n); img.alt = x.name; img.hidden = false; say.textContent = [size(x.size), x.mtime && new Date(x.mtime).toLocaleString(), list.length > 1 && `${i + 1} of ${list.length}`].filter(Boolean).join(', '); } catch (e) { if (my === turn) say.textContent = e.message; }
  };
  const go = n => { if (list[i + n]) { i += n; show(); } }, prev = ibtn('back', 'Previous', () => go(-1)), next = ibtn('next', 'Next', () => go(1));
  d.append(h('div.vtop', name, say, prev, next, btn('Save as JPG', async () => { const x = list[i], to = await call('savePicture', { path: x.path, size: x.size, mtime: x.mtime ?? 0 }); toast('Picture saved on this PC.', 'ok', ['Show it', () => call('showFile', { path: to })]); }, { icon: 'down' }), after && ibtn('trash', 'Delete', async () => { const x = list[i], g = await drop([x]); if (!g.length) return; list = list.filter(y => y !== x); after(); if (!list.length) return d.close(); i = Math.min(i, list.length - 1); d.focus(); show(); }), ibtn('x', 'Close', () => d.close())), h('div.vpic', img));
  d.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); }); d.addEventListener('close', () => { turn++; d.remove(); });
  document.body.append(d); d.showModal(); show();
}

export default {
  id: 'captures', label: 'Captures',
  view(el, only) {
    let gone = false, reading = false, queue = [], at = 0; if (only) game = only; sel.clear();
    const top = h('div.top'), wall = h('div.wall'); el.append(h('div.col', top, wall));
    const eye = new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { eye.unobserve(e.target); queue.push(e.target); } pump(); }, { root: wall, rootMargin: '300px' });
    async function pump() {
      while (queue.length && at < 1 && !gone) {
        const t = queue.shift(); if (!t.isConnected) continue; const c = t.item; at++;
        try { if (!small.has(c.path)) small.set(c.path, await pic(c, true)); if (!gone) t.querySelector('img').src = 'shots/' + encodeURIComponent(small.get(c.path)); } catch { t.classList.add('blind'); } finally { at--; }
      }
    }
    const list = () => (all ?? []).filter(c => (kind === 'all' || (kind === 'video') === c.video) && (!game || (c.title ?? 'other') === game));
    const read = async () => { if (needFtp('your captures')) return draw(); if (reading) return; reading = true; draw(); try { all = await call('captures'); } finally { reading = false; if (!gone) draw(); } };
    const open = c => c.video ? job(`Copying ${c.name}`, 'play', { path: c.path, size: c.size }) : view(c, list().filter(x => !x.video), draw);
    const get = async l => { await copy({ up: false, to: S.folders.shots, items: l.map(c => ({ path: c.path, dir: false, size: c.size })) }); sel.clear(); draw(); };
    const tile = c => Object.assign(h('div.capture', { class: (c.video ? 'clip' : '') + (sel.has(c.path) ? ' on' : '') }, h('button', { type: 'button', title: `${c.name}, ${size(c.size)}`, 'aria-label': `${c.video ? 'Play' : 'Open'} ${c.name}`, onclick: () => run(() => open(c)) }, c.video ? [icon('play'), h('span', size(c.size))] : h('img', { alt: '', src: small.has(c.path) ? 'shots/' + encodeURIComponent(small.get(c.path)) : null })),
      h('input', { type: 'checkbox', checked: sel.has(c.path), 'aria-label': `Pick ${c.name}`, onchange: e => { e.target.checked ? sel.add(c.path) : sel.delete(c.path); e.target.parentElement.classList.toggle('on', e.target.checked); head(); } })), { item: c });
    function head() {
      const games = [...new Map((all ?? []).map(c => [c.title ?? 'other', titleOf(c)]))].sort((a, b) => a[1].localeCompare(b[1])), l = list(), n = sel.size;
      fill(top, h('div', h('h1', 'Captures'), h('p', reading ? 'Reading…' : `${some(l.filter(c => !c.video).length, 'screenshot')}, ${some(l.filter(c => c.video).length, 'clip')}`)),
        n ? [h('span.meta', `${n} picked`), btn('Copy to PC', () => get(all.filter(c => sel.has(c.path))), { kind: 'main', icon: 'down' }), btn('Delete', async () => { await drop(all.filter(c => sel.has(c.path))); if (!gone) draw(); }, { icon: 'trash' }), l.some(c => !sel.has(c.path)) && btn('Pick all', () => { l.forEach(c => sel.add(c.path)); draw(); }), btn('Pick none', () => { sel.clear(); draw(); })]
          : [h('div.seg', [['all', 'All'], ['photo', 'Screenshots'], ['video', 'Clips']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; draw(); } }, t))),
            games.length > 1 && h('select', { 'aria-label': 'Game', onchange: e => { game = e.target.value; draw(); } }, h('option', { value: '' }, 'Every game'), games.map(([v, t]) => h('option', { value: v, selected: v === game }, t))),
            btn('Copy all to PC', () => get(l), { icon: 'down', disabled: !l.length })], ibtn('folder', 'Open the folder on this PC', () => call('folder', { which: 'shots' })), ibtn('refresh', 'Read again', read));
    }
    function draw() {
      const wait = needFtp('your captures'); top.hidden = !!wait; queue = []; if (wait) return fill(wall, wait); head(); const l = list(), days = Map.groupBy ? Map.groupBy(l, dayOf) : l.reduce((m, c) => m.set(dayOf(c), [...(m.get(dayOf(c)) ?? []), c]), new Map());
      if (!l.length) return fill(wall, reading || !all ? h('p.note', 'Reading your captures…') : h('div.empty', h('h3', all.length ? 'Nothing here' : 'No captures yet'), h('p', all.length ? 'Pick another game or kind.' : 'Press the Create button on the controller to take a screenshot. It shows up here.')));
      fill(wall, ...[...days].map(([d, c]) => h('section', h('h2', d), h('div.captures', c.map(tile))))); wall.querySelectorAll('.capture:not(.clip)').forEach(t => { if (!small.has(t.item.path)) eye.observe(t); });
    }
    draw(); if (!all) run(read); let was = S.status?.ftp;
    const off = [on('status', () => { if (was !== S.status?.ftp) { was = S.status?.ftp; was && !all ? run(read) : draw(); } }), on('console', () => { all = null; small.clear(); game = ''; draw(); run(read); }), on('reload', () => run(read)), on('gamelist', () => { if (all && !gone) head(); })];
    return () => { gone = true; eye.disconnect(); off.forEach(f => f()); };
  }
};
