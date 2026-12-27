import { fill, S, call, on, tell, h, btn, ibtn, icon, run, when, toast } from './core.js';
import { port, portOf, firmware, name, send, pickConsole, check, stale, panel, download } from './console.js';
import { allItems, byId, menuItem, fit, arm, refresh, current, choose, getApp } from './data.js';
import { trySend } from './menus.js';
import { startGame, closeGame, machine } from './play.js';
import { line, fan, has } from './helper.js';

const go = (...a) => tell('go', a);
const game = m => ({ BO2: 'Black Ops II', BO3: 'Black Ops III' })[m.short.slice(0, 3)] ?? m.short;

/** The top of Home, like the PS5's own: the games in a row, what is going on, and the one thing to do next. */
export function hero(el) {
  const s = S.status, m = current(), on = s?.online && !s.standby, runs = on && s.titleId === m.titleId;
  const begin = btn('Start the game', async () => { if (m.when === 'open' && S.armed !== m.slug) arm(m.slug); if (!await startGame(m.titleId, game(m)) && m.when === 'open') arm(null); }, { kind: m.when === 'menu' ? 'main big' : 'big', icon: 'play' }), end = btn('Close the game', () => closeGame(s.titleId, s.titleName ?? m.short), { kind: 'big', icon: 'power' });
  const see = btn('See the menu', () => go('menus', m.slug), { kind: 'big' }), it = menuItem(m);
  let t = m.name, p, acts;
  if (!S.settings.ip) [t, p, acts] = ['Let’s find your PS5', 'Turn it on, jailbreak it, and keep it on the same network as this PC.', [btn('Find my PS5', pickConsole, { kind: 'main big', icon: 'refresh' })]];
  else if (!s) [p, acts] = [`Asking ${name()}…`, [see]];
  else if (!s.online) [t, p, acts] = ['Your PS5 is quiet', `Nothing answers at ${s.ip}. It may be off, or it got a new address.`, [btn('Look again', check, { kind: 'main big', icon: 'refresh' }), btn('Find it', pickConsole, { kind: 'big' })]];
  else if (s.standby) [t, p, acts] = [`${name()} is in rest mode`, s.linked ? 'Wake it from here. If the jailbreak is gone afterwards, do it again.' : 'Wake it with the controller, then jailbreak it again if you have to.', [s.linked && btn('Wake it', async () => { await call('remoteWake'); toast('The PS5 was called. It takes about half a minute.'); }, { kind: 'main big', icon: 'power' }), btn('Look again', check, { kind: s.linked ? 'big' : 'main big', icon: 'refresh' })]];
  else if (runs && m.when === 'open') [t, p, acts] = [`${m.short} is running`, 'Your menu is ready to go over.', [btn(`Send the ${m.short} menu`, () => trySend(m), { kind: 'main big', icon: 'send' }), end, see]];
  else if (runs && m.when === 'menu') [t, p, acts] = [`${game(m)} is running`, 'Wait about a minute at its main menu, then send the menu. It lasts for one match.', [btn(`Send the ${m.short} menu`, () => trySend(m), { kind: 'main big', icon: 'send' }), end, see]];
  else if (runs) [t, p, acts] = [`${s.titleName ?? m.short} is running`, 'Close it before you send this menu. It loads while the game starts.', [end, see]];
  else if (m.when === 'open') [p, acts] = [`Start the game on your PS5. The menu can follow by itself.`, [S.armed === m.slug ? btn('Stop waiting', () => arm(null), { kind: 'big on', icon: 'clock' }) : btn('Send when the game starts', () => arm(m.slug), { kind: 'main big', icon: 'clock' }), begin, see]];
  else if (m.when === 'menu') [p, acts] = ['Start the game and wait about a minute at its main menu. Then send the menu from here.', [begin, see]];
  else [p, acts] = ['Send it while the game is closed, then start the game.', [btn('Send the menu', () => trySend(m), { kind: 'main big', icon: 'send' }), begin, see]];
  const armed = S.menus.find(m => m.slug === S.armed);
  const k = JSON.stringify([t, p, S.menus.length, s?.linked, S.armed, m.slug, s?.titleId, S.lib[it.id]?.version, it.version]); if (el.dataset.k === k) return; el.dataset.k = k;
  const had = document.activeElement?.dataset?.m;
  fill(el, h('div.shelf', { role: 'group', 'aria-label': 'Mod menus' }, S.menus.map(x => h('button.tile', { type: 'button', 'data-m': x.slug, 'aria-pressed': String(x === m), 'aria-label': x.name, style: { '--art': x.art ? `url("${x.art}")` : 'linear-gradient(135deg, var(--a), var(--b))', '--pos': x.pos ?? '50% 50%' }, onclick: () => choose(x) }, s?.titleId === x.titleId && h('i.lamp'))), h('div.name', h('b', game(m)), h('span', m.mode)),
      h('button.tile.more', { type: 'button', 'aria-label': 'All payloads', onclick: () => go('payloads') }, icon('payloads'))),
    h('h1', t), h('p', p), h('div.row', acts), armed && armed !== m && h('p.armed', icon('clock'), `Waiting for ${armed.short} to start.`, h('button.link', { type: 'button', onclick: () => arm(null) }, 'Stop waiting')));
  if (had) el.querySelector(`[data-m="${had}"]`)?.focus();
}

