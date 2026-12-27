import { fill, S, call, on, h, btn, toast, set, tell, confirm, run, dialog } from './core.js';
import { pickConsole, port, check } from './console.js';

const LOOKS = [['vice', 'Vice'], ['midnight', 'Ice'], ['neon', 'Neon'], ['stealth', 'Stealth']];
const PARTS = [['Archivo font', 'archivo-OFL'], ['JetBrains Mono font', 'jetbrainsmono-OFL'], ['Newtonsoft.Json', 'Newtonsoft.Json-MIT'], ['Microsoft WebView2', 'WebView2-BSD'], ['ps5-payloads-atlas', 'ps5-payloads-atlas-MIT']];
async function licences() {
  const t = await Promise.all(PARTS.map(async ([n, f]) => [n, await (await fetch(`licenses/${f}.txt`)).text()]));
  return dialog('Licences', h('div', h('p', 'XyraL Toolbox is free software under the MIT licence. The XyraL Helper that it sends to the PS5 is a program of its own, under the GPL-3.0, and its source is in the helper folder on our GitHub. These parts are made by others.'), t.map(([n, x]) => h('details', h('summary', n), h('pre.term', x)))), [['Close', false, 'main']], { class: 'wide' });
}
export default {
  id: 'settings', label: 'Settings',
  view(el) {
    const box = h('div.sets'); el.append(box);
    const flag = (k, def, label, what, f) => h('label.flag', h('input', { type: 'checkbox', checked: S.settings[k] ?? def, onchange: e => run(async () => { const v = e.target.checked; if (f && !await f(v)) { e.target.checked = !v; return; } await set({ [k]: v }); tell('look'); }) }), h('span', h('b', label), h('small', what)));
    const pf = (k, label) => h('label.field', h('span', label), h('input', { type: 'number', min: 1, max: 65535, value: port(k), onchange: e => { const v = +e.target.value; if (!(v > 0 && v < 65536)) { e.target.value = port(k); return toast('A port is a number from 1 to 65535.', 'bad'); } set({ ports: { ...S.settings.ports, [k]: v } }).then(check); } }));
    const draw = () => fill(box, 
      h('section', h('h2', 'Colours'), h('div.looks', LOOKS.map(([k, t]) => h('button.swatch', { type: 'button', 'data-look': k, 'aria-pressed': String((S.settings.look ?? 'vice') === k), onclick: () => set({ look: k }).then(() => { tell('look'); draw(); }) }, h('i'), t))), h('label.field', h('span', 'Background'), h('select', { onchange: e => set({ background: e.target.value }).then(() => tell('look')) }, [['auto', 'Follow the game'], ...S.menus.map(m => [m.slug, `${m.short}, ${m.mode}`]), ['plain', 'No picture']].map(([v, t]) => h('option', { value: v, selected: v === (S.settings.background ?? 'auto') }, t)))), flag('motion', true, 'Animations', 'Backgrounds fade and things move into place.')),
      h('section', h('h2', 'Your PS5'), h('p', S.settings.ip ? h('span', 'Connected to ', h('b.mono', S.settings.ip)) : 'None picked yet.'), btn('Change', pickConsole)),
      h('section', h('h2', 'Ports'), h('p.note', 'Only change these when your loader or file server uses another port. etaHEN’s file server, for example, is on 1337.'), h('div.ports', pf('loader', 'ELF loader'), pf('ftp', 'File server'), pf('klog', 'System log'), pf('shell', 'Shell'))),
      h('section', h('h2', 'Updates and safety'), flag('autoCheck', true, 'Check for updates at start', 'Asks GitHub which versions are newest. Nothing is downloaded until you press a button.'),
        flag('unlocked', false, 'Let me change system folders', 'Turns off the protection in Files. A wrong delete there can cost you a reinstall.', v => !v || confirm('Turn off the protection?', 'Files can then change and delete things in the system, in your games and in your saves. A mistake there can break the console’s software.', 'Turn it off', true))),
      h('section', h('h2', 'While the app is open'), flag('autoSaves', false, 'Copy saves by itself', 'When you close a game, its save is copied to this PC. The newest ten per game are kept, and copies you make yourself are never removed.'), flag('check', false, 'Compare every byte', 'Reads each file you copy back and compares it. This takes about twice as long. Sizes are always checked.')),
      h('section', h('h2', 'Folders'), h('div.row', btn('Save backups', () => call('folder', { which: 'saves' }), { icon: 'folder' }), btn('Copied from PS5', () => call('folder', { which: 'down' }), { icon: 'folder' }), btn('Captures', () => call('folder', { which: 'shots' }), { icon: 'folder' }), btn('Looks', () => call('folder', { which: 'looks' }), { icon: 'folder' }), btn('Payloads', () => call('folder', { which: 'payloads' }), { icon: 'folder' }))),
      h('section', h('h2', 'About'), h('p', `XyraL Toolbox ${S.version}, by XyraLScripts. Something wrong or missing? Tell us on Discord or GitHub.`), h('p.note', 'For consoles you own. The payloads are made by other people, and each one links to its project. The list of versions comes from ps5-payloads-atlas by lucaszhongsj. The app sends nothing about you or your PS5 to anybody. Not affiliated with Sony or any game publisher.'), h('div.row', btn('xyralscripts.dev', () => call('url', { url: 'https://xyralscripts.dev/ps5' }), { icon: 'link' }), btn('GitHub', () => call('url', { url: 'https://github.com/XyraL/XS-Toolbox' }), { icon: 'link' }), btn('Licences', licences))));
    draw(); return on('console', draw);
  }
};
