// The Live, League and Season pages, the sheets for a player and a game, and replay mode. Loaded after Pick (see app.js).
// This file reads the league's picks and works out the odds; what it all looks like is in liveview.js and leagueview.js.
import { S, $, now, eventsById, POOL_TABS } from './state.js';
import { esc, morph, showSheet, sheetHtml, skeleton } from './ui.js';
import { update, busy } from './motion.js';
import { fetchScoreboard, fetchWeek } from './espn.js';
import { ROUNDS, isRound, weekOrder, sayWeek, theWeek } from './weeks.js';
import { playoffNow, playoffStatus, playoffOut, roundPicks } from './playoffs.js';
import { gameResult, isTeam } from './scoring.js';
import { weekOddsGently, winProbHome } from './odds.js';
import { rewindBoard, GAME_MS } from './replay.js';
import { leagueStandings } from './season.js';
import { winHistory } from './history.js';
import { lineChart } from './chart.js';
import { seasonOddsGently, calibrate } from './seasonodds.js';
import { friendly } from './fb.js';
import { loadWeek as loadLeagueWeek, loadMyEntries, loadRoster, revealSafe, keptReveal } from './picks.js';
import { poolWeek } from './poolweek.js';
import { loadResults } from './moneydata.js';
import { saves, pickData, loserLeft } from './pickui.js';
import { todo } from './moment.js';
import { gameSheetHtml, clockTime, lockDay, plural } from './pickview.js';
import { weekPlace, status, shortNames, effect, eliminatedBy } from './standing.js';
import { liveHtml, meansHtml, wonHtml } from './liveview.js';
import { leagueHtml, playerHtml, seasonHtml, seasonLine, rivalRows } from './leagueview.js';
import { keep } from './keep.js';
import { syncLoser, leagueLine } from './loserui.js';

const setStatus = msg => S.setStatus(msg), render = () => S.render();
const fmtTime = iso => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const meId = () => S.me.uid;
const fullName = uid => S.roster?.names[uid] ?? (uid === meId() ? S.me.name : 'Player');
const display = uid => (uid === meId() ? 'You' : fullName(uid));
const call = () => shortNames(fullName, S.roster?.active || [meId()]);
const wide = matchMedia('(min-width: 1000px)');
wide.addEventListener('change', () => { if (POOL_TABS.includes(S.tab)) render(); });
const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------- the league's picks ----------
/** A week's picks for the odds, League and Season (see poolweek.js), or null if that week was never opened. */
async function loadPool(w, asked = false) {
  const p = S.pools.get(w) || { week: null, checked: 0, mine: null, mineAt: -1, reveals: {}, busy: null };
  S.pools.set(w, p);
  p.busy ||= (async () => {
    const own = await pickData(S.season, w);   // already read by the Pick tab
    if (own) { p.week = own.week; p.mine = own.mine; p.mineAt = saves; }
    // A week that isn't open yet is looked up again when the person opens a page, or every few minutes.
    if (!p.week && (asked || Date.now() - p.checked > 5 * 60e3)) { p.checked = Date.now(); p.week = await loadLeagueWeek(S.season, w); }
    if (!p.week) return;
    if (!S.roster || Date.now() - S.rosterAt > 30 * 60e3) { S.roster = await loadRoster(); S.rosterAt = Date.now(); keep(S.me, { roster: S.roster }); }
    if (p.mineAt !== saves) { const v = saves; p.mine = await loadMyEntries(S.season, w, meId()); p.mineAt = v; }
    await Promise.all(Object.entries(p.week.groups).map(async ([gid, g]) => {
      if (p.reveals[gid] || Date.now() < g.lockAtMs + 2000) return;
      // Not loaded this time: those picks show as hidden, and the next refresh tries again.
      try { p.reveals[gid] = await revealSafe(S.season, w, gid, g.lockAtMs); } catch (e) { console.warn('picks not loaded yet', e); }
    }));
  })().finally(() => { p.busy = null; });
  await p.busy;
  return p.week ? pool(p) : null;
}
const uidsNow = () => [...new Set([...S.roster.active, meId()])];
const pool = p => (isRound(p.week.week) ? roundPicks : poolWeek)({ week: p.week, uids: S.roster.active, me: meId(), mine: p.mine, reveals: p.reveals, now: now() });

