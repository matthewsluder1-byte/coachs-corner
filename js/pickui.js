// "Pick" tab: loading and saving picks, and keeping the page in step (what it looks like is in pickview.js).
// - Tap a team; it saves by itself a moment later. Changing a pick offers Undo.
// - Each lock group (Thursday game; Sunday + Monday games) locks on the server's clock.
// - After a group locks, everyone's picks for it are read once and shown when you tap a game.
// - Managers: if the week isn't open yet, a preview of the games and lock times, and an "Open week" button.
//
// The page can be drawn from what was kept on this device before the server has answered. Picks tapped in that time
// are held (st.early) and go through the normal save once the real ones have loaded, never on top of old ones.
import { planCopy } from './copypicks.js';
import { morph, setBar, toast, dropToast, ask, showSheet, openSheet, sheetHtml, skeleton, reduced } from './ui.js';
import { pickHtml, panelHtml, barHtml, gameSheetHtml, LAST_HOUR } from './pickview.js';
import { todo } from './moment.js';
import { isRound, planRound, sayWeek } from './weeks.js';
import { loserChoose, needsPick, usedBefore } from './loserview.js';

const LOSER = 'loser';   // the loser pool's group (see loser.js)
const blank = () => ({ picks: {}, tiebreak: null, mgr: null });
const wids = (season, week) => `${season}-${String(week).padStart(2, '0')}`;
let st = fresh(null);
let lp = null, lpErr = '';               // the loser pool's module (loserui.js), once it's here, and why its numbers didn't load
let ctx = null, api = null, fb = null;   // api and fb arrive with connect(), once the person is known to the server

function fresh(wid) {
  return {
    wid, loaded: false, stale: false, loading: false, err: '', week: null, mine: {}, pending: {}, timers: {}, status: {}, msg: {},
    reveal: {}, revealTry: {}, revealFails: {}, roster: null, opening: false, openErr: '', copying: false,
    early: {}, earlyTb: undefined, tbNote: '', short: null, allInUntil: 0,
  };
}

/** Goes up each time picks are saved, so the other tabs know to read them again. */
export let saves = 0;

/** True if there are picks that haven't reached the server yet. */
export const hasUnsaved = () => Object.keys(st.pending).length > 0 || Object.keys(st.early).length > 0 || st.earlyTb !== undefined;
addEventListener('beforeunload', e => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });

/**
 * Points Pick at a week. c = { season, week, board, me, active: () => is the Pick tab showing?, onLoad(week, mine) }
 * Loads it if needed, and draws if Pick is showing.
 */
export function showPick(c) {
  const wid = wids(c.season, c.week);
  if (st.wid !== wid) {
    // Anything not sent yet goes now, before the page moves on to another week.
    for (const g of Object.keys(st.pending)) { clearTimeout(st.timers[g]); flush(g); }
    dropToast('undo');
    st = fresh(wid);
  }
  ctx = c;
  if (api && !st.loading && (!st.loaded || st.stale)) st.loadRun = load();
  freshLoser();
  draw();
}

