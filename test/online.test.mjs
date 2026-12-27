// Asks the real GitHub for the lists and a few files, and checks their fingerprints. Nothing is sent to a PS5.
import fs from 'node:fs'; import crypto from 'node:crypto'; import { start } from './start.mjs';
const [exe, dir] = process.argv.slice(2), a = await start({ exe, dir, base: 26000, online: true, settings: { ip: '127.0.0.1', consoles: [{ ip: '127.0.0.1' }] } }); let bad = 0;
try {
  await a.page.waitForTimeout(3000);
  const r = await a.page.evaluate(async () => { const d = await import('./data.js'), c = await import('./console.js'), { S } = await import('./core.js'); await d.refresh(true); const all = d.allItems(), out = { all: all.length, community: d.community().length, noLink: all.filter(i => !i.url).map(i => i.id), noPrint: all.filter(i => i.url && !i.sha256).map(i => i.id), got: {} };
    for (const id of ['ftpsrv', 'klogsrv', 'ps5homescreenmanager']) { try { await c.download(d.byId(id)); out.got[id] = S.lib[id]; } catch (e) { out.got[id] = e.message; } }
    for (const m of S.menus) { const it = d.menuItem(m); try { await c.download(it); out.got[it.id] = S.lib[it.id]; } catch (e) { out.got[it.id] = e.message; } } return out; });
  for (const [k, g] of Object.entries(r.got)) { const good = g.path && g.checked && fs.readFileSync(g.path).readUInt32LE(0) === 0x464c457f && crypto.createHash('sha256').update(fs.readFileSync(g.path)).digest('hex') === g.sha256; if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', k, g.version ?? g, g.sha256?.slice(0, 12) ?? ''); }
  console.log(JSON.stringify({ ...r, got: undefined })); console.log('errors', a.errs);
} finally { await a.stop(); } process.exitCode = bad ? 1 : 0;
