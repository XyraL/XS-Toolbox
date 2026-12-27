// What there is to send, where it comes from, and which version is newest.
import { S, call, tell, toast, run, save } from './core.js';
import { send, firmware } from './console.js';

export const GROUPS = { start: 'Start here', jb: 'Jailbreak helpers', look: 'Home screen', speed: 'Speed and cooling', play: 'Play', files: 'Files and saves', media: 'Media', mine: 'Added by you', all: 'Community list' };

/** Our own list, with the version and address from where each one is published. */
export function item(c) {
  if (c.repo) { const r = S.rel[c.repo + '|' + (c.pattern ?? '')]; return { ...c, version: r?.version, url: r?.url, file: r?.file, sha256: r?.sha256, date: r?.date, notes: r?.notes, source: 'https://github.com/' + c.repo }; }
  const x = S.index.get(c.id); return { ...c, version: x?.version, url: x?.url, file: x?.filename, sha256: x?.checksum, date: x?.last_update, source: x?.source };
}
export const menuItem = m => { const r = S.rel[m.repo + '|']; return { id: m.slug, name: m.short + (m.short.includes(m.mode) ? '' : ' ' + m.mode.toLowerCase()) + ' menu', menu: m, version: r?.version, url: r?.url, file: r?.file, sha256: r?.sha256, date: r?.date, downloads: r?.downloads, notes: r?.notes, source: m.repo }; };
export const mine = () => (S.settings.repos ?? []).map(r => item({ ...r, group: 'mine', by: r.repo.split('/')[0] }));
export const community = () => [...S.index.values()].filter(x => !S.catalog.some(c => c.id === x.id)).map(x => ({ id: x.id, group: 'all', name: x.name, desc: x.description || 'No description.', by: x.author, version: x.version, url: x.url, file: x.filename, sha256: x.checksum, date: x.last_update, source: x.source }));
export const allItems = () => [...S.menus.map(menuItem), ...S.catalog.map(item), ...mine(), ...community().filter(c => S.lib[c.id])];
export const byId = id => allItems().find(x => x.id === id) ?? community().find(x => x.id === id);

// A newer version of this app. It only says so: the download is on the release page.
const APP = 'XyraL/XS-Toolbox', nums = v => (String(v).match(/\d+/g) ?? []).slice(0, 3).map(Number); let told = '';
export const newer = (a, b) => { const x = nums(a), y = nums(b); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false; };
async function lookForApp(force) {
  const r = await call('release', { repo: APP, pattern: '\\.exe$', force }).catch(() => null); S.app = r && newer(r.version, S.version) ? r : null;
  if (S.app && told !== r.version) { told = r.version; toast(`XyraL Toolbox ${r.version} is out.`, 'ok', ['See what is new', getApp]); }
}
export const getApp = () => call('url', { url: S.app.page });

/** Remembers which fingerprint is which version, so that a file on the PS5 can still be told apart when a newer one is out. */
export function learn() {
  const add = {}, l = Object.entries(S.lib).map(([id, x]) => ({ id, version: x.version, sha256: x.sha256 }));
  for (const i of [...S.menus.map(menuItem), ...S.catalog.map(item), ...mine(), ...community(), ...l]) { const s = i.sha256?.toLowerCase(); if (s && i.version && !S.known[s] && !add[s]) add[s] = [i.id, i.version]; }
  if (Object.keys(add).length) { Object.assign(S.known, add); call('known', { add }).catch(() => { }); }
}

const keyOf = (repo, pattern) => repo + '|' + (pattern ?? ''), lookUp = (repo, pattern, force) => call('release', { repo, pattern, force }).then(x => { if (x) S.rel[keyOf(repo, pattern)] = x; });
/** A menu, ready to be sent. Its download is looked up here when nothing has asked for it yet. */
export async function menuReady(m) { if (!S.lib[m.slug] && !menuItem(m).url) await lookUp(m.repo, null, false); return menuItem(m); }

