// A pretend PS5 for testing: it answers discovery, takes payloads, and runs a file server that speaks like ftpsrv.
// node fake-ps5.mjs <folder with its files> [state.json]
import { themeTool, isTool } from './fake-themes.mjs'; import net from 'node:net'; import dgram from 'node:dgram'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { manager } from './fake-manager.mjs';
const root = path.resolve(process.argv[2]), P = +(process.env.FAKE_BASE ?? 0), at = p => P + p;
// A PS5 need not say over the network which game runs, so this one only does with "tells". The shell and the file server show it.
export const st = { tells: !!process.env.FAKE_TELLS, on: true, standby: false, title: null, name: 'PS5-Test', fw: '14400001', refuse: false, sent: [], quiet: false, cut: 0, cutUp: 0, ghost: 0, slow: false, said: [], stors: 0, rests: [], bad: 0 };
const servers = new Map(), socks = new Set();
const local = p => { const f = path.join(root, ...p.split('/').filter(Boolean)); if (!f.startsWith(root)) throw 0; return f; };

const udp = dgram.createSocket('udp4'); udp.on('message', (m, r) => { if (!st.on || st.quiet || !m.toString().startsWith('SRCH')) return; const a = [`HTTP/1.1 ${st.standby ? '620 Server Standby' : '200 Ok'}`, 'host-id:001122334455', 'host-type:PS5', `host-name:${st.name}`, 'host-request-port:997', 'device-discovery-protocol-version:00030010', `system-version:${st.fw}`]; if (st.title && st.tells) a.push(`running-app-name:${st.title[1]}`, `running-app-titleid:${st.title[0]}`); udp.send(a.join('\n') + '\n', r.port, r.address); });
udp.bind(at(9302), '127.0.0.1');

