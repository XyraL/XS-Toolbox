// The colours of the app: the four that come with it, and the ones people make or add. Text stays readable with any colour somebody picks.
import { fill, S, call, tell, h, btn, icon, set, dialog, toast, run } from './core.js';

const rgb = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)), hex = c => '#' + c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t)), lum = x => rgb(x).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
/** The colours as they are used: a dark enough background, and accents that can be read on it. */
export function readable(t) {
  let ink = t.ink ?? '#0b0c10'; for (let i = 0; i < 40 && lum(ink) > .022; i++) ink = mix(ink, '#000000', .12);
  const solid = mix(ink, '#ffffff', .07), up = c => { for (let i = 0; i < 40 && contrast(c, solid) < 5; i++) c = mix(c, '#ffffff', .1); return c; };
  return { a: up(t.a), b: up(t.b), ink, solid, floor: mix(ink, '#ffffff', .04), on: mix(ink, '#000000', .4) };
}
export const themes = () => S.addons.filter(a => a.theme), lookOf = a => 'add:' + a.id, themeNow = () => themes().find(a => lookOf(a) === S.settings.look);

let trying = null; const OWN = ['--a', '--b', '--on', '--ink', '--solid', '--floor', '--panel'];
export function applyLook() {
  const d = document.body, t = trying ?? themeNow()?.theme; d.dataset.look = t ? 'own' : S.settings.look?.startsWith('add:') ? 'vice' : S.settings.look ?? 'vice'; d.dataset.nav = S.settings.nav ?? 'side'; d.classList.toggle('still', S.settings.motion === false);
  OWN.forEach(k => document.documentElement.style.removeProperty(k)); OWN.forEach(k => d.style.removeProperty(k)); if (!t) return;
  const c = readable(t); for (const [k, v] of [['--a', c.a], ['--b', c.b], ['--on', c.on], ['--ink', c.ink], ['--solid', c.solid], ['--floor', c.floor], ['--panel', c.floor + 'd1']]) { d.style.setProperty(k, v); document.documentElement.style.setProperty(k, v); }
}
/** The picture behind everything, when the theme brings one and the person did not pick another. */
export const themeArt = () => { const t = trying ?? themeNow()?.theme; return t?.pic && (trying || S.settings.background === 'theme') ? { art: t.pic, pos: t.pos } : null; };
export async function useLook(look) { const t = S.addons.find(a => lookOf(a) === look)?.theme; await set({ look, background: t?.pic ? 'theme' : S.settings.background === 'theme' ? 'auto' : S.settings.background }); tell('look'); }

/** Every colour choice as a swatch. */
export const swatch = (label, look, t, draw) => h('button.swatch', { type: 'button', 'data-look': t ? 'own' : look, style: t ? { '--a': readable(t).a, '--b': readable(t).b } : {}, 'aria-pressed': String((S.settings.look ?? 'vice') === look), onclick: () => useLook(look).then(draw) }, h('i', t?.pic && { style: { background: `linear-gradient(95deg, ${readable(t).a}cc, ${readable(t).b}66), url("${t.pic}") center / cover` } }), label);

async function shrink(file) {
  if (file.size > 60e6) throw new Error('That picture is over 60 MB. Pick a smaller one.'); const u = URL.createObjectURL(file);
  try {
    const i = new Image(); await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error('That file is not a picture this app can open. Try a PNG or JPG.')); i.src = u; });
    const k = Math.min(1, 1920 / i.naturalWidth, 1400 / i.naturalHeight), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    for (const q of [.84, .7, .55, .4]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 2.2e6) return d; } throw new Error('That picture does not get small enough. Try another one.');
  } finally { URL.revokeObjectURL(u); }
}

/** Makes a theme, or changes one. The whole app shows it while the window is open. */
export async function editTheme(old) {
  const t = trying = old ? { ...old.theme } : { a: '#ff6fae', b: '#ff9d5c', ink: '#0b0c10' }, show = () => { applyLook(); tell('art'); };
  const word = (v, p, max) => h('input', { type: 'text', value: v ?? '', placeholder: p, maxLength: max, spellcheck: false }), nm = word(old?.name, 'Midnight sun', 60), by = word(old?.by ?? S.settings.maker, 'Your name', 40);
  const colour = (k, label) => { const i = h('input', { type: 'color', value: t[k], 'aria-label': label, oninput: () => { t[k] = i.value; x.textContent = i.value; show(); } }), x = h('span.mono', t[k]); return h('label.colour', i, h('span', h('b', label), x)); };
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => file.files[0] && run(async () => { t.pic = await shrink(file.files[0]); file.value = ''; pics(); show(); }) }), pic = h('div.row'), pics = () => fill(pic, btn(t.pic ? 'Another picture' : 'Add a background picture', () => file.click(), { icon: 'captures' }), t.pic && btn('No picture', () => { delete t.pic; pics(); show(); }));
  pics(); show();
  try {
    const a = await dialog(old ? `Change ${old.name}` : 'Make a theme', h('div', h('div.cols', h('label.field', h('span', 'Name'), nm), h('label.field', h('span', 'Made by'), by)), h('div.colours', colour('a', 'First colour'), colour('b', 'Second colour'), colour('ink', 'Background')), pic, file, h('p.note', 'You see it behind this window. A colour that would be hard to read is made lighter or darker by itself.')), [['Cancel', false], ['Save the theme', async () => {
      if (!nm.value.trim() || !by.value.trim()) throw new Error('Give it a name, and say who made it.');
      const n = { xyral: 1, id: old?.id ?? 'my-' + Date.now().toString(36), name: nm.value, by: by.value, version: String((+old?.version || 0) + 1), about: old?.about, mine: true, theme: t, payloads: old?.payloads, menus: old?.menus }; S.addons = await call('addonPut', { addon: n }); S.settings.maker = by.value.trim(); return n;
    }, 'main']], { class: 'side-dialog' });
    trying = null; if (a) { await useLook(lookOf(a)); tell('addons'); toast(`${a.name.trim()} is on.`); }
  } finally { trying = null; applyLook(); tell('art'); }
}
