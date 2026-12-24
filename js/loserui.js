// The loser pool's live parts: keeping its numbers fresh, and its sheets. Used by Pick, League, Manage and Money.
import { loadLoser, forget } from './loserdata.js';
import { loserStandings, loserLine } from './loserview.js';
import { openSheet, sheetHtml } from './ui.js';
import { S } from './state.js';
import { openLeague } from './league.js';

let data = null, key = '', busy = null;
/** What's known right now: { standing, used, names, active } or null. */
export const loserNow = () => data;
/** One line for the League page, or '' if the loser pool hasn't started in this league. */
export const leagueLine = () => {
  const s = data?.standing;
  return s && (s.over || Object.values(s.rows).some(r => r.picks.length)) ? `Loser pool: ${loserLine(s, data.names, S.me.uid)}` : '';
};

/** Works it out again if the scores have changed or something has locked since last time. Resolves true if it did. */
export async function syncLoser(force = false) {
  if (S.replay || !S.connected || S.season == null || !S.currentWeek) return false;
  const board = S.week === S.currentWeek ? S.board : null;
  const k = [openLeague().id, S.season, S.currentWeek, S.me.uid, board?.fetchedAt ?? Math.floor(Date.now() / 300e3)].join('|');
  if (busy) { await busy.catch(() => {}); return syncLoser(force); }
  if (k === key && !force) return false;
  if (force) forget();
  busy = loadLoser({ season: S.season, currentWeek: S.currentWeek, uid: S.me.uid, board });
  try { data = await busy; key = k; return true; } finally { busy = null; }
}
/** I just saved a pick for a week. */
export function usedTeam(wid, team) { if (data) data.used = { ...data.used, [wid]: team }; }

document.addEventListener('click', e => {
  if (!e.target.closest?.('button[data-loser]') || !data) return;
  const d = openSheet({ title: 'Loser pool', html: loserStandings({ ...data, me: S.me.uid }) });
  syncLoser().then(fresh => { if (fresh && d.open) d.innerHTML = sheetHtml('Loser pool', loserStandings({ ...data, me: S.me.uid })); }).catch(() => {});
});
