// Payloads that live on the PS5: which ones, which version, what runs, and what starts by itself after the jailbreak.
import { fill, S, call, on, tell, h, btn, ibtn, icon, toast, dialog, confirm, job, size, day, set, run } from './core.js';
import { send, have, stale, download, panel, port, needFtp, warnFw, firmware, check } from './console.js';
import { allItems, community, byId, newer } from './data.js';

const MGR = 'manager', LDR = 'elfldr', PM = 'ps5-payload-manager';
const drafts = new Map(); let at = null, reading = null, read = 0, failed = null;

// ── Which payload is this file? ──

const plain = n => n.toLowerCase().replace(/\.(elf|bin)$/, '').replace(/[-_ .]v?\d+(\.\d+)+[\w.-]*$|[-_ .]v\d+\w*$/, '').replace(/[-_ .](ps5|prospero)$/, '').replace(/[-_ .]/g, '');
const inName = n => n.match(/[-_ .]v?(\d+(?:\.\d+)+[\w.]*?)(?:[-_]ps5)?\.(?:elf|bin)$/i)?.[1];
/** A name without its version, so that the start-up list stays right after an update. */
const tidy = n => n.replace(/[-_ .]v?\d+(\.\d+)+[\w.-]*?(?=\.(elf|bin)$)|[-_ .]v\d+\w*(?=\.(elf|bin)$)/i, '').replace(/[#,\\/]/g, '-').replace(/^[!@\s.]+/, '');
/** Payloads that this file could be. Many projects call theirs the same (kstuff.elf), so one made for exactly this firmware comes before the others. */
function like(file, all) { const n = plain(file), o = new Map(); for (const i of [...allItems(), ...community()]) if ((i.file && plain(i.file) === n) || i.id.replace(/-/g, '') === n) o.set(i.id, i); const l = [...o.values()], f = firmware()?.split('.')[0], mine = f && !all ? l.filter(i => i.fw === f) : []; return mine.length ? mine : l; }

/** Its fingerprint tells for sure. The name is only a guess, and says nothing when more than one payload uses it. */
export function who(x) {
  const k = x.sha && S.known[x.sha]; if (k) { const it = byId(k[0]); return { it, name: it?.name ?? x.name ?? k[0], version: k[1], sure: true }; }
  const l = like(x.file), it = l.length === 1 ? l[0] : null; return { it, name: x.name ?? x.file, guess: it?.name, version: x.version || inName(x.file) || null, sure: false };
}
/** The version it could be updated to, or null. Never an older one. */
function up(x) {
  if (x.repo) { const n = S.boot.newer?.get(x.key); return n?.update ? n.latest ?? 'new' : null; }
  const w = who(x); if (!w.sure || !w.it?.sha256 || !w.it.url || x.sha === w.it.sha256.toLowerCase() || newer(w.version, w.it.version)) return null; return w.it.version ?? 'new';
}
const label = x => { const w = who(x); return w.version ? `${w.name} ${w.version}` : w.name; };

// ── The places ──

const placeName = d => { const m = d.match(/^\/(?:mnt\/usb(\d)|data)\/ps5_autoloader(?:_(\w+))?$/); return (m[1] != null ? `USB ${m[1]}` : 'PS5 storage') + (m[2] ? `, only for ${m[2]}` : ''); };
function places() {
  const b = S.boot; if (!b) return []; const o = (b.folders ?? []).map(f => ({ id: f.dir, name: placeName(f.dir), dir: f.dir, items: f.items, text: f.text, problem: f.problem, own: /_\w+$/.test(f.dir.replace('ps5_autoloader', '')) }));
  if (b.mgr?.items) o.push({ id: MGR, name: 'Payload Manager', items: b.mgr.items, text: b.mgr.list.split(',').filter(Boolean).join('\n'), enabled: b.mgr.enabled, delay: b.mgr.delay });
  // The first list that is there wins, and USB comes before the storage of the PS5.
  const l = o.filter(p => p.dir && !p.own && p.text != null); if (l[0]) l[0].first = true; return o;
}
export const updates = () => places().flatMap(p => p.items.filter(up).map(x => ({ p, x })));
const inList = (p, x) => rowsOf(p.text ?? '').findIndex(r => r.k === 'file' && r.name === (x.key ?? x.file)) >= 0;

export async function scan() {
  if (!S.settings.ip) return; const ip = S.settings.ip;
  return reading ??= (async () => {
    read = Date.now(); failed = null; try { const b = await call('boot'); if (ip !== S.settings.ip) return; b.newer = S.boot?.ip === ip ? S.boot.newer : null; S.boot = { ...b, ip }; read = Date.now(); for (const [k, d] of drafts) if (!dirty(d)) drafts.delete(k); tell('boot'); later(ip); } catch (e) { failed = e.message; throw e; } finally { reading = null; tell('boot'); }
  })();
}
/** What takes longer: old versions are looked up on GitHub, and Payload Manager looks for updates itself. */
async function later(ip) {
  runs().catch(() => { });
  const b = S.boot, ids = b.mgr?.api ? [...new Set(b.mgr.items.filter(x => x.repo && x.id).map(x => x.id))] : [];
  const l = ids.length ? await call('mgrNewer', { ids }).catch(() => null) : null; if (S.boot?.ip === ip && l) { S.boot.newer = new Map(l.map(x => [x.key, x])); tell('boot'); }
  const add = {}; let n = 0;
  for (const x of places().flatMap(p => p.items)) {
    if (x.repo || !x.sha || S.known[x.sha] || asked.has(x.sha)) continue; asked.add(x.sha);
    for (const it of like(x.file, true).slice(0, 6)) { const repo = it.source?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)/)?.[1]; if (!repo || n++ > 14) continue; const v = await call('version', { repo, sha: x.sha }).catch(() => null); if (v) { add[x.sha] = [it.id, v]; break; } }
  }
  if (Object.keys(add).length) { Object.assign(S.known, add); await call('known', { add }); tell('boot'); }
}
const asked = new Set();
async function runs() { const l = await call('bootRuns'); if (S.boot) { S.boot.runs = l; tell('boot'); } }