/** Who's still in the loser pool: worked out again when the scores change. */
function freshLoser() {
  lp?.syncLoser().then(yes => { lpErr = ''; if (yes) { draw(); ctx.onLoser?.(); } }, e => { console.warn('loser pool', e); lpErr = "The loser pool didn't load. It tries again by itself."; draw(); });
}
/** The loser pool as the page shows it for this week, or null if this week doesn't have it. */
function loserModel() {
  const g = st.week?.groups[LOSER], d = lp?.loserNow(), e = g && cur(LOSER);
  if (!g || !ctx || ctx.noLoser) return null;
  return {
    now: Date.now(), weekNo: ctx.week, games: st.week.games, events: new Map((ctx.board?.events || []).map(x => [String(x.id), x])), lockAtMs: g.lockAtMs,
    pick: e.picks[LOSER] || '', save: saveState()[LOSER] || '', mgr: !!e.picks[LOSER] && e.mgr?.picks?.[LOSER] === e.picks[LOSER],
    standing: d?.standing || null, used: d?.used || {}, names: d?.names || {}, me: ctx.me.uid, err: lpErr,
  };
}
/** I still have to make my loser pool pick for the week being shown. */
export const loserLeft = () => st.loaded && needsPick(loserModel());
function chooseLoser(team) {
  if (st.stale || isLocked(LOSER)) { draw(); return; }
  const c = cur(LOSER);
  if (c.picks[LOSER] === team) return;
  st.pending[LOSER] = { picks: { [LOSER]: team }, tiebreak: null, mgr: c.mgr };
  queueSave(LOSER, 0);
  draw();
}
function openLoser() {
  const x = loserModel();
  if (!x?.standing || st.stale) return;
  const wid = st.wid, d = openSheet({ title: 'Who will lose?', cls: 'lp-dlg', html: loserChoose(x, usedBefore(x.used, wid)) });
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-lose]');
    if (!b) return;
    if (st.wid === wid) chooseLoser(b.dataset.lose);
    d.close();
  });
}

/** Starts from what was kept on this device for this week, until the server answers. */
export function seedPick(season, week, { week: w, mine }) {
  st = fresh(wids(season, week));
  Object.assign(st, { week: w, mine: mine || {}, loaded: true, stale: true });
}

let ahead = null;
/** Asks for a week's picks before the rest of the sign-in has finished; load() uses the answer. */
export function askAhead(picksApi, season, week, uid, lid) {
  const run = Promise.all([picksApi.loadWeek(season, week), picksApi.loadMyEntries(season, week, uid, lid)]);
  run.catch(() => { /* load() asks again */ });
  ahead = { key: `${wids(season, week)}|${uid}|${lid}`, run };
}

/** The server is reachable and knows who this is. */
export function connectPick(picksApi, firebase) {
  api = picksApi; fb = firebase;
  import('./loserui.js').then(m => { lp = m; freshLoser(); }).catch(() => { window.ccFresh?.(); });
  if (ctx) showPick(ctx);
}

/** What's known about this week right now, for choosing which tab to open: { ready, week, entryOf }. */
export const pickState = () => ({ ready: st.loaded && !st.stale, some: st.loaded, week: st.week, entryOf: g => cur(g), loser: loserLeft() });

/** What Pick has read for a week, so Live and League don't read it again: { week, mine } or null. */
export async function pickData(season, week) {
  const s = st;
  if (s.wid !== wids(season, week)) return null;
  await s.loadRun;
  return s.loaded && !s.stale && s.week ? { week: s.week, mine: s.mine } : null;
}

async function load() {
  const wid = st.wid;
  st.loading = true; st.err = '';
  try {
    const asked = ahead?.key === `${wid}|${ctx.me.uid}|${ctx.me.league.id}` ? await ahead.run.catch(() => null) : null;
    ahead = null;   // good for one use: later loads must be fresh
    if (st.wid !== wid) return;
    const [week, mine] = asked || await Promise.all([api.loadWeek(ctx.season, ctx.week), api.loadMyEntries(ctx.season, ctx.week, ctx.me.uid)]);
    if (st.wid !== wid) return;
    Object.assign(st, { week, mine, loading: false, loaded: true, stale: false });
    dropToast('load');
    ctx.onLoad?.(week, mine);
    sendEarly();
  } catch (e) {
    if (st.wid !== wid) return;
    st.loading = false; st.err = fb.friendly(e);
    toast({ id: 'load', kind: 'trouble', text: st.loaded ? "Can't reach the server. These picks may be out of date." : "Couldn't load your picks.", action: 'Try again', run: () => { load(); draw(); } });
  }
  draw();
}
addEventListener('online', () => { if (api && ctx && st.err && !st.loading) load(); draw(); });
addEventListener('offline', () => draw());