/** The playoffs so far: every round that's been opened, with its picks and scores. Sets S.po. */
async function loadPlayoffs() {
  const got = await Promise.all(ROUNDS.map(async ({ key }) => {
    if (!await loadPool(key)) return null;
    const p = S.pools.get(key), locked = Object.values(p.week.groups).some(g => Date.now() >= g.lockAtMs);
    let board = key === S.week ? S.board : S.roundBoards[key];
    if (key !== S.week && locked && !(board && (board.events.every(e => e.state === 'post') || Date.now() - board.fetchedAt < 60e3))) board = S.roundBoards[key] = await fetchWeek(S.season, key).catch(() => board);
    return { key, week: p.week, mine: p.mine, reveals: p.reveals, events: new Map((board?.events || []).map(e => [e.id, e])) };
  }));
  return S.roster ? playoffNow({ rounds: got.filter(Boolean), uids: uidsNow(), me: meId(), now: now() }) : null;
}

export async function syncPool(asked = false) {
  const w = S.week;
  try {
    const d = await loadPool(w, asked), po = isRound(w) ? await loadPlayoffs() : null;
    if (S.week === w) { S.weekData = d; S.po = po; S.poolState = d ? '' : 'closed'; S.poolErr = ''; }
  } catch (e) { if (S.week === w) { S.poolState = ''; S.poolErr = friendly(e); } }
}

/** Before the server has answered: the week from what's kept on this device (my picks, and picks shown after a lock). True if there was enough. */
export function seedPool({ week, mine, roster }) {
  if (S.connected || !week || !roster || isRound(week.week)) return false;   // the playoffs need every round
  S.roster = roster;
  const reveals = Object.fromEntries(Object.entries(week.groups).map(([gid, g]) => [gid, keptReveal(S.me.league.id, S.season, S.week, gid, g.lockAtMs)]).filter(([, r]) => r));
  S.weekData = pool({ week, mine: mine || {}, reveals });
  S.seeded = { week, mine: mine || {}, reveals };
  S.poolState = '';
  return true;
}

// ---------- Replay ----------
const etWeekday = ms => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date(ms));

function replayMarks(events) {
  const ks = [...new Set(events.map(e => Date.parse(e.date)))].sort((a, b) => a - b);
  const sun = ks.filter(k => etWeekday(k) === 'Sun');
  const marks = [];
  if (sun.length) {
    marks.push(['Sun before lock', Math.min(...sun) - 90 * 60e3]);
    for (const k of [...new Set(sun)]) marks.push([`${fmtTime(new Date(k).toISOString())} +1h`, k + 60 * 60e3]);
  }
  const mon = ks.filter(k => etWeekday(k) === 'Mon');
  if (mon.length) marks.push(['Mon 4th qtr', Math.max(...mon) + 150 * 60e3]);
  marks.push(['All final', Math.max(...ks) + GAME_MS + 60e3]);
  return marks;
}

export function renderReplayBar() {
  const bar = $('#replayBar');
  if (!S.replay) { bar.hidden = true; return; }
  bar.hidden = false;
  const marks = S.replay.real ? replayMarks(S.replay.real.events) : [];
  bar.innerHTML = `<b>Replay</b> <span>${esc(new Date(S.replay.at || Date.now()).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span>
    ${[['−1h', -60], ['−15m', -15], ['+15m', 15], ['+1h', 60]].map(([l, m]) => `<button data-step="${m}">${l}</button>`).join('')}
    <select id="replayJump"><option value="">Jump to…</option>${marks.map(([l, t]) => `<option value="${t}">${esc(l)}</option>`).join('')}</select>
    <a href="./" class="small">Exit replay</a>`;
  bar.querySelectorAll('button[data-step]').forEach(b => b.onclick = () => setReplay(S.replay.at + +b.dataset.step * 60e3));
  $('#replayJump').onchange = e => { if (e.target.value) setReplay(+e.target.value); };
}

function setReplay(at) {
  S.replay.at = at;
  S.board = rewindBoard(S.replay.real, at);
  setStatus('');
  if (POOL_TABS.includes(S.tab)) syncPool().then(render); else render();
}

