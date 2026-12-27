// Remote play: linking this PC with the PS5 once, then seeing and playing it here. Nothing else has to be installed.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, run, set, confirm, dialog, job } from './core.js';
import { check, name, pickConsole } from './console.js';
import { needHelper, startHelper, old } from './helper.js';
import { Screen, KEYS, b64 } from './screen.js';

const SIZES = { 540: [960, 540, '540p'], 720: [1280, 720, '720p'], 1080: [1920, 1080, '1080p'] }, RATE = { low: ['Slow Wi-Fi', { 540: 4000, 720: 6000, 1080: 9000 }], mid: ['Normal', { 540: 6000, 720: 10000, 1080: 16000 }], high: ['Best, by cable', { 540: 10000, 720: 18000, 1080: 30000 }] };
const how = () => { const o = { size: 720, fps: 60, rate: 'mid', codec: 'h264', ...S.settings.play }, [width, height] = SIZES[o.size] ?? SIZES[720]; return { o, width, height, fps: o.fps, codec: o.codec, kbps: (RATE[o.rate] ?? RATE.mid)[1][o.size] ?? 10000 }; };
const nap = ms => new Promise(r => setTimeout(r, ms));
let stage = null; export const playing = () => !!stage;

// ── Linking ──
/** The helper makes the code on the PS5 and takes it back afterwards. Typing one is the way out when that fails. */
export async function link() {
  if (!await needHelper('It turns Remote Play on and makes the code that links this PC, so there is nothing to type.')) return false; if (old()) await startHelper();
  const o = await call('remoteLook'); if (!o.name && !o.id) { await dialog('Nobody is signed in', h('p', 'Pick a user on the PS5 first, then try again.')); return false; }
  if (!o.id) { await dialog('This user has no account ID', h('div', h('p', `Remote Play only works with a user that is activated. ${o.name} is not.`), h('p', 'Activate the user on the PS5 first. This app does not do that. Then try again.'))); return false; }
  const off = !o.on || o.allowed === 0; if (!await confirm(`Link this PC with ${name()}?`, h('div', h('p', `This PC can then show and control the PS5 as ${o.name}. You only do this once.`), off && h('p', 'Remote Play is off on the PS5. It is turned on for this, and stays on.')), off ? 'Turn it on and link' : 'Link')) return false;
  let why; try { await job('Linking with the PS5', 'remoteLink', { on: off }); toast('This PC is linked with your PS5.'); return true; } catch (e) { if (e.stopped) return false; why = e.message; }
  const i = h('input', { type: 'text', inputMode: 'numeric', maxLength: 9, placeholder: '12345678', autofocus: true, spellcheck: false, 'aria-label': 'Code' });
  const ok = await dialog('Type the code instead', h('div', h('p.warnbox', icon('warn'), why), h('ol.steps', ['On the PS5, open Settings, System, Remote Play.', 'Choose Link Device. The PS5 shows 8 digits.', 'Leave that open and type the digits here.'].map(t => h('li', t))), h('label.field', h('span', 'Code from the PS5'), i)), [['Cancel', false], ['Link', async () => { await call('remoteLink', { pin: i.value }); return true; }, 'main']]);
  if (ok) toast('This PC is linked with your PS5.'); return !!ok;
}

