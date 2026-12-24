// The page after sign-in: tabs, scores, and the Live, Grid and Season pages.
// Pick, Money and Manage have their own files (pickui.js, moneyui.js, manage.js).
//
// Read budget: scores come from ESPN. A week's picks are read once per lock group and kept in the browser (picks.js),
// and past weeks come from the results managers save (moneydata.js), so score refreshes read nothing from Firestore.
import { fetchScoreboard } from './espn.js';
import { scorePlayers, gameResult, HIDDEN, NONE, isTeam } from './scoring.js';
import { weekOdds, winProbHome } from './odds.js';
import { rewindBoard, GAME_MS } from './replay.js';
import { leagueStandings, weekSummary } from './season.js';
import { winHistory } from './history.js';
import { lineChart, attachChartHover } from './chart.js';
import { seasonOdds, calibrate } from './seasonodds.js';
import { friendly } from './fb.js';
import { gate } from './auth.js';
import { loadWeek as loadLeagueWeek, loadMyEntries, loadRoster, revealSafe } from './picks.js';
import { poolWeek } from './poolweek.js';
import { loadResults } from './moneydata.js';
import { renderManage } from './manage.js';
import { renderPick, saves } from './pickui.js';
import { renderMoney } from './moneyui.js';

const S = {
  me: null, season: null, seasonType: null, currentWeek: null, week: null, tab: 'pick', timer: null,
  board: null, feedError: null,
  // Replay mode (?replay=<week>): a finished week played back at a chosen moment.
  replay: null,                                  // { at: ms, real: final board, realWeek }
  pools: new Map(), roster: null, rosterAt: 0,   // what's been read from the league: week -> { week, mine, reveals }
  weekData: null, poolState: '', poolErr: '',    // this week's picks; poolState: '' | 'loading' | 'closed' (not opened yet)
  odds: null, oddsKey: '',
  hist: null, histKey: '', histCache: new Map(), histRun: 0,   // win-% over time
  results: null, resultsAt: 0, curBoard: null,
  seasonData: null, seasonSort: { key: 'rank', dir: 1 }, seasonRun: 0, seasonOddsCache: null, gameCounts: {},
  cardPid: null, openGames: new Set(),
};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => (S.replay?.at ?? Date.now());
const fmtTime = iso => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const meId = () => S.me.uid;
const display = uid => S.roster?.names[uid] ?? (uid === meId() ? S.me.name : 'Player');
/** "First L." for tight spots. */
const shortName = uid => { const w = display(uid).trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w.at(-1)[0]}.` : w[0]; };
const plink = pid => `<button class="plink" data-pid="${esc(pid)}">${esc(display(pid))}</button>`;
const eventsById = () => new Map((S.board?.events || []).map(e => [e.id, e]));
const POOL_TABS = ['live', 'grid', 'season'];    // the pages that need everyone's picks
const setStatus = msg => { $('#status').textContent = msg; };

async function init() {
  try {
    const b = await fetchScoreboard();
    S.season = b.season; S.seasonType = b.seasonType;
    S.currentWeek = b.seasonType === 3 ? 18 : b.seasonType === 2 ? b.week : 1;   // playoffs: the last week; before the season: the first
  } catch (e) {
    S.season = new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0); S.currentWeek = 1; S.feedError = e.message;
  }
  const rw = parseInt(new URLSearchParams(location.search).get('replay'), 10);
  if (rw >= 1 && rw <= 18) S.replay = { at: null, real: null, realWeek: null };
  $('#weekSel').innerHTML = Array.from({ length: 18 }, (_, i) => i + 1).map(w => `<option value="${w}">Week ${w}${w === S.currentWeek ? ' (now)' : ''}</option>`).join('');
  $('#weekSel').onchange = e => showWeek(+e.target.value);
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => openTab(b.dataset.tab)));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !S.replay) refresh(); });
  // Any player name on the page opens their card.
  document.addEventListener('click', e => { const b = e.target.closest('.plink, .board li[data-pid]'); if (b) openCard(b.dataset.pid); });
  await showWeek(S.replay ? rw : S.currentWeek);
}

async function openTab(tab) {
  S.tab = tab;
  const need = POOL_TABS.includes(tab);
  if (need && !S.weekData) S.poolState = 'loading';
  render();
  if (!need) return;
  await syncPool(true);
  if (S.tab === tab) render();
}

async function showWeek(w) {
  S.week = w;
  $('#weekSel').value = w;
  S.weekData = null; S.hist = null; S.board = null; S.poolState = 'loading'; S.poolErr = '';
  await refresh();
}

// ---------- the league's picks ----------
/** A week's picks for the odds, Grid and Season (see poolweek.js), or null if that week was never opened. */
async function loadPool(w, asked = false) {
  const p = S.pools.get(w) || { week: null, checked: 0, mine: null, mineAt: -1, reveals: {}, busy: null };
  S.pools.set(w, p);
  p.busy ||= (async () => {
    // A week that isn't open yet is looked up again when the person opens a page, or every few minutes.
    if (!p.week && (asked || Date.now() - p.checked > 5 * 60e3)) { p.checked = Date.now(); p.week = await loadLeagueWeek(S.season, w); }
    if (!p.week) return;
    if (!S.roster || Date.now() - S.rosterAt > 30 * 60e3) { S.roster = await loadRoster(); S.rosterAt = Date.now(); }
    if (p.mineAt !== saves) { const v = saves; p.mine = await loadMyEntries(S.season, w, meId()); p.mineAt = v; }
    await Promise.all(Object.entries(p.week.groups).map(async ([gid, g]) => {
      if (p.reveals[gid] || Date.now() < g.lockAtMs + 2000) return;
      // Not loaded this time: those picks show as hidden, and the next refresh tries again.
      try { p.reveals[gid] = await revealSafe(S.season, w, gid, g.lockAtMs); } catch (e) { console.warn('picks not loaded yet', e); }
    }));
  })().finally(() => { p.busy = null; });
  await p.busy;
  return p.week ? poolWeek({ week: p.week, uids: S.roster.active, me: meId(), mine: p.mine, reveals: p.reveals, now: now() }) : null;
}

async function syncPool(asked = false) {
  const w = S.week;
  try {
    const d = await loadPool(w, asked);
    if (S.week === w) { S.weekData = d; S.poolState = d ? '' : 'closed'; S.poolErr = ''; }
  } catch (e) { if (S.week === w) { S.poolState = ''; S.poolErr = friendly(e); } }
}

/** What to show instead of picks when there are none to show. */
function noPicks() {
  if (S.poolErr) return `<p class="err">Couldn't load the league's picks: ${esc(S.poolErr)}</p>`;
  if (S.poolState === 'loading') return '<p class="muted">Loading picks…</p>';
  return `<p class="empty">Week ${S.week} isn't open for picks${S.week < S.currentWeek ? '' : ' yet'}.</p>`;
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