/** Score refresh in replay mode: the same finished week, rewound to the chosen moment. */
export async function refreshReplay() {
  try {
    if (S.replay.realWeek !== S.week) {
      S.replay.real = await fetchScoreboard(S.season, S.week);
      S.replay.realWeek = S.week;
      S.replay.at = replayMarks(S.replay.real.events)[0]?.[1] ?? Date.parse(S.replay.real.events[0].date);
    }
    S.board = rewindBoard(S.replay.real, S.replay.at);
    S.feedError = null;
  } catch (e) { S.feedError = e.message; setStatus(`Score feed error: ${e.message}`); }
  if (POOL_TABS.includes(S.tab)) await syncPool();
  render();
}

// ---------- odds ----------
const weekKey = () => `${S.season}|${S.week}`;
const oddsKey = () => `${weekKey()}|${S.board.fetchedAt}|${S.weekData.updatedAt}|${Math.floor(now() / 60e3)}`;
/** Have I picked anything, or has anything locked? Until then the odds would only be guesses about everyone.
 *  None in the playoffs: they're won over all four rounds, and most of those games aren't known yet. */
const hasOdds = () => !isRound(S.week) && !!S.weekData && !!S.board && (S.weekData.anyLocked || Object.values(S.weekData.picks[meId()] || {}).some(isTeam));
/** The last odds worked out for this week (they may be one refresh old while new ones are on the way). */
const odds = () => (S.odds && S.oddsKey.startsWith(`${weekKey()}|`) ? S.odds : null);
const oddsFresh = () => !hasOdds() || S.oddsKey === oddsKey();
let working = null;   // { key, done }: the same odds are never worked out twice at once
async function workOutOdds() {
  const key = oddsKey();
  if (working?.key !== key) {
    const w = working = { key };
    w.done = weekOddsGently(S.weekData, eventsById(), { now: now(), focus: meId() }).then(o => {
      if (working !== w) return;   // newer scores came in meanwhile
      S.odds = o; S.oddsKey = key; working = null;
    });
  }
  await working?.done;
}
const seasonOf = pid => ({ odds: S.seasonData?.odds?.players?.[pid], row: S.seasonData?.weeks.length ? S.seasonData.rows.find(r => r.pid === pid) : null });

// ---------- what the pages show ----------
const poolNow = () => S.pools.get(S.week)?.week ? S.pools.get(S.week) : S.connected ? null : S.seeded;

/** What to say instead of my place when there are no picks to talk about, or null. */
function nothing(left) {
  const round = isRound(S.week), manager = S.me.role !== 'player';
  if (!S.weekData) {
    if (S.poolErr) return { title: "The league's picks didn't load", text: S.poolErr };
    return { title: `${theWeek(S.week)} isn't open yet`, text: weekOrder(S.week) < weekOrder(S.nowWeek) ? 'Nobody picked it here.' : manager ? `Open it on the Pick tab${round ? ' once its teams and times are set' : ''} and everyone can pick.` : `Your manager opens each ${round ? 'round once its teams and times are set' : 'week a few days before the first game'}.` };
  }
  const week = poolNow()?.week, picked = Object.values(S.weekData.picks[meId()] || {}).some(isTeam), t = now();
  const lock = week ? Math.min(...Object.values(week.groups).map(g => g.lockAtMs).filter(x => x > t)) : Infinity, at = Number.isFinite(lock) ? `${lockDay(lock, t)} at ${clockTime(lock)}` : '';
  if (!picked && left?.missing.length) return { title: `You haven't picked ${sayWeek(S.week)} yet`, text: `${plural(left.missing.length, 'game')} still open. The next lock is ${at}.`, pick: true };
  if (S.weekData.anyLocked) return null;
  const n = left?.missing.length, lose = loserLeft();
  return { title: n ? `${n} left to pick` : lose && left?.tb ? 'Your loser pool pick and tiebreaker are left' : lose ? 'Your loser pool pick is left' : left?.tb ? 'Only your tiebreaker is left' : 'Your picks are in', text: round ? `${S.week === 'P4' ? 'It locks' : 'Every game locks'} ${at}. Everyone's picks show here then.` : `The first lock is ${at}. Everyone's picks show here as each game locks.`, pick: !!(n || lose || left?.tb) };
}

