// A pretend PS5 for testing: it answers discovery, takes payloads, and runs a file server that speaks like ftpsrv.
// node fake-ps5.mjs <folder with its files> [state.json]
import net from 'node:net'; import dgram from 'node:dgram'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto';
const root = path.resolve(process.argv[2]), P = +(process.env.FAKE_BASE ?? 0), at = p => P + p;
export const st = { on: true, standby: false, title: null, name: 'PS5-Test', fw: '14400001', refuse: false, sent: [], quiet: false, cut: 0 };
const servers = new Map(), socks = new Set();
const local = p => { const f = path.join(root, ...p.split('/').filter(Boolean)); if (!f.startsWith(root)) throw 0; return f; };

const udp = dgram.createSocket('udp4'); udp.on('message', (m, r) => { if (!st.on || st.quiet || !m.toString().startsWith('SRCH')) return; const a = [`HTTP/1.1 ${st.standby ? '620 Server Standby' : '200 Ok'}`, 'host-id:001122334455', 'host-type:PS5', `host-name:${st.name}`, 'host-request-port:997', 'device-discovery-protocol-version:00030010', `system-version:${st.fw}`]; if (st.title) a.push(`running-app-name:${st.title[1]}`, `running-app-titleid:${st.title[0]}`); udp.send(a.join('\n') + '\n', r.port, r.address); });
udp.bind(at(9302), '127.0.0.1');