function renderReplayBar() {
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

async function refresh() {
  if (S.replay) {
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
    return;
  }
  const w = S.week;
  try {
    const b = await fetchScoreboard(S.season, w);
    if (S.week !== w) return;   // another week was chosen meanwhile
    S.board = b;
    S.feedError = null;
    const live = S.board.events.some(e => e.state === 'in');
    document.body.classList.toggle('is-live', live);
    const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    $('#status').innerHTML = live ? `Live<span class="t"> · ${esc(t)}</span>` : esc(t);   // phones show just "Live"
  } catch (e) {
    S.feedError = e.message;
    setStatus(`Score feed error: ${e.message}`);
  }
  // Manage and Money read a lot and hold forms, so score refreshes don't redraw them; changing the week does.
  const idle = (['members', 'money'].includes(S.tab) && S.managed === `${S.season}|${S.week}`);
  if (POOL_TABS.includes(S.tab)) await syncPool();
  if (S.week !== w) return;
  if (!idle) render();
  schedule();
}

function schedule() {
  clearTimeout(S.timer);
  const now = Date.now();
  const busy = (S.board?.events || []).some(e => e.state === 'in' || (e.state === 'pre' && Date.parse(e.date) - now < 15 * 60e3));
  S.timer = setTimeout(refresh, busy ? 30e3 : 5 * 60e3);
}

function render() {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  renderReplayBar();
  const v = $('#view'), manager = S.me.role === 'manager' || S.me.role === 'admin';
  if (S.tab === 'members' && !manager) S.tab = 'pick';
  if (S.tab === 'pick') renderPick(v, { season: S.season, week: S.week, board: S.board, me: S.me, active: () => S.tab === 'pick' && !S.replay });
  else if (S.tab === 'live') renderLive(v);
  else if (S.tab === 'grid') v.innerHTML = renderGrid();
  else if (S.tab === 'season') renderSeason(v);
  else {
    S.managed = `${S.season}|${S.week}`;
    if (S.tab === 'money') renderMoney(v, { season: S.season, week: S.week, seasonType: S.seasonType, currentWeek: S.currentWeek, me: S.me });
    else renderManage(v, { season: S.season, week: S.week, me: S.me });
  }
  if (S.tab === 'live') loadHistory();
  if (S.cardPid && $('#card').open) renderCard();
}

// ---------- Odds ----------
function odds() {
  if (!S.weekData || !S.board) return null;
  const key = `${S.season}|${S.week}|${S.board.fetchedAt}|${S.weekData.updatedAt}|${Math.floor(now() / 60e3)}`;
  if (S.oddsKey !== key) {
    S.odds = weekOdds(S.weekData, eventsById(), { now: now(), focus: meId() });
    S.oddsKey = key;
  }
  return S.odds;
}

const pct = x => (x == null ? '–' : x >= 0.995 && x < 1 ? '>99%' : x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);
/** Win chance label: "out" only when the player's max is below someone's current correct count. */
function winLabel(win, max, bestCorrect) {
  if (max < bestCorrect) return 'out';
  return win === 0 ? '<1%' : pct(win);
}

// ---------- Live ----------
/** Have I picked anything, or has anything locked? Until then the odds would only be guesses about everyone. */
const hasOdds = () => !!S.weekData && (S.weekData.anyLocked || Object.values(S.weekData.picks[meId()] || {}).some(isTeam));

function renderLive(v) {
  v.innerHTML = liveHtml();
  wireLive(v);
  if (!hasOdds()) return;
  // The season part (top-3 chance, rivals) takes a moment, so it's added when it's ready.
  const w = S.week;
  seasonReady().then(() => { if (S.tab === 'live' && S.week === w && S.seasonData !== v.seasonShown) { v.innerHTML = liveHtml(); wireLive(v); attachChartHover(v); } })
    .catch(e => console.warn('season part of Live', e));
}

function wireLive(v) {
  v.seasonShown = S.seasonData;
  // Remember which games are open, so live refreshes don't close them.
  v.querySelectorAll('details.sg').forEach(d => d.addEventListener('toggle', () => { if (d.open) S.openGames.add(d.dataset.gid); else S.openGames.delete(d.dataset.gid); }));
}

function liveHtml() {
  if (!S.board) return S.feedError ? `<p class="empty">Score feed unavailable: ${esc(S.feedError)}.</p>` : '<p class="muted">Loading scores…</p>';
  const nLive = S.board.events.filter(e => e.state === 'in').length;
  const top = !S.weekData ? noPicks()
    : !hasOdds() ? `<p class="empty">Make your week ${S.week} picks to see your odds and who to root for.</p>`
    : `${oddsCard()}${mattersHtml()}`;
  const chart = hasOdds() && S.weekData.anyLocked ? `<section class="histbox"><h3>Chance to win week ${S.week}</h3><div id="histChart">${S.hist && S.histKey.startsWith(`${S.week}|`) ? histChartHtml() : '<p class="muted small">Working out the week so far…</p>'}</div></section>` : '';
  return `${top}
    <div class="section-title"><h2>All games</h2><span class="muted small">${S.board.events.length} this week${nLive ? ` · ${nLive} live` : ''}</span></div>
    <section class="games">${S.board.events.map(gameCard).join('')}</section>
    ${chart}${hasOdds() ? rivalsHtml() : ''}`;
}

/** My place in the season odds and table, if worked out. */
const seasonOf = pid => ({ odds: S.seasonData?.odds?.players?.[pid], row: S.seasonData?.weeks.length ? S.seasonData.rows.find(r => r.pid === pid) : null });

function oddsCard() {
  const o = odds(), me = meId(), ev = eventsById();
  const scored = scorePlayers(S.weekData, ev, now());
  const mine = scored.find(s => s.pid === me);
  const best = Math.max(0, ...scored.map(s => s.correct));
  const sum = weekSummary(S.weekData, ev, now());
  const win = o.players[me].win, n = sum.winners.length;
  // Truly out: someone leads you by more picks than the games left where your picks differ.
  const elim = sum.final ? null : eliminatedBy(S.weekData, scored, me);
  const [cls, big, text] = sum.final
    ? (sum.winners.includes(me) ? ['', n > 1 ? 'Split it' : 'Won', n > 1 ? `${n} ways, week ${S.week}` : `week ${S.week}`] : ['out', 'Over', `${sum.winners.map(p => esc(shortName(p))).join(' and ')} won week ${S.week}`])
    : elim ? ['out', 'Out', `${esc(shortName(elim.pid))} is ${elim.ahead} ahead; you differ on ${elim.differ ? `only ${elim.differ}` : 'no'} game${elim.differ === 1 ? '' : 's'} left`]
    : win === 0 ? ['out', '~0%', 'possible on paper, but no way through in 10,000 tries']
    : ['', winLabel(win, mine.max, best), 'chance to win the week'];
  const { odds: so, row } = seasonOf(me);
  const top = Object.entries(o.players).sort((a, b) => b[1].win - a[1].win).slice(0, 5);
  const topMax = Math.max(0.01, ...top.map(([, x]) => x.win));
  const line = (pid, text, share) => `<li class="${pid === me ? 'me' : ''}">${plink(pid)}<span class="num">${text}</span><span class="bar"><i style="width:${(100 * share).toFixed(1)}%"></i></span></li>`;
  const list = sum.final
    ? [...scored].sort((a, b) => sum.winners.includes(b.pid) - sum.winners.includes(a.pid) || b.correct - a.correct).slice(0, 5).map(s => line(s.pid, `${s.correct} right`, s.correct / Math.max(1, best)))
    : top.map(([pid, x]) => line(pid, pct(x.win), x.win / topMax));
  const hidden = Object.values(S.weekData.picks).some(p => Object.values(p).includes(HIDDEN));
  return `<section class="odds">
    <div><div class="eyebrow">Week ${S.week} · your odds</div>
      <div class="big ${cls}"><b>${big}</b> <span>${text}</span></div>
      <div class="meter"><i style="width:${(100 * win).toFixed(1)}%"></i></div>
      <div class="statrow"><span class="chip">${mine.correct} right</span>${sum.final ? '' : `<span class="chip">max ${mine.max}</span><span class="chip">projected ${o.players[me].expCorrect.toFixed(1)}</span>`}</div>
      ${so || row ? `<div class="statrow">${so ? `<span class="chip acc">Season top 3: ${pctS(so.top3)}</span>` : ''}${row ? `<span class="chip me">Season rank ${row.rank} · ${row.total} right</span>` : ''}</div>` : ''}
      ${hidden ? '<div class="note2">Picks for games that haven\'t locked are hidden. The odds assume those split like the rest of the league, leaning to the favorite.</div>' : ''}
    </div>
    <div><div class="eyebrow">${sum.final ? 'Final standings' : `Most likely to win week ${S.week}`}</div>
      ${S.weekData.anyLocked ? `<ul class="rank-list">${list.join('')}</ul>` : '<p class="muted small">This list starts when the first game locks and those picks show.</p>'}
    </div>
  </section>`;
}

function splitCounts(gameId) {
  const c = { HIDDEN: 0, NONE: 0 };
  for (const p of Object.values(S.weekData?.picks || {})) { const v = p[gameId] ?? NONE; c[v] = (c[v] || 0) + 1; }
  return c;
}

function gameCard(e) {
  const me = meId(), o = hasOdds() ? odds() : null;
  const res = gameResult(e);
  const c = S.weekData ? splitCounts(e.id) : null;
  const myPick = S.weekData?.picks?.[me]?.[e.id];
  const lineObj = e.line;
  const line = lineObj ? `${esc(lineObj.details || 'EVEN')}${lineObj.overUnder != null ? ` · O/U ${lineObj.overUnder}` : ''}` : '';
  // Win-probability bar: favorite in the accent color, underdog in grey.
  let wpbar = '';
  if (!res) {
    const pHome = o?.games[e.id]?.pHome ?? winProbHome(e, lineObj);
    const homeFav = pHome >= 0.5;
    wpbar = `<div class="wpbar" title="Chance to win">
      <div class="lbl"><span class="${homeFav ? '' : 'fav'}">${esc(e.away.abbr)} ${pct(1 - pHome)}</span><span class="${homeFav ? 'fav' : ''}">${pct(pHome)} ${esc(e.home.abbr)}</span></div>
      <div class="track"><i style="width:${(100 * (1 - pHome)).toFixed(1)}%;background:${homeFav ? 'var(--line-2)' : 'var(--accent)'}"></i><i style="flex:1;background:${homeFav ? 'var(--accent)' : 'var(--line-2)'}"></i></div>
    </div>`;
  }
  const row = t => `
    <div class="team ${res && res === t.abbr ? 'won' : ''} ${res && res !== t.abbr && res !== 'TIE' ? 'lost' : ''}">
      ${t.logo ? `<img src="${esc(t.logo)}" alt="" width="30" height="30" loading="lazy">` : '<span></span>'}
      <div class="nm"><span class="abbr">${esc(t.abbr)}</span><span class="rec">${esc(t.record)}</span>${e.possession === t.abbr ? '<span class="ball" title="Possession">●</span>' : ''}</div>
      <span class="score">${e.state === 'pre' ? '' : esc(t.score)}</span>
    </div>`;
  const status = e.state === 'pre' ? fmtTime(e.date) : e.state === 'post' ? esc(e.detail || 'Final') : esc(e.detail);
  let pool = '';
  if (c) {
    const parts = [`${e.away.abbr} ${c[e.away.abbr] || 0}`, `${e.home.abbr} ${c[e.home.abbr] || 0}`];
    if (c.HIDDEN) parts.push(`${c.HIDDEN} hidden`);
    if (c.NONE) parts.push(`${c.NONE} no pick`);
    const mine = myPick ? `<span class="chip ${res ? (myPick === res ? 'ok' : 'bad') : 'me'}">You: ${esc(isTeam(myPick) ? myPick : myPick === HIDDEN ? 'hidden' : 'no pick')}${res && isTeam(myPick) ? (myPick === res ? ' ✓' : ' ✗') : ''}</span>` : '';
    pool = `<div class="pool">${mine}<span class="split">League ${parts.join(' · ')}</span></div>`;
  }
  return `<article class="game ${e.state}">
    <div class="gtop"><span class="gstatus ${e.state === 'in' ? 'live' : ''} ${e.state === 'post' ? 'final' : ''}">${status}</span>${e.id === S.weekData?.tiebreakGameId ? '<span class="tag tb">Tiebreaker</span>' : ''}<span class="net">${esc(e.broadcast)}</span></div>
    ${row(e.away)}${row(e.home)}
    ${e.state === 'in' && e.downDistance ? `<div class="sit">${esc(e.downDistance)}${e.redZone ? ' · <b>red zone</b>' : ''}</div>` : ''}
    ${wpbar}
    ${line ? `<div class="line">${line}</div>` : ''}
    ${pool}
  </article>`;
}

// ---------- Games that matter: the ones that move your week or season, with what each result does ----------
const teamLogo = t => (t.logo ? `<img src="${esc(t.logo)}" alt="">` : '<span></span>');
const pctS = x => (x == null ? '–' : x > 0 && x < 0.005 ? '<1%' : pct(x));

/**
 * Is `me` mathematically out of the week? Returns the player who has them beat, or null.
 * Out when someone leads you by more picks than the games left where your picks differ: every game
 * you both picked the same way moves you both, so only the differing ones can close the gap.
 * Hidden or missing picks on a game count as differing (they could still go your way).
 */
function eliminatedBy(wk, scored, me) {
  const mine = scored.find(s => s.pid === me);
  if (!wk || !mine) return null;
  const open = wk.games.filter(g => !gameResult(eventsById().get(g.id)));
  let worst = null;
  for (const s of scored) {
    const ahead = s.correct - mine.correct;
    if (s.pid === me || ahead <= 0) continue;
    const differ = open.filter(g => { const a = wk.picks[me]?.[g.id], b = wk.picks[s.pid]?.[g.id]; return !(isTeam(a) && isTeam(b) && a === b); }).length;
    if (ahead > differ && (!worst || ahead - differ > worst.ahead - worst.differ)) worst = { pid: s.pid, ahead, differ };
  }
  return worst;
}

/** People near you in the season table, plus the top three. */
function rivalRows() {
  const st = S.seasonData, me = meId(), mine = seasonOf(me).row;
  if (!mine) return [];
  return st.rows.filter(r => r.pid !== me && (Math.abs(r.total - mine.total) <= 3 || r.rank <= 3)).sort((a, b) => b.total - a.total).slice(0, 8);
}

function mattersHtml() {
  const me = meId(), wk = S.weekData, o = odds(), ev = eventsById();
  const out = !!eliminatedBy(wk, scorePlayers(wk, ev, now()), me);
  // Season effects come from the week the season simulation is playing out.
  const ss = S.week === S.currentWeek && !S.replay ? S.seasonData?.odds?.swing : null;
  const gain = s => (s?.ifTeam != null && s?.ifOther != null ? s.ifTeam - s.ifOther : 0);
  const left = S.board.events.filter(e => !gameResult(e));
  if (!left.length) return '';
  // Only games that move your odds by 3 points or more: smaller effects are mostly simulation noise.
  const list = left.map(e => {
    const week = o.swing.find(x => x.gameId === e.id), season = ss?.find(x => x.gameId === e.id);
    return { e, week, season, w: out ? 0 : gain(week), s: gain(season) };
  }).filter(x => Math.max(x.w, x.s) >= 0.03).sort((a, b) => Math.max(b.w, b.s) - Math.max(a.w, a.s));
  const rivals = rivalRows();

  const rivalLine = (gid, team) => {
    const mine = wk.picks[me]?.[gid];
    if (!isTeam(mine) || !rivals.length) return '';
    const net = r => { const p = wk.picks[r.pid]?.[gid]; return isTeam(p) ? (mine === team ? 1 : 0) - (p === team ? 1 : 0) : 0; };
    const up = rivals.filter(r => net(r) > 0), down = rivals.filter(r => net(r) < 0);
    const names = l => l.map(r => esc(shortName(r.pid))).join(', ');
    if (!up.length && !down.length) return '';
    return `<div class="fx"><span class="k">Rivals</span><span>if ${esc(team)} wins: ${up.length ? `<span class="ok">+1 on ${names(up)}</span>` : ''}${up.length && down.length ? ' · ' : ''}${down.length ? `<span class="bad">−1 on ${names(down)}</span>` : ''}</span></div>`;
  };
  const card = ({ e, week, season, w, s }) => {
    // Who to root for: the side that helps you more, this week if you're alive, else the season.
    const forWeek = w >= s, root = (forWeek ? week : season).team;
    const pHome = o.games[e.id]?.pHome ?? winProbHome(e, e.line), p = root === e.home.abbr ? pHome : 1 - pHome;
    const status = e.state === 'in' ? `<span class="gstatus live">${esc(e.detail)}</span>` : `<span class="gstatus">${esc(fmtTime(e.date))}</span>`;
    const tm = t => `<div class="sgt ${root === t.abbr ? 'root' : ''}">${teamLogo(t)}<span class="abbr">${esc(t.abbr)}</span>${e.possession === t.abbr ? '<span class="ball">●</span>' : ''}
        <span class="score">${e.state === 'pre' ? '' : esc(t.score)}</span></div>`;
    const myPick = wk.picks[me]?.[e.id], c = splitCounts(e.id);
    const fx = [
      w >= 0.005 ? `<div class="fx"><span class="k">This week</span><span>win chance <span class="from">${pctS(week.ifOther)}</span> → <span class="to">${pctS(week.ifTeam)}</span> if ${esc(week.team)} wins</span></div>` : '',
      s >= 0.005 ? `<div class="fx"><span class="k">Season</span><span>top 3 <span class="from">${pctS(season.ifOther)}</span> → <span class="to">${pctS(season.ifTeam)}</span> if ${esc(season.team)} wins</span></div>` : '',
      season ? rivalLine(e.id, root) : '',
      `<div class="fx"><span class="k">Picks</span><span>you: ${esc(isTeam(myPick) ? myPick : 'no pick')} · league ${esc(e.away.abbr)} ${c[e.away.abbr] || 0} · ${esc(e.home.abbr)} ${c[e.home.abbr] || 0}${c.HIDDEN ? ` · ${c.HIDDEN} hidden` : ''}</span></div>`,
    ].join('');
    return `<details class="sg ${e.state}" data-gid="${esc(e.id)}"${S.openGames.has(e.id) ? ' open' : ''}>
      <summary><div class="sgs">${status}</div><div class="sgteams">${tm(e.away)}${tm(e.home)}</div>
        <div class="sgr"><span class="rootlbl">Root for</span><span class="wpbig acc">${esc(root)} ${pct(p)}</span><span class="impact">+${Math.round(100 * (forWeek ? w : s))} ${forWeek ? 'week' : 'season'}</span></div></summary>
      <div class="sgfx">${fx}</div>
    </details>`;
  };
  return `<div class="section-title"><h2>Games that matter</h2><span class="muted small">${list.length} of ${left.length} left${list.length ? " · tap for details" : ""}</span></div>
    ${list.length ? `<div class="sgl">${list.map(card).join('')}</div>` : '<p class="empty">None of the games left moves your odds by 3 points or more.</p>'}`;
}

function rivalsHtml() {
  const rivals = rivalRows(), mine = seasonOf(meId()).row;
  if (!rivals.length) return '';
  return `<div class="section-title"><h2>Season rivals</h2><span class="muted small">gap to you · top-3 chance</span></div>
    <ul class="board">${rivals.map(r => {
      const gap = r.total - mine.total, so = seasonOf(r.pid).odds;
      return `<li data-pid="${esc(r.pid)}"><span class="rk ${r.rank <= 3 ? `r${r.rank}` : ''}">${r.rank}</span><span class="who">${plink(r.pid)}</span><span class="pctcell"><b class="${gap > 0 ? 'bad' : gap < 0 ? 'ok' : 'muted'}">${gap > 0 ? `+${gap}` : gap < 0 ? `−${-gap}` : 'tied'}</b><span class="muted small">${so ? pctS(so.top3) : ''}</span></span></li>`;
    }).join('')}</ul>`;
}

// ---------- Grid: everyone's picks ----------
function gridTable(rows, best) {
  const wk = S.weekData, games = [...wk.games].sort((a, b) => a.order - b.order);
  const head = games.map(g => `<th class="g ${g.id === wk.tiebreakGameId ? 'tb' : ''}" title="${esc(g.awayName)} at ${esc(g.homeName)}">${esc(g.away)}<br>${esc(g.home)}</th>`).join('');
  const cell = (r, c) => {
    const mgr = wk.mgr[r.pid]?.[c.gameId];
    return `<td class="pk ${c.state || ''}"${mgr ? ' title="Set by a manager"' : ''}>${c.value === HIDDEN ? '·' : c.value === NONE ? '—' : esc(c.value)}${mgr ? '<sup>M</sup>' : ''}</td>`;
  };
  const body = rows.map(r => `<tr class="${r.isMe ? 'me' : ''}"><th class="pname">${plink(r.pid)}</th>
      <td class="num">${r.correct}</td><td class="num muted">${r.max}</td><td class="num">${r.winText}</td>
      ${r.cells.map(c => cell(r, c)).join('')}<td class="num muted">${wk.tiebreak[r.pid] ?? ''}</td></tr>`).join('');
  return `<div class="tablewrap"><table class="grid">
    <thead><tr><th class="pname">Player</th><th class="num">W</th><th class="num">Max</th><th class="num" title="Chance to win the week">Win</th>${head}<th class="num" title="Tiebreaker: guess for the Monday total">TB</th></tr></thead>
    <tbody>${body}</tbody></table></div>`;
}

function renderGrid() {
  if (!S.weekData || !S.board) return !S.weekData ? noPicks() : S.feedError ? `<p class="empty">Score feed unavailable: ${esc(S.feedError)}.</p>` : '<p class="muted">Loading scores…</p>';
  const me = meId(), o = odds();
  const scored = scorePlayers(S.weekData, eventsById(), now()).map(s => ({ ...s, label: display(s.pid), isMe: s.pid === me, win: o.players[s.pid].win }));
  for (const r of scored) r.winText = eliminatedBy(S.weekData, scored, r.pid) ? 'out' : winLabel(r.win, r.max, Math.max(0, ...scored.map(s => s.correct)));
  scored.sort((a, b) => (b.isMe - a.isMe) || (b.correct - a.correct) || (b.win - a.win) || (b.max - a.max) || a.label.localeCompare(b.label));
  const best = Math.max(0, ...scored.map(s => s.correct)), mgr = Object.keys(S.weekData.mgr).length;
  return `<div class="section-title"><h2>Week ${S.week} picks</h2><span class="muted small">${scored.length} player${scored.length === 1 ? '' : 's'}${S.weekData.anyLocked ? '' : ' · others show after each lock'}</span></div>
    <div class="only-desktop">
      <div class="legendrow"><span class="pk win">right</span><span class="pk loss">wrong</span><span class="pk open">pending</span><span>· hidden until it locks</span><span>— no pick</span>${mgr ? '<span><sup>M</sup> set by a manager</span>' : ''}<span>Tap a name for their card</span></div>
      ${gridTable(scored, best)}
    </div>
    <div class="only-phone">${leaderboardHtml(scored, best)}</div>`;
}

/** Phone view of the Grid: a ranked list; tapping a player opens their card with their picks. */
function leaderboardHtml(scored, best) {
  const rows = [...scored].sort((a, b) => (b.win - a.win) || (b.correct - a.correct) || (b.max - a.max) || a.label.localeCompare(b.label));
  const me = rows.find(r => r.isMe);
  const maxWin = Math.max(0.01, ...rows.map(r => r.win));
  const row = (r, i) => `<li class="${r.isMe ? 'me' : ''}" data-pid="${esc(r.pid)}">
      <span class="rk ${i < 3 ? `r${i + 1}` : ''}">${i + 1}</span>
      <span class="who">${plink(r.pid)}<span class="muted small">${r.correct} right · max ${r.max}</span></span>
      <span class="pctcell"><span class="mini"><i style="width:${(100 * r.win / maxWin).toFixed(0)}%"></i></span><b>${r.winText}</b></span>
    </li>`;
  return `${me ? `<ul class="board"><li class="me pinned" data-pid="${esc(me.pid)}"><span class="rk">★</span><span class="who">${plink(me.pid)}<span class="muted small">${me.correct} right · max ${me.max}</span></span><span class="pctcell"><b>${me.winText}</b></span></li></ul>` : ''}
    <ul class="board">${rows.map(row).join('')}</ul>
    <p class="muted small">Ranked by chance to win the week. Tap anyone to see their picks.</p>`;
}

// ---------- Win % over time ----------
/** Me plus the four players most likely to win right now. Colors follow the player, not the rank. */
function histSeries(extra = null) {
  const last = S.hist.at(-1).players;
  const me = meId();
  const peak = p => Math.max(...S.hist.map(h => h.players[p] ?? 0));
  // Most likely now; once the week is settled, the ones who had the best shot along the way.
  const others = Object.keys(last).filter(p => p !== me && p !== extra).sort((a, b) => last[b] - last[a] || peak(b) - peak(a)).slice(0, extra ? 3 : 4);
  if (extra && extra !== me) others.push(extra);
  others.sort((a, b) => display(a).localeCompare(display(b)));
  const s = [];
  if (me && me in last) s.push({ pid: me, label: `${display(me)} (you)`, slot: 1, me: true });
  others.forEach((pid, i) => s.push({ pid, label: display(pid), slot: i + 2 }));
  return s;
}
const histChartHtml = () => lineChart(S.hist, histSeries());

async function loadHistory() {
  if (!S.board || !hasOdds() || !S.weekData.anyLocked) return;
  const key = `${S.week}|${S.weekData.updatedAt}|${S.board.fetchedAt}|${S.replay ? now() : 0}`;
  if (S.histKey === key) { const box = $('#histChart'); if (box) attachChartHover(box); return; }
  const run = ++S.histRun;
  try {
    const base = S.replay ? S.replay.real : S.board;
    const pts = await winHistory(S.weekData, base, now(), { cache: S.histCache, current: S.board });
    if (run !== S.histRun) return;
    S.hist = pts; S.histKey = key;
  } catch (e) {
    const box = $('#histChart');
    if (box) box.innerHTML = `<p class="err small">Chart failed: ${esc(e.message)}</p>`;
    return;
  }
  const box = $('#histChart');
  if (box && S.tab === 'live') { box.innerHTML = histChartHtml(); attachChartHover(box); }
  if (S.cardPid && $('#card').open) renderCard();
}

// ---------- Player card ----------
function openCard(pid) {
  S.cardPid = pid;
  const d = $('#card');
  if (!d.dataset.wired) {
    d.dataset.wired = '1';
    d.addEventListener('click', e => { if (e.target === d) d.close(); });   // tap outside closes
    d.addEventListener('close', () => { S.cardPid = null; });
  }
  renderCard();
  if (!d.open) d.showModal();
}

function renderCard() {
  const pid = S.cardPid, d = $('#card');
  if (!pid) return;
  const me = meId();
  let body = '';
  const picks = S.weekData?.picks?.[pid];
  if (picks && S.board) {
    const ev = eventsById();
    const scored = scorePlayers(S.weekData, ev, now());
    const mine = scored.find(s => s.pid === pid);
    const best = Math.max(0, ...scored.map(s => s.correct));
    const o = weekOdds(S.weekData, ev, { now: now(), focus: pid });
    const win = o.players[pid].win;
    const sum = weekSummary(S.weekData, ev, now());
    const [cls, status] = sum.final
      ? (sum.winners.includes(pid) ? ['ok', sum.winners.length > 1 ? `Split week ${S.week} (${sum.winners.length} ways)` : `Won week ${S.week}`] : ['', 'Week over'])
      : mine.max < best ? ['bad', "Out: can't catch the leader"]
      : win >= 0.995 ? ['ok', 'All but certain']
      : win === 0 ? ['bad', 'Alive on paper, but no way through in 10,000 tries']
      : ['', 'Alive'];
    const needs = o.swing.filter(s => s.ifTeam != null && s.ifOther != null && s.ifTeam - s.ifOther >= 0.01).slice(0, 8);
    const pickOf = gid => { const v = picks[gid] ?? NONE; return isTeam(v) ? `picked ${esc(v)}` : v === HIDDEN ? 'pick hidden' : 'no pick'; };
    const chartSeries = S.hist && S.histKey.startsWith(`${S.week}|`)
      ? (pid === me ? [{ pid, label: `${display(pid)} (you)`, slot: 1, me: true }]
        : [...(me && me in S.hist.at(-1).players ? [{ pid: me, label: `${display(me)} (you)`, slot: 1 }] : []), { pid, label: display(pid), slot: 2, me: true }])
      : null;
    body = `<p><span class="badge ${cls}">${esc(status)}</span></p>
      <div class="stats">
        <div><span class="muted small">Right</span><b>${mine.correct}</b></div>
        <div><span class="muted small">Max</span><b>${mine.max}</b></div>
        <div><span class="muted small">Win week</span><b>${winLabel(win, mine.max, best)}</b></div>
        <div><span class="muted small">Projected</span><b>${o.players[pid].expCorrect.toFixed(1)}</b></div>
      </div>
      ${needs.length ? `<h3>Needs</h3><p class="muted small">Chance to win the week if each result goes the wrong way → the right way.</p>
        <ul class="needs">${needs.map(s => `<li><b>${esc(s.team)}</b> <span class="muted">over ${esc(s.other)} · ${pickOf(s.gameId)}</span>${s.ifOther < 0.005 ? ' <span class="badge bad">must win</span>' : ''}<span class="num">${pct(s.ifOther)} → ${pct(s.ifTeam)}</span></li>`).join('')}</ul>`
        : sum.final ? '' : '<p class="muted small">No single game moves their chances much right now.</p>'}
      ${chartSeries ? `<h3>Chance over the week</h3>${lineChart(S.hist, chartSeries)}` : ''}`;
  } else {
    body = `<p class="muted">No picks to show for week ${S.week}.</p>`;
  }
  const { row: sr, odds: so } = seasonOf(pid);
  if (sr) body += `<h3>Season</h3><p>${sr.total} right · rank ${sr.rank} of ${S.seasonData.rows.length} · ${fmtWins(sr.wins)} weekly win${sr.wins === 1 ? '' : 's'}${sr.wonWeeks?.length ? ` (week${sr.wonWeeks.length === 1 ? '' : 's'} ${sr.wonWeeks.join(', ')})` : ''}${sr.avgMiss != null ? ` · average Monday miss ${sr.avgMiss.toFixed(1)}` : ''}</p>`;
  if (sr && so) body += `<p class="small">Season prize odds: 1st ${pct(so.p1)} · 2nd ${pct(so.p2)} · 3rd ${pct(so.p3)} · projected ${so.expTotal.toFixed(1)} right after week 18</p>`;
  // Their picks this week, game by game.
  if (picks && S.weekData) {
    const cells = scorePlayers(S.weekData, eventsById(), now()).find(s => s.pid === pid)?.cells || [];
    const games = new Map(S.weekData.games.map(g => [g.id, g]));
    body += `<h3>Picks this week</h3><div class="picklist">${cells.map(c => {
      const g = games.get(c.gameId);
      const v = c.value === HIDDEN ? 'hidden' : c.value === NONE ? 'no pick' : c.value;
      const mgr = S.weekData.mgr[pid]?.[c.gameId] ? ' <span class="tag warn">set by manager</span>' : '';
      return `<div class="pickrow"><span class="muted small">${esc(g?.away)} @ ${esc(g?.home)}</span><span>${mgr}<span class="pk ${c.state}">${esc(v)}</span></span></div>`;
    }).join('')}</div>`;
    const guess = S.weekData.tiebreak[pid];
    if (guess != null) body += `<p class="small">Tiebreaker guess: <b>${guess}</b></p>`;
  }
  const words = display(pid).trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words.at(-1)[0] : '')).toUpperCase();
  d.innerHTML = `<div class="head"><span class="avatar">${esc(initials)}</span><h2>${esc(display(pid))}${pid === me ? ' (you)' : ''}</h2><button id="cardClose">Close</button></div><div class="body">${body}</div>`;
  $('#cardClose').onclick = () => d.close();
  attachChartHover(d);
}

