// The status on Discord. The app never talks to Discord's servers: it tells the Discord app on this PC what to show, and only when that is turned on.
import { fill, S, call, on, tell, h, btn, icon, set, run, toast } from './core.js';
import { setups } from './data.js';

/** The number of our app at Discord. It is public, and it decides the name and the icon that Discord shows. */
const APP = '1586890828142477335';
export const appId = () => APP || S.settings.discordApp || null;
const SITE = 'https://xyralscripts.dev/assets/img/ps5/', ART = { 'xs-gta6-ps5': 'gta6.jpg', 'xs-bo2-zombies-ps5': 'bo2-zombies.jpg', 'xs-bo2-multiplayer-ps5': 'bo2-multiplayer.jpg', 'xs-bo3-zombies-ps5': 'bo3-zombies.jpg' }, ICON = 'https://raw.githubusercontent.com/XyraL/XS-Toolbox/main/ui/img/icon.png';
const real = id => /^(?!NPXS)[A-Z]{4}\d{5}$/.test(id ?? ''), LONGEST = 128;

let game = null, since = 0, seen = 0, told = ''; S.discord = { state: 'off', who: null };
/** What people see. A short break in the connection does not end the game or start its time again. */
export function activity() {
  const s = S.status, now = Date.now(), id = s?.online && !s.standby && real(s.titleId) ? s.titleId : null;
  if (id) { if (id !== game) { game = id; since = now; } seen = now; } else if (game && (s?.online || now - seen > 60e3)) game = null; if (!game) return null;
  const named = S.settings.discordName !== false, m = S.menus.find(m => !m.addon && setups(m).some(x => x.titleId === game)), title = named ? (S.games.get(game)?.title ?? (s?.titleId === game ? s.titleName : null) ?? m?.short ?? 'A game') : 'A game';
  const o = { type: 0, details: title.slice(0, LONGEST).padEnd(2, ' '), state: 'On PS5', status_display_type: 2, timestamps: { start: since }, assets: { large_image: named && ART[m?.slug] ? SITE + ART[m.slug] : ICON, large_text: named ? title.slice(0, LONGEST).padEnd(2, ' ') : 'XyraL Toolbox' } };
  if (S.settings.discordLink !== false) o.buttons = [{ label: 'Get XyraL Toolbox', url: 'https://xyralscripts.dev/xs-toolbox' }]; return o;
}
export async function tellDiscord() {
  const app = S.settings.discord ? appId() : null, a = app ? activity() : null, k = JSON.stringify([app, a]); if (k === told) return; told = k;
  try { S.discord = await call('discord', { app, activity: a }); } catch (e) { told = ''; S.discord = { state: 'bad', who: e.message }; } tell('discordState');
}
on('discord', d => { S.discord = d; tell('discordState'); }); ['status', 'index', 'gamelist'].forEach(e => on(e, tellDiscord)); on('console', () => { game = null; tellDiscord(); });

/** Its part of the settings. */
export function discordSettings(flag) {
  const box = h('section'), line = h('p.note'), look = h('div');
  const state = () => {
    const d = S.discord, a = S.settings.discord && appId() ? activity() : null;
    line.textContent = !S.settings.discord ? '' : !appId() ? 'It needs an app ID first. See below.' : { on: `Connected to Discord${d.who ? ` as ${d.who}` : ''}.${a ? '' : S.status?.online && !S.status.standby && !S.status.sees ? ' The app cannot see which game runs. Start the file server or the shell on Home.' : ' Nothing is shown until a game runs on the PS5.'}`, refused: `Discord did not take the status: ${d.who}`, looking: 'Discord is not open on this PC. The status shows up as soon as it is.', bad: `Discord did not take it: ${d.who}`, off: 'Connecting…' }[d.state]; line.hidden = !line.textContent;
    fill(look, a && h('div.dcard', { role: 'img', 'aria-label': `Discord shows ${a.details.trim()}, on PS5` }, h('div.dart', { style: { 'background-image': `url("${S.menus.find(m => !m.addon && setups(m).some(x => x.titleId === game) && S.settings.discordName !== false)?.art ?? 'img/icon.png'}")` } }), h('div', h('small', 'Playing'), h('b', a.details.trim()), h('span', a.state), a.buttons && h('em', a.buttons[0].label))));
  };
  const draw = () => {
    const id = h('input', { type: 'text', inputMode: 'numeric', value: S.settings.discordApp ?? '', placeholder: '123456789012345678', spellcheck: false, 'aria-label': 'App ID' });
    fill(box, h('h2', 'Discord status'), flag('discord', false, 'Show the game I play on my PS5', 'Your Discord profile then says which game runs, and for how long. Discord has to be open on this PC, and so does this app.', async v => { S.settings.discord = v; await tellDiscord(); setTimeout(draw); return true; }), line, S.settings.discord && look,
      S.settings.discord && [flag('discordName', true, 'Say which game it is', 'Without this it only says that you play a game.', v => { S.settings.discordName = v; tellDiscord(); return true; }), flag('discordLink', true, 'With a link to this app', 'Other people see a button that opens the Toolbox’s web page.', v => { S.settings.discordLink = v; tellDiscord(); return true; })],
      S.settings.discord && !APP && h('div.field', h('span', 'App ID from Discord'), h('div.row.one', id, btn('Save', async () => { const v = id.value.trim(); if (v && !/^\d{15,22}$/.test(v)) throw new Error('An app ID is a long number. Copy it from the page of your app at Discord.'); await set({ discordApp: v || null }); await tellDiscord(); toast(v ? 'Saved.' : 'Taken out.'); state(); })), h('small', 'The name of that app is what Discord shows.'), h('button.link', { type: 'button', onclick: () => call('url', { url: 'https://discord.com/developers/applications' }) }, 'Open the page for apps at Discord'))); state();
  };
  draw(); box.off = [on('discordState', state), on('status', state)]; return box;
}