const base = g => st.pending[g] ?? st.mine[g] ?? blank();
/** My picks in a group as the page should show them: saved, being saved, or waiting for the first load. */
function cur(g) {
  const b = base(g);
  if (!st.stale || (!Object.keys(st.early).length && st.earlyTb === undefined)) return b;
  const mineHere = Object.fromEntries(Object.entries(st.early).filter(([id]) => gameById(id)?.group === g));
  return { ...b, picks: { ...b.picks, ...mineHere }, tiebreak: g === st.week.tiebreakGroup && st.earlyTb !== undefined ? st.earlyTb : b.tiebreak };
}
const isLocked = g => Date.now() >= st.week.groups[g].lockAtMs;
const gameById = id => st.week.games.find(x => x.id === id);
const teamOf = (id, abbr) => { const g = gameById(id); return (abbr === g.away ? g.awayName : g.homeName) || abbr; };

// ---------- saving ----------
function sendEarly() {
  const { early, earlyTb } = st;
  st.early = {}; st.earlyTb = undefined;
  let late = 0;
  for (const [id, team] of Object.entries(early)) {
    const g = gameById(id)?.group;
    if (!g || isLocked(g)) late++;
    else if (cur(g).picks[id] !== team) choose(id, team);
  }
  if (earlyTb !== undefined && st.week) { if (isLocked(st.week.tiebreakGroup)) late++; else setTiebreak(earlyTb == null ? '' : String(earlyTb)); }
  if (late) toast({ id: 'late', kind: 'trouble', text: 'Those games locked before your picks could be saved.', action: 'OK' });
}

function choose(gameId, team) {
  const g = gameById(gameId)?.group;
  if (!g || isLocked(g)) return;
  if (st.stale) { st.early[gameId] = team; draw(); return; }
  const c = cur(g);
  st.pending[g] = { picks: { ...c.picks, [gameId]: team }, tiebreak: c.tiebreak, mgr: c.mgr };
  queueSave(g, 450);
  draw();
}

/** A tap on a team: choose it, and if that changes a pick already made, offer to undo it. */
function tapped(gameId, team) {
  const g = gameById(gameId)?.group;
  if (!g || isLocked(g)) { draw(); return; }
  const was = cur(g).picks[gameId], wid = st.wid;
  if (was === team) return;
  choose(gameId, team);
  if (was) toast({ id: 'undo', text: `Changed to ${teamOf(gameId, team)}`, action: 'Undo', ms: 6000, run: () => { if (st.wid === wid) choose(gameId, was); } });
  else dropToast('undo');
}

/** Copies my picks for this week from another league I'm in (open games only), then saves as usual. */
async function copyFrom(lid) {
  const wid = st.wid, name = ctx.me.leagues[lid];
  if (!api || st.stale) return;
  st.copying = true; draw();
  let said;
  try {
    const from = await api.loadMyEntries(ctx.season, ctx.week, ctx.me.uid, lid);
    if (st.wid !== wid) return;
    const plan = planCopy(st.week, { ...st.mine, ...st.pending }, from);
    const n = plan.added + plan.replaced;
    if (!n && !plan.tiebreak) said = Object.keys(from).length ? `Your open picks already match ${name}.` : `You have no picks in ${name} for this week.`;
    else if (!plan.replaced || await ask({ title: 'Replace your picks?', text: `${plan.replaced} of the picks you've already made here will change to the ones from ${name}.`, yes: 'Replace them' })) {
      if (st.wid !== wid) return;
      for (const [g, e] of Object.entries(plan.groups)) { if (isLocked(g)) continue; st.pending[g] = e; queueSave(g, 0); }
      said = `Copied ${[n ? `${n} ${n === 1 ? 'pick' : 'picks'}` : '', plan.tiebreak ? 'your tiebreaker' : ''].filter(Boolean).join(' and ')} from ${name}.`;
    }
  } catch (e) {
    if (st.wid !== wid) return;
    said = e.code === 'permission-denied' ? `Couldn't copy: you're not an active member of ${name}.` : fb.friendly(e);
  }
  st.copying = false;
  if (said) toast({ id: 'copy', text: said, ms: 5000 });
  draw();
}