function model() {
  const wk = S.weekData, byId = eventsById(), me = meId(), p = poolNow();
  const left = wk && p && !S.replay ? todo(p.week, gid => p.mine?.[gid], now()) : null;
  const m = { weekNo: S.week, now: now(), wide: wide.matches, me, events: S.board?.events || null, byId, wk, odds: odds(), names: display, left, none: nothing(left), order: [], hero: null };
  if (wk) { m.P = weekPlace(wk, byId, now()); m.out = !m.P.final && !!eliminatedBy(wk, m.P.scored, byId, me); }
  if (isRound(S.week)) {
    Object.assign(m, { po: S.po, round: S.week, out: !!S.po && !!playoffOut(S.po, me) });
    pickHero(m);
    if (S.po) m.head = playoffStatus(S.po, { me, names: display, call: call(), key: S.week, heroId: S.tab === 'grid' ? null : m.hero });
    return m;
  }
  pickHero(m);
  if (wk) m.head = status({ wk, P: m.P, odds: m.odds, events: byId, me, weekNo: S.week, names: display, call: call(), heroId: S.tab === 'grid' ? null : m.hero });   // League is about my place, Live about the game
  return m;
}

/**
 * The game that matters most to me goes on top. It stays put while the same games are on, unless another one now matters
 * clearly more (5 points) and nobody is touching the page or has scrolled down, so a refresh never swaps what I'm looking at.
 */
let stage = { key: '', hero: null, order: [] };
function pickHero(m) {
  const ev = m.events || [];
  if (!ev.length) return;
  const gain = id => (m.wk && !m.out ? effect(m.wk, m.odds, id, m.me)?.gain ?? 0 : 0), best = l => [...l].sort((a, b) => gain(b.id) - gain(a.id))[0];
  const on = ev.filter(e => e.state === 'in'), soon = ev.filter(e => e.state === 'pre');
  const key = `${weekKey()}|${!!m.odds}|${on.map(e => e.id)}|${on.length ? '' : soon[0]?.id}`;
  const want = on.length ? best(on) : soon[0] || ev.find(e => e.id === m.wk?.tiebreakGameId) || ev.at(-1);
  if (stage.key !== key || (on.length && !busy() && scrollY < 40 && gain(want.id) - gain(stage.hero) >= 0.05)) {
    stage = { key, hero: want.id, order: on.map(e => e.id).sort((a, b) => gain(b) - gain(a)) };
  }
  m.hero = stage.hero; m.order = stage.order;
}

const waiting = () => !S.weekData && !S.poolErr && S.poolState !== 'closed';
/** True if this tab can be drawn right now from what's already known. */
export const canDraw = tab => (tab === 'season' ? !!S.seasonData : !waiting() && !!S.board && (!hasOdds() || !!odds()));

function draw(tab, v) {
  if (tab === 'season') {
    if (S.seasonData) { update(v, seasonHtml(S.seasonData, { me: meId(), names: display, call: call(), sort: S.seasonSort, wide: wide.matches })); morph($('#panel'), ''); }
    return;
  }
  const m = model();
  if (tab === 'grid') { m.loser = S.replay ? '' : leagueLine(); update(v, S.board ? leagueHtml(m) : '<section class="msg"><h2>No scores right now</h2><p>ESPN\'s score feed can\'t be reached, so nothing can be added up yet.</p></section>'); morph($('#panel'), ''); }
  else {
    m.chart = chartHtml();
    m.season = S.week === S.currentWeek && !S.replay ? seasonLine(S.seasonData, meId(), call()) : '';
    const h = liveHtml(m);
    update(v, h.view); update($('#panel'), h.panel);
  }
  maybeWon(m);
}