const listen = (port, f) => { if (servers.has(port)) return; const s = net.createServer({ allowHalfOpen: true }, c => { socks.add(c); c.on('end', () => setTimeout(() => port === 9021 || c.end(), 50)); c.on('error', () => { }); c.on('close', () => socks.delete(c)); f(c); }); s.listen(at(port), '127.0.0.1'); servers.set(port, s); };
const page = (port, name) => { if (servers.has(port)) return; const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>${name}</title><body style="background:#123;color:#fff;font:30px sans-serif"><h1>${name}</h1>`); }); s.listen(at(port), '127.0.0.1'); servers.set(port, s); };

const loader = () => listen(9021, c => {
  const b = []; let done = false; c.on('data', d => b.push(d));
  c.on('end', () => {
    if (done) return; done = true; const f = Buffer.concat(b); if (!f.length) return c.end();
    if (f.readUInt32LE(0) !== 0x464c457f || st.refuse) return c.end('[elfldr.elf] Unknown payload format\n\r\0');
    const sha = crypto.createHash('sha256').update(f).digest('hex'), id = f.subarray(64, 200).toString('latin1').match(/PAYLOAD:([\w-]+)/)?.[1]; st.sent.push({ size: f.length, sha, id });
    c.write(`hello from ${id ?? 'payload'}\n`); setTimeout(() => { ({ ftpsrv: ftp, klogsrv: klog, shsrv: shell, 'ps5-payload-manager': () => page(8084, 'Payload Manager'), ps5homescreenmanager: () => page(9797, 'Home Screen Manager') })[id]?.(); }, 500);
  });
});
const klog = () => listen(3232, c => { let n = 0; const t = setInterval(() => c.write(++n % 9 === 0 ? `<118>[SceShellCore] ERROR 0x80020002 while opening\n` : n % 23 === 0 ? `<118>[Syscore] coredump: SIGSEGV in eboot.bin\n` : `<118>[SceShellUI] frame ${n} ok\n`), 40); c.on('close', () => clearInterval(t)); });
const shell = () => listen(2323, c => { c.write('\x1b[32mWelcome to shsrv.elf\x1b[0m\n/$ '); c.on('data', d => { const l = d.toString().trim(); c.write(l === 'uname' ? 'FreeBSD\n/$ ' : `sh: ${l}: command not found\n/$ `); }); });

const ftp = () => listen(2121, c => {
  let pasv, data, from, rest = 0, buf = ''; const say = t => c.write(t + '\r\n'), err = e => say(`550 ${{ ENOENT: 'No such file or directory', EACCES: 'Permission denied', ENOTEMPTY: 'Directory not empty', EEXIST: 'File exists' }[e?.code] ?? 'Permission denied'}`);
  const withData = f => { const go = s => { say('150 Opening data transfer'); f(s); }; if (data) go(data); else pasv.once('connection', go); };
  say('220 Service is ready');
  const cmds = {
    USER: () => say('230 User logged in'), TYPE: () => say('200 Type set'), SYST: () => say('215 UNIX Type: L8'), NOOP: () => say('200 OK'), QUIT: () => { say('221 Goodbye'); c.end(); },
    PASV: () => { pasv?.close(); data = null; pasv = net.createServer(s => { s.on('error', () => { }); data = s; }); pasv.listen(0, '127.0.0.1', () => { const p = pasv.address().port; say(`227 Entering Passive Mode (10,9,8,7,${p >> 8},${p & 255}).`); }); }, // a wrong address on purpose
    MLSD: a => { try { const d = local(a), l = fs.readdirSync(d); withData(s => { s.end(['type=cdir;size=0;modify=20261226120000; .', 'type=pdir;size=0;modify=20261226120000; ..', ...l.map(n => { const x = fs.statSync(path.join(d, n)); return `type=${x.isDirectory() ? 'dir' : 'file'};size=${x.isDirectory() ? 0 : x.size};modify=${x.mtime.toISOString().replace(/[-:T]/g, '').slice(0, 14)}; ${n}`; })].join('\r\n') + '\r\n', () => { say('226 Transfer complete'); data = null; }); }); } catch (e) { err(e); } },
    RETR: a => { try { const b = fs.readFileSync(local(a)); withData(s => { if (st.cut && b.length > st.cut) { s.write(b.subarray(0, st.cut)); setTimeout(() => { s.destroy(); c.destroy(); }, 50); st.cut = 0; return; } let i = 0; const step = () => { if (i >= b.length) return s.end(() => { say('226 Transfer completed'); data = null; }); s.write(b.subarray(i, i += 262144), () => st.slow ? setTimeout(step, 30) : step()); }; step(); }); } catch (e) { err(e); } },
    STOR: a => { try { const f = local(a); if (!fs.existsSync(path.dirname(f))) throw { code: 'ENOENT' }; if (st.deny && a.startsWith(st.deny)) throw { code: 'EACCES' }; const o = []; withData(s => { s.on('data', d => o.push(d)); s.on('end', () => { fs.writeFileSync(f, Buffer.concat(o)); say('226 Data transfer complete'); data = null; }); }); } catch (e) { err(e); } },
    SIZE: a => { try { say('213 ' + fs.statSync(local(a)).size); } catch (e) { err(e); } }, DELE: a => { try { fs.unlinkSync(local(a)); say('226 File deleted'); } catch (e) { err(e); } }, RMD: a => { try { fs.rmdirSync(local(a)); say('226 Directory deleted'); } catch (e) { err(e); } }, MKD: a => { try { fs.mkdirSync(local(a)); say('226 Directory created'); } catch (e) { err(e); } },
    RNFR: a => { from = a; fs.existsSync(local(a)) ? say('350 Awaiting new name') : err({ code: 'ENOENT' }); }, RNTO: a => { try { fs.renameSync(local(from), local(a)); say('226 Path renamed'); } catch (e) { err(e); } }
  };
  c.on('data', d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); const k = l.split(' ')[0].toUpperCase(); cmds[k] ? cmds[k](l.slice(k.length + 1)) : say('502 Command not recognized'); } }); c.on('close', () => pasv?.close());
});
loader(); if (process.env.FAKE_FTP) ftp();
// The tests steer it over http.
http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { const o = b ? JSON.parse(b) : {}; const { drop, start, ...set } = o; Object.assign(st, set); if (drop) for (const s of socks) s.destroy(); if (start === 'ftp') ftp(); if (o.on === false) { for (const [p, s] of servers) s.close(); servers.clear(); for (const s of socks) s.destroy(); } if (o.on === true) loader(); r.end(JSON.stringify(st)); }); }).listen(at(7999), '127.0.0.1', () => console.log('fake PS5 ready'));