// ── Doing things ──

const clean = p => { const d = drafts.get(p.id); if (d && dirty(d)) throw new Error('Save or undo your changes to the start-up list first.'); };
async function putIn(p, x, it) {
  if (!have(it) || stale(it) || it.sha256 && have(it).sha256 !== it.sha256.toLowerCase()) await download(it);
  await job(`Updating ${it.name}`, 'bootPut', { id: it.id, name: x.file, ...(p.dir ? { dir: p.dir, was: label(x) } : { key: x.key }) });
}
async function update(p, x, quiet) {
  const w = who(x), to = up(x);
  if (x.repo) await job(`Updating ${x.name ?? x.file}`, 'mgrUpdate', { key: x.key }); else await putIn(p, x, w.it);
  if (quiet) return; await scan(); toast(`${x.repo ? x.name ?? w.name : w.name} is updated${to === 'new' ? '' : ' to ' + to}. The one that runs now stays until you start the new one.`, 'ok', ['Start it now', () => startIt(p, x)]);
}
async function updateAll() { const l = updates(); let n = 0; try { for (const { p, x } of l) { await update(p, x, true); n++; } } finally { await scan(); } toast(`${n} ${n === 1 ? 'payload is' : 'payloads are'} updated. They are used from the next start on.`); }
async function startIt(p, x) {
  const w = who(x), bad = w.it && warnFw(w.it); if (bad && !await confirm('Wrong firmware', bad, 'Start anyway', true)) return;
  await job(`Starting ${w.name}`, 'bootRun', { key: x.key, path: x.path, label: w.name }); toast(`${w.name} was started.`); setTimeout(() => { runs().catch(() => { }); check(); }, 1800);
}
async function remove(p, x) {
  clean(p); const w = who(x), listed = inList(p, x), key = x.key ?? x.file;
  if (!await confirm(`Remove ${w.name}?`, h('div', h('p', `It is deleted from ${p.dir ? p.name : 'Payload Manager'}. If it is running, it goes on until the PS5 restarts.`), listed && h('p', 'It starts by itself now, so it is taken out of the start-up list too.'), w.it?.id === LDR && h('p', 'Without the ELF loader, this app cannot send anything after the next start.')), 'Remove', true)) return;
  if (listed) await store(p, { rows: rowsOf(p.text).filter(r => !(r.k === 'file' && r.name === key)), enabled: p.enabled, delay: p.delay, base: p.text });
  await call('bootDrop', { key: x.key, path: x.path, was: label(x) }); await scan();
  toast(`${w.name} is removed.`, 'ok', p.dir && x.sha ? ['Put it back', async () => { await call('bootBack', { path: x.path, sha: x.sha, was: label(x) }); await scan(); toast(listed ? `${w.name} is back. Add it to the start-up list again if it should start by itself.` : `${w.name} is back.`); }] : undefined);
}
async function end(r) {
  if (!await confirm(`End ${r.name}?`, 'The payload stops until you start it again. Ending the ELF loader, or one that keeps the jailbreak alive, can mean you have to jailbreak again.', 'End it', true)) return;
  await call('bootEnd', { pid: r.pid, name: r.name }); toast(`${r.name} was ended.`); await runs(); check();
}

