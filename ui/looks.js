import { fill, S, call, on, h, btn, icon, toast, run, job } from './core.js';
import { needFtp, panel, name } from './console.js';
import { byId } from './data.js';

const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file is not a picture this app can open. Try a PNG or JPG.')); i.src = src; });
const grad = (c, x0, y0, x1, y1, ...s) => { const g = c.createLinearGradient(x0, y0, x1, y1); s.forEach(([a, b]) => g.addColorStop(a, b)); return g; };
// Official art of the games, cut to fill the screen. The plain one is for people who like it quiet.
const cover = src => async (c, w, h) => { const i = await load(src), k = Math.max(w / i.naturalWidth, h / i.naturalHeight), a = i.naturalWidth * k, b = i.naturalHeight * k; c.imageSmoothingQuality = 'high'; c.drawImage(i, (w - a) / 2, (h - b) / 2, a, b); };
const DRAW = {
  'Vice City': cover('img/gta6.jpg'), 'Nuketown Zombies': cover('img/bo2-zombies.jpg'), 'Mob of the Dead': cover('img/mob.jpg'), 'Mech': cover('img/mech.jpg'), 'Black Ops II': cover('img/bo2-multiplayer.jpg'), 'Drones': cover('img/drones.jpg'),
  'Plain dark': (c, w, h) => { c.fillStyle = grad(c, 0, 0, w, h, [0, '#0a0a0d'], [1, '#1b1c22']); c.fillRect(0, 0, w, h); }
};

const st = { kind: 'bg', src: 'Vice City', img: null, zoom: 1, x: .5, y: .5, dim: 0, blur: 0, file: 'Vice City' }; let redraw = () => { };
export async function takePicture(f) { if (f.size > 60e6) throw new Error('That picture is over 60 MB. Pick a smaller one.'); const u = URL.createObjectURL(f); try { const i = await load(u); await i.decode?.(); st.img = i; } finally { setTimeout(() => URL.revokeObjectURL(u), 2000); } Object.assign(st, { src: null, zoom: 1, x: .5, y: .5, file: f.name.replace(/\.[^.]+$/, '') }); redraw(true); }

async function paint(cv, w, h) {
  cv.width = w; cv.height = h; const c = cv.getContext('2d');
  if (st.src) { if (st.kind === 'bg') await DRAW[st.src](c, w, h); else { const t = document.createElement('canvas'); t.width = w * 16 / 9; t.height = h; await DRAW[st.src](t.getContext('2d'), t.width, h); c.drawImage(t, (w - t.width) * ({ 'Vice City': .82, 'Black Ops II': .12, 'Drones': .1 }[st.src] ?? .5), 0); } }
  else { const i = st.img, k = Math.max(w / i.naturalWidth, h / i.naturalHeight) * st.zoom, iw = i.naturalWidth * k, ih = i.naturalHeight * k; c.imageSmoothingQuality = 'high'; if (st.blur) c.filter = `blur(${st.blur * w / 1000}px)`; const p = st.blur * w / 400; c.drawImage(i, (w - iw) * st.x - p, (h - ih) * st.y - p, iw + 2 * p, ih + 2 * p); c.filter = 'none'; }
  if (st.dim) { c.fillStyle = `rgba(4,2,10,${st.dim / 100})`; c.fillRect(0, 0, w, h); }
}