/** Draws Live or League: at once with what's known, then again when the new odds are ready. */
export async function renderWeek(v) {
  const tab = S.tab, w = S.week;
  if (waiting() || (!S.board && !S.feedError)) { if (!v.firstChild) morph(v, skeleton()); return; }
  if (canDraw(tab) || !hasOdds()) draw(tab, v);
  if (!oddsFresh()) {
    if (!v.firstChild) morph(v, skeleton());
    await paint();
    if (S.tab !== tab || S.week !== w || !S.weekData || !S.board) return;
    await workOutOdds();
    if (S.tab !== tab || S.week !== w || !S.weekData || !S.board) return;
    draw(tab, v);
  }
  refreshSheets();
  if (tab === 'grid') syncLoser().then(yes => { if (yes && S.tab === 'grid' && S.week === w) draw('grid', v); }).catch(e => console.warn('loser pool', e));
  if (tab !== 'live' || !hasOdds()) return;
  // The chart and the season line take a moment, so they're added when they're ready.
  loadHistory();
  if (S.connected && !S.replay) seasonReady().then(() => { if (S.tab === 'live' && S.week === w) draw('live', v); }).catch(e => console.warn('season part of Live', e));
}

// ---------- chance over time ----------
/** Me plus the four most likely to win right now (once it's settled, the ones who had the best shot along the way). */
function histSeries(only = null) {
  const last = S.hist.at(-1).players, me = meId(), P = weekPlace(S.weekData, eventsById(), now()), gone = p => !P.final && !!eliminatedBy(S.weekData, P.scored, eventsById(), p), peak = p => Math.max(...S.hist.map(h => h.players[p] ?? 0));
  const others = only ? [only] : Object.keys(last).filter(p => p !== me).sort((a, b) => last[b] - last[a] || peak(b) - peak(a)).slice(0, 4);
  const c = call(), one = pid => ({ pid, label: pid === me ? 'You' : c(pid), me: only ? pid === only : pid === me, out: gone(pid) });
  return [...(me in last && only !== me ? [one(me)] : []), ...others.map(one)];
}
const chartHtml = (only = null) => (S.hist && S.histKey.startsWith(`${S.week}|`) && S.weekData?.anyLocked ? lineChart(S.hist, histSeries(only)) : '');

async function loadHistory() {
  if (!S.board || !hasOdds() || !S.weekData.anyLocked) return;
  const key = `${S.week}|${S.weekData.updatedAt}|${S.board.fetchedAt}|${S.replay ? now() : 0}`;
  if (S.histKey === key) return;
  const run = ++S.histRun;
  try {
    const pts = await winHistory(S.weekData, S.replay ? S.replay.real : S.board, now(), { cache: S.histCache, current: S.board });
    if (run !== S.histRun) return;
    // The last moment is now: the same chances as the rest of the page, not a second set worked out separately.
    const o = oddsFresh() && odds()?.players;
    S.hist = o && pts.at(-1)?.now ? [...pts.slice(0, -1), { ...pts.at(-1), players: Object.fromEntries(Object.entries(o).map(([p, x]) => [p, x.win])) }] : pts;
    S.histKey = key;
  } catch (e) { console.warn('chart', e); return; }
  if (S.tab === 'live') draw('live', $('#view'));
  refreshSheets();
}