function setTiebreak(raw) {
  const g = st.week.tiebreakGroup;
  if (!g || isLocked(g)) return;
  const t = raw.trim() === '' ? null : Number(raw);
  if (t !== null && !(Number.isInteger(t) && t >= 0 && t <= 200)) { st.tbNote = 'Not saved: use a whole number, 0 to 200'; draw(); return; }
  st.tbNote = '';
  if (st.stale) { st.earlyTb = t; draw(); return; }
  const c = cur(g);
  st.pending[g] = { picks: { ...c.picks }, tiebreak: t, mgr: c.mgr };
  queueSave(g, 900);
  draw();
}

function queueSave(g, ms) {
  st.status[g] = 'unsaved';
  clearTimeout(st.timers[g]);
  st.timers[g] = setTimeout(() => flush(g), ms);
}

async function flush(g) {
  const p = st.pending[g];
  if (!p) return;
  const wid = st.wid, mine = st, weekNo = ctx.week;
  st.status[g] = 'saving';
  // Without a connection a save neither works nor fails, it waits. Say so instead of "Saving…" for ever.
  const wait = () => { if (st === mine && st.pending[g] === p) { st.status[g] = 'waiting'; report(); draw(); } };
  const slow = setTimeout(wait, navigator.onLine ? 6000 : 0);
  try {
    await api.saveEntry(ctx.season, ctx.week, ctx.me.uid, g, st.week.groups[g].lockAtMs, p);
    clearTimeout(slow);
    saves++;
    if (st.wid !== wid) return;
    st.mine[g] = p;
    if (g === LOSER) lp?.usedTeam(wid, p.picks[LOSER]);
    const waited = st.status[g] === 'waiting';
    if (st.pending[g] === p) delete st.pending[g];
    st.status[g] = st.pending[g] ? 'unsaved' : 'saved';
    if (waited && !st.pending[g]) toast({ id: 'back', text: 'Your picks are saved.', ms: 3000 });
    ctx.onLoad?.(st.week, st.mine);
  } catch (e) {
    clearTimeout(slow);
    if (st.wid !== wid) { toast({ id: 'lost', kind: 'trouble', text: `Your last change for ${sayWeek(weekNo)} didn't save. Go back and check it.`, action: 'OK' }); return; }
    if (e.code === 'permission-denied') {
      // Either a manager set picks since this page loaded, or the group locked (by the server's clock) before this arrived.
      const latest = await api.loadMyEntries(ctx.season, ctx.week, ctx.me.uid).catch(() => null);
      if (st.wid !== wid) return;
      const changed = latest?.[g]?.mgr && latest[g].mgr.audit !== p.mgr?.audit;
      if (changed) st.mine[g] = latest[g];
      delete st.pending[g];
      st.status[g] = changed ? 'mgr-changed' : 'locked-late';
    } else {
      st.status[g] = 'error';
      st.msg[g] = fb.friendly(e);
    }
  }
  report();
  draw();
}

function retry() {
  for (const [g, s] of Object.entries(st.status)) if (s === 'error') { st.pending[g] ||= cur(g); flush(g); }
  draw();
}

/** Says out loud anything that didn't save. Stays until it's sorted out. */
function report() {
  const is = s => Object.values(st.status).includes(s);
  const seen = s => () => { for (const g of Object.keys(st.status)) if (st.status[g] === s) st.status[g] = ''; report(); };
  if (is('error')) toast({ id: 'save', kind: 'trouble', text: "Your last change didn't save.", action: 'Try again', run: retry });
  else if (is('mgr-changed')) toast({ id: 'save', kind: 'trouble', text: "The manager just changed these picks, so yours didn't save. Check them.", action: 'OK', run: seen('mgr-changed') });
  else if (is('locked-late')) toast({ id: 'save', kind: 'trouble', text: "Locked before that change saved. Your earlier pick stands.", action: 'OK', run: seen('locked-late') });
  else if (is('waiting')) toast({ id: 'save', kind: 'trouble', text: 'Not saved yet. Keep this page open; it saves when you\'re back online.' });
  else dropToast('save');
}

