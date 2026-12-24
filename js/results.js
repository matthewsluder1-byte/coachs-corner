// A week's result from everyone's picks and the final scores. Pure (no database, no page).
import { weekSummary } from './season.js';
import { split } from './money.js';

/**
 * week:    { games, tiebreakGameId }     entries: [{ uid, picks: { gameId: team }, tiebreak }] (every lock group)
 * events:  Map of game id -> ESPN game   active:  uids who count (a missing pick is wrong)
 * prize:   the weekly prize in cents
 * Returns { final, total, players: { uid: { correct, miss } }, winners: [uid], prize, shares: { uid: cents } }.
 * Winners stay empty until every game is final, and if nobody got a game right.
 */
export function weekResult({ week, entries, events, active, prize }) {
  const picks = Object.fromEntries(active.map(u => [u, {}])), tiebreak = {};
  for (const e of entries) {
    if (!picks[e.uid]) continue;
    Object.assign(picks[e.uid], e.picks);
    if (e.tiebreak != null) tiebreak[e.uid] = e.tiebreak;
  }
  const s = weekSummary({ games: week.games, tiebreakGameId: week.tiebreakGameId, picks, tiebreak }, events);
  const players = Object.fromEntries(Object.entries(s.players).map(([u, p]) => [u, { correct: p.correct, miss: p.miss }]));
  const winners = s.winners.filter(u => players[u].correct > 0).sort();
  return { final: s.final, total: s.total, players, winners, prize, shares: winners.length && prize ? split(prize, winners) : {} };
}