// ---------- Season ----------
const fmtWins = w => (Number.isInteger(w) ? String(w) : w.toFixed(1));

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
  return st;
}

/** Table and odds together, for Live. */
async function seasonReady() {
  const run = ++S.seasonRun, st = await loadSeason();
  st.odds = await seasonPrizeOdds(st);
  if (run === S.seasonRun) S.seasonData = st;
}

async function renderSeason(v) {
  const draw = () => { if (S.tab === 'season') { v.innerHTML = seasonHtml(S.seasonData); wireSeason(v); } };
  if (S.seasonData) draw(); else v.innerHTML = '<p class="muted">Adding up the season…</p>';
  const run = ++S.seasonRun;
  try {
    const st = await loadSeason(true);
    if (run !== S.seasonRun) return;
    st.odds = S.seasonData?.odds;   // keep showing the last odds while new ones are worked out
    S.seasonData = st;
    draw();
    const o = await seasonPrizeOdds(st);
    if (run !== S.seasonRun) return;
    st.odds = o;
    draw();
  } catch (e) {
    if (run === S.seasonRun && S.tab === 'season' && !S.seasonData) v.innerHTML = `<p class="err">Could not load the season: ${esc(friendly(e))}</p>`;
  }
}

// ---------- Season prize odds ----------
/** 1st/2nd/3rd chances for the season prizes. Kept for a minute: it's a few seconds of work on a phone. */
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
  await new Promise(r => setTimeout(r, 30));          // let the page paint first
  const odds = seasonOdds({ rows: st.rows, current: live ? cur : null, futureWeeks: later.map(w => S.gameCounts[w]), cal, now: now(), focus: meId() });
  odds.cal = cal;
  S.seasonOddsCache = { key, odds };
  return odds;
}

