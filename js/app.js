// The shell: header, tabs, scores, and which page is showing.
// Pick is in pickui.js and pickview.js; Live, League and Season in pages.js; Money and Manage in moneyui.js and manage.js.
//
// Order of things: what was kept on this device is drawn at once (keep.js), the scores are fetched straight away, and
// Firebase loads beside them. Only Pick is needed for that; the other pages' code arrives when the page is idle.
//
// Read budget: scores come from ESPN. A week's picks are read once per lock group and kept in the browser (picks.js),
// and past weeks come from the results managers save (moneydata.js), so score refreshes read nothing from Firestore.
import { fetchScoreboard, fetchWeek } from './espn.js';
import { S, $, POOL_TABS } from './state.js';
import { isRound, menuWeeks, roundNow, weekTitle, weekName, parseWeek } from './weeks.js';
import { morph, skeleton, setBar } from './ui.js';
import { showPick, seedPick, connectPick, askAhead, pickState, warmUp } from './pickui.js';
import { openingTab } from './moment.js';
import { lastKept, keep, plainMe, plainWeek, plainMine, wipe } from './keep.js';

const isManager = () => S.me?.role === 'manager' || S.me?.role === 'admin';
let decided = false, touched = false, switchedWeek = false, firstBoard = null, booted = null;
const scrolls = {};

// ---------- code for the other pages, fetched when idle or when first needed ----------
const load = {
  pages: () => import('./pages.js'), money: () => import('./moneyui.js'), manage: () => import('./manage.js'),
};
let pages = null;
async function need(name) {
  try { const m = await load[name](); if (name === 'pages') pages = m; return m; }
  catch (e) { window.ccFresh?.(); throw e; }   // an update may have landed since this page opened
}
const idle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1500));

// ---------- scores ----------
S.setStatus = msg => { $('#status').textContent = msg; };
const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** Says how fresh the scores are. */
function sayFresh() {
  if (S.replay) return S.setStatus('');
  const at = S.board?.fetchedAt, live = S.board?.events.some(e => e.state === 'in');
  const day = at && Date.now() - at > 18 * 3600e3 ? `${new Date(at).toLocaleDateString([], { weekday: 'short' })} ` : '';
  S.setStatus(!navigator.onLine ? (at ? `Offline. Scores from ${day}${clock(at)}` : 'Offline')
    : S.feedError ? (at ? `Scores from ${day}${clock(at)}` : 'No scores right now')
    : at && (live || Date.now() - at > 10 * 60e3) ? `Scores ${day}${clock(at)}` : '');
}
addEventListener('online', () => { sayFresh(); refresh(); });
addEventListener('offline', sayFresh);

/** ESPN's current week: tells us the season and week, and is that week's scores too. */
async function firstScores() {
  const before = S.nowWeek;
  try {
    const b = await fetchScoreboard();
    S.season = b.season; S.seasonType = b.seasonType; S.feedError = null;
    const round = roundNow(b);
    S.currentWeek = round ? 18 : b.seasonType === 2 ? b.week : 1;   // before the season: the first
    S.nowWeek = round || S.currentWeek; S.weekKnown = true;
    if (b.seasonType === 2 || (b.seasonType === 3 && round !== 'P4')) firstBoard = { week: S.nowWeek, board: b };   // near the Super Bowl it may be the Pro Bowl's
  } catch (e) {
    S.feedError = e.message;
    if (S.season == null) { S.season = new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0); S.currentWeek = S.nowWeek = 1; }
  }
  if (!S.me) return;                       // start() again once we know who it is
  if (S.week == null) return start();
  drawWeeks();
  if (before !== S.nowWeek && !switchedWeek) { decided = touched; showWeek(S.nowWeek); } else refresh();
}

async function refresh() {
  if (!S.me || S.week == null) return;
  if (S.replay) { await (await need('pages')).refreshReplay(); return; }
  const w = S.week;
  try {
    const b = firstBoard?.week === w ? firstBoard.board : await fetchWeek(S.season, w);
    firstBoard = null;
    if (S.week !== w) return;   // another week was chosen meanwhile
    S.board = b; S.feedError = null;
    if (S.connected && w === S.nowWeek) keep(S.me, { board: b });
  } catch (e) { if (S.week !== w) return; S.feedError = e.message; }
  sayFresh();
  decide();
  // Manage and Money read a lot and hold forms, so score refreshes don't redraw them; changing the week does.
  const still = ['members', 'money'].includes(S.tab) && S.managed === `${S.season}|${S.week}`;
  if (POOL_TABS.includes(S.tab) && S.connected) await (await need('pages')).syncPool();
  if (S.week !== w) return;
  if (!still) render();
  schedule();
}

