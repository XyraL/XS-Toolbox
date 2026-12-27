// A pretend Payload Manager: the same requests, answers and refusals as the real one (version 0.6.6), over a folder on the PC.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), slug = f => f.replace(/\.(elf|bin)$/i, '').replace(/[_\-. ]v?\d.*$/i, '').replace(/[-_. ]ps[45]$/i, '').toLowerCase();
export function manager(root, st, port, socks) {
  const base = path.join(root, 'data/pldmgr'), pay = path.join(base, 'payloads'), cfg = path.join(base, 'config.json'), read = f => JSON.parse(fs.readFileSync(f, 'utf8')); fs.mkdirSync(pay, { recursive: true });
  const conf = () => fs.existsSync(cfg) ? read(cfg) : { AUTOLOAD_ENABLED: true, AUTOLOAD_LIST: '', AUTOLOAD_DELAY: 10 };
  const slots = () => ['repo', 'local'].flatMap(k => { const d = path.join(pay, k); return fs.existsSync(d) ? fs.readdirSync(d).map(n => ({ ...read(path.join(d, n, 'meta.json')), slot: `${k}/${n}`, kind: k, dir: path.join(d, n), path: `/data/pldmgr/payloads/${k}/${n}/${read(path.join(d, n, 'meta.json')).filename}` })) : []; });
  const s = http.createServer((q, r) => {
    const b = []; q.on('data', d => b.push(d)); q.on('end', () => {
      const u = new URL(q.url, 'http://x'), p = decodeURIComponent(u.pathname), a = u.searchParams, body = Buffer.concat(b), json = (o, c = 200) => { r.statusCode = c; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); }, text = (t, c = 200) => { r.statusCode = c; r.end(t); };
      if (q.method === 'POST' && q.headers['x-pldmgr-request'] !== '1') return json({ ok: false, error: 'forbidden', message: 'Missing header' }, 403); if (q.method === 'POST') (st.asked ??= []).push(p + u.search);
      if (p === '/') return text('<title>Payload Manager</title><h1>Payload Manager</h1>'); if (p === '/version') return text('0.6.6');
      if (st.mgrOld) return p === '/list_payloads' ? json({ payloads: ['/data/pldmgr/a.elf'], meta: {} }) : p === '/get_config' ? json(conf()) : text('Not found', 404);
      if (p === '/api/v1/info') return json({ ok: true, version: '0.6.6', api: 1, enabled: !st.mgrNoApi }); if (p.startsWith('/api/') && st.mgrNoApi) return json({ ok: false, error: 'api_disabled', message: 'off' }, 403);
      if (p === '/list_payloads') return json({ self: { id: 'pldmgr', running_version: '0.6.6', pending_version: '' }, items: slots().map(({ dir, ...x }) => x), usb: ['/mnt/usb0/loose.elf'], payloads: [], legacy_paths: {} });
      if (p === '/get_config') return json({ ...conf(), LAST_REPOSITORY_UPDATE: 0, FAVORITES: '' });
      if (p === '/set_config' && q.method === 'POST') { let o; try { o = JSON.parse(body); } catch { return text('bad', 400); } if (typeof o.AUTOLOAD_LIST !== 'string' || typeof o.AUTOLOAD_ENABLED !== 'boolean' || !Number.isInteger(o.AUTOLOAD_DELAY)) return text('bad', 400); fs.writeFileSync(cfg, JSON.stringify({ ...conf(), ...o })); return text('OK'); }
      if (p === '/manage:check') { const x = slots().find(x => x.slot === 'local/' + slug(a.get('filename'))); return json({ status: 'ok', key: slug(a.get('filename')), folder_exists: !!x, file_exists: !!x, existing: x ? { slot: x.slot, filename: x.filename } : null }); }
      if (p === '/manage:upload') { const n = a.get('filename'), d = path.join(pay, 'local', slug(n)), there = fs.existsSync(d); if (/pldmgr/i.test(n) || (there && a.get('mode') !== 'replace')) return text('no', 500); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, n), body); fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ filename: n, origin: 'web_upload' })); return text('OK'); }
      if (p === '/manage:delete') { const x = slots().find(x => x.slot === a.get('slot')); if (!x) return text('no', 500); fs.rmSync(x.dir, { recursive: true }); return text('OK'); }
      if (p.startsWith('/loadpayload:')) { const x = slots().find(x => x.slot === p.slice(13)); if (!x) return text('Invalid payload name\n', 400); st.sent.push({ from: 'manager', sha: sha(fs.readFileSync(path.join(x.dir, x.filename))) }); return text('OK'); }
      if (p === '/processes_list') return json({ processes: [{ pid: 77, name: 'SceShellCore', memory: 300, is_daemon: false }, ...(st.runs ?? []).map(([pid, name]) => ({ pid, name, memory: 12.5, is_daemon: true }))] });
      if (p === '/process_kill') { st.runs = (st.runs ?? []).filter(x => x[0] !== +a.get('pid')); return json({ ok: true, message: 'Killed' }); }
      if (p === '/api/v1/status') { const l = slots().filter(x => x.id === a.get('id')); return json({ ok: true, id: a.get('id'), installed: l.length > 0, slots: l.map(x => ({ slot: x.slot, kind: x.kind, installed_version: x.version, latest_version: st.mgrNew?.[x.id] ?? x.version, update_available: !!st.mgrNew?.[x.id] && st.mgrNew[x.id] !== x.version, updatable: true, stale: false })) }); }
      if (p === '/api/v1/update') { const x = slots().find(x => x.slot === a.get('slot')); if (!x) return json({ ok: false, error: 'not_installed', message: 'Payload is not installed' }, 404); const v = st.mgrNew?.[x.id]; if (!v || v === x.version) return json({ ok: true, updated: false, slot: x.slot, version: x.version }); const { slot, kind, dir, path: _, ...m } = x; fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ ...m, version: v })); return json({ ok: true, updated: true, slot, previous_version: x.version, version: v }); }
      text('Not found', 404);
    });
  }); s.on('connection', c => { socks.add(c); c.on('close', () => socks.delete(c)); }); s.listen(port, '127.0.0.1'); return s;
}
/** Puts something in it, as if it was downloaded there. */
export function stock(root, kind, name, meta, data) { const d = path.join(root, 'data/pldmgr/payloads', kind, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, meta.filename), data); fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify(meta)); }
