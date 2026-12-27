// A pretend PS5 for remote play: discovery, linking, the control connection and the stream, on this PC, with the real ports.
// Written apart from the player and in another language, so a mistake in one does not hide in the other.
import net from 'node:net'; import dgram from 'node:dgram'; import fs from 'node:fs'; import crypto from 'node:crypto';
const here = f => new URL(f, import.meta.url), keys = fs.readFileSync(here('../play/src/rp_regist_keys.rs'), 'utf8');
const table = n => { const s = keys.slice(keys.indexOf(`const ${n}:`)); return Buffer.from(s.slice(s.indexOf('= [') + 3, s.indexOf('];')).match(/0x[0-9a-f]{1,2}|\b\d{1,3}\b/gi).map(Number)); };
const INIT = table('PS5_INIT_KEY'), AERO = table('PS5_AERO_KEY'), NONCE = table('PS5_AUTH_NONCE_KEY'), SEED = table('PS5_AUTH_SEED_KEY'), IVKEY = Buffer.from('464687b349ca8ce859c5270f5d7a69d6', 'hex');
const hmac = (k, ...d) => { const h = crypto.createHmac('sha256', k); d.forEach(x => h.update(x)); return h.digest(); }, be64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; }, ivOf = (n, c) => hmac(IVKEY, n, be64(c)).subarray(0, 16);
const cfb = (dec, key, iv, d) => { const c = (dec ? crypto.createDecipheriv : crypto.createCipheriv)('aes-128-cfb', key, iv); return Buffer.concat([c.update(d), c.final()]); };
// ── protobuf ──
const vi = n => { const o = []; n = BigInt(n); do { let b = Number(n & 127n); n >>= 7n; if (n) b |= 128; o.push(b); } while (n); return Buffer.from(o); }, pu = (f, n) => Buffer.concat([vi(f << 3), vi(n)]), pb = (f, d) => Buffer.concat([vi(f << 3 | 2), vi(d.length), d]);
const pf = b => { const o = []; let i = 0; const v = () => { let n = 0n, s = 0n; for (;;) { const x = b[i++]; n |= BigInt(x & 127) << s; s += 7n; if (!(x & 128)) return Number(n); } }; while (i < b.length) { const t = v(), k = t & 7; if (k === 0) o.push([t >> 3, v()]); else if (k === 2) { const n = v(); o.push([t >> 3, b.subarray(i, i += n)]); } else i += k === 1 ? 8 : 4; } return o; }, get = (l, f) => l.find(x => x[0] === f)?.[1];
// ── the cipher of the stream ──
const M = (1n << 128n) - 1n, le = b => BigInt('0x' + Buffer.from(b).reverse().toString('hex')), add = (b, n) => Buffer.from(((le(b) + BigInt(n)) & M).toString(16).padStart(32, '0'), 'hex').reverse();
class Gk {
  constructor(i, hk, secret) { const h = hmac(secret, Buffer.from([1, i, 0]), hk, Buffer.from([1, 0])); this.k = h.subarray(0, 16); this.iv = h.subarray(16); this.base = this.mk(0, this.k); }
  mk(i, b) { const h = crypto.createHash('sha256').update(b).update(add(this.iv, i * 44910)).digest(); return Buffer.from(h.subarray(0, 16).map((x, j) => x ^ h[j + 16])); }
  xor(pos, d) { const pre = pos % 16, n = Math.ceil((pre + d.length) / 16), l = Buffer.concat(Array.from({ length: n }, (_, i) => add(this.iv, Math.floor(pos / 16) + i))), e = crypto.createCipheriv('aes-128-ecb', this.k, null); e.setAutoPadding(false); const ks = e.update(l); return Buffer.from(d.map((x, i) => x ^ ks[pre + i])); }
  mac(pos, d) { const i = Math.floor(Math.max(0, pos - 1) / 45000), g = crypto.createCipheriv('aes-128-gcm', i ? this.mk(i, this.base) : this.base, add(this.iv, Math.floor(pos / 16))); g.setAAD(d); g.final(); return g.getAuthTag().subarray(0, 4); }
}
// ── error correction: Cauchy Reed-Solomon ──
const ex = [], lg = []; for (let i = 0, x = 1; i < 255; i++) { ex[i] = ex[i + 255] = x; lg[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } const mul = (a, b) => a && b ? ex[lg[a] + lg[b]] : 0, inv = a => ex[255 - lg[a]];
const spare = (src, m) => Array.from({ length: m }, (_, i) => { const o = Buffer.alloc(src[0].length); src.forEach((s, j) => { const f = inv(i ^ (m + j)); for (let k = 0; k < s.length; k++) o[k] ^= mul(f, s[k]); }); return o; });

/** It needs an address of its own, like 127.0.0.2: both ends use port 9295 for the search. */
export async function fakeRp(o = {}, host = '127.0.0.2') {
  const S = { asleep: false, pin: 1234567, account: 'AQIDBAUGB4g=', regist: '1a2b3c4d', key: crypto.randomBytes(16), passcode: null, drop: 0, gap: 0, refuse: null, noAudio: false, mac: '0011aabbccdd', rumble: true, ...o, seen: { pads: [], steps: [], keys: 0, corrupt: [], beats: 0, bad: 0, wakes: [], report: null, states: 0, bitrate: 0, spec: null } };
  const clip = fs.readFileSync(here('clip.bin')), pics = [], snd = []; let head; for (let i = 8; i < clip.length;) { const k = clip[i], n = clip.readUInt32LE(i + 1), d = clip.subarray(i + 5, i + 5 + n); k === 0 ? head = d : (k === 1 ? pics : snd).push(d); i += 5 + n; }
  const black = [], bb = fs.readFileSync(here('black.bin')); for (let i = 8; i < bb.length;) { const n = bb.readUInt32LE(i + 1); black.push(bb.subarray(i + 5, i + 5 + n)); i += 5 + n; }
  let hide = () => { }; const say = s => S.seen.steps.push(s), reg = () => Buffer.concat([Buffer.from(S.regist), Buffer.alloc(16)]).subarray(0, 16); let nonce, brt, amb, live = null, ctrls = new Set();
  const udp = async port => { const s = dgram.createSocket('udp4'); await new Promise((r, x) => { s.once('error', x); s.bind(port, host, r); }); return s; };
  const d = await udp(9302); d.on('message', (m, w) => {
    const t = m.toString(); if (t.startsWith('SRCH')) return d.send(`HTTP/1.1 ${S.asleep ? '620 Server Standby' : '200 Ok'}\nhost-id:0011AABBCCDD\nhost-type:PS5\nhost-name:PS5-Test\nhost-request-port:997\ndevice-discovery-protocol-version:00030010\nsystem-version:14400000\n`, w.port, w.address);
    if (t.startsWith('WAKEUP')) { S.seen.wakes.push(/user-credential:(\d+)/.exec(t)?.[1]); setTimeout(() => S.asleep = false, 700); }
  });
  const r = await udp(9295); r.on('message', (m, w) => { if (String(m) === 'SRC3' && S.pin != null) r.send('RES3', w.port, w.address); });
  const no = (s, why) => s.end(`HTTP/1.1 403 Forbidden\r\nRP-Application-Reason: ${why}\r\nContent-Length: 0\r\n\r\n`);
  const tcp = net.createServer({ allowHalfOpen: true }, s => {
    let b = Buffer.alloc(0), done = false; s.on('error', () => {}); s.on('data', x => {
      if (done) return done(x); b = Buffer.concat([b, x]); const e = b.indexOf('\r\n\r\n'); if (e < 0) return; const l = b.subarray(0, e).toString().split('\r\n'), h = Object.fromEntries(l.slice(1).map(q => [q.slice(0, q.indexOf(':')).toLowerCase(), q.slice(q.indexOf(':') + 1).trim()])), n = +h['content-length'] || 0; if (b.length < e + 4 + n) return; const body = b.subarray(e + 4, e + 4 + n); done = () => {};
      if (l[0].startsWith('POST /sie/ps5/rp/sess/rgst')) {
        const p = body.subarray(0, 480), a = Buffer.concat([p.subarray(0x191, 0x199), p.subarray(0xc7, 0xcf)]), nn = Buffer.from(a.map((v, i) => ((v - i - 0xd3) & 255) ^ AERO[i * 32 + (p[0] >> 3)])), k = Buffer.from(Array.from({ length: 16 }, (_, i) => INIT[(i * 32 + (p[0x18d] & 31)) % 512])); k.writeUInt32BE((k.readUInt32BE(12) ^ S.pin) >>> 0, 12);
        const t = cfb(true, k, ivOf(nn, 0), body.subarray(480)).toString('latin1'); say('link'); if (!t.startsWith('Client-Type: dabfa2ec')) return no(s, '80108b09'); if (!t.includes(`Np-AccountId: ${S.account}\r\n`)) return no(s, '80108b02'); if (S.refuse) return no(s, S.refuse);
        const out = cfb(false, k, ivOf(nn, 0), Buffer.from(`AP-Ssid: x\r\nPS5-Mac: ${S.mac}\r\nPS5-RegistKey: ${Buffer.from(S.regist).toString('hex')}\r\nPS5-Nickname: PS5-Test\r\nRP-KeyType: 2\r\nRP-Key: ${S.key.toString('hex')}\r\n`)); say('linked'); return s.end(Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${out.length}\r\n\r\n`), out]));
      }
      if (l[0].startsWith('GET /sie/ps5/rp/sess/init')) { say('init'); if (S.closed) return s.end(); if (S.used) return no(s, '80108b10'); if (h['rp-registkey'] !== Buffer.from(S.regist).toString('hex')) return no(s, '80108b01'); nonce = crypto.randomBytes(16); brt = Buffer.from(nonce.map((v, i) => ((S.key[i] + 0x18 + i) & 255) ^ v ^ SEED[(nonce[7] >> 3) * 0x70 + i])); amb = Buffer.from(nonce.map((v, i) => ((v - 0x2d - i) & 255) ^ NONCE[(nonce[0] >> 3) * 0x70 + i])); return s.end(`HTTP/1.1 200 OK\r\nRP-Nonce: ${nonce.toString('base64')}\r\nContent-Length: 0\r\n\r\n`); }
      if (l[0].startsWith('GET /sie/ps5/rp/sess/ctrl')) {
        const open = (k, c) => cfb(true, brt, ivOf(amb, c), Buffer.from(h[k] ?? '', 'base64')); if (!open('rp-auth', 0).equals(reg())) return no(s, '80108b01'); S.seen.type = open('rp-streamingtype', 4).readUInt32LE(0); say('ctrl'); s.write('HTTP/1.1 200 OK\r\nConnection: keep-alive\r\nRP-Server-Type: ps5\r\n\r\n'); ctrls.add(s); s.on('close', () => { ctrls.delete(s); clearInterval(beat); say('ctrl closed'); }); s.on('end', () => s.end());
        let cr = 1, cl = 5, q = Buffer.alloc(0); const msg = (k, d = Buffer.alloc(0)) => { const m = Buffer.alloc(8); m.writeUInt32BE(d.length); m.writeUInt16BE(k, 4); s.writable && s.write(Buffer.concat([m, d.length ? cfb(false, brt, ivOf(amb, cr++), d) : d])); }, go = () => { hide = v => { if (v) msg(0x16, Buffer.from([1, 0xff])); msg(1, Buffer.from([+v])); msg(0x16, Buffer.from(v ? [1, 0] : [1, 0xff])); }; const i = Buffer.from('abcdefghijklmnopqrstuvwxyz012345'); msg(0x33, Buffer.concat([Buffer.from([i.length]), i])); }, beat = setInterval(() => msg(0xfe), 500);
        done = x => { q = Buffer.concat([q, x]); while (q.length >= 8 && q.length >= 8 + q.readUInt32BE(0)) { const n = q.readUInt32BE(0), k = q.readUInt16BE(4), d = n ? cfb(true, brt, ivOf(amb, cl++), q.subarray(8, 8 + n)) : null; q = q.subarray(8 + n); if (k === 0x1fe) S.seen.beats++; if (k === 0x910) say('displays'); if (k === 0x14) { say('home ' + d.toString('hex').slice(0, 4)); dark(false); } if (k === 0x8004) { say('passcode'); if (d.toString() === S.passcode) { msg(5, Buffer.from([0])); go(); } else msg(5, Buffer.from([1])); } } };
        return S.passcode ? msg(4) : go();
      }
      s.end('HTTP/1.1 404 Not Found\r\n\r\n');
    });
  }); await new Promise((q, x) => { tcp.once('error', x); tcp.listen(9295, host, q); });
  // ── the stream ──
  const u = await udp(9296), stop = () => { if (live) { clearInterval(live.t); clearInterval(live.p); live = null; } };
  const headOf = (tag, pos, chunk, flags, n) => { const h = Buffer.alloc(17); h.writeUInt32BE(tag, 1); h.writeUInt32BE(pos >>> 0, 9); h[13] = chunk; h[14] = flags; h.writeUInt16BE(n + 4, 15); return h; };
  const ctl = (c, chunk, flags, d) => { const pos = c.tx ? c.pos : 0; if (c.tx) c.pos += Math.ceil((d.length + 32) / 16) * 16; const m = Buffer.concat([headOf(c.tag, pos, chunk, flags, d.length), d]); if (c.tx) { const z = Buffer.from(m); z.fill(0, 5, 13); c.tx.mac(pos, z).copy(m, 5); } u.send(m, c.port, '127.0.0.1'); };
  const data = (c, type, d, ch = 1) => { const h = Buffer.alloc(9); h.writeUInt32BE(c.out++ >>> 0); h.writeUInt16BE(ch, 4); h[8] = type; ctl(c, 0, 1, Buffer.concat([h, d])); };
  const av = (c, video, pi, fi, w, extra, d) => { const pos = c.pos; c.pos += Math.ceil(d.length / 16) * 16 + 16; const h = Buffer.alloc(18); h[0] = video ? 2 : 3; h.writeUInt16BE(pi & 65535, 1); h.writeUInt16BE(fi & 65535, 3); h.writeUInt32BE(w >>> 0, 5); h[9] = video ? 0 : 5; h.writeUInt32BE(pos >>> 0, 14); const m = Buffer.concat([h, extra, c.tx.xor(pos + 16, d)]), z = Buffer.from(m); z.fill(0, 10, 14); c.tx.mac(pos, z).copy(m, 10); return m; };
  /** Something is open that may not be shown: the picture turns black, and the PS5 may say why. */
  const dark = (v, told = true) => { S.dark = v; if (live) { live.k = 0; live.idr = true; } if (told) hide(v); };
  const picture = c => {
    let i = c.n++ % 60 + (c.half ? 60 : 0); if (c.n % 60 === 0) c.half = !c.half; if (c.idr) { c.idr = false; c.n = 1; i = 0; c.half = false; } if (S.dark) i = c.k++ % black.length; const f = S.dark ? black[i] : pics[i], size = 1300, k = Math.ceil(f.length / size), m = Math.max(1, Math.ceil(k / 5)), fi = c.f++;
    const src = Array.from({ length: k }, (_, j) => { const d = f.subarray(j * size, (j + 1) * size), b = Buffer.alloc(size + 2); b.writeUInt16BE(size - d.length); d.copy(b, 2); return [b, d.length + 2]; }), l = [...src.map(([b, n]) => b.subarray(0, n)), ...spare(src.map(x => x[0]), m)];
    if (S.gap && fi % S.gap === S.gap - 1) { c.pi += k + m; return; } const lost = S.drop && fi % S.drop === 1 ? 0 : -1;
    l.forEach((d, j) => { const p = c.pi++; if (j !== lost) u.send(av(c, true, p, fi, (j << 21 | (k + m - 1) << 10 | m) >>> 0, Buffer.alloc(3), d), c.port, '127.0.0.1'); });
  };
  const sound = c => { const i = c.a++, d = Buffer.concat([snd[i % snd.length], i ? snd[(i - 1) % snd.length] : Buffer.alloc(snd[0].length)]); u.send(av(c, false, i, i, (1 << 16 | snd[0].length << 8 | 1 << 4 | 1) >>> 0, Buffer.alloc(2), d), c.port, '127.0.0.1'); };
  const begin = c => { say('streaming'); const t0 = performance.now(); let v = 0, a = 0; if (S.rumble) data(c, 7, Buffer.from([0, 200, 90])); data(c, 9, Buffer.alloc(25)); c.t = setInterval(() => { const ms = performance.now() - t0; while (v < ms * .06) { picture(c); v++; } while (!S.noAudio && a < ms / 10) { sound(c); a++; } }, 4); };
  const onMsg = (c, m) => {
    const f = pf(m), k = get(f, 1);
    if (k === 0) {
      const p = pf(get(f, 2)), x = Buffer.from(get(p, 3).toString(), 'base64'), ks = cfb(false, brt, ivOf(amb, 0), Buffer.alloc(x.length)), spec = JSON.parse(Buffer.from(x.map((v, i) => v ^ ks[i])).toString().replace(/\0$/, '')), hk = Buffer.from(spec.handshakeKey, 'base64'), pub = get(p, 5); S.seen.spec = spec; S.seen.bitrate = spec.network.bwKbpsSent;
      if (!hmac(hk, pub).equals(get(p, 6))) { S.seen.bad++; return; } const e = crypto.createECDH('secp256k1'), mine = e.generateKeys(), sec = e.computeSecret(pub); say('keys'); data(c, 0, Buffer.concat([pu(1, 1), pb(3, Buffer.concat([pu(3, 1), pu(4, 1), pb(8, mine), pb(9, hmac(hk, mine))]))])); c.rx = new Gk(2, hk, sec); c.tx = new Gk(3, hk, sec);
      const ah = Buffer.alloc(14); ah[0] = 2; ah[1] = 16; ah.writeUInt32BE(48000, 2); ah.writeUInt32BE(480, 6); ah.writeUInt32BE(1, 10); data(c, 0, Buffer.concat([pu(1, 13), pb(15, Buffer.concat([pb(1, Buffer.concat([pu(1, 1280), pu(2, 720), pb(3, head)])), pb(2, ah)]))]), 9);
    } else if (k === 14) { if (!c.t) begin(c); } else if (k === 25) { S.seen.keys++; c.idr = true; } else if (k === 5) { const p = pf(get(f, 6)); S.seen.corrupt.push([get(p, 1), get(p, 2)]); } else if (k === 21) S.seen.pad = get(pf(get(f, 22)), 3); else if (k === 8) { say('goodbye'); stop(); }
  };
  u.on('message', (m, w) => {
    const kind = m[0] & 15; if (kind === 0) {
      const chunk = m[13], d = m.subarray(17);
      if (chunk === 1) { stop(); live = { port: w.port, tag: d.readUInt32BE(0), next: d.readUInt32BE(12), pos: 0, cookie: crypto.randomBytes(32), parts: [], n: 0, f: 0, pi: 0, a: 0 }; live.mine = crypto.randomBytes(4).readUInt32BE() | 1; live.mine >>>= 0; live.out = live.mine; const h = Buffer.alloc(16); h.writeUInt32BE(live.mine); h.writeUInt32BE(0x19000, 4); h.writeUInt32BE(0x640064, 8); h.writeUInt32BE(live.mine, 12); return ctl(live, 2, 0, Buffer.concat([h, live.cookie])); }
      const c = live; if (!c || w.port !== c.port) return; if (m.readUInt32BE(1) !== c.mine) { S.seen.bad++; return; }
      if (c.rx) { const pos = m.readUInt32BE(9), z = Buffer.from(m); z.fill(0, 5, 13); if (!c.rx.mac(pos, z).equals(m.subarray(5, 9))) { if (pos || c.t) S.seen.bad++; if (c.t) return; } }
      if (chunk === 10) { if (d.equals(c.cookie)) { say('cookie'); ctl(c, 11, 0, Buffer.alloc(0)); } else S.seen.bad++; return; }
      if (chunk !== 0) return; const seq = d.readUInt32BE(0), ack = Buffer.alloc(12); ack.writeUInt32BE(seq); ack.writeUInt32BE(0x19000, 4); ctl(c, 3, 0, ack); if (seq !== c.next) return; c.next = (c.next + 1) >>> 0; c.parts.push(d.subarray(c.parts.length ? 8 : 9)); if (m[14] & 1) { const x = Buffer.concat(c.parts); c.parts = []; onMsg(c, x); } return;
    }
    const c = live; if (!c?.rx) return;
    if (kind === 6 || kind === 1) { const pos = m.readUInt32BE(4), z = Buffer.from(m); z.fill(0, 8, 12); if (!c.rx.mac(pos, z).equals(m.subarray(8, 12))) { S.seen.bad++; return; } const d = c.rx.xor(pos + 16, m.subarray(12)); if (kind === 6) { S.seen.states++; S.seen.sticks = [d.readInt16LE(20 - 3 + 0), d.length]; S.seen.state = d; } else S.seen.pads.push(d.toString('hex')); }
    if (kind === 5) { const z = Buffer.from(m), pos = m.readUInt32BE(11); z.fill(0, 7, 15); if (!c.rx.mac(pos, z).equals(m.subarray(7, 11))) S.seen.bad++; else S.seen.report = [m.readUInt16BE(3), m.readUInt16BE(5)]; }
  });
  return { S, dark, end: why => { if (live) { data(live, 0, Buffer.concat([pu(1, 8), pb(10, pb(1, Buffer.from(why)))])); stop(); } }, silence: () => stop(), hang: () => ctrls.forEach(s => s.destroy()), reset() { stop(); S.seen = { pads: [], steps: [], keys: 0, corrupt: [], beats: 0, bad: 0, wakes: [], report: null, states: 0, bitrate: 0, spec: null }; }, close() { stop(); ctrls.forEach(s => s.destroy()); tcp.close(); u.close(); r.close(); d.close(); } };
}
