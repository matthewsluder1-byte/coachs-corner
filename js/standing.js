// Where someone stands in a week, and what a result would do, in plain words. Pure (no database, no page).
// Every number here comes from the picks, the scores and the odds (odds.js); if there's nothing true to say, it says nothing.
import { scorePlayers, gameResult, HIDDEN, NONE, isTeam } from './scoring.js';
import { weekSummary } from './season.js';

export const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
/** A chance in words, and short for tables. */
export const pc = x => (x < 0.005 ? 'under 1%' : x >= 0.995 && x < 1 ? 'over 99%' : `${Math.round(100 * x)}%`);
export const pcShort = x => pc(x).replace('under ', '<').replace('over ', '>');
const upper = s => s && s[0].toUpperCase() + s.slice(1);
const list = a => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

/** How to call people in a sentence: first name, or the whole name if two people share it. */
export function shortNames(names, uids) {
  const first = u => String(names(u)).trim().split(/\s+/)[0], n = {};
  for (const u of uids) n[first(u)] = (n[first(u)] || 0) + 1;
  return u => (n[first(u)] > 1 ? names(u) : first(u));
}

/** Everyone's place this week. */
export function weekPlace(wk, events, now) {
  const scored = scorePlayers(wk, events, now), by = Object.fromEntries(scored.map(s => [s.pid, s]));
  const right = Object.fromEntries(scored.map(s => [s.pid, s.correct]));
  const sum = weekSummary(wk, events, now);
  // Over, but someone's picks haven't loaded yet: nobody has won until they have.
  const loaded = !Object.values(wk.picks).some(p => Object.values(p).includes(HIDDEN));
  return {
    scored, by, right, n: scored.length, winners: loaded ? sum.winners : [], final: sum.final, settled: sum.final && loaded, total: sum.total,
    best: Math.max(0, ...scored.map(s => s.correct)), started: wk.games.some(g => gameResult(events.get(g.id))),
    rank: (u, c = right) => 1 + Object.values(c).filter(v => v > c[u]).length,
    tied: (u, c = right) => Object.keys(c).filter(x => x !== u && c[x] === c[u]),
  };
}

/**
 * Is `me` mathematically out of the week? { pid, ahead, differ } for the player who has them beat, or null.
 * Out when someone leads you by more picks than the games left where your picks differ: every game you both picked
 * the same way moves you both, so only the differing ones can close the gap. Hidden or missing picks count as differing.
 */
export function eliminatedBy(wk, scored, events, me) {
  const mine = scored.find(s => s.pid === me);
  if (!mine) return null;
  const open = wk.games.filter(g => !gameResult(events.get(g.id)));
  let worst = null;
  for (const s of scored) {
    const ahead = s.correct - mine.correct;
    if (s.pid === me || ahead <= 0) continue;
    const differ = open.filter(g => { const a = wk.picks[me]?.[g.id], b = wk.picks[s.pid]?.[g.id]; return !(isTeam(a) && isTeam(b) && a === b); }).length;
    if (ahead > differ && (!worst || ahead - differ > worst.ahead - worst.differ)) worst = { pid: s.pid, ahead, differ };
  }
  return worst;
}

const teamName = (wk, id, abbr) => { const g = wk.games.find(x => x.id === id); return (abbr === g.away ? g.awayName : g.homeName) || abbr; };
/** What a game does to my chance to win the week: { team, win, lose } from the side of `team` (my pick, else the better side), or null. */
export function effect(wk, odds, id, me) {
  const x = odds?.swing.find(s => s.gameId === id);
  if (!x || x.ifTeam == null || x.ifOther == null) return null;
  const p = wk.picks[me]?.[id], mine = isTeam(p), team = mine ? p : x.team;
  return { team, other: team === x.team ? x.other : x.team, mine, win: team === x.team ? x.ifTeam : x.ifOther, lose: team === x.team ? x.ifOther : x.ifTeam, gain: Math.abs(x.ifTeam - x.ifOther) };
}