// ---------- sheets ----------
function dialog(id, cls = 'sheet') {
  let d = document.getElementById(id);
  if (!d) { d = Object.assign(document.createElement('dialog'), { id, className: cls }); document.body.append(d); }
  return d;
}
async function playerBody() {
  const pid = S.cardPid;
  let o = odds();
  if (pid !== meId() && hasOdds()) {   // the games that matter to someone else need their own run
    const key = `${pid}|${oddsKey()}`;
    if (S.cardOdds?.key !== key) { const got = await weekOddsGently(S.weekData, eventsById(), { now: now(), focus: pid }); S.cardOdds = { key, odds: got }; }
    o = S.cardOdds.odds;
  } else if (!o && hasOdds()) { await workOutOdds(); o = odds(); }
  if (S.cardPid !== pid) return null;
  const m = model();
  m.odds = o;
  const { row, odds: so } = seasonOf(pid);
  return playerHtml(m, pid, { chart: chartHtml(pid), season: row && { row, odds: S.seasonData.over ? null : so, n: S.seasonData.rows.length, weeks: S.seasonData.weeks } });
}
export async function openCard(pid) {
  S.cardPid = pid;
  const d = dialog('card');
  d.setAttribute('aria-label', fullName(pid));
  d.innerHTML = sheetHtml(`${fullName(pid)}${pid === meId() ? ' (you)' : ''}`, skeleton(2));
  showSheet(d);
  await paint();   // the sheet opens first, then the odds for this player are worked out
  await fillCard(d);
}
async function fillCard(d) {
  const pid = S.cardPid, html = await playerBody();
  if (html && S.cardPid === pid && d.open) morph(d.querySelector('.sh-body'), html);
}
function openGame(id) {
  const e = eventsById().get(id), d = dialog('gameSheet');
  if (!e) return;
  d.dataset.game = id;
  const title = `${e.away.name} at ${e.home.name}`;
  d.setAttribute('aria-label', title);
  d.innerHTML = sheetHtml(title, gameBody(id));
  showSheet(d);
}
function gameBody(id) {
  const m = model(), e = m.byId.get(id), p = poolNow();
  const g = p?.week?.games.find(x => x.id === id);
  // Season effects come from the week the season simulation is playing out.
  const s = S.week === S.currentWeek && !S.replay ? S.seasonData?.odds?.swing.find(x => x.gameId === id) : null, mine = m.wk?.picks[m.me]?.[id];
  const flip = s && isTeam(mine) && mine !== s.team;
  const season = s?.ifTeam != null && s.ifOther != null && s.ifTeam - s.ifOther >= 0.005 ? { team: flip ? s.other : s.team, other: flip ? s.team : s.other, win: flip ? s.ifOther : s.ifTeam, lose: flip ? s.ifTeam : s.ifOther } : null;
  const top = meansHtml(m, id, { season, rivals: rivalText(m, id), pHome: gameResult(e) ? null : m.odds?.games[id]?.pHome ?? winProbHome(e, e.line) });
  if (!g) return top || `<p>${esc(fmtTime(e.date))}</p>`;
  const reveal = Object.fromEntries(Object.entries(p.reveals || {}).filter(([gid]) => now() >= p.week.groups[gid].lockAtMs));
  return gameSheetHtml({ now: now(), week: p.week, events: m.byId, reveal, names: S.roster?.names, meId: m.me }, id, top);
}
/** What my pick would do against the people near me in the season. */
function rivalText(m, id) {
  const mine = m.wk?.picks[m.me]?.[id];
  if (m.po || !isTeam(mine) || !S.seasonData || gameResult(m.byId.get(id))) return '';
  const c = call(), other = rivalRows(S.seasonData.rows, m.me).filter(r => { const p = m.wk.picks[r.pid]?.[id]; return isTeam(p) && p !== mine; }).map(r => c(r.pid));
  return other.length ? `${other.join(', ')} ${other.length === 1 ? 'has' : 'have'} the other side` : '';
}
/** Keeps an open sheet up to date. */
export function refreshSheets() {
  const c = document.getElementById('card'), g = document.getElementById('gameSheet');
  if (c?.open && S.cardPid) fillCard(c);
  if (g?.open && eventsById().has(g.dataset.game)) morph(g.querySelector('.sh-body'), gameBody(g.dataset.game));
}

/** Winning the week or the playoffs: shown once on this device, to the winner, when every game is final. */
function maybeWon(m) {
  const won = m.po || m.P;
  if (S.replay || !S.connected || !won?.settled || !won.winners.includes(m.me) || weekOrder(S.week) < weekOrder(S.nowWeek) - 1 || document.querySelector('dialog[open]')) return;
  const k = `cc.won.${m.me}.${S.me.league.id}.${m.po ? `${S.season}|playoffs` : weekKey()}`;
  try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { return; }
  const d = dialog('won', 'won');
  d.setAttribute('aria-label', m.head.head);
  d.innerHTML = wonHtml(m);
  showSheet(d);
}

document.addEventListener('click', e => {
  const p = e.target.closest?.('button[data-pid]');
  if (p) { openCard(p.dataset.pid); return; }
  if (!POOL_TABS.includes(S.tab)) return;
  const g = e.target.closest?.('button[data-sheet]'), h = e.target.closest?.('button[data-sort]');
  if (g) openGame(g.dataset.sheet);
  if (h) {
    const k = h.dataset.sort, cur = S.seasonSort, first = ['rank', 'name', 'miss'].includes(k) ? 1 : -1;
    S.seasonSort = { key: k, dir: cur.key === k ? -cur.dir : first };
    draw('season', $('#view'));
  }
});

