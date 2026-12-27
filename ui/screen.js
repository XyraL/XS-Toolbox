// The picture, the sound and the controller of remote play. The player sends them, this shows them.
import { S, call, on } from './core.js';

const bytes = Uint8Array.fromBase64 ? s => Uint8Array.fromBase64(s) : s => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
export const B = { cross: 1, circle: 2, square: 4, triangle: 8, left: 16, right: 32, up: 64, down: 128, l1: 256, r1: 512, l3: 1024, r3: 2048, options: 4096, create: 8192, touch: 16384, ps: 32768 };
const PAD = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', null, null, 'create', 'options', 'l3', 'r3', 'up', 'down', 'left', 'right', 'ps', 'touch'];
export const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'cross', Space: 'cross', Backspace: 'circle', KeyC: 'circle', KeyF: 'square', KeyR: 'triangle', KeyQ: 'l1', KeyE: 'r1', KeyV: 'l3', KeyB: 'r3', KeyO: 'options', KeyP: 'create', KeyT: 'touch', KeyH: 'ps', Digit1: 'l2', Digit3: 'r2', KeyW: 'ly-', KeyS: 'ly+', KeyA: 'lx-', KeyD: 'lx+', KeyI: 'ry-', KeyK: 'ry+', KeyJ: 'rx-', KeyL: 'rx+' };

/** Whether a picture can be shown without the ones before it. */
function whole(u, hevc) { for (let i = 0; i + 3 < u.length; i++) if (!u[i] && !u[i + 1] && u[i + 2] === 1) { const t = hevc ? u[i + 3] >> 1 & 63 : u[i + 3] & 31; if (hevc ? t >= 16 && t <= 21 : t === 5) return true; if (hevc ? t < 16 : t === 1) return false; i += 2; } return false; }

