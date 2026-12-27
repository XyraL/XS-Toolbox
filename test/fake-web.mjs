// Stands in for GitHub, so tests never touch the internet. Every payload is a tiny file that only names itself.
import http from 'node:http'; import fs from 'node:fs'; import crypto from 'node:crypto';
const P = +(process.env.FAKE_BASE ?? 0), index = JSON.parse(fs.readFileSync(new URL('payloads-sample.json', import.meta.url)));
export const elf = (id, v, kb = 200) => { const b = Buffer.alloc(kb * 1024); b.write('\x7fELF', 0, 'latin1'); b[4] = 2; b[5] = 1; b.writeUInt16LE(2, 16); b.writeUInt16LE(0x3e, 18); b.write(`PAYLOAD:${id} ${v}`, 64); return b; };
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), files = new Map(); let bad = false, off = false, bump = '', list = '', addon = '', app = 'v0.1.0-beta';
const idx = () => ({ payloads: index.payloads.map(p => { const v = p.id === 'ftpsrv' && bump ? bump : p.version, b = elf(p.id, v); files.set(new URL(p.url).pathname, b); return { ...p, version: v, checksum: bad && p.id === 'klogsrv' ? '0'.repeat(64) : sha(b) }; }) });
const menus = { 'XyraL/XS-GTA6-PS5': ['v0.3', 'xyral-gta6-v0.3.elf', 3500], 'XyraL/XS-BO2-Zombies-PS5': ['v0.1', 'xs-bo2-zombies.elf', 400], 'XyraL/XS-BO2-Multiplayer-PS5': ['v0.1', 'xs-bo2-mp.elf', 400], 'Fenix46/kstuff-ng-14.xx': ['v0.1.6', 'kstuff.elf', 300], 'EchoStretch/kstuff-ng': ['v1.06', 'kstuff-14xx.elf', 300], 'XyraL/XS-BO3-Zombies-PS5': ['v0.1', 'xyral-bo3-zm-v0.1.elf', 801], 'someone/new-menu': ['v3', 'new-menu.elf', 60], 'someone/cool-tool': ['v2', 'cool.elf', 50] };
// What was released before, so that an old file can still be told apart.
const before = { 'ps5-payload-dev/ftpsrv': [['v0.20', elf('ftpsrv', 'v0.20')]], 'ps5-payload-dev/klogsrv': [['v0.5', elf('klogsrv', 'v0.5')]] };
if (process.argv[1]?.endsWith('fake-web.mjs')) http.createServer((q, r) => {
  if (q.url.startsWith('/set')) { const u = new URL(q.url, 'http://x').searchParams; if (u.has('bad')) bad = u.get('bad') === '1'; if (u.has('off')) off = u.get('off') === '1'; if (u.has('list')) list = u.get('list'); if (u.has('addon')) addon = u.get('addon'); if (u.has('app')) app = u.get('app'); if (u.has('bump')) bump = u.get('bump'); return r.end('ok'); }
  if (off) return q.socket.destroy(); const p = '/' + q.url.split('/').slice(2).join('/'), host = q.url.split('/')[1]; const json = o => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
  if (p.endsWith('/payloads.json')) return json(idx());
  if (addon && host === 'raw.githubusercontent.com' && p.endsWith('.xyral')) return r.end(fs.readFileSync(addon));
  if (list && p.endsWith('/ui/menus.json')) return r.end(fs.readFileSync(list));
  const m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases/);
  if (host === 'api.github.com' && m && before[m[1]]) return json(before[m[1]].map(([v, b]) => ({ tag_name: v, name: v, draft: false, prerelease: false, published_at: '2026-10-01T10:00:00Z', html_url: 'https://github.com/' + m[1], assets: [{ name: 'x.elf', size: b.length, digest: 'sha256:' + sha(b), browser_download_url: 'https://github.com/x/x.elf' }] })));
  if (host === 'api.github.com' && m) { const x = m[1] === 'XyraL/XS-Toolbox' ? [app, 'XyraL-Toolbox.exe', 9] : menus[m[1]]; if (!x) { r.statusCode = 404; return r.end('{}'); } const b = elf(m[1].split('/')[1], x[0], x[2]), path = `/${m[1]}/releases/download/${x[0]}/${x[1]}`; files.set(path, b); return json([{ tag_name: x[0], name: x[0], body: 'notes', draft: false, prerelease: false, published_at: '2026-12-26T10:00:00Z', html_url: 'https://github.com/' + m[1], assets: [{ name: x[1], size: b.length, download_count: 9, digest: 'sha256:' + sha(b), browser_download_url: 'https://github.com' + path }] }]); }
  if (files.has(p)) return r.end(files.get(p)); r.statusCode = 404; r.end('no');
}).listen(P + 7998, '127.0.0.1', () => console.log('fake web ready'));