const SERVICES = [['ftpsrv', 'File server', 'Files, games, saves and pictures'], ['klogsrv', 'System log', 'What the PS5 is doing'], ['shsrv', 'Shell', 'A command line on the PS5'], ['ps5-payload-manager', 'Payload Manager', 'Payloads kept on the PS5'], ['ps5homescreenmanager', 'Home Screen Manager', 'Wallpapers, icons, folders and music']];

export default {
  id: 'home', label: 'Home',
  view(el) {
    let open = null, gone = false, info = null;
    const left = h('section.panel'), mach = h('section.panel'), wind = h('section.panel'), right = h('div.stack'), top = h('section', { id: 'hero' }); el.append(top, h('div.split', left, right)); hero(top);
    const drawL = () => {
      const on = S.status?.online;
      fill(left, h('div.ph', h('h2', 'Running on your PS5'), ibtn('refresh', 'Check again', look)),
        h('div.list', line(), SERVICES.map(([id, label, what]) => {
          const it = byId(id), up = on && open?.includes(portOf(it) ?? it.panel);
          return h('div.li', { class: up ? 'up' : '' }, h('i.lamp'), h('div.grow', h('b', label), h('small', what)),
            up ? (it.panel ? btn('Open', () => panel(it), { icon: 'link' }) : h('span.state', 'Running')) : btn('Start', () => send(it), { icon: 'play', disabled: !on }));
        })), h('p.note', 'These stay until the PS5 restarts. The ELF loader on port ', h('span.mono', String(S.settings.ports?.loader ?? 9021)), ' has to be running to start anything. It is only contacted when you send, because some loaders stop after one connection.'));
    };
    const drawF = () => { if (wind.contains(document.activeElement) && document.activeElement.type === 'range') return; const f = fan(drawF); wind.hidden = !f; if (f) fill(wind, ...f); };
    const drawM = () => fill(mach, ...machine(info, S.settings.ip && (!S.status || (S.status.online && !open)) ? null : !!(S.status?.online && open?.includes(port('shell'))), look));
    const tell1 = async () => { if (!S.status?.online || !open?.includes(port('shell'))) { info = null; return drawM(); } const i = await call('info').catch(() => info); if (!gone) { info = i; drawM(); } };
    const drawR = () => {
      const up = allItems().filter(stale), rec = S.settings.recent ?? [], sets = S.settings.setups ?? [];
      fill(right, mach, wind,
        h('section.panel', h('div.ph', h('h2', 'Updates'), ibtn('refresh', 'Check for updates', () => refresh(true).then(() => toast('Checked for updates.')))),
          S.app && h('div.list', h('div.li', h('div.grow', h('b', 'XyraL Toolbox'), h('small.mono', `${S.version} → ${S.app.version}`)), btn('Get it', getApp, { icon: 'link', kind: 'main' }))),
          up.length ? [h('div.list', up.slice(0, 4).map(it => h('div.li', h('div.grow', h('b', it.name), h('small.mono', `${S.lib[it.id].version} → ${it.version}`)), btn('Update', () => download(it), { icon: 'down' })))),
            up.length > 1 && btn(`Update all ${up.length}`, async () => { for (const it of up) await download(it); toast('Everything is up to date.'); }, { kind: 'main' })]
            : !S.app && h('p.note', Object.keys(S.lib).length ? 'Everything you downloaded is up to date.' : 'Payloads you download are kept up to date here.')),
        sets.length > 0 && h('section.panel', h('div.ph', h('h2', 'Your setups')), h('div.list', sets.map(x => h('div.li', h('div.grow', h('b', x.name), h('small', x.steps.map(s => s.name).join(', '))), btn('Run', () => import('./send.js').then(m => m.runSetup(x)), { icon: 'play' }))))),
        h('section.panel', h('div.ph', h('h2', 'Sent before')),
          rec.length ? h('div.list', rec.slice(0, 5).map(r => h('div.li', h('div.grow', h('b', r.name), h('small', when(r.at))), btn('Send again', () => { const it = r.id ? byId(r.id) : r; return it?.menu ? trySend(it.menu) : send(it ?? r); }, { icon: 'send' }))))
            : h('p.note', 'What you send shows up here, so the next time is one click.')));
    };
    async function look() {
      if (!S.status?.online) { open = null; info = null; drawM(); return drawL(); }
      const l = SERVICES.map(([id]) => byId(id)).map(i => portOf(i) ?? i.panel); const r = await call('ports', { ports: l }).catch(() => []); if (!gone) { open = r; drawL(); drawM(); run(tell1); }
    }
    drawL(); drawM(); drawF(); drawR(); look(); const every = setInterval(() => { if (!document.hidden) tell1(); }, 20000);
    let was = S.status?.online, hk = JSON.stringify(has() && [has().other, has().version]);
    const off = [on('status', () => { const k = JSON.stringify(has() && [has().other, has().version]); if (k !== hk) { hk = k; drawL(); drawM(); } drawF(); if (was !== S.status?.online) { was = S.status?.online; look(); } }), on('service', look), on('console', look), on('lib', drawR), on('index', () => { drawL(); drawR(); }), on('recent', drawR), on('reload', look), on('copied', tell1)];
    return () => { gone = true; clearInterval(every); off.forEach(f => f()); };
  }
};