// ---------- Season ----------
/** The season table: saved week results plus the week being played, then the odds. Sets S.seasonData. */
async function loadSeason(asked = false) {
  if (!S.results || Date.now() - S.resultsAt > (asked ? 3e3 : 10 * 60e3)) {
    S.results = (await loadResults(S.season)).filter(r => typeof r.week === 'number');
    S.resultsAt = Date.now();
  }
  const W = S.currentWeek, data = await loadPool(W);
  let board = W === S.week ? S.board : null;
  if (data && !board) {
    if (!S.curBoard || Date.now() - S.curBoard.fetchedAt > 5 * 60e3) S.curBoard = await fetchScoreboard(S.season, W);
    board = S.curBoard;
  }
  const cur = data && board ? { week: W, data, events: new Map(board.events.map(e => [e.id, e])) } : null;
  if (!S.roster) { S.roster = await loadRoster(); S.rosterAt = Date.now(); }
  const uids = [...new Set([...S.roster.active, meId()])];
  // A week counts once its first game has locked.
  const st = leagueStandings(S.results, cur?.data.anyLocked ? cur : null, uids, now());
  st.cur = cur;
  st.saved = S.results.map(r => r.week);
  st.waiting = st.saved.length ? Array.from({ length: W - 1 }, (_, i) => i + 1).filter(w => w > Math.min(...st.saved) && !st.saved.includes(w)) : [];
  st.over = st.saved.includes(18);
  st.note = S.me.role === 'player' ? 'A manager needs to save the result.' : 'Save the result in Money, under your initials at the top (it asks for the fee and prizes first; $0 is fine).';
  return st;
}

/** Table and odds together, for Live and the sheets. */
async function seasonReady() {
  const run = ++S.seasonRun, st = await loadSeason();
  st.odds = await seasonPrizeOdds(st);
  if (run === S.seasonRun) S.seasonData = st;
}

export async function renderSeason(v) {
  if (S.seasonData) draw('season', v); else if (!v.firstChild) morph(v, skeleton());
  if (!S.connected) return;
  const run = ++S.seasonRun;
  try {
    const st = await loadSeason(true);
    if (run !== S.seasonRun) return;
    st.odds = S.seasonData?.odds;   // keep showing the last odds while new ones are worked out
    S.seasonData = st;
    if (S.tab === 'season') draw('season', v);
    const o = await seasonPrizeOdds(st);
    if (run !== S.seasonRun) return;
    st.odds = o;
    if (S.tab === 'season') draw('season', v);
  } catch (e) {
    if (run === S.seasonRun && S.tab === 'season' && !S.seasonData) morph(v, `<section class="msg"><h2>The season didn't load</h2><p>${esc(friendly(e))}</p></section>`);
  }
}

// ---------- Season prize odds ----------
/** 1st/2nd/3rd chances for the season prizes. Kept for a minute: it's a few seconds of work on a phone, done in small pieces so taps still work. */
async function seasonPrizeOdds(st) {
  if (!st.weeks.length) return null;
  const W = S.currentWeek, cur = st.cur, over = st.saved.includes(W);
  const live = !over && cur && !cur.data.games.every(g => gameResult(cur.events.get(g.id)));
  const start = cur || over ? W + 1 : W;               // a week with no picks yet is simulated whole
  const key = `${S.season}|${W}|${Math.floor(now() / 60e3)}|${cur?.data.updatedAt}|${st.saved.length}|${st.rows.length}|${S.resultsAt}`;
  if (S.seasonOddsCache?.key === key) return S.seasonOddsCache.odds;
  const later = Array.from({ length: Math.max(0, 19 - start) }, (_, i) => start + i);
  await Promise.all(later.map(async w => {
    if (S.gameCounts[w] == null) {
      try { S.gameCounts[w] = (await fetchScoreboard(S.season, w)).events.length || 16; } catch { S.gameCounts[w] = 16; }
    }
  }));
  const cal = calibrate(cur ? [cur] : []);
  const odds = await seasonOddsGently({ rows: st.rows, current: live ? cur : null, futureWeeks: later.map(w => S.gameCounts[w]), cal, now: now(), focus: meId() });
  odds.cal = cal;
  S.seasonOddsCache = { key, odds };
  return odds;
}
