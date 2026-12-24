// Made-up leagues on real games, for tests/live.html and the unit tests.
import { rewindEvent } from '../js/replay.js';
import { weekOdds, rng, winProbHome } from '../js/odds.js';
import { gameResult, lockTime, tiebreakerGameId } from '../js/scoring.js';
import { poolWeek } from '../js/poolweek.js';
import { leagueStandings } from '../js/season.js';
import { weekPlace, status, shortNames, effect, eliminatedBy } from '../js/standing.js';
import { liveHtml, meansHtml, wonHtml } from '../js/liveview.js';
import { leagueHtml, playerHtml, seasonHtml, seasonLine } from '../js/leagueview.js';
import { lineChart } from '../js/chart.js';
import { gameSheetHtml } from '../js/pickview.js';

const SUN = '2026-11-15T23:40Z', LATE = '2026-11-17T03:52Z', BETWEEN = '2026-11-16T18:00Z', OVER = '2026-11-17T15:00Z', BEFORE = '2026-11-11T18:00Z', SAT = '2026-11-14T20:00Z';
const S = {
  'live-sunday': { at: SUN }, 'live-100-players': { at: SUN, n: 99 }, 'live-5-players': { at: SUN, n: 4 }, 'live-no-odds-yet': { at: SUN, noOdds: true }, 'live-monday-night': { at: LATE, long: true }, 'live-between-games': { at: BETWEEN },
  'live-out-of-it': { at: LATE, bad: true }, 'live-missed-some': { at: SUN, skip: true }, 'live-nothing-picked': { at: SAT, none: true }, 'live-before-first-lock': { at: BEFORE }, 'live-not-opened': { at: BEFORE, closed: true },
  'live-no-scores': { at: SUN, noFeed: true }, 'live-week-over': { at: OVER }, 'live-week-won': { at: OVER, win: true }, 'live-week-split': { at: OVER, win: true, split: true },
  'league-sunday': { at: SUN }, 'league-100-players': { at: SUN, n: 99, long: true }, 'league-week-over': { at: OVER }, 'league-before-first-lock': { at: BEFORE },
  'season-10-weeks': { at: SUN }, 'season-100-players-18-weeks': { at: OVER, n: 99, weeks: 18, long: true }, 'season-first-week': { at: SUN, weeks: 1 }, 'season-not-started': { at: BEFORE, weeks: 0 }, 'season-waiting': { at: SUN, waiting: [8, 9] },
  'sheet-me': { at: SUN }, 'sheet-player': { at: SUN, who: 'p1' }, 'sheet-game-live': { at: SUN }, 'sheet-game-later': { at: SUN, later: true }, 'won': { at: OVER, win: true }, 'won-split': { at: OVER, win: true, split: true },
};
export const cases = Object.keys(S);
const first = ['Ray', 'Marcy', 'Theo', 'Joan', 'Curtis', 'Nell', 'Abe', 'Lupe', 'Glenn', 'Tess'], last = ['Boyle', 'Pratt', 'Ortega', 'Vance', 'Quill', 'Marsh', 'Doyle', 'Keane', 'Stroud', 'Wills'];
const MINE = ['WSH', 'DET', 'KC', 'HOU', 'MIN', 'JAX', 'IND', 'NO', 'BUF', 'SEA', 'LAR', 'SF', 'CIN', 'BAL'];