function details(p, x) {
  const w = who(x), old = p.dir ? (S.boot.kept ?? []).filter(k => k.path === x.path && k.sha !== x.sha).reverse() : [], other = w.it && !x.repo && !up(x) && x.sha !== w.it.sha256?.toLowerCase() ? w.it : null; let d;
  const back = async k => { await call('bootBack', { path: x.path, sha: k.sha, was: label(x) }); d.done(true); await scan(); toast(`${k.label ?? 'The older one'} is back.`); };
  return dialog(w.name, h('div', w.it?.desc && h('p', w.it.desc), !w.sure && !x.repo && h('p.note', like(x.file).length > 1 ? 'More than one payload uses this file name, and this version is not a published one this app knows. So it cannot tell which it is.' : 'This exact file is not one of the published versions this app knows. It can be your own build, or an old one.'),
    h('dl.facts', h('dt', 'Version'), h('dd.mono', w.version ? w.version + (w.sure || x.repo ? '' : ', by its name') : 'not known'), h('dt', 'Newest'), h('dd.mono', S.boot.newer?.get(x.key)?.latest ?? w.it?.version ?? 'not known'), h('dt', 'File'), h('dd.mono.wrap', x.path ?? x.file), x.size > 0 && [h('dt', 'Size'), h('dd', size(x.size))], x.from && [h('dt', 'Comes from'), h('dd', x.from)], h('dt', 'Fingerprint'), h('dd.mono.wrap', x.sha ?? 'not known')),
    old.length > 0 && h('div', h('h3', 'Versions from before'), h('div.list', old.map(k => h('div.li', h('div.grow', h('b', k.label ?? 'Older version'), h('small', `replaced ${day(k.date)}`)), btn('Go back to it', () => back(k)))))),
    h('div.row', w.it?.source && btn('Project page', () => call('url', { url: w.it.source }), { icon: 'link' }), other?.url && btn(`Replace with ${other.version ?? 'the newest'}`, async () => { if (!await confirm(`Replace ${x.file}?`, `${other.name} ${other.version ?? ''} takes its place.`, 'Replace')) return; await putIn(p, x, other); d.done(true); await scan(); toast(`${other.name} is in its place now.`); }, { icon: 'down' }))), [['Close']], { ready: q => { d = q; } });
}

