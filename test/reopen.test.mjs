// Ends the app in the middle of a copy, each way, opens it again and continues. node test/reopen.test.mjs <exe> <empty folder>
import fs from 'node:fs'; import path from 'node:path'; import { start } from './start.mjs';
const [exe, dir] = process.argv.slice(2), o = { exe, dir, base: 16000, settings: { ip: '127.0.0.1', consoles: [{ ip: '127.0.0.1', name: 'PS5-Test' }] } }; let ok = 0, bad = 0, a; const yes = (n, v) => { v ? ok++ : (bad++, console.log('FAIL', n)); };
const call = (c, x = {}) => a.page.evaluate(async ([c, x]) => (await import('./core.js')).call(c, x), [c, x]), until = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await new Promise(r => setTimeout(r, 80)); } return false; };
const b = Buffer.alloc(30e6); for (let i = 0, x = 3; i < b.length; i += 4) { x = Math.imul(x, 1103515245) + 12345 | 0; b.writeInt32LE(x, i); }
try {
  a = await start(o); const pc = path.join(dir, 'pc'), src = path.join(pc, 'movie.dat'); fs.mkdirSync(path.join(pc, 'in'), { recursive: true }); fs.writeFileSync(src, b); fs.writeFileSync(path.join(a.ps5, 'data/rnd.dat'), b);
  for (const up of [true, false]) {
    await a.ctl({ start: 'ftp', slow: true }); await a.page.waitForTimeout(200); const id = await call('copy', up ? { up, to: '/data', paths: [src] } : { up, to: path.join(pc, 'in'), items: [{ path: '/data/rnd.dat', dir: false }] });
    await until(async () => (await call('copies')).find(j => j.id === id).done > 9e6); await a.stop(); await new Promise(r => setTimeout(r, 800)); a = await start({ ...o, keep: true }); await a.ctl({ start: 'ftp', rests: [] });
    const j = (await call('copies')).find(j => j.id === id); yes('it is still in the list, paused', j?.state === 'paused'); yes('says why', await a.page.locator('#copybar').getByText('It stopped when the app was closed.').isVisible());
    await a.page.locator('#copybar').getByRole('button', { name: 'Continue' }).click(); yes('finishes', await until(async () => (await call('copies')).find(j => j.id === id)?.state === 'done'));
    yes('went on, not from the start', (await a.ctl({})).rests[0] > 1e6); yes('the same file', fs.readFileSync(up ? path.join(a.ps5, 'data/movie.dat') : path.join(pc, 'in/rnd.dat')).equals(b));
  }
} catch (e) { bad++; console.log('STOPPED', e.stack); } finally { await a?.stop(); }
console.log(`${ok} right, ${bad} wrong`); process.exitCode = bad ? 1 : 0;