// ---------- reveal after lock ----------
function maybeReveal() {
  if (!st.week || !api || st.stale) return;
  for (const [k, g] of Object.entries(st.week.groups)) {
    if (Date.now() < g.lockAtMs || st.reveal[k] || st.revealTry[k]) continue;
    st.revealTry[k] = Date.now();
    const wid = st.wid, c = ctx;
    (async () => {
      try {
        if (!st.roster) st.roster = (await api.loadRoster()).names;
        const entries = await api.revealGroup(c.season, c.week, k, g.lockAtMs);
        if (st.wid === wid) { st.reveal[k] = entries; draw(); }
      } catch {
        // The connection to the server was opened before the lock, and the server judges reads on it by that
        // earlier time. A fresh connection fixes it. Then try again after 5 s, 15 s, then each minute.
        const n = (st.revealFails[k] = (st.revealFails[k] || 0) + 1);
        if (n <= 2) await fb.restartConnection();
        const wait = n === 1 ? 5e3 : n === 2 ? 15e3 : 60e3;
        setTimeout(() => { if (st.wid === wid) { delete st.revealTry[k]; draw(); } }, wait);
      }
    })();
  }
}

// ---------- drawing ----------
/** Which of my picks aren't safely on the server: { gameId | 'tiebreak': 'saving' | 'waiting' | 'failed' }. */
function saveState() {
  const out = {};
  for (const [g, p] of Object.entries(st.pending)) {
    const s = st.status[g] === 'error' ? 'failed' : st.status[g] === 'waiting' ? 'waiting' : 'saving', had = st.mine[g] ?? blank();
    for (const [id, t] of Object.entries(p.picks)) if (had.picks[id] !== t) out[id] = s;
    if (had.tiebreak !== p.tiebreak) out.tiebreak = s;
  }
  const e = navigator.onLine && !st.err ? 'saving' : 'waiting';
  for (const id of Object.keys(st.early)) out[id] = e;
  if (st.earlyTb !== undefined) out.tiebreak = e;
  return out;
}

let warm = false;
function model() {
  const others = Object.entries(ctx.me.leagues || {}).filter(([id]) => id !== ctx.me.league.id), manager = ctx.me.role === 'manager' || ctx.me.role === 'admin';
  return {
    weekNo: ctx.week, now: Date.now(), warm, week: st.week, entry: cur, events: new Map((ctx.board?.events || []).map(e => [String(e.id), e])),
    save: saveState(), tbNote: st.tbNote, loser: loserModel(), reveal: st.reveal, names: st.roster, meId: ctx.me.uid,
    copy: st.stale ? null : { leagues: others, busy: st.copying },
    notOpen: st.week ? null : { manager, opening: st.opening, problem: st.openErr, plan: !manager || !api || !ctx.board?.events?.length ? null : isRound(ctx.week) ? planRound(ctx.week, ctx.board.events) : { ...api.planWeek(ctx.board.events), noTime: api.timesMissing(ctx.board.events) } },
  };
}

function draw() {
  if (!ctx?.active()) return;
  const view = document.getElementById('view'), panel = document.getElementById('panel');
  if (!st.loaded || (!st.week && (st.stale || !ctx.board && st.loading))) {
    morph(view, st.err ? `<section class="msg"><h2>Your picks didn't load</h2><p>${st.err}</p></section>` : skeleton());
    morph(panel, ''); setBar('');
    return;
  }
  const m = model();
  morph(view, pickHtml(m));
  morph(panel, panelHtml(m));
  drawBar(m);
  const s = document.getElementById('gameSheet');
  if (s?.open && st.week && gameById(s.dataset.game)) morph(s.querySelector('.sh-body'), gameSheetHtml(m, s.dataset.game));
  maybeReveal();
  scheduleLockRedraw();
}