/** The second half of the Themes tab: a picture or an icon for one game. */
export function pictures(el, sw) {
    const cv = h('canvas'), tv = h('div.tv', cv), ctl = h('aside.panel.ctl'), pre = h('div.presets'); el.append(h('div.col', h('div.top', h('div', h('h1', 'Themes'), h('p', 'A background or an icon for one game, or for the PS5, with Home Screen Manager.'))), sw, tv, pre), ctl);
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => file.files[0] && run(() => takePicture(file.files[0])) }); el.append(file); let n = 0;
    const show = async () => { const my = ++n, t = document.createElement('canvas'); await paint(t, st.kind === 'bg' ? 1280 : 640, st.kind === 'bg' ? 720 : 640); if (my !== n) return; cv.width = t.width; cv.height = t.height; cv.getContext('2d').drawImage(t, 0, 0); };
    const out = async send => {
      const c = document.createElement('canvas'); await (st.kind === 'bg' ? paint(c, 3840, 2160) : paint(c, 1024, 1024)); const type = st.kind === 'bg' ? 'image/jpeg' : 'image/png';
      const b = await new Promise(r => c.toBlob(r, type, .93)); const d = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(b); });
      const nm = `${st.file.replace(/[^\w -]+/g, '').trim() || 'look'}${st.kind === 'bg' ? ' background.jpg' : ' icon.png'}`; await call('image', { data: d, name: nm, send }); return nm;
    };
    const slide = (k, label, min, max, step) => h('label.slide', h('span', label), h('input', { type: 'range', min, max, step, value: st[k], oninput: e => { st[k] = +e.target.value; show(); } }));
    const side = () => {
      const hsm = byId('ps5homescreenmanager'), wait = needFtp('its pictures');
      fill(ctl, h('div.seg', { role: 'group', 'aria-label': 'What to make' }, [['bg', 'Background'], ['icon', 'Icon']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(st.kind === k), onclick: () => { st.kind = k; redraw(true); } }, t))),
        btn('Use my own picture', () => file.click(), { icon: 'file' }), !st.src && [slide('zoom', 'Zoom', 1, 4, .01), slide('blur', 'Blur', 0, 20, .5), h('p.note', 'Drag the picture to move it.')], slide('dim', 'Darken', 0, 80, 1),
        h('hr'), h('h3', 'Put it on the PS5'),
        h('ol.steps.small', h('li', wait ? wait : btn('Send the picture', async () => { const f = await out(true); toast(`${f} is on the PS5.`, 'ok', ['Set it now', () => panel(hsm)]); }, { kind: 'main', icon: 'send' })), h('li', btn('Open Home Screen Manager', () => panel(hsm), { icon: 'link' }), h('p.note', st.kind === 'bg' ? 'Open Wallpapers, or Edit on one tile, and choose the picture there.' : 'Press Edit on a tile, and choose the picture there.'))),
        h('p.note', 'Home Screen Manager by lazyboy6791 does the changing, keeps the originals, and can undo everything. It works on firmware 14.40. Make one small change first.'), h('hr'),
        btn('Only save it on this PC', async () => { const f = await out(false); toast(`${f} saved.`, 'ok', ['Open folder', () => call('folder', { which: 'looks' })]); }, { icon: 'down' }));
    };
    const tiles = () => [...S.games.values()].filter(g => g.icon).slice(0, 7);
    const frame = () => {
      tv.className = 'tv ' + st.kind; tv.querySelectorAll('.ui').forEach(x => x.remove()); const t = tiles();
      if (st.kind === 'bg') tv.append(h('div.ui.home', { 'aria-hidden': 'true' }, h('div.uitop', h('b', 'Games'), h('span', 'Media'), h('i'), h('span', new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))), h('div.uirow', Array.from({ length: 7 }, (_, i) => h('div', { class: i ? '' : 'on' }, t[i] ? h('img', { src: 'icons/' + encodeURIComponent(t[i].icon), alt: '' }) : S.menus[i] ? h('img', { src: S.menus[i].art, alt: '' }) : null))), h('div.uititle', t[0]?.title ?? S.menus[0].name)));
    };
    redraw = all => { show(); if (all) { side(); frame(); } pre.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === st.src))); };
    pre.append(...Object.keys(DRAW).map(k => { const c = h('canvas', { width: 256, height: 144 }); DRAW[k].call(null, c.getContext('2d'), 256, 144); return h('button', { type: 'button', 'data-k': k, onclick: () => { st.src = k; st.file = k; redraw(true); } }, c, h('span', k)); }));
    let d = null; cv.onpointerdown = e => { if (st.src) return; d = [e.clientX, e.clientY, st.x, st.y]; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => { if (!d) return; const r = cv.getBoundingClientRect(), i = st.img, w = r.width, hh = r.height, k = Math.max(w / i.naturalWidth, hh / i.naturalHeight) * st.zoom, ox = w - i.naturalWidth * k, oy = hh - i.naturalHeight * k; if (Math.abs(ox) > 1) st.x = Math.min(1, Math.max(0, d[2] + (e.clientX - d[0]) / ox)); if (Math.abs(oy) > 1) st.y = Math.min(1, Math.max(0, d[3] + (e.clientY - d[1]) / oy)); show(); };
    cv.onpointerup = cv.onpointercancel = () => d = null;
    redraw(true); let was = S.status?.ftp; const off = [on('status', () => { if (was !== S.status?.ftp) { was = S.status?.ftp; side(); } }), on('index', side)]; return () => { redraw = () => { }; off.forEach(f => f()); };
}
