// The menu list: a menu that only the online list knows, the first download, and what Home says for each kind of menu. node test/menus.test.mjs <exe> <empty folder> [picture folder]
import fs from 'node:fs'; import path from 'node:path'; import { start } from './start.mjs';
const [exe, dir, pics] = process.argv.slice(2), base = 52000, me = { ip: '127.0.0.1', consoles: [{ ip: '127.0.0.1', name: 'PS5-Test', firmware: '14.40' }] }, own = JSON.parse(fs.readFileSync(new URL('../ui/menus.json', import.meta.url)));
let ok = 0, bad = 0, a, p; const yes = (n, v) => { v ? ok++ : (bad++, console.log('FAIL', n)); }, sleep = t => new Promise(r => setTimeout(r, t));
const online = path.join(path.dirname(dir), path.basename(dir) + '-list.json'); fs.writeFileSync(online, JSON.stringify([...own, { ...own[1], slug: 'new-menu', name: 'Brand New Menu', short: 'New', mode: 'Story mode', repo: 'https://github.com/someone/new-menu', titleId: 'PPSA10001', when: 'open' }]));
const tab = async t => { await p.click(`#tabs [data-id=${t}]`); await sleep(400); }, home = async () => { await tab('home'); return (await p.locator('main').innerText()).replace(/\n+/g, ' | '); }, page = async i => { await tab('menus'); await p.locator('.poster').nth(i).click(); await sleep(300); return (await p.locator('main').innerText()).replace(/\n+/g, ' | '); };
const shot = n => pics && p.screenshot({ path: path.join(pics, n + '.jpg'), type: 'jpeg', quality: 82 }), check = async () => { await p.evaluate(async () => (await import('./console.js')).check()); await sleep(400); }, menus = () => p.evaluate(async () => (await import('./core.js')).S.menus.length);
const sent = async (id, n) => { for (let i = 0; i < 16; i++) { const l = (await a.ctl({})).sent; if (l.length >= n) return l.length === n && l[n - 1].id === id; await sleep(400); } return false; }, press = n => p.locator('main').getByRole('button', { name: n, exact: true }).first().click({ timeout: 5000 });
const sfo = v => { const o = { APP_VER: v, CATEGORY: 'gd', TITLE: 'Call of Duty: Black Ops III', TITLE_ID: 'CUSA02290' }; let k = Buffer.alloc(0), d = Buffer.alloc(0); const e = Object.keys(o).map(n => { const t = Buffer.from(o[n] + '\0'), x = Buffer.alloc(16); x.writeUInt16LE(k.length); x.writeUInt16LE(0x204, 2); x.writeUInt32LE(t.length, 4); x.writeUInt32LE(t.length, 8); x.writeUInt32LE(d.length, 12); k = Buffer.concat([k, Buffer.from(n + '\0')]); d = Buffer.concat([d, t]); return x; }), h = Buffer.alloc(20), at = 20 + 16 * e.length; h.write('\0PSF', 0, 'latin1'); h.writeUInt32LE(0x101, 4); h.writeUInt32LE(at, 8); h.writeUInt32LE(at + k.length, 12); h.writeUInt32LE(e.length, 16); const f = path.join(a.ps5, 'user/appmeta/CUSA02290/param.sfo'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.concat([h, ...e, k, d])); };
const open = async (settings, keep) => { a = await start({ exe, dir, base, keep, settings: { ...me, ...settings } }); p = a.page; p.setDefaultTimeout(5000); };

