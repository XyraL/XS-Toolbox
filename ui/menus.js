import { fill, S, call, on, h, btn, icon, confirm, tell, dialog, toast, day } from './core.js';
import { send, have, stale, download } from './console.js';
import { menuItem, menuReady, fit, arm, current, choose, setups } from './data.js';

/** Sends a menu, and stops first when something does not fit. */
export async function trySend(m) {
  const bad = fit(m).filter(f => f.ok === false);
  if (bad.length && !await confirm('This may not work', h('div', h('ul.plain', bad.map(b => h('li', b.no))), h('p', 'The menu checks the game itself, and leaves a version it does not know alone.')), 'Send anyway')) return;
  return send(await menuReady(m));
}

/** The version of an installed game, without reading the whole list. */
async function peek(m) {
  if (!S.status?.ftp || S.games.has(m.titleId)) return;
  for (const { titleId: id } of setups(m)) try {
    const j = JSON.parse(await call('readText', { path: `/user/appmeta/${id}/param.json` }));
    S.games.set(id, { id, title: m.name, version: j.contentVersion, partial: true }); return tell('fit');
  } catch { }
}

const keys = l => l.flatMap((k, i) => [i ? h('span.and', '+') : null, h('kbd', k)]);

export default {
  id: 'menus', label: 'Mod menus',
  view(el, slug) {
    let m = S.menus.find(x => x.slug === slug) ?? current(); if (slug) choose(m);
    const rail = h('div.posters', { role: 'group', 'aria-label': 'Menus' }), body = h('div.menu'); el.append(rail, body);
    const draw = () => {
      const it = menuItem(m), skip = m.v100 ?? {}, f = fit(m), // v100: how many of the first lines are only for v1.0.0 of this app
        have1 = have(it), up = stale(it);
      fill(rail, ...S.menus.map(x => h('button.poster', { type: 'button', 'aria-pressed': String(x === m), style: { '--art': x.art ? `url("${x.art}")` : 'none', '--pos': x.pos ?? '50% 50%' }, onclick: () => { m = x; choose(m); draw(); peek(m); } }, x.logo ? h('img', { src: x.logo, alt: x.short }) : h('b.plainlogo', x.short), h('span', x.mode))));
      body.style.setProperty('--a', m.accentHex?.a ?? '#ff7ab8');
      fill(body, 
        h('div.mmain', h('h1', m.name), h('p.lead', m.tagline), m.addon && h('p.warnbox', icon('warn'), `This menu comes from the add-on ${m.addon} by ${m.addonBy}. XyraLScripts did not check it.`),
          h('div.row.acts', btn(have1 ? 'Send to PS5' : 'Download and send', () => trySend(m), { kind: 'main big', icon: 'send' }),
            up && btn(`Update to ${it.version}`, () => download(it), { kind: 'big', icon: 'down' }),
            m.when === 'open' && (S.armed === m.slug ? btn('Stop waiting', () => arm(null), { kind: 'big on', icon: 'clock' }) : btn('Send when the game starts', () => { arm(m.slug); toast(`Start ${m.short} on the PS5. The menu follows by itself.`); }, { kind: 'big', icon: 'clock' }))),
          h('p.meta', have1 ? `On this PC: ${have1.version}` : 'Not downloaded yet', it.version && `Newest: ${it.version}`, it.date && day(it.date), it.downloads != null && `${it.downloads} downloads`),
          h('h2', 'What to do'), h('ol.steps', m.steps.slice(skip.steps ?? 0).map(s => h('li', s)), m.open && h('li', 'Open the menu with ', keys(m.open), '.')),
          m.warning && h('p.warnbox', icon('warn'), m.warning),
          h('details', h('summary', 'What is in it'), h('dl', m.contents?.map(([a, b]) => [h('dt', a), h('dd', b)]))),
          h('details', h('summary', 'Buttons'), h('dl.keys', m.controls?.map(([k, w]) => [h('dt', keys(k)), h('dd', w)]))),
          h('details', h('summary', 'When something goes wrong'), h('dl', m.problems?.slice(skip.problems ?? 0).map(([a, b]) => [h('dt', a), h('dd', b)])), m.log && btn('Read the menu’s log', () => tell('go', ['logs', m.log]), { icon: 'logs' })),
          h('details', h('summary', 'Credits'), h('dl', m.credits?.map(([a, b]) => [h('dt', a), h('dd', b)])), h('p.note', m.legal))),
        h('aside.panel.fit', h('h2', 'Will it work on mine?'), h('ul.checks', f.map(x => h('li', { class: x.ok == null ? 'un' : x.ok ? 'yes' : 'no' }, icon(x.ok == null ? 'q' : x.ok ? 'ok' : 'x'), h('span', x.ok == null ? x.un : x.ok ? x.yes : x.no)))),
          h('p.note', f.every(x => x.ok) ? 'This is the same setup it was tested with.' : f.some(x => x.ok === false && !x.live) ? 'It has not been tested on a setup like yours.' : 'What is not known is checked as soon as your PS5 answers.'),
          h('div.row', btn('Web page', () => call('url', { url: m.page }), { icon: 'link' }), btn('Source', () => call('url', { url: m.repo }), { icon: 'link' }))));
    };
    draw(); peek(m); let k = '';
    const off = [on('status', () => { const n = JSON.stringify([S.status?.titleId, S.status?.firmware, S.status?.ftp, S.status?.online]); if (n !== k) { k = n; draw(); peek(m); } }), on('fit', draw), on('lib', draw), on('index', () => { m = S.menus.find(x => x.slug === m.slug) ?? S.menus[0]; draw(); }), on('armed', draw), on('addons', () => { m = S.menus.find(x => x.slug === m.slug) ?? S.menus[0]; draw(); })];
    return () => off.forEach(f => f());
  }
};