export class Screen {
  constructor(canvas, first, noted) {
    this.c = canvas; this.x = canvas.getContext('2d', { alpha: false, desynchronized: true }); this.first = first; this.noted = noted; this.keys = new Set(); this.held = new Set(); this.finger = null; this.last = ''; this.shown = 0; this.wait = true; this.n = 0; this.a = 0; this.volume = S.settings.volume ?? 1;
    this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }); this.gain = new GainNode(this.ctx, { gain: this.volume }); this.gain.connect(this.ctx.destination);
    this.ready = this.ctx.audioWorklet.addModule('sound.js').then(() => { if (this.over) return; this.out = new AudioWorkletNode(this.ctx, 'xs-sound', { numberOfInputs: 0, outputChannelCount: [2] }); this.out.connect(this.gain); }).catch(e => console.warn('no sound: ' + e.message));
    this.off = on('media', m => this.media(m)); this.poll = setInterval(() => this.pad(), 6);
  }
  media(m) {
    const k = m[0]; if (this.over) return; const u = bytes(m.slice(1));
    if (k === 'V') return this.video(u); if (k === 'A') return this.sound(u);
    if (k === 'H') { this.head = u; this.hevc = (u[4] >> 1 & 63) >= 32 && (u[4] & 128) === 0 && (u[4] & 31) !== 7; this.vd = this.decoder(); }
    if (k === 'h') { this.ad?.close(); this.ad = new AudioDecoder({ output: d => { const n = d.numberOfFrames, c = [0, 1].map(i => { const f = new Float32Array(n); d.copyTo(f, { planeIndex: Math.min(i, d.numberOfChannels - 1), format: 'f32-planar' }); return f; }); d.close(); this.out?.port.postMessage(c, c.map(f => f.buffer)); this.heard = (this.heard ?? 0) + 1; }, error: e => { console.warn('sound: ' + e.message); this.ad = null; } }); this.ad.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 }); }
  }
  decoder() {
    if (this.vd && this.vd.state !== 'closed') this.vd.close(); this.wait = true;
    const d = new VideoDecoder({ output: f => this.show(f), error: e => { if (this.vd !== d || this.over) return; console.warn('picture: ' + e.message); this.broke = (this.broke ?? 0) + 1; if (this.broke > 5) return this.noted('cannot'); this.vd = this.decoder(); this.again(); } });
    const x = [...this.head.subarray(5, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
    d.configure({ codec: this.hevc ? 'hev1.1.6.L153.B0' : 'avc1.' + x, optimizeForLatency: true, hardwareAcceleration: 'no-preference' }); return d;
  }
  /** Asks the PS5 for a whole picture, twice a second at most. */
  again() { const t = performance.now(); if (t - (this.asked ?? -1e4) < 500) return; this.asked = t; this.tell({ keyframe: true }); }
  video(u) {
    if (!this.vd) return; const key = whole(u, this.hevc);
    if (!key && this.vd.decodeQueueSize > 12) this.wait = true; // this PC is behind, so go on with the next whole picture
    if (this.wait && !key) return this.again(); this.wait = false;
    if (key) { const b = new Uint8Array(this.head.length + u.length); b.set(this.head); b.set(u, this.head.length); u = b; }
    try { this.vd.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: this.n++ * 16667, data: u })); } catch (e) { console.warn('picture: ' + e.message); this.vd = this.decoder(); this.again(); }
  }
  show(f) { const c = this.c; if (c.width !== f.displayWidth || c.height !== f.displayHeight) { c.width = f.displayWidth; c.height = f.displayHeight; } this.x.drawImage(f, 0, 0); f.close(); this.broke = 0; if (!this.shown++) this.first(); }
  /** Whether the picture is black all over, by looking at a very small copy of it. */
  black() { const x = this.tiny ??= new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true }); x.drawImage(this.c, 0, 0, 32, 18); return this.shown > 0 && x.getImageData(0, 0, 32, 18).data.every((v, i) => i % 4 === 3 || v < 10); }
  sound(u) { if (this.ad?.state === 'configured' && u.length > 2) this.ad.decode(new EncodedAudioChunk({ type: 'key', timestamp: this.a++ * 10000, duration: 10000, data: u.subarray(2) })); }
  tell(say) { call('remoteTell', { say }).catch(() => { }); }

  // ── The controller: a real one, the keyboard and the buttons on the screen, all at once ──
  pad() {
    const p = { buttons: 0, l2: 0, r2: 0, lx: 0, ly: 0, rx: 0, ry: 0 }, all = document.hidden ? [] : [...navigator.getGamepads()].filter(g => g?.connected), g = all.find(g => g.mapping === 'standard') ?? all[0], ax = v => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
    if (g?.id !== this.gid) { this.gid = g?.id; this.g = g; this.noted('controller'); }
    if (g) { g.buttons.forEach((b, i) => { if (b.pressed && PAD[i]) p.buttons |= B[PAD[i]]; }); p.l2 = Math.round((g.buttons[6]?.value ?? 0) * 255); p.r2 = Math.round((g.buttons[7]?.value ?? 0) * 255);['lx', 'ly', 'rx', 'ry'].forEach((k, i) => { const v = g.axes[i] ?? 0; p[k] = Math.abs(v) < .04 ? 0 : ax(v); }); }
    for (const k of [...this.keys, ...this.held]) { if (B[k]) p.buttons |= B[k]; else if (k === 'l2' || k === 'r2') p[k] = 255; else p[k.slice(0, 2)] = k[2] === '-' ? -32768 : 32767; }
    if (this.finger) p.touch = this.finger; const s = JSON.stringify(p); if (s !== this.last) { this.last = s; this.tell({ pad: p }); }
  }
  shake({ strong, weak }) {
    const v = this.g && [...navigator.getGamepads()].find(g => g?.id === this.gid)?.vibrationActuator; clearInterval(this.hum); if (!v) return; if (!strong && !weak || S.settings.rumble === false) return v.reset?.();
    const go = () => v.playEffect('dual-rumble', { duration: 1000, strongMagnitude: strong / 255, weakMagnitude: weak / 255 }).catch(() => { }); go(); this.hum = setInterval(go, 900);
  }
  loud(v) { this.volume = v; this.gain.gain.value = v; }
  picture() { return new Promise(ok => this.c.toBlob(ok, 'image/png')); }

  // ── A recording of the picture and the sound ──
  async record() {
    const mp4 = MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.640028,opus'), to = this.ctx.createMediaStreamDestination(); this.gain.context === this.ctx && this.out?.connect(to);
    const st = new MediaStream([...this.c.captureStream(60).getVideoTracks(), ...to.stream.getAudioTracks()]), r = this.rec = new MediaRecorder(st, { mimeType: mp4 ? 'video/mp4;codecs=avc1.640028,opus' : 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 14e6 }); await call('recOn', { mp4 }); let line = Promise.resolve();
    r.ondataavailable = e => { if (e.data.size) line = line.then(async () => { const u = new Uint8Array(await e.data.arrayBuffer()); await call('recAdd', { data: b64(u) }); }); };
    r.done = new Promise(ok => r.onstop = async () => { await line.catch(() => { }); this.out?.disconnect(to); st.getTracks().forEach(t => t.stop()); ok(await call('recOff')); }); r.start(1000);
  }
  async recorded() { const r = this.rec; this.rec = null; if (!r) return null; if (r.state !== 'inactive') r.stop(); return r.done; }
  close() { if (this.over) return; this.over = true; clearInterval(this.poll); clearInterval(this.hum); this.shake({ strong: 0, weak: 0 }); this.off(); if (this.vd?.state !== 'closed') this.vd?.close(); if (this.ad?.state !== 'closed') this.ad?.close(); this.ctx.close(); }
}
export const b64 = u => { if (u.toBase64) return u.toBase64(); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
