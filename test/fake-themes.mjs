// A pretend XyraL Themes for the pretend PS5: it writes the same kind of log, and answers on its port the way the real one does.
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
const elf = zlib.gunzipSync(fs.readFileSync(path.join(import.meta.dirname, '../themes/XyraL-Themes.elf.gz'))), sha = crypto.createHash('sha256').update(elf).digest('hex');
export const isTool = s => s === sha;
/** The names and sizes inside a ZIP, and the text of theme.json. */
export function unzip(b) { let e = b.length - 22; while (e > 0 && b.readUInt32LE(e) !== 0x06054b50) e--; let at = b.readUInt32LE(e + 16); const out = {}; for (let i = b.readUInt16LE(e + 10); i--;) { const m = b.readUInt16LE(at + 10), c = b.readUInt32LE(at + 20), n = b.readUInt16LE(at + 28), x = b.readUInt16LE(at + 30), k = b.readUInt16LE(at + 32), h = b.readUInt32LE(at + 42), d = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28), raw = b.subarray(d, d + c); out[b.subarray(at + 46, at + 46 + n).toString()] = m ? zlib.inflateRawSync(raw) : raw; at += 46 + n + x + k; } return out; }

export function themeTool(root, st, port, servers, socks) {
  const dir = path.join(root, 'data/ZhiThemes'), log = path.join(dir, 'Logs/zhithemes.log'), off = path.join(dir, 'no_theme'), t = st.themes ??= { mode: 'ok', active: '', list: {}, reloads: 0 }; fs.mkdirSync(path.dirname(log), { recursive: true });
  const now = () => new Date().toISOString().replace('T', ' ').replace('Z', ''), pay = (x, l = 'I') => fs.appendFileSync(log, `${now()} ${l}  [payload] ${x}\n`), say = (x, l = 'I') => fs.appendFileSync(log, `${now()} +0.100 ${l}  ${x}\n`);
  const put = (b, over) => { const z = unzip(b), j = JSON.parse(z['theme.json']); if (j.format !== 2 || !j.settings) throw new Error('not a theme'); if (t.list[j.name] && over !== j.name) j.name += '-2'; const f = path.join(dir, 'Themes', j.name); fs.mkdirSync(f, { recursive: true }); fs.writeFileSync(path.join(f, 'theme.json'), z['theme.json']); t.list[j.name] = { j, files: Object.fromEntries(Object.entries(z).filter(([k]) => k !== 'theme.json').map(([k, v]) => [k, v.length])) }; t.active = j.name; fs.rmSync(off, { force: true }); return j.name; };
  if (servers.has(4444)) { servers.get(4444).close(); servers.delete(4444); } pay('XyraL Themes 0.1-test2 (build 1) by Zhi: payload start (pid 77)');
  if (t.mode === 'hidden') { pay('home code: Sce.PlayStation.PUI.dll.sprx 0x1000 size 0x9000 HIDDEN'); pay('home code: 2 modules, 2 code parts, 1 looked at, 1 hidden'); return pay('home code: HIDDEN, nothing was changed'); }
  pay('ShellUI pid 60 up for 900 s; injecting'); pay('inject into SceShellUI pid 60: ok (42 ms)'); say('==== session start (ShellUI pid 60) ===='); say('[boot] hooks');
  if (t.mode === 'crash') { pay('SceShellUI changed 60 -> 61', 'W'); say('==== previous session CRASHED (no clean end, and the PS5 kept running: the ShellUI went down) ====', 'E'); return; }
  say('[boot] alive 20 s (last step: home)'); const inst = path.join(dir, 'Install'); if (fs.existsSync(inst)) for (const f of fs.readdirSync(inst)) if (f.endsWith('.ztheme')) { put(fs.readFileSync(path.join(inst, f))); fs.unlinkSync(path.join(inst, f)); }
  const s = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), b = []; q.on('data', d => b.push(d)); q.on('end', () => {
      const body = Buffer.concat(b), end = (c, x, type = 'text/plain') => { r.writeHead(c, { 'content-type': type }); r.end(x); }, name = u.searchParams.get('name'); t.asked = [...t.asked ?? [], q.method + ' ' + u.pathname + ' ' + q.httpVersion];
      if (u.pathname === '/version') return end(200, 'zhithemes 0.1-test2 (build 1) Dec 28 2026 12:00:00 | started 12:00:00 UTC, 1 min 2 s ago | hooks=9 doubles=0');
      if (u.pathname === '/themes') return end(200, JSON.stringify({ active: fs.existsSync(off) ? '' : t.active, themes: Object.keys(t.list).map(n => ({ name: n, files: 1, bytes: 1, modified: 0 })) }), 'application/json');
      if (q.method === 'POST' && u.pathname === '/install') { if (t.refuse) return end(400, t.refuse); if (!q.headers['content-length']) return end(400, 'empty file'); try { return end(200, JSON.stringify({ theme: put(body, u.searchParams.get('replace')) }), 'application/json'); } catch (e) { return end(400, String(e.message)); } }
      if (q.method === 'POST' && u.pathname === '/themes/use') { if (!t.list[name]) return end(400, 'no such theme'); t.active = name; fs.rmSync(off, { force: true }); return end(200, 'ok'); }
      if (q.method === 'POST' && u.pathname === '/reload') { t.reloads++; return end(200, 'ok'); } if (u.pathname === '/') return end(200, '<title>XyraL Themes</title>', 'text/html'); end(404, 'not found');
    });
  }); s.on('connection', c => socks.add(c)); s.listen(port, '127.0.0.1'); servers.set(4444, s);
}