/** Puts a payload on the PS5, from the list or from a file. */
export async function keep(it) {
  if (!S.settings.ip) throw new Error('Pick your PS5 first, at the top right.'); if (!S.boot || S.boot.ip !== S.settings.ip) await scan();
  const l = places().filter(p => !(p.id === MGR && it.id === PM)), roots = [...(S.boot.usb ?? []), ...(S.boot.folders ? ['/data'] : [])].map(r => r + '/ps5_autoloader').filter(d => !l.some(p => p.dir === d)).map(d => ({ id: d, dir: d, name: placeName(d), items: [], text: null, fresh: true })), all = [...l, ...roots];
  if (!all.length) throw new Error('Start the file server or Payload Manager on the PS5 first.');
  const same = p => p.items.find(x => who(x).sure && it.id ? who(x).it?.id === it.id : plain(x.file) === plain(it.file ?? it.name)), fits = (p, n) => p.items.some(x => x.file === n) ? `${it.id ?? 'my-' + tidy(it.name)}.elf` : n, start = h('input', { type: 'checkbox', checked: false });
  let pick = all.find(p => p.id === at) ?? all.find(p => p.first) ?? all.find(p => p.id === MGR) ?? all.find(p => p.dir === '/data/ps5_autoloader') ?? all[0]; const box = h('div.picks');
  const draw = () => fill(box, all.map(p => h('div.pick', { class: p === pick ? 'on' : '' }, h('button.pickgo', { type: 'button', 'aria-pressed': String(p === pick), onclick: () => { pick = p; draw(); } }, h('b', p.name), h('span', same(p) ? `replaces ${label(same(p))}` : p.fresh ? 'makes a new folder for the autoloader' : p.id === MGR ? 'keeps it in Payload Manager' : p.first ? 'the list the autoloader uses now' : 'a folder of the autoloader'))))); draw();
  if (await dialog(`Put ${it.name} on the PS5`, h('div', h('p', 'It stays there after a restart. Where should it go?'), box, h('label.flag', start, h('span', h('b', 'Start it by itself after the jailbreak'), h('small', 'It goes to the end of the start-up list. You can look at the order before it is saved.')))), [['Cancel', false], ['Put it there', true, 'main']]) !== true) return;
  const p = pick, bad = it.group && warnFw(it), x = same(p); if (bad && !await confirm('Wrong firmware', bad, 'Put it there anyway', true)) return;
  if (it.group === 'all' && !have(it) && !await confirm(`Use ${it.name}?`, `This one comes from the community list. ${it.by} made it, and nobody here has tried it. It gets full control of your PS5, like every payload.`, 'Download and use')) return;
  if (x?.repo) { if (up(x)) await update(p, x, true); else toast(`${it.name} is already in Payload Manager.`); }
  else if (it.path) await job(`Copying ${it.name}`, 'bootPut', { path: it.path, name: x?.file ?? fits(p, tidy(it.file ?? it.name)), ...(p.dir ? { dir: p.dir, was: x && label(x) } : { key: x?.key }) });
  else await putIn(p, x ?? { file: fits(p, tidy(it.file ?? it.id + '.elf')), sha: null }, it);
  await scan(); const q = places().find(y => y.id === p.id), n = q && same(q);
  if (start.checked && n && !inList(q, n)) { const d = draft(q); if (!d.rows.some(r => r.name === (n.key ?? n.file))) d.rows.push({ k: 'file', name: n.key ?? n.file }); at = q.id; tell('go', ['payloads', 'boot']); toast(`${it.name} is on the PS5 and at the end of the list. Save the list to finish.`); }
  else if (!x?.repo) toast(`${it.name} is on the PS5 now, in ${p.name}.`);
}
const fromFile = async () => { const [f] = await call('pick', { filter: 'Payloads|*.elf;*.bin|All files|*.*', title: 'Choose a payload' }); if (!f) return; const i = await call('inspect', { path: f }); if (!i.ok) throw new Error(i.note ?? 'That is not a PS5 payload.'); const n = i.name.replace(/\.(elf|bin)$/i, ''); await keep({ path: f, name: n, file: i.name }); };

// ── What is on the PS5 ──

const nth = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const isRun = x => (S.boot.runs ?? []).some(r => r.name.length > 3 && (plain(r.name) === plain(x.file) || r.name.length >= 19 && x.file.startsWith(r.name)));
const fileRow = p => x => {
  const w = who(x), to = up(x), n = rowsOf(p.text ?? '').filter(r => r.k === 'file').findIndex(r => r.name === (x.key ?? x.file)) + 1, live = isRun(x), pg = w.it?.panel;
  return h('article.pay', { class: to ? 'stale' : '' }, h('i.lamp', { title: live ? 'Running' : '' , class: live ? 'lit' : '' }), h('div.grow', h('h3', x.repo ? x.name ?? w.name : w.name),
    h('p.meta', (x.version && x.repo) || w.version ? h('span.mono', `${x.repo ? x.version ?? w.version : w.version}${to ? ` → ${to === 'new' ? 'new build' : to}` : ''}`) : 'version not known', w.name !== x.file && h('span.mono', x.file), w.guess && !x.repo && `looks like ${w.guess}`, n > 0 && `starts ${nth(n)}${p.id === MGR && !p.enabled ? ' (switched off)' : ''}`, live && 'running', w.it && warnFw(w.it) && h('span.badfw', warnFw(w.it)))),
    h('div.row', to && btn('Update', () => update(p, x), { icon: 'down', kind: 'main' }), pg && live && btn('Page', () => panel(w.it), { icon: 'link' }), btn('Start', () => startIt(p, x), { icon: 'play' }), ibtn('trash', `Remove ${w.name}`, () => remove(p, x)), ibtn('q', 'Details', () => details(p, x))));
};

const top = (el, title, sub, ...right) => fill(el, h('div', h('h1', title), h('p', sub)), ...right);
const wait = () => h('div.empty', h('h3', 'Reading the PS5'), h('p', 'The first time takes a little longer, because every payload is looked at.'));
/** What to show when nothing is known yet, or null. */
function missing() {
  if (!S.settings.ip || (!S.boot && !S.status?.ftp && !reading && !failed)) return needFtp('the payloads on your PS5'); if (S.boot?.ip !== S.settings.ip) return failed && !reading ? h('div.empty', h('h3', 'The PS5 could not be read'), h('p', failed), h('div.row', btn('Try again', scan, { kind: 'main', icon: 'refresh' }))) : wait();
  return !S.boot.folders && !S.boot.mgr ? needFtp('the payloads on your PS5') ?? wait() : null;
}
const again = () => ibtn('refresh', 'Read again', () => scan().then(() => toast('Read again.')));