// Never asked GitHub anything: checking at start is off.
await open({ autoCheck: false });
try {
  sfo('01.00'); await a.ctl({ start: 'ftp' }); await a.ctl({ start: 'shell' }); await check(); await tab('games'); await sleep(900);
  let t = await page(1); yes('BO3 comes with the app', t.includes('Black Ops III Zombies Menu')); yes('no lines for the old app', !t.includes('First time only') && !t.includes('Home says') && t.includes('wait about a minute at the main menu')); yes('no early sending', !t.includes('Send when the game starts')); yes('asks for the main menu', t.includes('Open the game and wait at its main menu'));
  t = await home(); yes('closed: ' + t.slice(0, 160), t.includes('Start the game and wait about a minute at its main menu.') && !t.includes('while the game is closed') && !t.includes('Send the menu |')); await shot('home-closed');
  await press('Start the game'); await sleep(900); yes('started', (await a.ctl({})).said.includes('launch CUSA02290')); yes('nothing sent by itself', (await a.ctl({})).sent.length === 0);
  await a.ctl({ title: ['CUSA02290', 'Call of Duty: Black Ops III'] }); await check(); t = await home(); yes('running: ' + t.slice(0, 160), t.includes('Black Ops III is running') && t.includes('Wait about a minute at its main menu') && !t.includes('Close it before')); await shot('home-running');
  await a.web('off=1'); await press('Send the BO3 Zombies menu'); yes('no internet is explained', await p.getByText('The internet could not be reached').first().waitFor({ timeout: 6000 }).then(() => true, () => false)); yes('and nothing was sent', (await a.ctl({})).sent.length === 0); await a.web('off=0');
  await press('Send the BO3 Zombies menu'); yes('first press sends', await sent('XS-BO3-Zombies-PS5', 1)); await press('Send the BO3 Zombies menu'); yes('second one too', await sent('XS-BO3-Zombies-PS5', 2));
  t = await page(1); yes('all four right', await p.locator('.checks li.yes').count() === 4 && t.includes('Send at its main menu, not in a match.'));
  await a.ctl({ title: null }); await check(); await page(0); t = await home(); yes('GTA 6 as before', t.includes('The menu can follow by itself.') && t.includes('Send when the game starts')); await page(2); t = await home(); yes('BO2 as before', t.includes('Send it while the game is closed, then start the game.') && t.includes('Send the menu')); await a.ctl({ title: ['PPSA34502', 'Call of Duty: Black Ops II'] }); await check(); t = await home(); yes('BO2 running as before', t.includes('Close it before you send this menu.'));
  // GTA 6 was tested with two copies of the game.
  const two = await p.evaluate(async () => {
    const { S } = await import('./core.js'), d = await import('./data.js'), m = S.menus.find(m => m.slug === 'xs-gta6-ps5'), was = [S.status, S.games], out = {};
    const look = (fw, games, titleId = null) => { S.status = { ...was[0], online: true, detail: true, firmware: fw, titleId }; S.games = new Map(games.map(([id, version]) => [id, { id, version, title: 'Grand Theft Auto VI' }])); const f = d.fit(m); return [f.map(x => x.ok), f.map(x => x.ok == null ? x.un : x.ok ? x.yes : x.no).join(' | '), m.titleId]; };
    out.mine = look('14.40', [['PPSA01547', '01.003.001']]); out.other = look('14.42', [['PPSA38500', '01.002.001']]); out.wrong = look('14.40', [['PPSA38500', '01.002.001']]); out.both = look('14.42', [['PPSA01547', '01.003.001'], ['PPSA38500', '01.002.001']], 'PPSA38500'); out.open = look('14.42', []); out.none = look('14.42', [['PPSA00001', '01.000.000']]);
    [S.status, S.games] = was; d.settle(); out.back = m.titleId; return out;
  });
  const t3 = o => o[0].slice(0, 3).join(); yes('first copy: ' + two.mine[1], t3(two.mine) === 'true,true,true' && two.mine[2] === 'PPSA01547'); yes('second copy: ' + two.other[1], t3(two.other) === 'true,true,true' && two.other[2] === 'PPSA38500'); yes('its firmware counts: ' + two.wrong[1], t3(two.wrong) === 'false,true,true' && two.wrong[1].includes('tested on 14.42 only'));
  yes('the running one counts: ' + two.both[1], two.both[0].join() === 'true,true,true,true' && two.both[2] === 'PPSA38500'); yes('not known yet: ' + two.open[1], t3(two.open) === 'true,,' && two.open[1].includes('PPSA01547 or PPSA38500')); yes('neither: ' + two.none[1], two.none[0][1] === false && two.none[1].includes('PPSA01547 or PPSA38500')); yes('back to the first', two.back === 'PPSA01547');
  yes('no errors: ' + a.errs.join(' | '), a.errs.length === 0);
} finally { await a.stop(); } await sleep(700);

// The first start after v1.0.0: its list is an older one. Then the online list names a menu that this app does not know.
fs.rmSync(path.join(a.home, 'web'), { recursive: true, force: true }); fs.mkdirSync(path.join(a.home, 'web'), { recursive: true }); fs.writeFileSync(path.join(a.home, 'web/menus.json'), JSON.stringify({ etag: null, body: own.filter(m => m.slug !== 'xs-bo3-zombies-ps5') }));
fs.rmSync(path.join(a.home, 'payloads'), { recursive: true, force: true }); fs.rmSync(path.join(a.home, 'library.json'), { force: true }); const sf = path.join(a.home, 'settings.json'), st = JSON.parse(fs.readFileSync(sf)); fs.writeFileSync(sf, JSON.stringify({ ...st, autoCheck: true, background: 'auto' }));
await open({}, true);
try {
  await sleep(1500); yes('the old list hides nothing', await menus() === own.length); await a.ctl({ start: 'ftp' }); await a.ctl({ start: 'shell' }); await a.ctl({ title: ['PPSA10001', 'Example Racer'] }); await check();
  await a.web('list=' + encodeURIComponent(online)); await tab('home'); await p.getByRole('button', { name: 'Check for updates' }).first().click(); await p.getByText('Checked for updates.').first().waitFor({ timeout: 9000 }); yes('checking reads the list again', await menus() === own.length + 1);
} finally { await a.stop(); } await sleep(700);
fs.rmSync(path.join(a.home, 'web/gh-someone~new-menu.json'), { force: true }); await open({}, true);
try {
  await sleep(2000); yes('five menus', await menus() === own.length + 1); await a.ctl({ start: 'ftp' }); await a.ctl({ start: 'shell' }); await a.ctl({ title: ['PPSA10001', 'Example Racer'] }); await check(); const t = await page(own.length); yes('its version is known at start', t.includes('Newest: v3')); const n = (await a.ctl({})).sent.length;
  await p.locator('.acts button').first().click(); const any = p.locator('dialog[open]').getByRole('button', { name: 'Send anyway' }); await any.click({ timeout: 1500 }).catch(() => { }); yes('first press sends the new one', await sent('new-menu', n + 1)); yes('no errors: ' + a.errs.join(' | '), a.errs.length === 0);
} finally { await a.stop(); fs.rmSync(online, { force: true }); }
console.log(`${ok} right, ${bad} wrong`); process.exitCode = bad ? 1 : 0;