function schedule() {
  clearTimeout(S.timer);
  const t = Date.now();
  const busy = (S.board?.events || []).some(e => e.state === 'in' || (e.state === 'pre' && Date.parse(e.date) - t < 15 * 60e3));
  S.timer = setTimeout(refresh, busy ? 30e3 : 5 * 60e3);
}

// ---------- weeks ----------
function drawWeeks() {
  const option = w => `<option value="${w}">${weekName(w)}${w === S.nowWeek ? ` (this ${isRound(w) ? 'round' : 'week'})` : ''}</option>`;
  // Weeks more than a week away are left out. Without ESPN the week is a guess, so then the menu has them all.
  const weeks = menuWeeks(S.weekKnown && !S.replay ? S.nowWeek : 'P4', S.week), rounds = S.replay ? [] : weeks.filter(isRound);
  morph($('#weekSel'), `<optgroup label="Season">${weeks.filter(w => !isRound(w)).map(option).join('')}</optgroup>${rounds.length ? `<optgroup label="Playoffs">${rounds.map(option).join('')}</optgroup>` : ''}`);
  $('#weekSel').value = S.week;
  $('#weekName').textContent = weekTitle(S.week);
}
function showWeek(w) {
  S.week = w;
  drawWeeks();
  S.weekData = null; S.po = null; S.seeded = null; S.hist = null; S.board = null; S.poolState = 'loading'; S.poolErr = '';
  prime();
  if (S.tab === 'pick') render();
  return refresh();
}

// ---------- which page ----------
/** Opens on the tab that fits the moment, once. A tab they choose themselves is never changed for them. */
function decide() {
  if (decided || touched) return;
  const p = pickState();
  if (!p.some || S.week == null) return;
  const tab = openingTab({ week: p.week, entryOf: p.entryOf, loser: p.loser, events: S.board?.events });
  if (tab !== 'pick' && !S.board && !S.feedError) return;   // wait for the scores to tell Live from League
  decided = true;
  if (tab !== S.tab) { S.tab = tab; mark(); $('#view').replaceChildren(); afterTab(); }
}