function drawBar(m) {
  if (st.week) {
    const t = todo(st.week, cur), left = t.missing.length + (t.tb ? 1 : 0) + (needsPick(m.loser) ? 1 : 0), safe = !hasUnsaved() && !Object.values(st.status).some(s => ['error', 'mgr-changed', 'locked-late'].includes(s));
    // Say "All in" once, when the last one has just been saved; then the bar goes.
    if (left) st.short = true;
    else if (st.short && safe) { st.short = false; st.allInUntil = Date.now() + 5000; setTimeout(draw, 5100); }
  }
  setBar(barHtml(m, { allIn: Date.now() < st.allInUntil }));
}

// Redraw the moment the next group locks (buttons turn off, then the league's picks appear), and count down the last hour.
let lockTimer = null;
function scheduleLockRedraw() {
  clearTimeout(lockTimer);
  if (!st.week) return;
  const next = Object.values(st.week.groups).map(g => g.lockAtMs).filter(t => t > Date.now()).sort((a, b) => a - b)[0];
  if (next == null) return;
  // Long waits are re-checked now and then (a sleeping phone's timers drift); a few seconds' grace for the server's clock.
  const left = next - Date.now();
  lockTimer = setTimeout(draw, Math.min(left + 1500, left < 2 * LAST_HOUR ? 20e3 : 600e3));
}

/** Once the page is idle: load the logos the first taps will need. */
export function warmUp() { warm = true; draw(); }

function openGame(id) {
  const g = gameById(id);
  let d = document.getElementById('gameSheet');
  if (!d) { d = Object.assign(document.createElement('dialog'), { id: 'gameSheet', className: 'sheet' }); document.body.append(d); }
  d.dataset.game = id;
  d.setAttribute('aria-label', `${g.awayName} at ${g.homeName}`);
  d.innerHTML = sheetHtml(`${g.awayName || g.away} at ${g.homeName || g.home}`, gameSheetHtml(model(), id));
  showSheet(d);
}

async function openWeek() {
  st.opening = true; st.openErr = ''; draw();
  const wid = st.wid;
  try {
    await (isRound(ctx.week) ? api.openRound : api.openWeek)(ctx.season, ctx.week, ctx.board.events, ctx.me);
    if (st.wid !== wid) return;
    st.opening = false; st.loaded = false; draw();
    await load();
  } catch (e) {
    if (st.wid !== wid) return;
    st.opening = false; st.openErr = fb.friendly(e); draw();
  }
}

/** Takes someone to a game that still needs a pick, or to the tiebreaker. */
function go(id) {
  const wide = matchMedia('(min-width: 1000px)').matches;
  const el = document.getElementById(id === 'loser' ? 'loser' : id === 'tb' ? (wide ? 'tb-panel' : 'tb-list') : `game-${id}`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
  (id === 'tb' ? el : el.querySelector('button'))?.focus({ preventScroll: true });
}

// One set of listeners for the whole tab, so redrawing never has to attach them again.
document.addEventListener('click', e => {
  if (!ctx?.active()) return;
  const b = e.target.closest?.('button');
  if (!b) return;
  const d = b.dataset;
  if (d.t && d.g && b.classList.contains('side')) tapped(d.g, d.t);
  else if (d.sheet) openGame(d.sheet);
  else if (d.go) go(d.go);
  else if ('loserPick' in d) openLoser();
  else if ('copy' in d) copyFrom(document.getElementById('copyFrom')?.value || d.copy);
  else if ('openWeek' in d) openWeek();
});
document.addEventListener('input', e => { if (ctx?.active() && e.target.matches?.('[data-tb]')) setTiebreak(e.target.value); });
document.addEventListener('focusout', e => {
  if (!ctx?.active() || !e.target.matches?.('[data-tb]')) return;
  const g = st.week?.tiebreakGroup;
  if (g && st.pending[g] && api && !st.tbNote) { clearTimeout(st.timers[g]); flush(g); }
});
