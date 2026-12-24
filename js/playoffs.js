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
import { gameResult, isTeam, HIDDEN } from './scoring.js';
import { weekPlace, needSentence, ord } from './standing.js';
import { ROUNDS } from './weeks.js';

/** poolWeek for a round: each game carries the round's lock, which isn't its own kickoff. */
export function roundPicks(x) {
  const data = poolWeek(x);
  return { ...data, games: data.games.map(g => ({ ...g, lockAtMs: x.week.groups[g.group].lockAtMs })) };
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
    const data = roundPicks({ week, uids, me, mine, reveals, now });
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

/**
 * Everything the Live and League pages need. rounds, uids, me, now: see playoffTable.
 * Returns {
 *   rows, by: { uid: row },          the table
 *   rounds: { P1: { wk, P, byId } }  each opened round's picks, counts and scores (as for a week)
 *   locked, started,                 has any round locked; has any game finished
 *   final, settled, winners          all four rounds are over; and everyone's picks have loaded; who won
 *   later                            games in rounds that aren't open yet
 * }
 */
export function playoffNow({ rounds, uids, me, now = Date.now() }) {
  const rows = playoffTable(rounds, uids, me, now), by = Object.fromEntries(rows.map(r => [r.uid, r])), out = {};
  for (const { key, week, mine, reveals, events } of rounds) {
    const wk = roundPicks({ week, uids, me, mine, reveals, now });
    out[key] = { wk, P: weekPlace(wk, events, now), byId: events };
  }
  const all = Object.values(out), final = ROUNDS.every(r => out[r.key]?.P.final);
  const settled = final && !all.some(x => Object.values(x.wk.picks).some(p => Object.values(p).includes(HIDDEN)));
  return {
    rows, by, rounds: out, final, settled, winners: settled ? rows.filter(r => r.rank === 1 && r.total > 0).map(r => r.uid) : [],
    locked: all.some(x => x.wk.anyLocked), started: all.some(x => x.P.started),
    later: ROUNDS.filter(r => !out[r.key]).reduce((n, r) => n + r.games, 0),
  };
}

/** Out for good: { pid, ahead } for someone who leads by more than the games left that could close the gap, or null. */
export function playoffOut(po, uid) {
  const mine = po.by[uid];
  if (!mine || po.final) return null;
  let worst = null;
  for (const s of po.rows) {
    const ahead = s.total - mine.total;
    if (ahead <= 0) continue;
    let gain = po.later;
    for (const { wk, P, byId } of Object.values(po.rounds)) {
      const a = P.by[uid].cells, b = P.by[s.uid].cells;
      wk.games.forEach(g => {
        if (gameResult(byId.get(g.id))) return;
        const x = a.find(c => c.gameId === g.id), y = b.find(c => c.gameId === g.id);
        if (x.state !== 'none' && !(isTeam(x.value) && x.value === y.value)) gain++;
      });
    }
    if (ahead > gain && (!worst || ahead > worst.ahead)) worst = { pid: s.uid, ahead };
  }
  return worst;
}

const list = a => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
/** My place in the playoffs in words: { head, place }. key: the round being shown; heroId: the game the headline is about, if any. */
export function playoffStatus(po, { me, names, call, key, heroId = null }) {
  const r = po.by[me], n = po.rows.length, tied = x => po.rows.filter(y => y.uid !== x && y.rank === po.by[x].rank).length;
  const spot = `${tied(me) ? 'tied for ' : ''}${ord(r.rank)}`;
  if (po.final) {
    if (!po.settled) return { head: 'The playoffs are over.', place: "Adding up everyone's picks." };
    const w = po.winners, others = w.filter(u => u !== me), top = po.rows[0].total;
    if (!w.length) return { head: 'Nobody got a game right.', place: '' };
    if (w.includes(me)) return { head: others.length ? `You split the playoffs with ${others.length > 2 ? `${others.length} others` : list(others.map(call))}.` : 'You won the playoffs.', place: `${r.total} right.${po.rows.some(y => y.total === r.total && !w.includes(y.uid)) ? ' You were closest to the Super Bowl total.' : ''}` };
    return { head: w.length > 3 ? `${w.length} people split the playoffs with ${top} right.` : `${list(w.map(names))} ${w.length > 1 ? 'split' : 'won'} the playoffs with ${top} right.`, place: `You finished ${spot} of ${n} with ${r.total} right.` };
  }
  if (!po.started) return { head: `You're in with ${n - 1} other${n === 2 ? '' : 's'}.`, place: 'No results yet. Most right over all four rounds wins.' };
  const lead = po.rows[0].total - r.total, first = po.rows.filter(y => y.total === po.rows[0].total);
  const place = `${r.total} right${lead ? `, ${lead} behind ${first.length === 1 ? call(first[0].uid) : 'the leaders'}` : ''}. You can still reach ${r.max}.`;
  const out = playoffOut(po, me);
  if (out) return { head: "You can't win the playoffs from here.", place: `${call(out.pid)} is ${out.ahead} ahead with too few games left. You're ${spot} of ${n} with ${r.total} right.` };
  const now = po.rounds[key], right = Object.fromEntries(po.rows.map(y => [y.uid, y.total]));
  const P = { right, rank: (u, c = right) => 1 + Object.values(c).filter(v => v > c[u]).length, tied: (u, c = right) => Object.keys(c).filter(x => x !== u && c[x] === c[u]) };
  const need = heroId && now && !gameResult(now.byId.get(heroId)) && now.wk.games.some(g => g.id === heroId) ? needSentence(now.wk, P, null, heroId, me, call) : '';
  return need ? { head: need, place: `You're ${spot} of ${n} with ${place}` } : { head: `You're ${spot} of ${n} in the playoffs.`, place };
}