function mark() {
  document.body.dataset.tab = S.tab;
  document.querySelectorAll('.tabs [data-tab]').forEach(b => (b.dataset.tab === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('#view').className = S.tab === 'pick' || POOL_TABS.includes(S.tab) ? '' : 'page';
}

function openTab(tab) {
  touched = true;
  if (tab === S.tab) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  scrolls[S.tab] = scrollY;
  const swap = () => {
    S.tab = tab;
    mark();
    $('#view').replaceChildren();
    if (tab === 'pick' || (S.connected && pages?.canDraw(tab))) render();
    else { morph($('#view'), skeleton()); morph($('#panel'), ''); setBar(''); }
    scrollTo(0, scrolls[tab] || 0);
  };
  if (document.startViewTransition) { const t = document.startViewTransition(swap); t.ready.catch(() => {}); t.finished.catch(() => {}); }   // a quicker second tap skips it
  else swap();
  if (tab !== 'pick') requestAnimationFrame(() => setTimeout(afterTab, 160));   // show the tap first, then do the work
}

/** Draws a page that needs more code or everyone's picks. */
async function afterTab() {
  const tab = S.tab, top = scrolls[tab] || 0;
  if (!S.connected) {
    if (tab === 'pick') { render(); return; }
    if (!$('#view').firstChild) morph($('#view'), skeleton());
    // Live and League can start from what's kept on this device, before the server has answered.
    if (booted) need('pages').then(p => { if (!S.connected && S.tab === tab && S.week === booted.nowWeek && p.seedPool(booted)) render(); }).catch(() => {});
    return;
  }
  try {
    if (POOL_TABS.includes(tab)) {
      await need('pages');
      if (!S.weekData) S.poolState = 'loading';
      await pages.syncPool(true);
    }
    if (S.tab === tab) { render(); if (top) scrollTo(0, top); }
  } catch (e) { if (S.tab === tab) $('#view').innerHTML = '<p class="empty">This page couldn\'t load. Check your connection and open it again.</p>'; console.warn(e); }
}

/** Points Pick at the week (it loads my picks, whichever tab is showing: they decide which tab to open, and Live needs them too). */
function prime() {
  // Until we know which tab to open, only the outline shows, so the page doesn't jump from one to another.
  showPick({ season: S.season, week: S.week, board: S.board, me: S.me, onLoad: gotPicks, noLoser: !!S.replay, onLoser: () => { decide(); if (['live', 'grid'].includes(S.tab)) render(); }, active: () => S.tab === 'pick' && (decided || touched || !S.connected || !!S.replay) });
}

function render() {
  if (!S.me) return;
  if (S.tab === 'members' && !isManager()) S.tab = 'pick';
  mark();
  if (S.replay) pages?.renderReplayBar();
  const v = $('#view'), tab = S.tab;
  if (tab === 'pick') {
    if (S.week == null) return;
    prime();
    if (!v.firstChild) morph(v, skeleton());
    return;
  }
  setBar('');
  if (!POOL_TABS.includes(tab) || tab !== 'live') morph($('#panel'), '');
  if (!S.connected && !(S.seeded && S.weekData && tab !== 'season')) return;
  if (POOL_TABS.includes(tab)) {
    if (!pages) { afterTab(); return; }
    if (tab === 'season') pages.renderSeason(v); else pages.renderWeek(v);
    return;
  }
  S.managed = `${S.season}|${S.week}`;
  const c = { season: S.season, week: S.week, seasonType: S.seasonType, currentWeek: S.currentWeek, me: S.me };
  need(tab === 'money' ? 'money' : 'manage').then(m => { if (S.tab === tab) (m.renderMoney || m.renderManage)(v, c); })
    .catch(() => { v.innerHTML = '<p class="empty">This page couldn\'t load. Check your connection and open it again.</p>'; });
}
S.render = render;

/** My picks came from the server, or were just saved. */
function gotPicks(week, mine) {
  if (S.connected && S.week === S.nowWeek) keep(S.me, { me: plainMe(S.me), season: S.season, seasonType: S.seasonType, currentWeek: S.currentWeek, nowWeek: S.nowWeek, week: plainWeek(week), mine: plainMine(mine) });
  if (!decided) { decide(); if (S.tab === 'pick') queueMicrotask(render); }
}

// ---------- starting ----------
function start() {
  if (!S.me || S.season == null) return;
  if (S.week == null) S.week = S.replay ? S.replay.week : S.nowWeek;
  showWeek(S.week);
}

const rw = parseInt(new URLSearchParams(location.search).get('replay'), 10);
if (rw >= 1 && rw <= 18) { S.replay = { at: null, real: null, realWeek: null, week: rw }; S.tab = 'live'; decided = true; }

// index.html has already uncovered the page if someone was signed in here last time.
if (!document.body.classList.contains('gated') && !S.replay) booted = lastKept();
if (booted?.me && booted.week && booted.board) {
  booted.nowWeek ??= booted.currentWeek;   // kept by an earlier version
  Object.assign(S, { me: booted.me, season: booted.season, seasonType: booted.seasonType, currentWeek: booted.currentWeek, nowWeek: booted.nowWeek, week: booted.nowWeek, board: booted.board });
  $('#leagueName').textContent = S.me.league.name;
  $('#acctBtn').textContent = S.me.name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  seedPick(S.season, S.week, booted);
  drawWeeks(); decide(); sayFresh();
  if (S.tab === 'pick') render();
} else { booted = null; morph($('#view'), skeleton()); }
mark();
if (S.replay) fetchScoreboard().then(b => { S.season = b.season; S.seasonType = b.seasonType; S.currentWeek = b.seasonType === 2 ? b.week : roundNow(b) ? 18 : 1; S.nowWeek = roundNow(b) || S.currentWeek; start(); });
const scoresIn = S.replay ? null : firstScores();

document.addEventListener('click', e => {
  const t = e.target.closest?.('button[data-tab]');
  if (t) { t.closest('dialog')?.close(); openTab(t.dataset.tab); return; }
});
$('#weekSel').addEventListener('change', e => { switchedWeek = true; decided = true; showWeek(parseWeek(e.target.value)).then(() => { if (POOL_TABS.includes(S.tab)) afterTab(); }); });
addEventListener('cc-theme', () => { if (S.tab === 'pick' || POOL_TABS.includes(S.tab)) render(); });   // the logos differ in the dark
document.addEventListener('visibilitychange', () => { if (!document.hidden && !S.replay) refresh(); });

// Nothing is read from the league until the person is signed in and an active member (auth.js).
Promise.all([import('./auth.js'), import('./picks.js'), import('./fb.js')]).then(([auth, picks, fb]) => {
  auth.gate(me => {
    if (booted && (booted.me.uid !== me.uid || booted.me.league.id !== me.league.id)) { wipe(); location.reload(); return; }
    S.me = me; S.connected = true;
    connectPick(picks, fb);
    if (S.week == null) start();
    else { prime(); if (S.tab === 'pick') render(); else afterTab(); }
    idle(() => { warmUp(); need('pages').catch(() => {}); });
    if (isManager()) idle(() => auth.countWaiting());
  }, me => {
    const same = S.me.role === me.role && S.me.name === me.name;
    S.me = me;
    if (!same) render();
  }, (uid, lid) => scoresIn?.then(() => { if (!S.connected) askAhead(picks, S.season, S.nowWeek, uid, lid); }));
}).catch(e => { console.error(e); window.ccFresh?.(); });