const listen = (port, f) => { if (servers.has(port)) return; const s = net.createServer({ allowHalfOpen: true }, c => { socks.add(c); c.on('end', () => setTimeout(() => port === 9021 || c.end(), 50)); c.on('error', () => { }); c.on('close', () => socks.delete(c)); f(c); }); s.listen(at(port), '127.0.0.1'); servers.set(port, s); };
const page = (port, name) => { if (servers.has(port)) return; const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>${name}</title><body style="background:#123;color:#fff;font:30px sans-serif"><h1>${name}</h1>`); }); s.listen(at(port), '127.0.0.1'); servers.set(port, s); };

// The helper is the real one, built for a PC (HELPER_PC is its path inside WSL). It gets its key the way the PS5 would, out of the file.
const wsl = p => '/mnt/' + p[0].toLowerCase() + p.slice(2).replace(/\\/g, '/'); const wslRun = (...a) => spawn('wsl.exe', ['-e', ...a], { stdio: 'ignore' }), helperOff = () => process.env.HELPER_PC && new Promise(r => wslRun('pkill', '-f', `^${process.env.HELPER_PC} ${at(9855)} `).on('close', r));
const helper = f => { const i = f.indexOf('XYRAL-HELPER-KEY'); if (i < 0 || !process.env.HELPER_PC) return false; st.key = f.subarray(i + 16, i + 48).toString('hex'); wslRun('timeout', '300', process.env.HELPER_PC, String(at(9855)), wsl(root), st.key); return true; };
const mgr = () => { if (!servers.has(8084)) servers.set(8084, manager(root, st, at(8084), socks)); };
const loader = () => listen(9021, c => {
  const b = []; let done = false; c.on('data', d => b.push(d));
  c.on('end', () => {
    if (done) return; done = true; const f = Buffer.concat(b); if (!f.length) return c.end();
    if (f.readUInt32LE(0) !== 0x464c457f || st.refuse) return c.end('[elfldr.elf] Unknown payload format\n\r\0');
    const sha = crypto.createHash('sha256').update(f).digest('hex'), id = f.subarray(64, 200).toString('latin1').match(/PAYLOAD:([\w-]+)/)?.[1]; st.sent.push({ size: f.length, sha, id }); if (isTool(sha)) { themeTool(root, st, at(4444), servers, socks); return c.end(); } if (helper(f)) return c.write('XyraL Helper is ready\n');
    c.write(`hello from ${id ?? 'payload'}\n`); setTimeout(() => { ({ ftpsrv: ftp, klogsrv: klog, shsrv: shell, 'ps5-payload-manager': mgr, ps5homescreenmanager: () => page(9797, 'Home Screen Manager') })[id]?.(); }, 500);
  });
});
const logs = new Set(), klog = () => listen(3232, c => { let n = 0; logs.add(c); c.on('error', () => { }); c.resume(); const t = setInterval(() => c.write(st.calm ? `<118>[SceShellUI] calm ${++n}\n` : ++n % 9 === 0 ? `<118>[SceShellCore] ERROR 0x80020002 while opening\n` : n % 23 === 0 ? `<118>[Syscore] coredump: SIGSEGV in eboot.bin\n` : `<118>[SceShellUI] frame ${n} ok\n`), 40); c.on('close', () => { clearInterval(t); logs.delete(c); }); });
// Talks like shsrv: a greeting, a prompt after every answer, and the same column layouts.
const apps = () => fs.readdirSync(path.join(root, 'user/appmeta')), hum = b => { let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return b.toFixed(1).padStart(6) + 'BKMGT'[i]; };
const fetchPkg = async url => {
  const get = (from, to) => fetch(url, { headers: { range: `bytes=${from}-${to}` } }).then(async r => ({ r, b: Buffer.from(await r.arrayBuffer()) })); const len = +(await fetch(url, { method: 'HEAD' })).headers.get('content-length'); const o = Buffer.alloc(len);
  const parts = []; for (let i = 0; i < len; i += 3e6 + 7) parts.push(i); (await get(len - 50, len - 1)).b.copy(o, len - 50); while (parts.length) { await Promise.all(parts.splice(0, 3).map(async i => (await get(i, Math.min(len, i + 3e6 + 7) - 1)).b.copy(o, i))); if (st.slow) await new Promise(r => setTimeout(r, 120)); }
  st.installed = crypto.createHash('sha256').update(o).digest('hex'); st.other = (await fetch(url.replace(/[^/]+$/, 'x.pkg'))).status;
};
const shell = () => listen(2323, c => {
  let buf = ''; const p = s => s.toString().padStart(8), row = (pid, state, app, title, cmd) => `${p(pid)}  ${p(1)} ${p(pid)} ${p(pid)} ${p(1)} ${state.padStart(10)}   ${app}  ${title.padStart(9)}  ${'12.5'.padStart(6)} / ${'340.0'.padStart(6)}  ${cmd}\n`;
  const cmds = {
    uname: () => 'FreeBSD\n', df: () => 'Filesystem                                   Size     Used    Avail  Capacity  Mounted on\n' + (st.disks ?? [['/dev/ssd0.user', 825e9, 611e9, '/user'], ['/dev/ssd0.system_data', 8e9, 1e9, '/system_data'], ['/dev/nvme1', 1967e9, 402e9, '/mnt/ext1'], ['/dev/da0s1', 256e9, 249e9, '/mnt/usb0'], ['/dev/md0', 5e6, 5.2e6, '/']]).map(([d, a, u, m]) => `${d.padEnd(40)}  ${hum(a)}  ${hum(u)}  ${a >= u ? hum(a - u) : '16384.0P'.replace('P', 'T')}      ${String(Math.round(u / a * 100)).padStart(3)}%  ${m}\n`).join(''),
    ps: () => '     PID      PPID     PGID      SID      UID      State  AppId    TitleId     Memory (MiB)  Command\n' + row(1, 'sleep', '0000', '', 'init') + row(77, 'select', '0001', 'NPXS40087', 'SceShellCore') + (st.title && !st.hide ? row(1751, 'running', '0123', st.title[0], 'eboot.bin') : '') + row(1800, 'running', '0002', '', 'sh PPSA') + (st.hung ? row(1900, 'sleep', '0000', '', 'hung.elf') : ''),
    launch: a => { st.said.push('launch ' + a); if (!apps().includes(a)) return 'sceSystemServiceLaunchApp: Unknown error: -2137718771\n'; setTimeout(() => st.title = [a, a === 'PPSA01547' ? 'Grand Theft Auto VI' : 'A game'], 300); return ''; },
    kill: a => { st.said.push('kill ' + a); if (a === '-s KILL 1751' && !st.stuck) st.title = null; if (a === '-s KILL 1900') st.hung = false; return ''; }, notify: a => { st.said.push('notify ' + a.split(' ')[0]); return ''; }, browse: a => { st.said.push('browse ' + a); return ''; },
    // Fetches like the console: a look at the start and the end, then pieces, some of them at the same time.
    pkg_install: a => { st.said.push('pkg ' + a.replace(/^.*\//, '')); st.pkgUrl = a; if (!st.deaf) fetchPkg(a); return ''; }, suspend: () => { st.said.push('suspend'); st.standby = true; setTimeout(() => { for (const s of socks) s.destroy(); }, 100); return null; }
  };
  c.write('\x1b[32mWelcome to shsrv.elf running on pid 90, compiled on Dec 16 2026\x1b[0m\n     Model: CFI-1216A\n       S/N: F0123456789ABCDEF\n       S/W: 14.40\n  SoC temp: 58 °C\n  CPU temp: 63 °C\n  CPU freq: 3500 MHz\n\n/$ ');
  c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(), k = l.split(' ')[0]; buf = buf.slice(i + 1); const o = cmds[k] ? cmds[k](l.slice(k.length + 1)) : `sh: ${k}: command not found\n`; if (o != null) c.write(o + '/$ '); } });
});

const signed = b => b.length > 4 && b.readUInt32BE(0) === 0x4f153d1d, head = f => { const b = Buffer.alloc(8), d = fs.openSync(f, 'r'); fs.readSync(d, b); fs.closeSync(d); return b; };
const ftp = () => listen(2121, c => {
  let pasv, data, from, rest = 0, self = true, buf = ''; const say = t => c.write(t + '\r\n'), err = e => say(`550 ${{ ENOENT: 'No such file or directory', EACCES: 'Permission denied', ENOTEMPTY: 'Directory not empty', EEXIST: 'File exists' }[e?.code] ?? 'Permission denied'}`);
  const withData = f => { const go = s => { say('150 Opening data transfer'); f(s); }; if (data) go(data); else pasv.once('connection', go); };
  say('220-Welcome to ftpsrv.elf\r\n220-Version: v0.23\r\n220 Service is ready');
  const cmds = {
    USER: () => say('230 User logged in'), TYPE: () => say('200 Type set'), SYST: () => say('215 UNIX Type: L8'), NOOP: () => say('200 OK'), QUIT: () => { say('221 Goodbye'); c.end(); },
    PASV: () => { pasv?.close(); data = null; pasv = net.createServer(s => { s.on('error', () => { }); data = s; }); pasv.listen(0, '127.0.0.1', () => { const p = pasv.address().port; say(`227 Entering Passive Mode (10,9,8,7,${p >> 8},${p & 255}).`); }); }, // a wrong address on purpose
    MLSD: a => { try { if (/^\/mnt\/sandbox/.test(a)) { const x = local('/mnt/sandbox/pfsmnt'); fs.rmSync(x, { recursive: true, force: true }); fs.mkdirSync(x, { recursive: true }); fs.mkdirSync(path.join(x, 'NPXS40087-app0')); if (st.title) fs.mkdirSync(path.join(x, st.title[0] + '-app0')); } const d = local(a), l = fs.readdirSync(d); withData(s => { s.end(['type=cdir;size=0;modify=20261226120000; .', 'type=pdir;size=0;modify=20261226120000; ..', ...l.map(n => { const x = fs.statSync(path.join(d, n)); return `type=${x.isDirectory() ? 'dir' : 'file'};size=${x.isDirectory() ? 0 : self && x.size > 100 && signed(head(path.join(d, n))) ? x.size - 100 : x.size};modify=${x.mtime.toISOString().replace(/[-:T]/g, '').slice(0, 14)}; ${n}`; })].join('\r\n') + '\r\n', () => { say('226 Transfer complete'); data = null; }); }); } catch (e) { err(e); } },
    // As in ftpsrv: signed programs come unpacked unless SELF is switched off, and REST counts for the next transfer only.
    REST: a => { if (st.old) return say('502 Command not recognized'); rest = +a; st.rests.push(rest); say('350 REST OK'); }, SELF: () => { if (st.old) return say('502 Command not recognized'); self = !self; say(`226 SELF transfer mode ${self ? 'enabled' : 'disabled'}`); },
    RETR: a => { try { let b = fs.readFileSync(local(a)); if (self && signed(b)) b = b.subarray(100); b = b.subarray(rest); rest = 0; withData(s => { if (st.cut && b.length > st.cut) { s.write(b.subarray(0, st.cut)); setTimeout(() => { s.destroy(); c.destroy(); }, 50); st.cut = 0; return; } let i = 0; const step = () => { if (s.destroyed) return; if (i >= b.length) return s.end(() => { say('226 Transfer completed'); data = null; }); s.write(b.subarray(i, i += 262144), () => st.slow ? setTimeout(step, 30) : step()); }; step(); }); } catch (e) { err(e); } },
    // Writes into the file as it comes in, and cuts it where the transfer ended, also when that end was a lost connection.
    STOR: a => { try {
      const f = local(a); if (!fs.existsSync(path.dirname(f))) throw { code: 'ENOENT' }; if (st.deny && a.startsWith(st.deny)) throw { code: 'EACCES' };
      const fd = fs.openSync(f, fs.constants.O_CREAT | fs.constants.O_WRONLY); let off = rest, got = 0, over = false; rest = 0; st.stors++;
      const end = (ok, late) => { if (over) return; over = true; const fin = () => { try { fs.ftruncateSync(fd, off); fs.closeSync(fd); } catch { } }; if (late) return setTimeout(fin, late); fin(); if (!c.destroyed) say(ok ? '226 Data transfer complete' : '550 Connection reset by peer'); data = null; };
      withData(s => {
        s.on('data', d => {
          if (over) return; if (st.full && got > st.full) { over = true; fs.closeSync(fd); s.destroy(); data = null; return say('550 No space left on device'); }
          if (st.bad > 0 && got === 0) { d = Buffer.from(d); d[9] ^= 255; st.bad--; } fs.writeSync(fd, d, 0, d.length, off); off += d.length; got += d.length;
          if (st.cutUp && got >= st.cutUp) { st.cutUp = 0; end(false, st.ghost || 1); st.ghost = 0; s.destroy(); c.destroy(); return; }
          if (st.slow) { s.pause(); setTimeout(() => s.resume(), 12); }
        }); s.on('end', () => end(true)); s.on('close', () => end(false));
      });
    } catch (e) { err(e); } },
    SIZE: a => { try { const b = fs.statSync(local(a)).size; say('213 ' + (self && b > 100 && signed(head(local(a))) ? b - 100 : b)); } catch (e) { err(e); } }, DELE: a => { try { fs.unlinkSync(local(a)); say('226 File deleted'); } catch (e) { err(e); } }, RMD: a => { try { fs.rmdirSync(local(a)); say('226 Directory deleted'); } catch (e) { err(e); } }, MKD: a => { try { fs.mkdirSync(local(a)); say('226 Directory created'); } catch (e) { err(e); } },
    RNFR: a => { from = a; fs.existsSync(local(a)) ? say('350 Awaiting new name') : err({ code: 'ENOENT' }); }, RNTO: a => { try { fs.renameSync(local(from), local(a)); say('226 Path renamed'); } catch (e) { err(e); } }
  };
  c.on('data', d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); const k = l.split(' ')[0].toUpperCase(); cmds[k] ? cmds[k](l.slice(k.length + 1)) : say('502 Command not recognized'); } }); c.on('close', () => pasv?.close());
});
loader(); if (process.env.FAKE_FTP) ftp();
// The tests steer it over http.
http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', async () => { const o = b ? JSON.parse(b) : {}; const { drop, start, stop, ...set } = o; Object.assign(st, set); if (o.theme) Object.assign(st.themes ??= { mode: 'ok', active: '', list: {}, reloads: 0 }, o.theme); if (stop) { const n = { ftp: 2121, shell: 2323, themes: 4444 }[stop]; servers.get(n)?.close(); servers.delete(n); for (const s of socks) if (s.localPort === at(n)) s.destroy(); } if (drop) for (const s of socks) s.destroy(); if (start === 'ftp') ftp(); if (start === 'shell') shell(); if (start === 'klog') klog(); if (set.line) for (const c of logs) c.write(set.line + '\n'); if (start === 'manager') mgr(); if (start === 'nohelper') await helperOff(); if (o.fetch) await fetchPkg(o.fetch); if (o.on === false) { await helperOff(); for (const [p, s] of servers) s.close(); servers.clear(); for (const s of socks) s.destroy(); } if (o.on === true) loader(); r.end(JSON.stringify(st)); }); }).listen(at(7999), '127.0.0.1', () => console.log('fake PS5 ready'));