/** One true sentence about a game I picked, from everyone's picks and counts right now. '' if there's nothing to say. */
export function needSentence(wk, P, odds, id, me, call) {
  const p = wk.picks[me]?.[id];
  if (!isTeam(p) || Object.values(wk.picks).some(x => x[id] === HIDDEN)) return '';
  const name = teamName(wk, id, p), T = `${/^[AEIOU]/.test(name) ? 'An' : 'A'} ${name} win`, after = { ...P.right };
  for (const u in after) if (wk.picks[u][id] === p) after[u]++;
  const a = P.rank(me, after), b = P.rank(me), tied = P.tied(me, after), x = effect(wk, odds, id, me);
  if (a === 1 && b === 1) return tied.length ? `${T} keeps you tied for first.` : `${T} keeps you in first.`;
  if (a === 1) {
    const n = tied.length + 1;
    return !tied.length ? `${T} puts you alone in first.` : n === 2 ? `${T} ties you with ${call(tied[0])} for first.` : `${T} puts you in ${/^(8|11|18|8\d)$/.test(n) ? 'an' : 'a'} ${n}-way tie for first.`;
  }
  if (x && x.lose < 0.005 && x.win >= 0.02) return `You need the ${name}. A loss all but ends your week.`;
  if (a < b) return `${T} moves you from ${ord(b)} to ${tied.length ? 'a tie for ' : ''}${ord(a)}.`;
  const caught = Object.keys(after).filter(u => P.right[u] > P.right[me] && wk.picks[u][id] !== p);
  return caught.length ? `${T} gains you a game on ${caught.length === 1 ? call(caught[0]) : `${caught.length} people ahead of you`}.` : '';
}

/** Who won the week, in a sentence. */
export function wonSentence(P, weekNo, me, call) {
  const w = P.winners, others = w.filter(u => u !== me);
  if (!w.length) return '';
  if (w.includes(me)) return others.length ? `You split week ${weekNo} with ${others.length > 2 ? `${others.length} others` : list(others.map(call))}.` : `You won week ${weekNo}.`;
  const top = P.right[w[0]];
  return w.length > 3 ? `${w.length} people split week ${weekNo} with ${top} right.` : `${list(w.map(call))} ${w.length > 1 ? 'split' : 'won'} week ${weekNo} with ${top} right.`;
}

/** The headline and the line under it for me: { head, place }. heroId: the game the headline is about; without one (or with
 *  nothing true to say about it) the headline is my place. */
export function status({ wk, P, odds, events, me, weekNo, names, call, heroId = null }) {
  const right = P.right[me], rank = P.rank(me), tie = P.tied(me).length, win = odds?.players[me]?.win;
  const at = `${tie ? `tied for ${ord(rank)}` : ord(rank)} of ${P.n} with ${right} right`;
  if (P.final) {
    if (!P.settled) return { head: 'Every game is final.', place: "Adding up everyone's picks." };
    return { head: wonSentence(P, weekNo, me, names), place: P.winners.includes(me) ? `${right} right of ${wk.games.length}.${P.tied(me).some(u => !P.winners.includes(u)) ? ' You had the closest tiebreaker.' : ''}` : `You finished ${at}.` };
  }
  const chance = win == null ? '' : ` ${upper(pc(win))} chance to win the week.`;
  if (!P.started) return { head: heroId ? needSentence(wk, P, odds, heroId, me, call) : '', place: `No results yet, ${P.n} players.${chance}` };
  const out = eliminatedBy(wk, P.scored, events, me);
  const lead = P.best - right, first = P.scored.filter(s => s.correct === P.best);
  const behind = lead > 0 ? `, ${lead} behind ${first.length === 1 ? call(first[0].pid) : 'the leaders'}` : '';
  if (out) return { head: `You can't win week ${weekNo} from here.`, place: `${call(out.pid)} is ${out.ahead} ahead, and you ${out.differ ? `differ on only ${out.differ} of the games left` : 'picked every game left the same way'}. ${upper(at)}.` };
  const need = heroId ? needSentence(wk, P, odds, heroId, me, call) : '';
  if (need) return { head: need, place: `${upper(at)}${behind}.${chance}` };
  return { head: `You're ${tie ? `tied for ${ord(rank)}` : ord(rank)} of ${P.n}.`, place: `${right} right${behind}.${chance}` };
}

export { HIDDEN, NONE, isTeam, gameResult };
