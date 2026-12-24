// The playoff contest. Pure (no database, no page).
//
// Rules: pick every game each round; a round's picks all lock at that round's first kickoff; every game counts the
// same. Most right wins; tie -> closest to the Super Bowl's total points (either side); still tied -> they split.
// Only first place is paid, from the money held for the playoffs. A missing pick is wrong.
//
// A round is stored like a week, under its key instead of a week number (weeks/2027-P1), with a single lock group,
// so saving picks, the manager's view and "everyone sees them after the lock" work the same way.
import { poolWeek } from './poolweek.js';
import { weekSummary } from './season.js';
import { weekResult } from './results.js';

/** espn: the week number in ESPN's postseason feed. Its week 4 is the Pro Bowl, which isn't part of the contest. */
export const ROUNDS = [
  { key: 'P1', name: 'Wild card round', espn: 1, games: 6 },
  { key: 'P2', name: 'Divisional round', espn: 2, games: 4 },
  { key: 'P3', name: 'Conference championships', espn: 3, games: 2 },
  { key: 'P4', name: 'Super Bowl', espn: 5, games: 1 },
];
export const roundOf = key => ROUNDS.find(r => r.key === key) || null;

/** Until ESPN knows the teams they are "TBD", and until it knows the time a game sits at midnight Eastern. */
const known = e => [e.away, e.home].every(t => t?.abbr && t.abbr !== 'TBD')
  && new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(e.date)) !== '00';

/**
 * A round built from ESPN's games, in the same shape as planWeek, or { waiting: 'why' } while it can't be opened:
 * the lock comes from the first kickoff, so every game has to be known first.
 */
export function planRound(key, events) {
  const round = roundOf(key);
  if (!round) throw new Error(`No playoff round "${key}"`);
  if (events.length < round.games || !events.every(known)) return { waiting: 'The teams and times for this round aren\'t all set yet.' };
  const sorted = [...events].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || String(a.id).localeCompare(String(b.id)));
  const lockAtMs = Date.parse(sorted[0].date), group = `L${lockAtMs}`;
  const games = sorted.map((e, i) => ({
    id: String(e.id), order: i, kickoff: new Date(e.date).toISOString(), group,
    away: e.away.abbr, home: e.home.abbr, awayName: e.away.name, homeName: e.home.name,
  }));
  const tb = key === 'P4' ? games[0].id : null;
  return { games, groups: { [group]: { lockAtMs, games: games.map(g => g.id), label: round.name } }, tiebreakGameId: tb, tiebreakGroup: tb && group };
}

/**
 * The table while the playoffs are on.
 * rounds: the ones opened so far: [{ key, week, mine, reveals, events: Map }]  (week, mine, reveals: see poolWeek)
 * Returns [{ uid, total, max, miss, rank, byRound: { P1: { correct, max } } }], most right first, then closest to the
 * Super Bowl total. max = the most they can still finish with. Exact ties share a rank.
 */
export function playoffTable(rounds, uids, me, now = Date.now()) {
  const later = ROUNDS.filter(r => !rounds.some(x => x.key === r.key)).reduce((n, r) => n + r.games, 0);
  const rows = Object.fromEntries(uids.map(uid => [uid, { uid, total: 0, max: later, miss: null, byRound: {} }]));
  for (const { key, week, mine, reveals, events } of rounds) {
    const data = poolWeek({ week, uids, me, mine, reveals, now });
    data.games = data.games.map(g => ({ ...g, lockAtMs: week.groups[g.group].lockAtMs }));
    for (const [uid, p] of Object.entries(weekSummary(data, events, now).players)) {
      const r = rows[uid];
      if (!r) continue;
      r.byRound[key] = { correct: p.correct, max: p.max };
      r.total += p.correct; r.max += p.max;
      if (p.miss != null) r.miss = p.miss;
    }
  }
  const miss = r => r.miss ?? Infinity;
  const out = Object.values(rows).sort((a, b) => b.total - a.total || (miss(a) === miss(b) ? 0 : miss(a) - miss(b)) || a.uid.localeCompare(b.uid));
  out.forEach((r, i) => { const p = out[i - 1]; r.rank = p && p.total === r.total && miss(p) === miss(r) ? p.rank : i + 1; });
  return out;
}

/**
 * The final result, in the same shape as weekResult. No winner until all four rounds are over.
 * rounds: [{ key, week, entries: everyone's picks, events: Map }]   active: uids who count   prize: cents held for the playoffs
 */
export function playoffResult({ rounds, active, prize }) {
  const last = rounds.find(r => r.key === 'P4');
  const r = weekResult({
    week: { games: rounds.flatMap(x => x.week.games), tiebreakGameId: last?.week.tiebreakGameId ?? null },
    entries: rounds.flatMap(x => x.entries), events: new Map(rounds.flatMap(x => [...x.events])), active, prize,
  });
  return ROUNDS.every(x => rounds.some(y => y.key === x.key)) ? r : { ...r, final: false, winners: [], shares: {} };
}