export function drawOn(head, list) {
  const no = missing(), ps = places(), ups = no ? [] : updates(), n = ps.reduce((a, p) => a + p.items.length, 0), b = S.boot;
  top(head, 'On your PS5', no ? 'Payloads that stay on the console' : `${n} ${n === 1 ? 'payload' : 'payloads'}, ${ups.length ? `${ups.length} with an update` : 'nothing newer known'}`, ups.length > 1 && btn(`Update all ${ups.length}`, updateAll, { kind: 'main', icon: 'down' }), !no && btn('Add a file', fromFile, { icon: 'plus' }), again());
  if (no) return fill(list, no); const pm = b.mgr && byId(PM), behind = pm?.version && newer(pm.version, b.mgr.version);
  const live = (b.runs ?? []).map(r => { const l = new Set([...ps.flatMap(p => p.items).filter(x => who(x).it && plain(x.file) === plain(r.name)).map(x => who(x).it), ...like(r.name)].map(i => i.id)), mine = ps.flatMap(p => p.items).map(x => plain(x.file) === plain(r.name) ? who(x).it?.id : null).filter(Boolean), w = l.size === 1 || new Set(mine).size === 1 ? byId(mine[0] ?? [...l][0]) : null; return h('div.li.up', h('i.lamp'), h('div.grow', h('b', w?.name ?? r.name), h('small.mono', [w && r.name, `${Math.round(r.memory)} MB`].filter(Boolean).join('  '))), w?.panel && btn('Page', () => panel(w), { icon: 'link' }), btn('End', () => end(r))); });
  fill(list, h('section.place', h('div.ph', h('h2', 'Running now'), b.runs && ibtn('refresh', 'Look again', runs)), !b.runs ? [h('p.note', 'Payload Manager or the shell can tell which payloads run. Neither answers right now.'), h('div.row', btn('Start the shell', () => send(byId('shsrv'), true).then(() => new Promise(r => setTimeout(r, 1500))).then(runs), { icon: 'play' }))] : live.length ? h('div.list.live', live) : h('p.note', 'No payloads were found.')),
    b.trouble && h('p.warnbox', icon('warn'), b.trouble),
    b.mgr?.old && h('p.warnbox', icon('warn'), h('span', `Your Payload Manager is version ${b.mgr.version}. This app needs a newer one to show what is in it. `), btn('Send the newest', () => send(byId(PM)).then(scan), { icon: 'send' })),
    ps.map(p => h('section.place', h('div.ph', h('div', h('h2', p.name), h('small', p.id === MGR ? `Version ${b.mgr.version}` + (behind ? `, and ${pm.version} is out. Update it on its own page.` : '') : p.dir)), p.id === MGR && btn('Open its page', () => panel(byId(PM)), { icon: 'link' }), btn('Start-up list', () => { at = p.id; tell('go', ['payloads', 'boot']); }, { icon: 'clock' })), p.problem && h('p.warnbox', icon('warn'), p.problem), p.items.length ? p.items.map(fileRow(p)) : h('p.note', 'Nothing in here yet.'))),
    !ps.length && h('div.empty', h('h3', 'Nothing stays on this PS5 yet'), h('p', 'Pick a payload in the list on the left, open its details, and choose “Put on the PS5”. Then it is still there after a restart.')),
    !b.folders && h('div.li', h('div.grow', h('b', 'The autoloader folders cannot be read'), h('small', 'They need the file server.')), btn('Start the file server', () => send(byId('ftpsrv')).then(scan), { icon: 'play' })));
}

// ── The start-up list ──