function seasonOddsCard(st) {
  const o = st.odds;
  if (!o) return `<section class="odds"><div class="muted">Working out season prize odds…</div></section>`;
  const me = meId();
  const mine = o.players[me];
  const myRow = st.rows.find(r => r.pid === me);
  const p = x => (x > 0 && x < 0.005 ? '<1%' : pct(x));
  // Podium: the most likely 1st, then the most likely 2nd among the rest, then 3rd.
  const all = Object.entries(o.players);
  const pick = (k, skip) => all.filter(([pid]) => !skip.includes(pid)).sort((a, b) => b[1][k] - a[1][k])[0];
  const f = pick('p1', []), s2 = pick('p2', [f?.[0]]), t3 = pick('p3', [f?.[0], s2?.[0]]);
  const spot = (cls, place, e, k) => `<div class="spot ${cls}">${e ? `<button class="plink who" data-pid="${esc(e[0])}" title="${esc(display(e[0]))}">${esc(shortName(e[0]))}</button><span class="p">${p(e[1][k])}</span>` : ''}<div class="step">${place}</div></div>`;
  const top3 = all.sort((a, b) => b[1].top3 - a[1].top3).slice(0, 5);
  const t3max = Math.max(0.01, ...top3.map(([, x]) => x.top3));
  return `<section class="odds">
    <div>${mine ? `<div class="eyebrow">Season prize · your odds</div>
        <div class="big"><b>${p(mine.top3)}</b> <span>chance to finish top 3</span></div>
        <div class="meter"><i style="width:${(100 * mine.top3).toFixed(1)}%"></i></div>
        <div class="statrow"><span class="chip">1st ${p(mine.p1)}</span><span class="chip">2nd ${p(mine.p2)}</span><span class="chip">3rd ${p(mine.p3)}</span></div>
        <div class="statrow">${myRow ? `<span class="chip me">Rank ${myRow.rank} · ${myRow.total} right</span>` : ''}<span class="chip">projected ${mine.expTotal.toFixed(1)}</span></div>`
      : `<div class="eyebrow">Season prize</div><div class="muted">You are not in the season standings.</div>`}
      <div class="note2">${o.weeksLeft} week${o.weeksLeft === 1 ? '' : 's'} left, simulated ${o.sims.toLocaleString()} times. Each spot shows the likeliest player for it.</div>
    </div>
    <div><div class="eyebrow">Most likely podium</div>
      <div class="podium">${spot('s2', '2ND', s2, 'p2')}${spot('s1', '1ST', f, 'p1')}${spot('s3', '3RD', t3, 'p3')}</div>
      <h3>Most likely top 3</h3>
      <ul class="rank-list">${top3.map(([pid, x]) => `<li class="${pid === me ? 'me' : ''}">${plink(pid)}<span class="num">${p(x.top3)}</span><span class="bar"><i style="width:${(100 * x.top3 / t3max).toFixed(1)}%"></i></span></li>`).join('')}</ul>
    </div>
  </section>`;
}

