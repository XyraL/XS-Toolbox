import { fill, S, call, on, h, btn, ibtn, icon, toast, run } from './core.js';
import { send, needFtp, port } from './console.js';
import { byId } from './data.js';

// What the lines in our own logs mean, most telling first.
const MEAN = [
  [/ready to play|in place$|menu script (loaded|ready)|XyraLScripts loaded|Mod menu loaded/im, 'ok', 'The menu loaded. If you do not see it, press the buttons that open it.'],
  [/another loader is already running|Already running/i, 'info', 'The menu was already loaded when you sent it again. Close the game completely if you want to start over.'],
  [/Already hooked|too many hooks|another tool reads the controller/i, 'bad', 'Something else is already loaded into the game. Close the game, open it again, and send only this menu.'],
  [/not the original|the code at .* is not/i, 'bad', 'The game’s code is not what the menu expects. It is another version, or another tool changed it first. Close the game, open it again, and send only this menu.'],
  [/protected and can't be read|can't read the game code|could not read the|not readable/i, 'bad', 'Your copy hides its code, so the menu stopped before it changed anything. That happens with many copies on firmware 14.40 and newer. Restarting does not help.'],
  [/not supported|does not fit|unknown (game )?version|not the zombies build/i, 'bad', 'The menu does not know this version of the game, so it changed nothing.'],
  [/never reached story mode|timed out waiting for story mode|Story mode did not start/i, 'bad', 'The menu waited for story mode and gave up. Load into story mode, then send it again.'],
  [/the game did not start|Timed out waiting for BO2|never started/i, 'bad', 'The game was not opened in time. Send the menu again, then start the game within 5 minutes.'],
  [/the game closed while|The game closed/i, 'bad', 'The game closed while the menu was loading. Open it again and send the menu once more.'],
  [/not accepted|won't run our hook|would not give us memory|could not (write|allocate|change|patch|make)|write failed/i, 'bad', 'The PS5 did not let the menu change the game. Restart the PS5, jailbreak it again, and try once more.'],
  [/waiting for/i, 'info', 'The menu is waiting for the game.'],
  [/supported: /i, 'ok', 'The menu knows this version of the game.']];
/** Only the last start in the file counts, and only the most telling line of it. */
export const explain = t => { const from = [...t.matchAll(/^(XyraLScripts \d|DeadOps-PS5 started|.*started \(pid)/gm)].pop()?.index ?? 0, last = t.slice(from); return MEAN.filter(([r]) => r.test(last)).slice(0, 1); };
const HOT = /panic|crash|coredump|core dump|SIGSEGV|SIGILL|SIGBUS|segfault|fatal|exception/i, WARM = /error|fail|denied|0x80[0-9a-f]{6}/i;

export default {
  id: 'logs', label: 'Logs',
  view(el, file) {
    let which = file ?? 'live', lines = S.klog ??= [], word = '', stop = false, tail = '';
    const side = h('nav.side', { 'aria-label': 'Logs' }), top = h('div.top'), note = h('div.means'), out = h('pre.term.tall', { tabIndex: 0, 'aria-label': 'Log' }); el.append(side, h('div.col', top, note, out));
    const find = h('input.search', { type: 'search', placeholder: 'Only lines with…', 'aria-label': 'Filter lines', oninput: () => { word = find.value.toLowerCase(); paint(); } });
    const line = t => h('span', { class: HOT.test(t) ? 'hot' : WARM.test(t) ? 'warm' : '' }, t + '\n'); let text = '';
    const src = () => which === 'live' ? lines : text.split(/\r?\n/);
    const paint = () => { const l = src().filter(t => !word || t.toLowerCase().includes(word)).slice(-3000); fill(out, ...l.map(line)); out.scrollTop = which === 'live' ? out.scrollHeight : 0; };
    const connect = async () => { await call('klog', { on: true }); S.klogOn = true; S.klogStop = false; draw(); };
    const start = async () => { if (!(await call('ports', { ports: [port('klog')] })).length) await send(byId('klogsrv')); await connect(); };
    const read = async () => { const w = needFtp('this log'); fill(note); text = ''; if (w) { out.hidden = true; fill(note, w); return; } out.hidden = false; const m = which; try { const t = await call('readText', { path: m }); if (which !== m) return; text = t; fill(note, ...explain(t).map(([, k, s]) => h('p.mean', { class: k }, icon(k === 'ok' ? 'ok' : k === 'bad' ? 'warn' : 'q'), s))); } catch (e) { if (which !== m) return; fill(note, h('p.mean.info', icon('q'), /is not on the PS5/.test(e.message) ? 'There is no log yet. It is written the first time you send this menu.' : e.message)); } paint(); };
    function draw() {
      const all = [['live', 'System log'], ...S.menus.filter(m => m.log).map(m => [m.log, `${m.short} menu`])];
      fill(side, ...all.map(([k, t]) => h('button', { type: 'button', 'aria-current': k === which ? 'true' : null, onclick: () => { which = k; draw(); k === 'live' ? (fill(note), out.hidden = false, paint()) : read(); } }, t)));
      const live = which === 'live';
      fill(top, h('div', h('h1', all.find(a => a[0] === which)?.[1] ?? 'Log'), h('p', live ? (S.klogOn ? 'Live. Crashes are red, errors are yellow.' : 'Not connected') : h('span.mono', which))), find,
        live ? (S.klogOn ? btn(stop ? 'Go on' : 'Pause', () => { stop = !stop; draw(); if (!stop) paint(); }) : btn('Start and connect', start, { kind: 'main', icon: 'play' })) : btn('Read again', read, { icon: 'refresh' }),
        live && S.klogOn && btn('Disconnect', async () => { await call('klog', { on: false }); S.klogOn = false; S.klogStop = true; draw(); }),
        live && ibtn('trash', 'Clear', () => { lines.length = 0; paint(); }), ibtn('down', 'Save as a text file', async () => { if (await call('saveText', { name: live ? 'ps5-log.txt' : which.split('/').pop().replace(/\.log$/, '.txt'), text: src().join('\r\n') })) toast('Saved.'); }));
    }
    draw(); which === 'live' ? paint() : read(); let was = S.status?.ftp;
    const off = [on('klogin', t => {
      if (which !== 'live' || stop) return; const add = t.filter(x => !word || x.toLowerCase().includes(word)); if (!add.length) return; const end = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
      out.append(...add.map(line)); while (out.childElementCount > 3000) out.firstChild.remove(); if (end) out.scrollTop = out.scrollHeight;
    }), on('listening', draw), on('klogClosed', () => { S.klogOn = false; draw(); toast('The system log stopped. The PS5 may have restarted.', 'bad'); }), on('status', () => { if (was !== S.status?.ftp) { was = S.status?.ftp; if (which !== 'live') read(); } })];
    return () => off.forEach(f => f());
  }
};
// The log keeps filling while another tab is open.
let rest = '';
on('klog', t => { const l = (rest + t).split(/\r?\n/); rest = l.pop(); if (rest.length > 8192) { l.push(rest); rest = ''; } S.klog ??= []; S.klog.push(...l); if (S.klog.length > 6000) S.klog.splice(0, S.klog.length - 6000); import('./core.js').then(m => m.tell('klogin', l)); });
on('klogClosed', () => { S.klogOn = false; });
