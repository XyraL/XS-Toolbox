// A small PS5 that wears a theme. It shows what a setting does before anything goes over. The real one can place things a little differently.
import { h, icon, fill } from './core.js';
import { alpha, mix, plain, three } from './themeset.js';

const px = n => n + 'px', num = (v, or = 0) => Number.isFinite(+v) ? +v : or, calm = matchMedia('(prefers-reduced-motion: reduce)');
const ORDER = [['search', 'hideSearch'], ['settings', 'hideSettings']];

export function ps5view({ url, games, art, pick, still }) {
  const bg = h('div.pv-bg'), fx = h('canvas.pv-fx', { width: 960, height: 540 }), ui = h('div.pv-ui'), world = h('div.pv', bg, fx, ui), el = h('div.pv-box', { 'aria-hidden': 'true' }, world); let s = {}, see = 'home', back = '', font = '', fonts = new Map();
  const fit = new ResizeObserver(() => world.style.transform = `scale(${el.clientWidth / 1920})`); fit.observe(el);
  ui.onclick = e => { const g = e.target.closest('[data-g]')?.dataset.g; if (g) pick(g); };
  const box = (cls, g, style, ...kids) => h('div', { class: cls, 'data-g': g, style }, kids);

  function drawBack() {
    const sys = see === 'sys', own = sys ? s.sysBgWallpaper && s.wallpaperOn ? s.wallpaper : s.sysBgOn && s.sysBg : s.wallpaperOn && s.wallpaper, src = own ? url(own) : !sys && !s.bgClean ? art() : '', key = src + '|' + sys;
    if (key !== back) { back = key; fill(bg, src && (/\.mp4$/i.test(src) ? h('video', { src, muted: true, loop: true, autoplay: !still, preload: still ? 'metadata' : 'auto', playsInline: true }) : h('img', { src, alt: '' })), h('div.pv-shade')); }
    const [a, b] = s.shellBgOn ? [plain(s.shellBgColor, '#06121f'), plain(s.shellBgGlow, '#2fd0e6')] : ['#0d1017', '#4a6a9c'], k = s.shellBgOn ? num(s.shellBgGlowIntensity, 1) : .7;
    bg.style.background = `radial-gradient(1300px 900px at 8% -6%, ${alpha(b, Math.min(.85, .42 * k))}, transparent), ${a}`; bg.classList.toggle('rainbow', !!(s.shellBgOn && s.shellBgRainbow && !src));
    const d = plain(s.bgColor, '#000000'), dim = plain(s.bgDimColor, d), sh = bg.querySelector('.pv-shade'); if (sys) { sh.style.background = src ? 'rgba(6,8,12,.55)' : ''; sh.style.boxShadow = ''; return; }
    const lay = []; if (s.bgEdges > 0) lay.push(`linear-gradient(${alpha(d, s.bgEdges)}, transparent ${px(s.bgEdgesHeight)})`, `linear-gradient(0deg, ${alpha(d, s.bgEdges)}, transparent ${px(s.bgEdgesHeight)})`);
    if (s.bgGradient > 0) lay.push(`linear-gradient(0deg, ${alpha(d, s.bgGradient)}, transparent ${px(s.bgGradientHeight)})`); if (!own) lay.push('linear-gradient(0deg, rgba(0,0,0,.55), transparent 520px)'); if (see === 'page') lay.push('linear-gradient(rgba(5,6,10,.5), rgba(5,6,10,.72))'); if (s.bgDim > 0) lay.push(`linear-gradient(${alpha(dim, s.bgDim)}, ${alpha(dim, s.bgDim)})`);
    sh.style.background = lay.join(','); sh.style.boxShadow = s.bgVignette > 0 ? `inset 0 0 ${px(s.bgVignetteSize)} ${alpha('#000000', s.bgVignette)}` : '';
  }

  const tint = c => s.panelTintOn ? mix(c, plain(s.panelTintColor, '#2fd0e6'), .5 * num(s.panelTintStrength)) : c, icons = or => s.iconTintOn ? plain(s.iconTintColor, or) : or;
  const frame = (gap = 0) => { // the frame around what you are on
    if (s.hideFocus) return ''; const t = s.focusThickness || 5, g = num(s.focusGap) + gap + 3, line = s.focusLineColorOn ? three(s, 'focusLine') : '#ffffff', glow = s.focusGlowColorOn ? three(s, 'focusGlow') : '#9ab8ff', k = Math.min(1.6, num(s.focusIntensity, 1));
    return [`0 0 0 ${px(Math.max(0, g))} rgba(8,9,13,.55)`, `0 0 0 ${px(Math.max(1, g + t))} ${alpha(line, num(s.focusLineAlpha, 1))}`, !s.hideGlow && `0 0 ${px(44 * k)} ${px(g + 6 * k)} ${alpha(glow, Math.min(1, num(s.focusGlowAlpha, .5) * k))}`].filter(Boolean).join(',');
  };
  const shadow = () => s.tileShadow > 0 ? `0 ${px(num(s.tileShadowY))} ${px(s.tileShadow)} ${alpha(plain(s.tileShadowColor, '#000000'), num(s.tileShadowOpacity, .6))}` : '';
  const symbol = (t, c) => h('i.pv-key', { style: { background: c ? plain(c, '#fff') : '#e9ebf0' } }, t);

  function top() {
    const names = [s.tabFavOn && 'Favourites', 'Games', 'Media', s.tabRecentOn && 'Recently played', s.tabNeverOn && 'Never played'].filter(Boolean), inBar = s.tabsGroup;
    const side = inBar ? { gap: px(Math.max(0, num(s.tabsSpacing, 64) - (s.tabsPillOn ? num(s.tabsPillPadX) : 0)) * .72) } : {}, tabs = names.map(n => h('span', n === 'Games' ? { class: 'on', style: s.tabsPillOn ? { background: alpha(plain(s.tabsPillColor, '#ffffff'), num(s.tabsPillOpacity, .18)), color: plain(s.tabsPillTextColor, '#fff'), 'border-radius': px(s.tabsPillCorners), padding: `${px(s.tabsPillPadY)} ${px(s.tabsPillPadX)}` } : {} } : { style: { opacity: s.tabsInactiveOpacity } }, n));
    const now = new Date(), time = o => now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...o }), clock = plain(s.clockColor, '#fff'), pad = plain(s.padInfoColor, '#fff'), sym = (n, g = 'top') => h('span', { 'data-g': g, style: { color: icons('#fff') } }, icon(n));
    return [s.topBarBgOn && box('pv-bar', 'top', { background: alpha(plain(s.topBarBg, '#000000'), num(s.topBarBgOpacity)), height: px(s.topBarBgHeight) }),
      !s.hideTabs && box('pv-tabs' + (inBar ? ' bar' : ''), 'top', inBar ? { height: px(s.tabsGroupHeight), top: px(63 - s.tabsGroupHeight / 2), 'border-radius': px(s.tabsGroupCorners), background: s.tabsGroupBgOn ? alpha(plain(s.tabsGroupBg, '#000000'), num(s.tabsGroupBgOpacity)) : 'none', ...side } : {}, inBar && h('b.pv-lr', 'L1'), tabs, inBar && h('b.pv-lr', 'R1')),
      box('pv-right', 'top', {}, s.padInfoOn && h('span.pv-pad', { style: { color: pad } }, s.padInfoBattery !== 'text' && icon('menus'), s.padInfoBattery !== 'icon' && '86%'), s.powerBtnOn && sym('power'), s.trophyBtnOn && sym('star'), ORDER.map(([n, k]) => !s[k] && sym(n)), !s.hideProfile && h('i.pv-face'), !s.hideClock && !s.ownClock && h('span.pv-clock', { style: { color: clock } }, time())),
      s.ownClock && box('pv-own', 'top', { left: px(s.ownClockX), top: px(s.ownClockY), 'font-size': px(s.ownClockFontSize), color: plain(s.ownClockColor, '#fff') }, time({ hour12: !s.ownClock24h, second: s.ownClockSeconds ? '2-digit' : undefined }), s.ownClockDate && h('small', now.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })))];
  }

  function row() {
    const l = games(), L = 172 + num(s.rowX), T = 126 + num(s.rowOffsetY), F = num(s.focusSize, 168), t = num(s.tileSize, 106), tall = s.tileVertical ? 1.5 : 1, tallF = s.focusShape === 'vertical' ? 1.5 : s.focusShape === 'steam' && !s.tileVertical ? 1 : tall, wide = s.focusShape === 'steam' ? 92 / 43 : 1, round = Math.min(s.tileCorners, t / 2), rf = s.focusCorners ? Math.max(0, s.focusCorners - 6) : round * F / t, out = [], end = 1920;
    const mirror = s.tileReflection > 0 ? { '-webkit-box-reflect': `below 6px linear-gradient(transparent 45%, rgba(0,0,0,${s.tileReflection}))` } : {}, face = (g, i) => g?.src ? { background: `url("${g.src}") center / cover` } : { background: `linear-gradient(145deg, hsl(${(i * 47 + 215) % 360} 24% 27%), #0c0d12)` };
    let x = L + num(s.focusX), n = 0; out.push(box('pv-on' + (s.focusRainbow ? ' rainbow' : ''), 'frame', { left: px(x), top: px(T + num(s.focusY)), width: px(F * wide), height: px(F * tallF), 'border-radius': px(rf), 'box-shadow': [frame(), shadow()].filter(Boolean).join(',') || 'none' }), box('pv-tile', 'games', { left: px(x), top: px(T + num(s.focusY)), width: px(F * wide), height: px(F * tallF), 'border-radius': px(rf), ...mirror, ...face(l[0], 0) }));
    x = L + F * wide + num(s.rowTileGap) + (s.focusThickness || 5) + Math.max(0, s.focusGap) + 4;
    const more = [...l.slice(1), ...Array(20)].slice(0, Math.max(0, s.rowMaxGames - 1)); if (!s.hideAllApps) more.push({ sign: 'games' }); if (!s.hideStore) more.unshift({ sign: 'payloads' });
    for (const g of more) { if (x > end) break; n++; const edge = 1920 - x - t, op = s.tileEdgeFade ? Math.min(1, Math.max(num(s.tileEdgeFadeMin), edge / Math.max(1, s.tileEdgeFadeRight) + .15)) : 1; out.push(box('pv-tile', 'games', { left: px(x), top: px(T), width: px(t), height: px(t * tall), 'border-radius': px(round), 'box-shadow': shadow(), opacity: op, ...mirror, ...(g?.sign ? { background: '#ffffff24' } : face(g, n)) }, g?.sign && h('span.pv-sign', { style: { color: icons('#fff') } }, icon(g.sign)))); if (n === 3) out.push(box('pv-load', 'colour', { left: px(x + 10), top: px(T + t * tall - 14), width: px(t - 20) }, h('i', { style: { background: plain(s.downloadBarColor, '#fff') } }))); x += t + num(s.rowTileGap); }
    const name = l[0]?.name ?? 'Your game';
    if (!s.hideTileName) out.push(box('pv-name', 'text', { left: px(L + F * wide + 26), top: px(T + t * tall + Math.max(14, (F * tallF - t * tall) / 2 - 18)) }, !s.hidePS5Icon && h('b', 'PS5'), name));
    const weight = v => ({ 'font-weight': /bold/.test(v) ? 700 : 600, 'font-style': /italic/.test(v) ? 'italic' : 'normal' });
    if (s.titleMode === 'fake') out.push(box('pv-title', 'text', { left: px(s.fakeTitleX), top: px(s.fakeTitleY - 6), 'font-size': px(s.nameCopyFontSize), color: plain(s.nameCopyColor, '#fff'), 'text-shadow': s.nameCopyShadow > 0 ? `4px 4px ${px(s.nameCopyShadow * 2)} #000b` : 'none', ...weight(s.nameCopyFontStyle) }, name));
    if (s.playInfoOn) out.push(box('pv-play', 'text', { left: px(s.playInfoX), top: px(s.playInfoY), 'font-size': px(s.playInfoFontSize), color: plain(s.playInfoColor, '#fff'), background: alpha(plain(s.playInfoBg, '#000000'), num(s.playInfoBgOpacity)), padding: s.playInfoBgOpacity > 0 ? '10px 18px' : 0, 'border-radius': px(s.playInfoCorners) }, 'Last played today, 42 hours in total'));
    if (s.footer) out.push(box('pv-foot', 'text', { left: px(s.footerX), top: px(s.footerY), width: px(s.footerWidth), 'justify-content': { right: 'flex-end', center: 'center' }[s.footerAlign] ?? 'flex-start', gap: px(s.footerSpacing), color: plain(s.footerColor, '#fff'), opacity: s.footerOpacity }, [['✕', 'Start', 1], ['≡', 'Options', 2], ['⌂', 'Home', 3]].filter(x => s['footerShow' + x[2]]).map(([k, t]) => h('span', symbol(k, s.footerIconColor), t))));
    return out;
  }

  function menu() {
    const F = num(s.focusSize, 168), y = Math.min(420, 126 + num(s.rowOffsetY) + 24), items = ['Check for Update', 'Information', 'Add to Folder', 'Save Data', 'Delete'].filter(x => !s.menuOffline || x !== 'Check for Update'), c = plain(s.menuBgColor, tint('#1b1d23'));
    return [!s.menuNoDim && h('div.pv-dim'), box('pv-menu', 'menu', { left: px(172 + num(s.rowX) + F + 44), top: px(y), background: alpha(c, num(s.menuBgOpacity, 1)), 'border-radius': px(s.menuCorners || 10) }, items.map((t, i) => h('div', i === 1 ? { class: 'on', style: { 'border-radius': px(s.menuItemCorners || 6), 'box-shadow': frame(-2) } } : {}, t)))];
  }

  function page() {
    const l = games(), a = plain(s.buttonBgFocusColor, '#ffffff'), at = plain(s.buttonTextFocusColor, '#101014'), b = plain(s.buttonBgColor, '#3a3d46'), bt = plain(s.buttonTextColor, '#ffffff'), card = tint('#1c1f27'), c = (k, name, big, ...kids) => !s[k] && box('pv-card' + (big ? ' big' : ''), 'parts', { background: alpha(card, .86) }, h('b', name), kids.length ? kids : h('p', h('i'), h('i')));
    return [box('pv-title', 'text', { left: '172px', top: '190px', 'font-size': '64px', 'font-weight': 700, color: plain(s.nameCopyColor, '#fff') }, l[0]?.name ?? 'Your game'),
      !s.hideButtons && box('pv-btns', 'menu', {}, h('span.pv-go', { style: { background: a, color: at, 'box-shadow': frame() } }, 'Play Game'), !s.hideMore && h('span', { style: { background: b, color: bt } }, '•••')),
      h('div.pv-cards', c('hideTrophies', 'Trophies', false, h('p', 'Level 12'), h('u', h('i', { style: { width: '46%', background: s.iconTintOn ? plain(s.iconTintColor, '#fff') : '#fff' } }))), c('hideActivities', 'Activities', true), c('hideFriends', 'Friends who play'), c('hideNews', 'News', true), c('hideHubStore', 'Add-ons'), c('hideRecommendations', 'Recommended'), c('hideTournaments', 'Tournaments'), c('hideCommunity', 'From the community', true), c('hideAbout', 'About'))];
  }

  function sys() {
    const ic = icons(plain(s.sysIconColor, '#dfe3ee')), dim = plain(s.sysTextDimColor, '#a9afbd'), on = plain(s.sysSwitchOnColor, '#ffffff'), knob = plain(s.sysSwitchThumbColor, '#14161c'), off = plain(s.sysSwitchOffColor, '#5b606c'), rc = s.sysRowOpacity > 0 ? alpha(plain(s.sysRowColor, '#ffffff'), s.sysRowOpacity) : s.panelTintOn ? alpha(tint('#20242e'), .5 * num(s.panelTintOpacity, 1)) : 'transparent';
    const sw = v => h('i.pv-sw', { style: { background: v ? on : off, 'border-radius': px(s.sysSwitchCorners || 18) } }, h('i', { style: { background: v ? knob : '#d5d8e0', left: v ? '31px' : '5px', 'border-radius': px(s.sysSwitchCorners ? Math.max(0, s.sysSwitchCorners - 3) : 13) } }));
    const rows = [['moon', 'Rest mode', 'After 1 hour'], ['sound', 'Sounds of the menus', sw(true)], ['captures', 'HDR', sw(false)], ['games', 'Game presets', 'Performance'], ['temp', 'Power use', 'Low'], ['clock', 'Date and time', '8:42 PM']], side = ['Accessibility', 'System', 'Storage', 'Sound', 'Screen and Video', 'Accessories'];
    return [box('pv-h', 'sys', { color: plain(s.sysTitleColor, '#fff') }, 'Settings'), box('pv-side', 'sys', { background: s.sysSideOpacity > 0 ? alpha(plain(s.sysSideColor, '#ffffff'), s.sysSideOpacity) : s.panelTintOn ? alpha(tint('#161a22'), .6 * num(s.panelTintOpacity, 1)) : 'transparent' }, side.map((t, i) => h('div', { class: i === 1 ? 'on' : '' }, t))),
      h('div.pv-rows', { style: { gap: px(num(s.sysRowGap)) } }, rows.map(([i, t, v], n) => box('pv-line' + (s.sysNoSeparators || s.sysRowOpacity > 0 || s.sysRowGap > 0 ? '' : ' cut'), 'sys', { background: rc, 'border-radius': px(s.sysRowOpacity > 0 || n === 1 ? s.sysRowCorners : 0), 'box-shadow': n === 1 ? frame(-3) : '' }, h('span', { style: { color: ic } }, icon(i)), h('b', t), typeof v === 'string' ? h('em', { style: { color: dim } }, v) : v)))];
  }

  async function letters() {
    const f = s.systemFont; if (f === font) return; font = f; if (!f) { world.style.fontFamily = ''; return; }
    const src = url(f); try { if (!fonts.has(src)) { const x = new FontFace('pv' + fonts.size, `url("${src}")`); await x.load(); document.fonts.add(x); fonts.set(src, x.family); } if (font === f) world.style.fontFamily = `${fonts.get(src)}, Archivo, sans-serif`; } catch { }
  }
  function draw(next, screen) {
    s = next; see = screen ?? see; world.dataset.see = see; world.style.fontWeight = /bold/.test(s.fontStyle) ? 700 : ''; world.style.fontStyle = /italic/.test(s.fontStyle) ? 'italic' : '';
    drawBack(); fill(ui, see === 'sys' ? sys() : see === 'page' ? [top(), page()] : [row(), top(), see === 'menu' && menu()]); letters(); start();
  }

  // What floats over the background. Every style is a shape, a way to move and some colours.
  const KIND = { '': ['dot', 0, -.25], golden_dust: ['glow', .1, -.2, '#ffd87a', '#ffb52e'], embers: ['glow', .15, -.55, '#ff8a3c', '#ff4a1c'], snowfall: ['dot', .12, .45, '#ffffff'], xmas_eve: ['dot', .12, .45, '#ffffff'], rain: ['line', -.12, 4.5, '#cfe6ff'], sakura: ['leaf', .35, .5, '#ffc1d8', '#ff8fb8'], autumn_leaves: ['leaf', .4, .6, '#e08a2e', '#b8431c', '#e9c04a'], fireflies: ['glow', .3, .12, '#d9ff7a'], bokeh: ['big', .08, -.06, '#ffd2f0', '#a8c8ff', '#fff2c4'], starfield: ['star', 0, 0, '#ffffff', '#cfe0ff'], meteor_shower: ['line', -3.2, 2.2, '#ffffff'], magic_sparkles: ['star', 0, -.1, '#fff3b8', '#ffd1f5', '#c6f1ff'], bubbles: ['ring', .06, -.6, '#cfefff'], hearts: ['♥', .08, -.5, '#ff5f8f', '#ff93b5'], confetti: ['leaf', .15, .9, '#ff4d6d', '#ffd23f', '#3ddc97', '#4aa8ff'], ps_symbols: ['△○✕□', .05, -.3, '#4bd6b0', '#ff6b6b', '#8fa8ff', '#ff9be0'], digital_rain: ['01', 0, 2.2, '#4dff88'], warp: ['line', 0, 6, '#dfe8ff'], xmas_lights: ['glow', 0, 0, '#ff4d4d', '#58e07a', '#ffd23f', '#58a8ff'] };
  const WASH = { aurora: ['#2affb0', '#5a7bff'], nebula: ['#b05aff', '#ff5a9a'], neon_wave: ['#ff3df0', '#2ae4ff'] }; let bits = [], tick = 0, last = 0; const c = fx.getContext('2d');
  function paintFx(now) {
    tick = 0; const w = 960, H = 540, dt = Math.min(50, now - last || 16) / 16; last = now; c.clearRect(0, 0, w, H); if (!s.particlesOn || see === 'sys' || !el.isConnected) return;
    const wash = WASH[s.particlesStyle], v = num(s.particlesSpeed, 1), n = Math.min(120, Math.max(1, num(s.particlesCount, 40))), op = num(s.particlesOpacity, .7), k = KIND[s.particlesStyle] ?? KIND[''], [shape, vx, vy, ...own] = k, cols = own.length ? own : [plain(s.particlesColor, '#ffffff')];
    if (wash) { c.globalAlpha = op * .5; c.filter = 'blur(38px)'; wash.forEach((x, i) => { c.beginPath(); c.moveTo(0, 300); for (let q = 0; q <= w; q += 60) c.lineTo(q, 170 + i * 90 + Math.sin(q / 170 + now / 1400 * v + i * 2) * 60); c.lineTo(w, 420 + i * 40); c.lineTo(0, 420 + i * 40); c.fillStyle = x; c.fill(); }); c.filter = 'none'; c.globalAlpha = 1; }
    else {
      while (bits.length < n) bits.push({ x: Math.random() * w, y: Math.random() * H, z: .4 + Math.random(), p: Math.random() * 6.3, c: bits.length }); bits.length = n;
      for (const b of bits) {
        b.x += (vx + Math.sin(now / 1500 + b.p) * (shape === 'line' ? 0 : .22)) * v * b.z * dt; b.y += vy * v * b.z * dt; if (b.y > H + 20) b.y = -20; if (b.y < -20) b.y = H + 20; if (b.x > w + 20) b.x = -20; if (b.x < -20) b.x = w + 20;
        const r = 2.2 * b.z, tw = shape === 'glow' || shape === 'star' ? .45 + .55 * Math.abs(Math.sin(now / 900 * v + b.p)) : 1; c.globalAlpha = op * tw; c.fillStyle = c.strokeStyle = cols[b.c % cols.length]; c.beginPath();
        if (shape === 'dot') { c.arc(b.x, b.y, r, 0, 7); c.fill(); } else if (shape === 'glow') { const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, r * 4); g.addColorStop(0, c.fillStyle); g.addColorStop(1, 'transparent'); c.fillStyle = g; c.arc(b.x, b.y, r * 4, 0, 7); c.fill(); }
        else if (shape === 'big') { c.globalAlpha = op * .16; c.arc(b.x, b.y, 22 * b.z, 0, 7); c.fill(); } else if (shape === 'ring') { c.lineWidth = 1.2; c.arc(b.x, b.y, r * 3, 0, 7); c.stroke(); } else if (shape === 'line') { c.lineWidth = 1.1; c.globalAlpha = op * .5; c.moveTo(b.x, b.y); c.lineTo(b.x - vx * 9, b.y - vy * 6); c.stroke(); }
        else if (shape === 'star') { c.fillRect(b.x - r * 1.6 * tw, b.y - .5, r * 3.2 * tw, 1); c.fillRect(b.x - .5, b.y - r * 1.6 * tw, 1, r * 3.2 * tw); } else if (shape === 'leaf') { c.ellipse(b.x, b.y, r * 2.1, r * (.5 + .8 * Math.abs(Math.sin(now / 700 + b.p))), now / 1600 + b.p, 0, 7); c.fill(); } else { c.font = `${9 + 7 * b.z}px sans-serif`; c.fillText(shape[b.c % shape.length], b.x, b.y); }
      }
      c.globalAlpha = 1;
    }
    if (!calm.matches && !still) start();
  }
  const start = () => { if (!tick) tick = requestAnimationFrame(paintFx); };
  return { el, draw, stop() { fit.disconnect(); cancelAnimationFrame(tick); tick = 1; } };
}
