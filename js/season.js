// Weekly winners and the season table.
//
// Rules: week winner = most correct; tie -> closest to the Monday-night combined score (either side); still tied
// (same distance, or no guesses) -> the winners split. Season = total correct over the year; tie -> lowest average
// miss on the Monday totals. A wrong pick, a missing pick and a tied game all count as not correct.
import { scorePlayers, gameResult } from './scoring.js';

/** Monday total for a final tiebreak game, else null. */
function tiebreakTotal(weekData, eventsById) {
  const ev = eventsById.get(weekData.tiebreakGameId);
  return ev && gameResult(ev) ? (ev.home.score || 0) + (ev.away.score || 0) : null;
}

/** One week: scores, whether every game is final, the winner(s) and each player's tiebreak miss. */
export function weekSummary(weekData, eventsById, nowMs = Date.now()) {
  const scored = scorePlayers(weekData, eventsById, nowMs);
  const final = weekData.games.every(g => gameResult(eventsById.get(g.id)));
  const total = tiebreakTotal(weekData, eventsById);
  const guesses = weekData.tiebreak || {};
  const miss = pid => (total != null && typeof guesses[pid] === 'number' ? Math.abs(guesses[pid] - total) : null);
  const players = Object.fromEntries(scored.map(s => [s.pid, { correct: s.correct, max: s.max, miss: miss(s.pid) }]));
  let winners = [];
  if (final && scored.length) {
    const best = Math.max(...scored.map(s => s.correct));
    winners = scored.filter(s => s.correct === best).map(s => s.pid);
    const misses = winners.map(miss).filter(m => m != null);
    if (winners.length > 1 && misses.length) {
      const m = Math.min(...misses);
      winners = winners.filter(p => miss(p) === m);
    }
  }
  return { final, total, winners, players };
}

/**
 * The season table: the week results managers saved, plus the week being played.
 * results: [{ week, players: { uid: { correct, miss } }, winners: [uid] }]
 * live:    { week, data, events } or null; left out if that week already has a saved result
 * uids:    active members (everyone gets a row; people who left don't)
 * Returns { weeks, rows: [{ pid, total, wins, wonWeeks, avgMiss, missN, rank, byWeek: { w: { correct, max, final, won, share } } }] },
 * most correct first, then lowest average miss (no guesses last). Exact ties share a rank.
 */
export function leagueStandings(results, live, uids, nowMs = Date.now()) {
  const rows = new Map(uids.map(pid => [pid, { pid, total: 0, wins: 0, wonWeeks: [], missSum: 0, missN: 0, byWeek: {} }]));
  const weeks = [];
  const add = (week, players, winners, final) => {
    weeks.push(week);
    for (const [pid, p] of Object.entries(players)) {
      const r = rows.get(pid);
      if (!r) continue;
      const won = winners.includes(pid);
      r.byWeek[week] = { correct: p.correct, max: p.max ?? p.correct, final, won, share: won ? 1 / winners.length : 0 };
      r.total += p.correct;
      if (won) { r.wins += 1 / winners.length; r.wonWeeks.push(week); }
      if (final && p.miss != null) { r.missSum += p.miss; r.missN++; }
    }
  };
  for (const r of [...results].sort((a, b) => a.week - b.week)) add(r.week, r.players, r.winners, true);
  if (live && !weeks.includes(live.week)) {
    const s = weekSummary(live.data, live.events, nowMs);
    add(live.week, s.players, s.winners, s.final);
  }
  const out = [...rows.values()].map(({ missSum, ...r }) => ({ ...r, avgMiss: r.missN ? missSum / r.missN : null }));
  const miss = r => r.avgMiss ?? Infinity;
  out.sort((a, b) => b.total - a.total || (miss(a) === miss(b) ? 0 : miss(a) - miss(b)) || a.pid.localeCompare(b.pid));
  out.forEach((r, i) => { const p = out[i - 1]; r.rank = p && p.total === r.total && miss(p) === miss(r) ? p.rank : i + 1; });
  return { weeks: weeks.sort((a, b) => a - b), rows: out };
}