let last = 0; export const checkedAt = () => last;
export async function refresh(force) {
  // Each project is asked once. The online menu list can name new ones, so those are asked when it has arrived.
  const asked = new Set(), ask = l => Promise.allSettled(l.map(([repo, pattern]) => { const k = keyOf(repo, pattern); if (asked.has(k)) return; asked.add(k); return lookUp(repo, pattern, force); })), ofMenus = () => S.menus.map(m => [m.repo, null]);
  const repos = [...ofMenus(), ...S.catalog.filter(c => c.repo).map(c => [c.repo, c.pattern]), ...(S.settings.repos ?? []).map(r => [r.repo, r.pattern])];
  const r = await Promise.allSettled([
    call('catalog', { force }).then(l => { S.index = new Map(l.map(x => [x.id, x])); }),
    lookForApp(force),
    call('menus', { force }).then(l => { if (Array.isArray(l) && l.length && l.every(m => m.slug && m.titleId && Array.isArray(m.steps))) S.menus = l; return ask(ofMenus()); }),
    ask(repos)]);
  last = Date.now(); learn(); tell('index');
  const bad = r.find(x => x.status === 'rejected'); if (bad) throw bad.reason;
}

/** Some menus were tested with more than one copy of a game ("also"). The menu then speaks about the copy that is running,
    or else the one that is installed, or else the first. */
export const setups = m => m.also ? [m.first ??= { titleId: m.titleId, firmware: m.firmware, gameVersion: m.gameVersion }, ...m.also] : [m];
export function settle() {
  for (const m of S.menus) if (m.also) { const l = setups(m), v = l.find(x => x.titleId === S.status?.titleId) ?? l.find(x => S.games.has(x.titleId)) ?? l[0]; m.titleId = v.titleId; m.firmware = v.firmware; m.gameVersion = v.gameVersion; }
}
const or = (l, k) => [...new Set(l.map(x => x[k]))].join(' or ');

/** Does this menu fit this PS5? Each line is yes, no, or not known.
    "when" says when a menu is sent: with the game closed, with it open, or at the game's main menu. */
export function fit(m) {
  settle();
  const fw = firmware(), s = S.status, g = S.games.get(m.titleId), running = s?.titleId === m.titleId, shut = m.when === 'closed', atMenu = m.when === 'menu';
  const l = g || running ? [{ titleId: m.titleId, firmware: m.firmware, gameVersion: m.gameVersion }] : setups(m), fws = or(l, 'firmware'), ids = or(l, 'titleId'), vs = or(l, 'gameVersion');
  return [
    { ok: fw == null ? null : l.some(x => x.firmware === fw), yes: `Firmware ${fw}`, no: `Your firmware is ${fw}. The menu was tested on ${fws} only.`, un: `Tested on firmware ${fws}. Yours is not known yet.` },
    { ok: S.games.size === 0 && !g ? null : !!g, yes: `${m.titleId} is installed`, no: `${ids} is not among your installed games. Another region's copy has another ID.`, un: `Made for ${ids}. Connect the file server to check yours.` },
    { ok: !g?.version ? null : g.version === m.gameVersion, yes: `Game version ${m.gameVersion}`, no: `Your game is version ${g?.version}. The menu is made for ${m.gameVersion}.`, un: `Made for game version ${vs}.` },
    { ok: !s?.detail ? null : shut ? !running : running, live: true, yes: shut ? 'The game is closed, as it should be' : atMenu ? 'The game is running. Send at its main menu, not in a match.' : 'The game is running', no: shut ? 'Close the game first, then send the menu.' : atMenu ? 'Open the game and wait at its main menu, then send the menu.' : 'Open the game first, then send the menu.', un: shut ? 'The game has to be closed when you send.' : atMenu ? 'The game has to be at its main menu when you send.' : 'The game has to be open when you send.' }];
}

// "Send when the game starts": one menu, one time, while the app is open.
export const arm = slug => { S.armed = slug; tell('armed'); };
let sending = false;
export function menuTick() {
  settle();
  const m = S.menus.find(m => m.slug === S.armed); if (!m || sending || S.status?.titleId !== m.titleId) return;
  sending = true; toast(`${m.short} has started. The menu goes over in 10 seconds.`);
  setTimeout(() => { sending = false; if (S.armed !== m.slug) return; arm(null); if (S.status?.titleId !== m.titleId) return toast(`${m.short} was closed again, so nothing was sent.`, 'bad'); run(async () => send(await menuReady(m))); }, 10000);
}

/** The menu that the app is about right now: the one that was picked, unless another game with a menu is running. */
let ran;
export function current() {
  settle();
  const t = S.status?.titleId;
  if (t && t !== ran && S.menus.some(m => m.titleId === t) && S.menus.find(m => m.slug === S.menu)?.titleId !== t) S.menu = S.menus.find(m => m.titleId === t).slug;
  ran = t; return S.menus.find(m => m.slug === (S.menu ?? S.settings.menu)) ?? S.menus[0];
}
export function choose(m) { S.menu = m.slug; S.settings.menu = m.slug; save(); tell('menu'); }
