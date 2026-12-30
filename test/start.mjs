// Starts the pretend PS5, the pretend internet and the real app, and hands back its page.
import { spawn } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs'; import { createRequire } from 'node:module'; import { world } from './world.mjs';
const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright');
export async function start({ exe, dir, base = 0, settings = {}, args = [], keep, online }) {
  const ps5 = path.join(dir, 'ps5'), home = path.join(dir, 'home'); if (!keep) { fs.rmSync(dir, { recursive: true, force: true }); world(ps5); fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ ports: { loader: base + 9021, ftp: base + 2121, klog: base + 3232, shell: base + 2323, helper: base + 9855, manager: base + 8084, themes: base + 4444 }, ...settings })); }
  const env = { ...process.env, FAKE_BASE: String(base) }, kids = []; const run = (f, ...a) => new Promise((ok, no) => { const k = spawn(process.execPath, [path.join(import.meta.dirname, f), ...a], { env, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(k); k.stdout.once('data', ok); k.stderr.on('data', d => { console.error(f, String(d)); no(new Error(f)); }); });
  await Promise.all([run('fake-ps5.mjs', ps5), run('fake-web.mjs')]); const dbg = base + 9333;
  const app = spawn(exe, args, { env: { ...env, XYRAL_TOOLBOX_HOME: home, XYRAL_TOOLBOX_HOLD: process.env.HOLD ?? '5500', XYRAL_TOOLBOX_SCAN: '127.0.0.1', XYRAL_TOOLBOX_DDP: String(base + 9302), XYRAL_TOOLBOX_WEB: online ? '' : `http://127.0.0.1:${base + 7998}`, XYRAL_TOOLBOX_DISCORD: `xyral-test-${base}-`, XYRAL_TOOLBOX_DEBUG: String(dbg) } }); kids.push(app);
  let b; for (let i = 0; i < 40 && !b; i++) { await new Promise(r => setTimeout(r, 250)); b = await chromium.connectOverCDP(`http://127.0.0.1:${dbg}`).catch(() => null); } if (!b) { kids.forEach(k => k.kill()); throw new Error('the app did not start'); }
  const page = b.contexts()[0].pages()[0], errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text())); await page.waitForSelector('body.awake', { timeout: 15000 }).catch(e => { kids.forEach(k => k.kill()); throw e; });
  if (process.env.CLEAN) await page.addStyleTag({ content: '#toasts { opacity: 0 !important; }' }); // pictures for the README, without messages
  const ctl = o => fetch(`http://127.0.0.1:${base + 7999}`, { method: 'POST', body: JSON.stringify(o) }).then(r => r.json()), web = q => fetch(`http://127.0.0.1:${base + 7998}/set?${q}`);
  return { page, errs, ctl, web, ps5, home, ctx: b.contexts()[0], stop: async () => { await b.close().catch(() => { }); await ctl({ start: 'nohelper' }).catch(() => { }); kids.forEach(k => k.kill()); } };
}