export function build(name, data, { wide = false, at = null } = {}) {
  const o = S[name], now = Date.parse(at || o.at), tab = name.startsWith('season') ? 'season' : name.startsWith('league') ? 'grid' : 'live';
  const events = data.week10.map(e => rewindEvent(e, now)).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)), byId = new Map(o.noFeed ? [] : events.map(e => [e.id, e]));
  const finals = new Map(data.week10.map(e => [e.id, gameResult(e)]));
  const games = events.map((e, order) => { const g = { id: e.id, order, kickoff: e.date, away: e.away.abbr, home: e.home.abbr, awayName: e.away.name, homeName: e.home.name }; return { ...g, group: `L${lockTime(g)}` }; });
  const groups = Object.fromEntries(games.map(g => [g.group, { lockAtMs: lockTime(g) }])), tb = tiebreakerGameId(games), tg = games.find(g => g.id === tb).group;
  const n = o.n ?? 39, uids = ['me', ...Array.from({ length: n }, (_, i) => `p${i}`)], r = rng(11);
  const full = Object.fromEntries(uids.map((u, i) => [u, u === 'me' ? 'Matt Example' : `${first[(i - 1) % 10]} ${last[Math.floor((i - 1) / 10)]}`]));
  if (o.long) full.p0 = 'Alexandria Featherstone-Montgomery';
  const all = {};
  for (const u of uids) all[u] = Object.fromEntries(games.map(g => {
    const pre = data.week10.find(e => e.id === g.id), pH = winProbHome(rewindEvent(pre, 0), pre.line), v = r() < 0.5 + 1.5 * (pH - 0.5) ? g.home : g.away;
    return [g.id, u !== 'me' ? v : MINE.find(x => x === g.away || x === g.home)];
  }));
  if (o.win) for (const g of games) all.me[g.id] = finals.get(g.id);
  if (o.split) all.p1 = { ...all.me };
  if (o.bad) for (const g of games.slice(0, 9)) all.me[g.id] = finals.get(g.id) === g.home ? g.away : g.home;
  if (o.skip) for (const g of games.filter((_, i) => i % 4 === 1)) delete all.me[g.id];
  if (o.none) all.me = {};
  const entry = (u, gid) => ({ uid: u, picks: Object.fromEntries(games.filter(g => g.group === gid && all[u][g.id]).map(g => [g.id, all[u][g.id]])), tiebreak: gid === tg && !(u === 'me' && o.none) ? (u === 'me' || u === 'p1' && o.split ? 41 : 30 + Math.floor(rng(u.length * 7 + (+u.slice(1) || 0))() * 25)) : null,
    mgr: u === 'p1' && gid === tg ? { picks: { [games.find(g => g.group === gid).id]: all[u][games.find(g => g.group === gid).id] } } : null });
  const reveals = Object.fromEntries(Object.keys(groups).filter(g => now >= groups[g].lockAtMs).map(g => [g, uids.map(u => entry(u, g))]));
  const mine = Object.fromEntries(Object.keys(groups).map(g => [g, entry('me', g)])), week = { games, groups, tiebreakGameId: tb, tiebreakGroup: tg };
  const wk = o.closed ? null : poolWeek({ week, uids, me: 'me', mine, reveals, now }), names = u => (u === 'me' ? 'You' : full[u]), call = shortNames(u => full[u], uids);
  const left = o.none ? { missing: games.filter(g => now < groups[g.group].lockAtMs), tb: true } : { missing: [], tb: false };
  const none = o.closed ? { title: "Week 10 isn't open yet", text: 'Your manager opens each week a few days before the first game.' } : o.none ? { title: "You haven't picked week 10 yet", text: `${left.missing.length} games still open. The next lock is Sunday at noon.`, pick: true }
    : !wk.anyLocked ? { title: 'Your picks are in', text: "The first lock is Thursday at 7:15 PM. Everyone's picks show here as each game locks.", pick: false } : null;
  const m = { weekNo: 10, now, wide, me: 'me', events: o.noFeed ? null : events, byId, wk, names, left, none, order: [], hero: null };
  const who = o.who || 'me';
  if (wk) { m.P = weekPlace(wk, byId, now); m.odds = o.noOdds || none ? null : weekOdds(wk, byId, { now, focus: who, sims: 4000 }); m.out = !m.P.final && !!eliminatedBy(wk, m.P.scored, byId, 'me'); }
  const on = events.filter(e => e.state === 'in'), gain = id => (m.odds ? effect(wk, m.odds, id, 'me')?.gain ?? 0 : 0);
  m.order = on.map(e => e.id).sort((a, b) => gain(b) - gain(a));
  m.hero = m.order[0] || events.find(e => e.state === 'pre')?.id || tb;
  if (wk) m.head = status({ wk, P: m.P, odds: m.odds, events: byId, me: 'me', weekNo: 10, names, call, heroId: tab === 'grid' ? null : m.hero });

  // ---- season
  const W = o.weeks ?? 10, results = [];
  for (let w = 1; w <= W; w++) {
    if (w === W && W < 18 || o.waiting?.includes(w)) continue;
    const players = Object.fromEntries(uids.map(u => [u, { correct: 5 + Math.floor(r() * 5 + r() * 4), miss: Math.floor(r() * 20) }])), top = Math.max(...Object.values(players).map(p => p.correct));
    results.push({ week: w, players, winners: uids.filter(u => players[u].correct === top).slice(0, 1 + (w % 3 === 0)) });
  }
  const st = leagueStandings(results, W && W < 18 && wk?.anyLocked ? { week: W, data: wk, events: byId } : null, uids, now), over = W === 18, k = 1 / uids.length;
  Object.assign(st, { over, waiting: o.waiting || [], note: 'A manager needs to save the result.', odds: over ? null : { players: Object.fromEntries(st.rows.map((x, i) => { const p = i => Math.max(0, 0.34 * 0.8 ** i - 0.001 * i * k); return [x.pid, { p1: p(i), p2: p(i) * 0.7, p3: p(i) * 0.6, top3: Math.min(0.97, p(i) * 2.3), expTotal: x.total + 60 }]; })) } });
  // ---- chart: a made-up path to today's chances, enough to see how it draws
  const pts = m.odds && wk.anyLocked ? Array.from({ length: 24 }, (_, i) => ({ at: Date.parse('2026-11-13T01:00Z') + i * 2.9 * 3600e3, now: i === 23, players: Object.fromEntries(uids.map((u, j) => [u, i === 23 ? m.odds.players[u].win : Math.max(0, m.odds.players[u].win * (i / 23) + k * (1 - i / 23) + 0.03 * Math.sin(i * 0.9 + j))])) })) : [];
  const best = pts.length ? uids.filter(u => u !== 'me').sort((a, b) => m.odds.players[b].win - m.odds.players[a].win) : [];
  const chart = one => (pts.length ? lineChart(pts, one ? [{ pid: 'me', label: 'You' }, { pid: one, label: call(one), me: true }] : [{ pid: 'me', label: 'You', me: true }, ...best.slice(0, 4).map(pid => ({ pid, label: call(pid) }))]) : '');
  if (tab === 'grid') return { tab, m, view: leagueHtml(m) };
  if (tab === 'season') return { tab, m, st, view: seasonHtml(st, { me: 'me', names, call, sort: { key: 'rank', dir: 1 }, wide }) };
  if (name.startsWith('won')) return { tab, m, won: wonHtml(m) };
  if (name === 'sheet-me' || name === 'sheet-player') return { tab, m, title: full[who], sheet: playerHtml(m, who, { chart: chart(who === 'me' ? null : who), season: { row: st.rows.find(x => x.pid === who), odds: st.odds?.players[who], n: st.rows.length, weeks: st.weeks } }) };
  if (name.startsWith('sheet-game')) {
    const e = o.later ? events.find(x => x.state === 'pre') : byId.get(m.hero);
    return { tab, m, title: `${e.away.name} at ${e.home.name}`, sheet: gameSheetHtml({ now, week, events: byId, reveal: reveals, names: full, meId: 'me' }, e.id, meansHtml(m, e.id, { pHome: winProbHome(e, e.line), rivals: 'Ray Boyle, Nell Boyle have the other side' })) };
  }
  m.chart = chart();
  m.season = none || o.noOdds ? '' : seasonLine(st, 'me', call);
  return { tab, m, ...liveHtml(m) };
}
