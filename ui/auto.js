// Things that happen by themselves while the app is open.
import { S, call, on, toast, job, set, run } from './core.js';

let last = null, busy = false;
/** Copies a game's save to this PC when the game is closed. */
on('status', () => {
  const s = S.status; if (!s?.online || s.standby) return; const now = s.titleId ?? null, was = last; last = now;
  if (!was || was === now || !S.settings.autoSaves || !s.ftp || /^NPXS/.test(was)) return; setTimeout(() => run(() => saveNow(was)), 5000);
});
on('console', () => { last = null; });
async function saveNow(title) {
  if (busy || !S.status?.ftp || S.status.titleId === title) return; busy = true; const name = S.games.get(title)?.title ?? title;
  try { let n = 0; for (const s of (await call('saves')).filter(s => s.title === title)) if (await job(`Copying the ${name} save`, 'autoBackup', { user: s.user, title, name })) n++; if (n) { toast(`The ${name} save was copied to this PC.`, 'ok', ['Open folder', () => call('folder', { which: 'saves' })]); document.dispatchEvent(new Event('saved')); } } finally { busy = false; }
}
export const setAuto = v => set({ autoSaves: v });
