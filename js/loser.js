// The loser pool. Pure (no database, no page).
//
// Rules: everyone in the league is in. Each week pick one team to lose, each team once in the season. A win, a tie or no
// pick and you're out. Picks lock at the week's first lock. If everyone left goes out in the same week they're all back in
// (with anyone who hasn't had a pick yet, like someone who joined late), and used teams stay used. It ends when one person
// is left. More than one left after week 18: they split it.
//
// A pick is stored like the week's other picks, under its own lock group: groups.loser = { lockAt, games: ['loser'], teams }.
// A week opened before the loser pool existed has no such group, and doesn't count.
import { gameResult } from './scoring.js';
import { split } from './money.js';

export const LOSER = 'loser';
export const LAST_WEEK = 18;

/** How each team did: { abbr: 'lost' | 'won' | 'tie' | 'off' (not played) | null (not over) }. */
export function outcomes(games, eventsById) {
  const out = {};
  for (const g of games) {
    const r = gameResult(eventsById.get(String(g.id)));
    for (const t of [g.away, g.home]) out[t] = !r ? null : r === 'VOID' ? 'off' : r === 'TIE' ? 'tie' : r === t ? 'won' : 'lost';
  }
  return out;
}

/**
 * uids:  active members
 * weeks: [{ week, skip } | { week, locked: false } | { week, locked: true, picks: { uid: team }, out: outcomes }]
 * Returns {
 *   rows: { uid: { in, out: { week, team, how: 'won' | 'tie' | 'none' } | null, picks: [{ week, team, how }] } },
 *   alive: [uid], over, winners: [uid], endWeek, back: [weeks everyone came back in], pending: week still being played | null }
 * While a week is being played, someone whose team has won is out already, but comes back if everyone else goes out too.
 */
export function loserStanding({ uids, weeks }) {
  const rows = Object.fromEntries(uids.map(u => [u, { in: true, out: null, picks: [] }]));
  const s = { rows, alive: [...uids], over: false, winners: [], endWeek: null, back: [], pending: null };
  for (const w of [...weeks].sort((a, b) => a.week - b.week)) {
    if (w.skip) continue;
    if (!w.locked) break;
    const was = s.alive, how = {};
    for (const u of was) {
      const team = w.picks[u];
      how[u] = team ? w.out[team] ?? null : 'none';
      if (team) rows[u].picks.push({ week: w.week, team, how: how[u] });
    }
    const gone = was.filter(u => ['won', 'tie', 'none'].includes(how[u])), left = was.filter(u => !gone.includes(u));
    const knockOut = () => { for (const u of gone) Object.assign(rows[u], { in: false, out: { week: w.week, team: w.picks[u] ?? null, how: how[u] } }); s.alive = left; };
    if (was.some(u => how[u] === null)) { knockOut(); s.pending = w.week; break; }
    if (!left.length) {
      if (w.week === LAST_WEEK) { Object.assign(s, { over: true, winners: was, endWeek: w.week }); break; }
      s.alive = uids.filter(u => was.includes(u) || !rows[u].picks.length);
      for (const u of s.alive) Object.assign(rows[u], { in: true, out: null });
      if (was.some(u => w.picks[u])) s.back.push(w.week);   // a week nobody played isn't worth telling
      continue;
    }
    knockOut();
    if ((left.length === 1 && uids.length > 1) || w.week === LAST_WEEK) { Object.assign(s, { over: true, winners: left, endWeek: w.week }); break; }
  }
  return s;
}

/** The final result, to save on Money. correct = how many of their picks lost. */
export const loserResult = (s, prize) => {
  const winners = [...s.winners].sort();
  return {
    week: 'loser', total: s.endWeek, prize, winners, shares: winners.length && prize ? split(prize, winners) : {},
    players: Object.fromEntries(Object.entries(s.rows).map(([u, r]) => [u, { correct: r.picks.filter(p => p.how === 'lost').length, miss: null }])),
  };
};