/** Every line of an autoload.txt becomes a row. What this app does not know stays exactly as it was. */
export function rowsOf(text) {
  const l = text.replace(/\r\n?/g, '\n').split('\n'); if (l.at(-1) === '') l.pop();
  return l.map(raw => { const i = raw.indexOf('#'), t = (i < 0 ? raw : raw.slice(0, i)).trimEnd(); return !t.trim() ? { k: 'note', raw, text: raw.trim().replace(/^#\s*/, '') } : /^!\d+$/.test(t) ? { k: 'wait', ms: +t.slice(1), raw, was: +t.slice(1), tail: i < 0 ? '' : raw.slice(i) } : /^[@!]/.test(t) ? { k: 'rule', raw, text: t } : { k: 'file', name: t, raw }; });
}
export const textOf = rows => rows.map(r => r.k === 'wait' ? r.ms === r.was ? r.raw : `!${r.ms}${r.tail ? '  ' + r.tail : ''}` : r.raw ?? r.name).join('\n');
const flat = t => (t ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
const dirty = d => flat(textOf(d.rows)) !== flat(d.base) || d.enabled !== d.was.enabled || d.delay !== d.was.delay;
const draft = p => { if (!drafts.has(p.id)) drafts.set(p.id, { rows: rowsOf(p.text ?? ''), base: p.text, enabled: p.enabled, delay: p.delay, was: { enabled: p.enabled, delay: p.delay } }); return drafts.get(p.id); };
async function store(p, d) {
  await call('bootSave', p.dir ? { dir: p.dir, before: d.base, text: textOf(d.rows), place: p.name } : { before: d.base.split('\n').filter(Boolean).join(','), text: d.rows.map(r => r.k === 'wait' ? '!' + r.ms : r.name).filter(Boolean).join(','), enabled: d.enabled, delay: d.delay, place: p.name });
  drafts.delete(p.id);
}
async function saveIt(p) {
  const d = draft(p), files = d.rows.filter(r => r.k === 'file'), first = p.dir && p.text == null;
  if (first && !await confirm('Make a start-up list here?', h('div', h('p', `From the next jailbreak on, the autoloader starts the ${files.length === 1 ? 'payload' : `${files.length} payloads`} in this list.`), h('p', 'Without a list of its own it starts Payload Manager. With one it does not, unless Payload Manager is in the list.')), 'Make the list')) return;
  if (!files.length && p.text && !await confirm('Save an empty list?', p.dir ? 'Then nothing starts by itself, and the autoloader does not start Payload Manager either.' : 'Then Payload Manager starts nothing by itself.', 'Save it empty', true)) return;
  await store(p, d); await scan(); toast('Saved. It counts from the next jailbreak on.');
}
const older = p => call('oldLists').then(l => { let d; if (!l.length) return toast('There are no older lists yet. One is kept on this PC each time you save.'); return dialog('Older lists', h('div', h('p', 'Each time you save, the list from before is kept on this PC. Putting one back only fills the list here. You still save it yourself.'), h('div.list.olds', l.map(x => h('div.li', h('div.grow', h('b', `${x.place}, ${x.date}`), h('small', rowsOf(x.text).filter(r => r.k === 'file').map(r => r.name.replace(/^(repo|local)\//, '').replace(/@\w+$/, '')).join(', ') || 'empty')), btn('Use', () => { draft(p).rows = rowsOf(x.text).filter(r => p.dir || r.k === 'file' || r.k === 'wait'); d.done(true); tell('boot'); }))))), [['Close']], { class: 'wide', ready: q => { d = q; } }); });

/** What could go wrong with this order. Each one has words, and sometimes a button that solves it. */
function checks(p, d, ps) {
  const o = [], files = d.rows.map((r, i) => ({ r, i })).filter(x => x.r.k === 'file'), of = r => p.items.find(x => (x.key ?? x.file) === r.name), id = r => { const x = of(r); return x ? who(x).it?.id : like(r.name.split('/').pop())[0]?.id; }, isL = r => id(r) === LDR || /^elfldr/i.test(r.name.split('/').pop()), isP = r => id(r) === PM || /^pldmgr/i.test(r.name.split('/').pop());
  const say = (text, does, go) => o.push([text, does, go && (() => { go(); tell('boot'); })]), first = ps.find(x => x.first);
  if (p.id === MGR && first && !rowsOf(first.text).some(r => r.k === 'file' && isP(r))) say(`This list does not run at the next start. The list on ${first.name} is used instead, and it does not start Payload Manager.`);
  if (p.id === MGR && !d.enabled) say('The list is switched off, so nothing in it starts by itself.', 'Switch it on', () => { d.enabled = true; });
  if (p.dir && !p.first && !p.own && p.text != null && first) say(`This list is skipped while ${first.name} has one. The autoloader takes the first it finds, and USB comes first.`);
  for (const { r, i } of files) {
    if (!r.name.startsWith('/') && !of(r)) say(`${r.name} is in the list, but not on ${p.id === MGR ? 'Payload Manager' : p.name}. It is skipped.`, 'Take it out', () => d.rows.splice(d.rows.indexOf(r), 1));
    if (files.some(y => y.i < i && y.r.name === r.name)) say(`${r.name} is in the list twice.`, 'Take one out', () => d.rows.splice(d.rows.lastIndexOf(r), 1));
    const x = of(r), it = x && who(x).it; if (it && warnFw(it)) say(`${it.name}: ${warnFw(it)}`); if (it?.menu) say(`${it.name} is made for a game, and at this point none is open. Send it from the Menus tab instead.`);
    if (isL(r)) { let ms = 0, k = i + 1; while (k < d.rows.length && d.rows[k].k !== 'file') { if (d.rows[k].k === 'wait') ms += d.rows[k].ms; k++; } if (k < d.rows.length && ms < 3000) say('The ELF loader needs a moment to start. What comes right after it can get lost.', 'Wait 4 seconds', () => { const w = d.rows[i + 1]; if (w?.k === 'wait') w.ms = 4000; else d.rows.splice(i + 1, 0, { k: 'wait', ms: 4000 }); }); }
  }
  if (files.length && (p.id !== MGR ? true : !first) && !files.some(x => isL(x.r))) { const x = p.items.find(x => who(x).it?.id === LDR); say('The ELF loader is not in the list. The one that comes with the autoloader only listens to the PS5 itself, so this app could not send anything after a start.', x ? 'Add it' : 'Get it', x ? () => d.rows.push({ k: 'file', name: x.key ?? x.file }) : () => run(() => keep(byId(LDR)))); }
  if (p.dir && files.length && S.boot.mgr && !files.some(x => isP(x.r))) { const x = p.items.find(x => who(x).it?.id === PM); say('With this list, the autoloader does not start Payload Manager. Add it if you want it there after every start.', x ? 'Add it' : 'Get it', x ? () => d.rows.push({ k: 'file', name: x.file }) : () => run(() => keep(byId(PM)))); }
  return o;
}

let drag = null;
export function drawBoot(head, list) {
  const no = missing(), ps = places(), p = ps.find(x => x.id === at) ?? ps.find(x => x.first) ?? ps.find(x => x.id === MGR) ?? ps[0], first = ps.find(x => x.first);
  if (no || !p) { top(head, 'Start-up', 'What starts by itself after the jailbreak', again()); return fill(list, no ?? h('div.empty', h('h3', 'No start-up list yet'), h('p', 'Pick a payload in the list on the left, open its details, and choose “Put on the PS5”. This app then makes the list for you.'))); }
  const d = draft(p), changed = dirty(d), files = d.rows.filter(r => r.k === 'file').length, redraw = () => tell('boot'), move = (i, to) => { if (to < 0 || to >= d.rows.length) return; d.rows.splice(to, 0, ...d.rows.splice(i, 1)); redraw(); };
  top(head, 'Start-up', 'What starts by itself after the jailbreak', changed && btn('Undo changes', () => { drafts.delete(p.id); redraw(); }), btn('Save to the PS5', () => saveIt(p), { kind: changed ? 'main' : '', disabled: !changed || !!p.problem }), ibtn('clock', 'Older lists', () => older(p)), again());
  const count = x => { const n = rowsOf(x.text ?? '').filter(r => r.k === 'file').length; return `${n} ${n === 1 ? 'payload' : 'payloads'}`; }, mgr = ps.find(x => x.id === MGR), hasP = first && rowsOf(first.text).some(r => /^pldmgr/i.test(r.name ?? '') || who(first.items.find(x => x.file === r.name) ?? { file: r.name ?? '' }).it?.id === PM);
  const chain = [['Jailbreak', 'the autoloader starts'], first ? [`List on ${first.name}`, count(first)] : ['Payload Manager', 'there is no list for the autoloader'], ...((first ? hasP : true) && mgr ? [['List of Payload Manager', mgr.enabled ? `${count(mgr)}, after ${mgr.delay} s` : 'switched off']] : [])];
  let n = 0; const item = (r, i) => {
    const last = i === d.rows.length - 1, tools = [ibtn('next', 'Move up', () => move(i, i - 1), { disabled: !i, class: 'mup' }), ibtn('next', 'Move down', () => move(i, i + 1), { disabled: last, class: 'mdown' }), ibtn('x', 'Take out', () => { d.rows.splice(i, 1); redraw(); })];
    const o = { draggable: true, 'data-i': i, ondragstart: e => { drag = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); }, ondragend: () => { drag = null; }, ondragover: e => { if (drag != null) { e.preventDefault(); e.currentTarget.classList.add('over'); } }, ondragleave: e => e.currentTarget.classList.remove('over'), ondrop: e => { if (drag == null) return; e.preventDefault(); const f = drag; drag = null; move(f, i); } };
    if (r.k === 'note' && !r.text) return null; if (r.k === 'note') return h('div.br.dimrow', o, h('span.num'), h('div.grow', r.text), tools);
    if (r.k === 'rule') return h('div.br.dimrow', o, h('span.num'), h('div.grow', r.text === '@sync' ? 'After a good start, this folder moves from USB to the PS5 (@sync)' : r.text), tools);
    if (r.k === 'wait') return h('div.br.waitrow', o, h('span.num', icon('clock')), h('div.grow', h('label.wait', 'Wait', h('input', { type: 'number', min: 0, max: 3600, step: 0.5, value: r.ms / 1000, onchange: e => { r.ms = Math.round(Math.min(3600, Math.max(0, +e.target.value || 0)) * 1000); redraw(); } }), 'seconds')), tools);
    const x = p.items.find(x => (x.key ?? x.file) === r.name), w = x && who(x), v = x && (x.repo ? x.version : w.version); return h('div.br', o, h('span.num', String(++n)), h('div.grow', h('b', x ? x.repo ? x.name ?? w.name : w.name : r.name), h('small', x ? [v, w.name !== x.file && x.file, w.guess && !x.repo && `looks like ${w.guess}`, up(x) && 'update available'].filter(Boolean).join('  ') || x.file : r.name.startsWith('/') ? 'a file in another place' : 'not found')), tools);
  };
  const rest = p.items.filter(x => !d.rows.some(r => r.name === (x.key ?? x.file)));
  fill(list, h('ol.chain', chain.map(([a, b]) => h('li', h('b', a), h('small', b)))),
    ps.length > 1 && h('div.which', { role: 'group', 'aria-label': 'Which list' }, ps.map(x => h('button', { type: 'button', 'aria-pressed': String(x === p), onclick: () => { at = x.id; redraw(); } }, x.name, drafts.has(x.id) && dirty(drafts.get(x.id)) && h('i.lamp', { title: 'Not saved yet' })))),
    p.problem && h('p.warnbox', icon('warn'), p.problem),
    p.id === MGR && h('div.mgrset', h('label.flag', h('input', { type: 'checkbox', checked: d.enabled, onchange: e => { d.enabled = e.target.checked; redraw(); } }), h('span', h('b', 'Start this list by itself'))), h('label.wait', 'after', h('input', { type: 'number', min: 0, max: 3600, value: d.delay, onchange: e => { d.delay = Math.round(Math.min(3600, Math.max(0, +e.target.value || 0))); redraw(); } }), 'seconds')),
    h('div.tips', checks(p, d, ps).map(([t, does, go]) => h('div.warnbox', icon('warn'), h('span.grow', t), does && btn(does, go)))),
    files || d.rows.length ? h('div.brs', d.rows.map(item)) : h('p.note', 'This list is empty.'), h('div.row', btn('Add a wait', () => { d.rows.push({ k: 'wait', ms: 2000 }); redraw(); }, { icon: 'clock' }), p.dir && btn('Open the folder', () => tell('go', ['files', p.dir]), { icon: 'folder' })),
    h('section.place', h('h2', 'Not in the list'), rest.length ? h('div.list', rest.map(x => { const w = who(x); return h('div.li', h('div.grow', h('b', x.repo ? x.name ?? w.name : w.name), h('small', [x.repo ? x.version : w.version, w.name !== x.file && x.file].filter(Boolean).join('  '))), btn('Add', () => { d.rows.push({ k: 'file', name: x.key ?? x.file }); redraw(); }, { icon: 'plus' })); })) : h('p.note', p.items.length ? 'Everything that is here is in the list.' : 'Nothing is here yet. Open a payload’s details on the left, and choose “Put on the PS5”.')),
    h('p.note', 'This is how the common autoloaders work (Y2JB, BD-JB, WebKit, Lua and yarpe by itsPLK). If you jailbreak in another way, nothing here starts by itself.'));
}
/** Reads the PS5 when a page about it opens and the last look is a while ago. */
export const fresh = () => { if (S.settings.ip && !reading && !failed && (S.boot?.ip !== S.settings.ip || Date.now() - read > 60000) && (S.status?.ftp || S.boot || S.status)) run(scan); };
on('status', () => { if (S.boot && S.boot.ip === S.settings.ip && S.status?.ftp && !S.boot.folders && !reading && Date.now() - read > 1500) run(scan); });
on('console', () => { S.boot = null; failed = null; drafts.clear(); });
