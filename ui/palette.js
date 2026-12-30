// Ctrl+K: type a few letters, go anywhere or do anything.
import { fill, S, call, tell, h, icon, run } from './core.js';
import { send, check, pickConsole } from './console.js';
import { allItems, refresh, shared } from './data.js';
import { trySend } from './menus.js';
import { startGame, closeGame, rest } from './play.js';
import { GROUPS } from './themeset.js';
import { runSetup } from './send.js';
import { showCopies } from './copies.js';
import { allTools, openTool } from './tools.js';

import { ready, old, power, startHelper, openPage } from './helper.js';
let tabs = []; export const setTabs = t => { tabs = t; };
const things = () => [
  ...tabs.map(t => ({ icon: t.id, name: t.label, what: 'Open', go: () => tell('go', [t.id]) })),
  { icon: 'console', name: 'Payloads on your PS5', what: 'Versions and updates', go: () => tell('go', ['payloads', 'on']) }, { icon: 'looks', name: 'Picture behind one game', what: 'Themes', go: () => tell('go', ['themes', 'game']) }, ...GROUPS.map(g => ({ icon: g.icon, name: `PS5 theme: ${g.name.toLowerCase()}`, what: 'Themes', go: () => tell('go', ['themes', g.id]) })), { icon: 'power', name: 'Start-up list', what: 'What starts by itself', go: () => tell('go', ['payloads', 'boot']) },
  ...S.menus.map(m => ({ icon: 'menus', name: `${m.short} ${m.mode.toLowerCase()} menu`, what: 'Send menu', go: () => trySend(m) })),
  ...(S.status?.titleId && !/^NPXS/.test(S.status.titleId) ? [{ icon: 'power', name: S.status.titleName ?? S.status.titleId, what: 'Close game', go: () => closeGame(S.status.titleId, S.status.titleName ?? S.status.titleId) }] : []),
  ...[...S.games.values()].filter(g => !g.partial).flatMap(g => [{ icon: 'play', name: g.title, what: 'Start game', go: () => startGame(g.id, g.title) }, { icon: 'games', name: g.title, what: 'Game page', go: () => tell('go', ['games', g.id]) }]),
  ...(S.settings.setups ?? []).map(x => ({ icon: 'send', name: x.name, what: 'Run setup', go: () => runSetup(x) })),
  ...allItems().filter(i => !i.menu).map(i => ({ icon: 'payloads', name: i.name, what: 'Send payload', go: () => send(i) })),
  ...shared().map(c => ({ icon: 'community', name: c.name, what: 'Community', go: () => tell('go', ['community', c.comm]) })),
  ...[['Data', '/data'], ['Homebrew', '/data/homebrew'], ['USB and storage', '/mnt'], ...(S.settings.pins ?? []).map(p => [p.split('/').pop(), p])].map(([n, p]) => ({ icon: 'folder', name: n, what: p, go: () => tell('go', ['files', p]) })),
  ...allTools().map(t => ({ icon: t.icon, name: t.name, what: 'Tool', go: () => openTool(t) })), { icon: 'moon', name: 'Rest mode', what: 'PS5', go: rest }, { icon: 'refresh', name: 'Restart the PS5', what: 'PS5', go: () => power('restart') }, { icon: 'power', name: 'Turn the PS5 off', what: 'PS5', go: () => power('off') }, ...(ready() && !old() ? [] : [{ icon: 'play', name: 'XyraL Helper', what: 'Start on the PS5', go: startHelper }]), { icon: 'console', name: 'XyraL on the PS5', what: 'Open our page there', go: openPage }, { icon: 'refresh', name: 'Check for updates', what: 'App', go: () => refresh(true) }, { icon: 'refresh', name: 'Look for my PS5 again', what: 'PS5', go: check }, { icon: 'home', name: 'Change PS5', what: 'PS5', go: pickConsole }, { icon: 'down', name: 'Copies', what: 'Show the list', go: () => showCopies(true) }, { icon: 'folder', name: 'Save backups', what: 'Folder on this PC', go: () => call('folder', { which: 'saves' }) }];

/** Every word has to be in there. The start of a name counts most. */
function rank(x, q) { const n = x.name.toLowerCase(), t = `${n} ${x.what.toLowerCase()}`; let r = 0; for (const w of q) { const i = n.indexOf(w); if (i === 0) r += 4; else if (i > 0) r += n[i - 1] === ' ' ? 3 : 1; else if (t.includes(w)) r += 1; else return 0; } return r; }

export function openPalette() {
  if (document.querySelector('dialog[open]')) return; const l = things(); let show = [], at = 0;
  const box = h('input', { type: 'text', placeholder: 'Games, payloads, tabs, folders…', autofocus: true, spellcheck: false, 'aria-label': 'Search everything', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal' }), out = h('div.pal', { id: 'pal', role: 'listbox' }), d = h('dialog.palette', { 'aria-label': 'Search everything' }, h('div.pq', icon('search'), box), out);
  const draw = () => {
    const q = box.value.toLowerCase().split(/\s+/).filter(Boolean); show = (q.length ? l.map((x, i) => [x, rank(x, q), i]).filter(x => x[1]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0]) : l).slice(0, 40); at = Math.min(at, Math.max(0, show.length - 1));
    fill(out, ...(show.length ? show.map((x, i) => h('button', { type: 'button', role: 'option', 'aria-selected': String(i === at), tabIndex: -1, onclick: () => pick(i), onmousemove: () => { if (at !== i) { at = i; mark(); } } }, icon(x.icon), h('b', x.name), h('span', x.what))) : [h('p.note', 'Nothing with that name.')])); mark();
  };
  const mark = () => [...out.children].forEach((b, i) => { b.setAttribute?.('aria-selected', String(i === at)); if (i === at) b.scrollIntoView({ block: 'nearest' }); });
  const pick = i => { const x = show[i]; if (!x) return; d.close(); run(x.go); };
  box.addEventListener('input', () => { at = 0; draw(); });
  d.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + show.length) % (show.length || 1); mark(); } else if (e.key === 'Enter') { e.preventDefault(); pick(at); } });
  d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); draw(); box.focus();
}
addEventListener('keydown', e => { if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); } });