// ── The window before it starts ──
export async function showRemote() {
  if (stage) return stage.big(); if (!S.settings.ip) return pickConsole();
  const body = h('div.usage'), d = h('dialog.wide', { 'aria-label': 'Remote play' }, h('div.ph', h('h2', 'Remote play'), ibtn('x', 'Close', () => d.close())), body);
  const sel = (label, k, l) => h('label.field', h('span', label), h('select', { onchange: e => run(() => set({ play: { ...how().o, [k]: k === 'size' || k === 'fps' ? +e.target.value : e.target.value } })) }, l.map(([v, t]) => h('option', { value: v, selected: String(how().o[k]) === String(v) }, t))));
  const flag = (k, t, s) => { const c = h('input', { type: 'checkbox', checked: S.settings[k] !== false, onchange: () => run(() => set({ [k]: c.checked })) }); return h('label.flag', c, h('span', h('b', t), h('small', s))); };
  async function draw() {
    fill(body, h('p.note', 'Asking the PS5…')); const r = await call('remote'); if (!d.isConnected) return; const hevc = await VideoDecoder.isConfigSupported({ codec: 'hev1.1.6.L153.B0', codedWidth: 1920, codedHeight: 1080 }).then(r => r.supported, () => false);
    const go = () => { d.close(); start({ wake: r.resting }); };
    if (!r.link) return fill(body, h('p', 'See your PS5 on this PC and play it from here, with a controller or the keyboard. Nothing else has to be installed, and it stays inside your home network.'),
      h('div.row', btn('Link this PC', async () => { if (await link()) await draw(); }, { kind: 'main big', icon: 'link' })), h('p.note', 'You link once. After that it only takes one click, and the PS5 needs no payload for it.'));
    fill(body, h('div.row', btn(r.resting ? 'Wake it and play' : 'Play', go, { kind: 'main big', icon: 'play' }), h('small', !r.online ? 'The PS5 does not answer right now. Turn it on first.' : r.resting ? 'It is in rest mode. Waking it takes about half a minute.' : `${r.link.name}, as ${r.link.user}`)),
      h('div.three', sel('Picture', 'size', Object.entries(SIZES).map(([k, v]) => [k, v[2]])), sel('Pictures a second', 'fps', [[60, '60'], [30, '30']]), sel('Network', 'rate', Object.entries(RATE).map(([k, v]) => [k, v[0]])), hevc && sel('Codec', 'codec', [['h264', 'H.264'], ['h265', 'HEVC']])),
      flag('rumble', 'Rumble', 'The controller on this PC shakes with the game.'), h('details', h('summary', 'Keyboard'), keyList()),
      h('p.note', 'Plug in a controller or connect it by Bluetooth, then press a button on it. The payload “Hush” turns off the part of the PS5 that makes the picture, so remote play can’t run together with it.'),
      h('div.row', btn('Link again', async () => { if (await link()) await draw(); }, { icon: 'link' }), btn('Forget this PS5', async () => { await call('remoteForget'); toast('The link is gone from this PC.'); await draw(); }, { icon: 'trash' }), btn('Save the log', async () => { if (await call('saveText', { name: 'remote-play-log.txt', text: await call('remoteLog') || 'Nothing yet.' })) toast('The log is saved.'); }, { icon: 'logs' })));
    body.querySelector('.btn.main').focus();
  }
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); await draw();
}
const LABEL = { up: 'D-pad', cross: 'Cross', circle: 'Circle', square: 'Square', triangle: 'Triangle', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3', options: 'Options', create: 'Create', touch: 'Touchpad button', ps: 'PS button', 'ly-': 'Left stick', 'ry-': 'Right stick' }, SPAN = { up: 'Arrows', 'ly-': 'W A S D', 'ry-': 'I J K L', cross: 'Enter or Space', circle: 'Backspace or C' };
const keyList = () => h('dl.keys', Object.entries(LABEL).flatMap(([k, t]) => [h('dt', h('kbd', SPAN[k] ?? Object.keys(KEYS).find(x => KEYS[x] === k).replace(/^Key|^Digit/, ''))), h('dd', t)]), h('dt', h('kbd', 'F11')), h('dd', 'Whole screen'), h('dt', h('kbd', 'F9')), h('dd', 'Save a picture'));

// ── Playing ──
const STEP = { waking: 'Waking the PS5…', start: 'Calling the PS5…', answered: 'The PS5 answered…', session: 'Opening the session…', connected: 'Connected…', keys: 'Waiting for the picture…', picture: 'Here it comes…' };
/** What to say about a failure, and which button helps. */
function words(e) {
  const w = e.why ?? '';
  switch (e.kind) {
    case 'resting': return ['The PS5 is in rest mode', 'It can be woken from here.', 'wake'];
    case 'silent': return ['The PS5 does not answer', 'It may be off, or it has a new address. Look at the top right.', 'again'];
    case 'used': return ['Someone else is playing', 'The PS5 lets only one device use Remote Play. End it on the other one first.', 'again'];
    case 'busy': return ['The PS5 is still busy with the last session', 'It frees the place by itself after a moment.', 'again'];
    case 'refused': return ['The PS5 refused', 'It may not know this PC any more, for example after Remote Play was turned off. Linking again helps.', 'link'];
  }
  return /passcode|cancel/i.test(w) ? ['No passcode', 'The user on the PS5 is locked with a passcode.', 'again'] : ['The connection broke off', w || 'The PS5 stopped answering.', 'again'];
}
export async function start(o = {}) {
  if (stage) return stage.big(); const r = await call('remote'); if (!r.link) return showRemote();
  const canvas = h('canvas', { width: 1280, height: 720, 'aria-label': 'Picture of the PS5' }), msg = h('div.pmsg', { role: 'status' }), nums = h('small.mono'), title = h('b', name()), bar = h('div.pbar'), el = h('section', { id: 'play', tabIndex: -1 }, canvas, msg, bar);
  let scr = null, dark = 0, told = false, hidden = false, seen = false, gone = false, quiet, mini = false, full = false, ended = null, tries = 0, offs = [];
  const say = (t, p, acts, spin) => { msg.hidden = false; fill(msg, spin && h('i.spin'), h('h2', t), p && h('p', p), acts && h('div.row', acts)); };
  /** The PS5 sends black while something is open that may not be shown, YouTube for example. The session itself is fine then. */
  const look = () => {
    if (!seen) return; if (!scr?.black()) { dark = 0; if (told) { told = false; msg.hidden = true; } return; } if (++dark !== (hidden ? 2 : 5)) return; told = true;
    say(hidden ? 'Remote Play is not allowed here' : 'The PS5 sends a black picture', 'YouTube, other video apps and some games do not allow Remote Play. The PS5 sends black for as long as they are open. If the home screen is black too, the payload Hush may be running.', [btn('Go to the home screen', () => scr?.tell({ home: true }), { kind: 'main', icon: 'home' }), btn('Hide this', () => { told = false; msg.hidden = true; })]);
  };
  const stir = () => { el.classList.add('awake'); clearTimeout(quiet); quiet = setTimeout(() => { if (!bar.contains(document.activeElement) || !bar.matches(':focus-within:has(:focus-visible)')) el.classList.remove('awake'); }, 2600); };
  const hold = (k, label) => h('button.btn', { type: 'button', title: label, onpointerdown: () => scr?.held.add(k), onpointerup: () => scr?.held.delete(k), onpointerleave: () => scr?.held.delete(k), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') scr?.held.add(k); }, onkeyup: () => scr?.held.delete(k), onblur: () => scr?.held.delete(k) }, label);
  const vol = h('input', { type: 'range', min: 0, max: 100, value: Math.round((S.settings.volume ?? 1) * 100), 'aria-label': 'Volume', oninput: () => scr?.loud(vol.value / 100), onchange: () => run(() => set({ volume: vol.value / 100 })) });
  const shot = async () => { const b = scr?.shown && await scr.picture(); if (!b) return; await call('shot', { data: b64(new Uint8Array(await b.arrayBuffer())) }); toast('The picture is saved.', 'ok', ['Open the folder', () => call('folder', { which: 'shots' })]); };
  const rec = async () => { if (!scr?.shown) return; if (!scr.rec) { await scr.record(); el.classList.add('rec'); return draw(); } const s = scr; el.classList.remove('rec'); const p = s.recorded(); draw(); if (await p) toast('The recording is saved.', 'ok', ['Open the folder', () => call('folder', { which: 'shots' })]); };
  const fullOn = v => { if (v === full) return; full = v; el.classList.toggle('full', v); draw(); return call('window', { do: v ? 'full' : 'unfull' }); }, small = v => { mini = v; fullOn(false); el.classList.toggle('mini', v); document.body.classList.toggle('playing', !v); scr?.keys.clear(); if (!v) el.focus(); draw(); };
  const draw = () => fill(bar, h('i.lamp'), h('div.grow', title, nums), !mini && [hold('ps', 'PS'), hold('create', 'Create'), hold('touch', 'Touchpad'), hold('options', 'Options'), h('span.gap'), h('label.vol', icon('sound'), vol), ibtn('captures', 'Save a picture (F9)', shot), ibtn('rec', scr?.rec ? 'Stop recording' : 'Record', rec, { pressed: !!scr?.rec })], ibtn(mini ? 'full' : 'small', mini ? 'Make it big' : 'Small, to use the app next to it', () => small(!mini)), !mini && ibtn('full', full ? 'Leave the whole screen (F11)' : 'Whole screen (F11)', () => fullOn(!full)), ibtn('x', 'End remote play', () => quit()));
  async function clean() { if (scr) { if (scr.rec) await rec(); scr?.close(); scr = null; } }
  async function quit() { if (gone) return; gone = true; offs.forEach(f => f()); clearTimeout(quiet); await fullOn(false); await clean(); el.remove(); document.body.classList.remove('playing'); stage = null; tell('playing'); await call('remoteStop'); }
  async function go(wake) {
    ended = null; seen = told = hidden = false; dark = 0; el.classList.remove('on'); await clean(); if (gone) return;
    for (let r; (r = await call('remote')).wait > 0 || r.playing;) { if (gone) return; say('One moment', r.wait > 0 ? `The PS5 frees the place of the last session in ${r.wait} s.` : 'The last session is closing.', [btn('Cancel', quit)], true); await nap(1000); } if (gone) return;
    say(STEP.start, null, [btn('Cancel', quit)], true); scr = new Screen(canvas, () => { seen = true; tries = 0; msg.hidden = true; el.classList.add('on'); stir(); tell('playing'); }, w => { if (w === 'cannot') { call('remoteStop'); ended = { kind: 'other', why: 'This PC can’t show this kind of picture. Choose H.264 in the settings of remote play.' }; } else if (seen) toast(scr?.gid ? 'The controller is ready.' : 'The controller is gone.'); });
    try { const { o: _, ...h2 } = how(); await call('remotePlay', { how: { ...h2, wake: !!wake } }); } catch (e) { ended = { why: e.message }; stopped(); }
  }
  async function stopped() {
    await clean(); if (gone) return; const e = ended ?? { why: '' };
    if (e.ev === 'ended') { fullOn(false); return say('The PS5 ended it', e.why && !/shut|close/i.test(e.why) ? e.why : 'Remote play is over.', [btn('Play again', () => go(), { kind: 'main' }), btn('Close', quit)]); }
    if ((e.kind === 'busy' || seen && e.kind === 'other') && tries++ < 2) return go(); // once more by itself: the network hiccuped, or the place was not free yet
    const [t, p, what] = words(e); say(t, p, [what === 'wake' ? btn('Wake it and play', () => go(true), { kind: 'main' }) : what === 'link' ? btn('Link again', async () => { if (await link()) await go(); }, { kind: 'main' }) : btn('Try again', () => go(), { kind: 'main' }), btn('Close', quit)]);
  }
  async function pass(again) {
    const i = h('input', { type: 'password', inputMode: 'numeric', maxLength: 4, autofocus: true, autocomplete: 'off', 'aria-label': 'Passcode' });
    const v = await dialog('Passcode', h('div', h('p', again ? 'That was not right. Try again.' : 'The user on the PS5 is locked. Type the 4 digits.'), i), [['Cancel', false], ['Unlock', () => { if (!/^\d{4}$/.test(i.value)) throw new Error('It has 4 digits.'); return i.value; }, 'main']]); scr?.tell({ passcode: v || null });
  }
  offs = [on('remote', e => {
    if (e.ev === 'step' && !seen) say(STEP[e.step] ?? 'One moment…', e.step === 'waking' ? 'This can take half a minute.' : null, [btn('Cancel', quit)], true);
    else if (e.ev === 'stats') { const s = e.stats; nums.textContent = [`${s.frames} a second`, `${(s.video_bytes * 8 / 1e6).toFixed(1)} Mbit/s`, s.console_rtt_ms != null && `${Math.round(s.console_rtt_ms)} ms`, s.frames_lost > 0 && `${s.frames_lost} lost`].filter(Boolean).join(' · '); el.classList.toggle('weak', s.frames_lost > 2); look(); } else if (e.ev === 'hidden') hidden = e.hidden;
    else if (e.ev === 'lost') { if (scr) scr.lost = (scr.lost ?? 0) + e.count; } else if (e.ev === 'rumble') scr?.shake(e); else if (e.ev === 'passcode') pass(e.again); else if (e.ev === 'ended' || e.ev === 'failed') ended = e;
  }), on('remoteOver', stopped)];
  const key = e => {
    if (gone || mini || document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('.pmsg button, .pbar button, .pbar input') && !e.code.startsWith('F')) return;
    if (e.code === 'F11' || e.code === 'F9') { e.preventDefault(); e.stopImmediatePropagation(); if (e.type === 'keydown' && !e.repeat) run(e.code === 'F11' ? () => fullOn(!full) : shot); return; }
    if (e.code === 'Escape' && full) { e.preventDefault(); if (e.type === 'keydown') fullOn(false); return; }
    const k = KEYS[e.code]; if (!k || !scr) return; e.preventDefault(); e.stopImmediatePropagation(); e.type === 'keydown' ? scr.keys.add(k) : scr.keys.delete(k);
  }, free = e => { if (e.target !== window) return; scr?.keys.clear(); scr?.held.clear(); if (scr) scr.finger = null; };
  for (const [t, ev, f] of [[window, 'keydown', key], [window, 'keyup', key], [window, 'blur', free]]) { t.addEventListener(ev, f, true); offs.push(() => t.removeEventListener(ev, f, true)); }
  // The mouse on the picture is a finger on the touchpad.
  const at = e => { const r = canvas.getBoundingClientRect(); return [Math.round(Math.max(0, Math.min(1, (e.clientX - r.x) / r.width)) * 1919), Math.round(Math.max(0, Math.min(1, (e.clientY - r.y) / r.height)) * 941)]; };
  canvas.onpointerdown = e => { if (mini || e.button || !scr) return; canvas.setPointerCapture(e.pointerId); scr.finger = at(e); el.focus(); }; canvas.onpointermove = e => { if (scr?.finger) scr.finger = at(e); }; canvas.onpointerup = canvas.onpointercancel = () => { if (scr) scr.finger = null; };
  canvas.ondblclick = () => mini ? small(false) : run(() => fullOn(!full)); el.onpointermove = stir; el.addEventListener('focusin', stir);
  stage = { big: () => small(false), quit, get screen() { return scr; } }; document.body.append(el); document.body.classList.add('playing'); draw(); stir(); el.focus(); tell('playing'); await go(o.wake);
}
/** For the tests. */
export const now = () => stage;