function seasonHtml(st) {
  if (!st.weeks.length) return '<p class="empty">The season table starts when the first week locks.</p>';
  const me = meId(), od = st.odds?.players;
  const hasMiss = st.rows.some(r => r.avgMiss != null);
  const { key, dir } = S.seasonSort;
  const val = r => key === 'rank' ? r.rank : key === 'name' ? display(r.pid).toLowerCase() : key === 'total' ? r.total : key === 'wins' ? r.wins
    : key === 'p1' || key === 'p2' || key === 'p3' ? (od?.[r.pid]?.[key] ?? -1) : key === 'miss' ? (r.avgMiss ?? Infinity) : (r.byWeek[key.slice(1)]?.correct ?? -1);
  const rows = [...st.rows].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.rank - b.rank; });
  const th = (k, label, cls = 'num', title = '') => `<th class="sort ${cls} ${key === k ? 'on' : ''}" data-sort="${k}"${title ? ` title="${esc(title)}"` : ''}>${label}${key === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  const p1max = Math.max(0.01, ...Object.values(od || {}).map(x => x.p1));
  const op = (pid, k) => {
    const x = od?.[pid]?.[k];
    if (x == null) return '';
    const txt = x === 0 ? '<span class="muted">–</span>' : x < 0.005 ? '&lt;1%' : pct(x);
    return k === 'p1' ? `<span class="pctcell"><span class="mini"><i style="width:${(100 * x / p1max).toFixed(0)}%"></i></span>${txt}</span>` : txt;
  };
  return `<section class="season">
    ${seasonOddsCard(st)}
    ${st.waiting.length ? `<p class="warn small">Not counted yet: week ${st.waiting.join(', ')}. ${S.me.role === 'player' ? 'A manager needs to save the result.' : 'Save the result on the Money tab (it asks for the fee and prizes first; $0 is fine).'}</p>` : ''}
    <div class="tablewrap"><table>
      <thead><tr>${th('rank', '#')}${th('name', 'Player', 'pname')}${th('total', 'Right')}${od ? th('p1', '1st', 'num', 'Chance to win the season prize') + th('p2', '2nd') + th('p3', '3rd') : ''}${hasMiss ? th('miss', 'Avg miss', 'num', 'Average distance from the Monday-night total (season tiebreaker)') : ''}${th('wins', 'Weeks won')}${st.weeks.map(w => th(`w${w}`, `W${w}`)).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr class="${r.pid === me ? 'me' : ''}">
        <td class="num"><span class="rk ${r.rank <= 3 ? `r${r.rank}` : ''}">${r.rank}</span></td><th class="pname">${plink(r.pid)}</th>
        <td class="num"><b>${r.total}</b></td>
        ${od ? `<td class="num">${op(r.pid, 'p1')}</td><td class="num">${op(r.pid, 'p2')}</td><td class="num">${op(r.pid, 'p3')}</td>` : ''}
        ${hasMiss ? `<td class="num">${r.avgMiss != null ? r.avgMiss.toFixed(2) : ''}</td>` : ''}
        <td class="num">${r.wins ? fmtWins(r.wins) : ''}</td>
        ${st.weeks.map(w => { const b = r.byWeek[w]; return `<td class="num wk ${b?.won ? 'won' : ''} ${b && !b.final ? 'open' : ''}" ${b?.won ? 'title="Won the week"' : ''}>${b ? b.correct : ''}</td>`; }).join('')}
      </tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">Tap a column to sort. Green = won that week; grey italics = week not finished.${hasMiss ? ' Ties go to the lower average miss.' : ''}</p>
  </section>`;
}

function wireSeason(v) {
  v.querySelectorAll('th[data-sort]').forEach(h => h.onclick = () => {
    const k = h.dataset.sort, cur = S.seasonSort;
    const firstDir = k === 'rank' || k === 'name' || k === 'miss' ? 1 : -1;
    S.seasonSort = cur.key === k ? { key: k, dir: -cur.dir } : { key: k, dir: firstDir };
    v.innerHTML = seasonHtml(S.seasonData); wireSeason(v);
  });
}

// Nothing loads until the person is signed in and an active member (js/auth.js).
gate(me => { S.me = me; init(); }, me => {
  const same = S.me.role === me.role && S.me.name === me.name;
  S.me = me;
  if (!same) render();
});
