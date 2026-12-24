// "Pick" tab: make your picks for the week (Phase 2).
// - Tap a team; it saves by itself a moment later ("Saving…" -> "Saved").
// - Each lock group (Thursday game; Sunday + Monday games) shows its deadline and locks on the server's clock.
// - After a group locks, everyone's picks for it are shown under each game.
// - Managers: if the week isn't open yet, a preview of the games and lock times, and an "Open week" button.
import { planWeek, openWeek, loadWeek, loadMyEntries, saveEntry, revealGroup, loadRoster, weekId } from './picks.js';
import { planCopy } from './copypicks.js';
import { friendly, db, disableNetwork, enableNetwork } from './fb.js';

async function restartConnection() {
  try { await disableNetwork(db); } catch { /* already off */ }
  try { await enableNetwork(db); } catch { /* comes back by itself */ }
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Is this pick still the one a manager set? (Once the player changes it, it's their own.) */
const byMgr = (e, id) => !!e.picks[id] && e.mgr?.picks?.[id] === e.picks[id];
const MARK = ' <span class="tag warn">set by manager</span>';
const fmtWhen = ms => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtKick = iso => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function untilText(ms) {
  const d = ms - Date.now();
  if (d <= 0) return '';
  const min = Math.ceil(d / 60e3);
  if (min < 60) return `in ${min} min`;
  const h = Math.round(d / 3600e3);
  if (h < 48) return `in ${h} hr`;
  return `in ${Math.round(d / 86400e3)} days`;
}

const blank = () => ({ picks: {}, tiebreak: null, mgr: null });
let st = fresh(null);
let ctx = null, view = null;

function fresh(wid) {
  return {
    wid, loading: false, err: '', week: null, mine: {}, pending: {}, timers: {}, status: {}, msg: {},
    reveal: {}, revealTry: {}, revealFails: {}, roster: null, opening: false,
    copyMsg: null, copying: false,
  };
}

/**
 * Draws (or refreshes) the Pick tab.
 * c = { season, week, board, me, active: () => boolean (is the Pick tab showing?) }
 */
export function renderPick(v, c) {
  ctx = c; view = v;
  const wid = weekId(c.season, c.week);
  if (st.wid !== wid) {
    Object.values(st.timers).forEach(clearTimeout);
    st = fresh(wid);
    st.loading = true;
    draw();
    load(wid);
    return;
  }
  draw();
}

/** True if there are picks that haven't reached the server yet. */
export const hasUnsaved = () => Object.keys(st.pending).length > 0;
window.addEventListener('beforeunload', e => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });

async function load(wid) {
  try {
    const [week, mine] = await Promise.all([
      loadWeek(ctx.season, ctx.week),
      loadMyEntries(ctx.season, ctx.week, ctx.me.uid),
    ]);
    if (st.wid !== wid) return;
    Object.assign(st, { week, mine, loading: false });
  } catch (e) {
    if (st.wid !== wid) return;
    Object.assign(st, { loading: false, err: friendly(e) });
  }
  draw();
}

const cur = g => st.pending[g] ?? st.mine[g] ?? blank();
const isLocked = g => Date.now() >= st.week.groups[g].lockAtMs;
const gameById = id => st.week.games.find(x => x.id === id);

// ---------- saving ----------
function choose(gameId, team) {
  const g = gameById(gameId)?.group;
  if (!g || isLocked(g)) return;
  const c = cur(g);
  st.pending[g] = { picks: { ...c.picks, [gameId]: team }, tiebreak: c.tiebreak, mgr: c.mgr };
  queueSave(g, 450);
  draw();
}

/** Copies my picks for this week from another league I'm in (open games only), then saves as usual. */
async function copyFrom(lid) {
  const wid = st.wid, name = ctx.me.leagues[lid];
  st.copying = true; st.copyMsg = null; draw();
  try {
    const from = await loadMyEntries(ctx.season, ctx.week, ctx.me.uid, lid);
    if (st.wid !== wid) return;
    const plan = planCopy(st.week, { ...st.mine, ...st.pending }, from);
    const n = plan.added + plan.replaced;
    if (!n && !plan.tiebreak) st.copyMsg = { text: Object.keys(from).length ? `Nothing to copy: your open picks already match ${name}.` : `You have no picks in ${name} for this week.` };
    else if (!plan.replaced || confirm(`This replaces ${plan.replaced} of the picks you've already made here with the ones from ${name}. Go ahead?`)) {
      for (const [g, e] of Object.entries(plan.groups)) { st.pending[g] = e; queueSave(g, 0); }
      st.copyMsg = { ok: true, text: `Copied ${[n ? `${n} ${n === 1 ? 'pick' : 'picks'}` : '', plan.tiebreak ? 'your tiebreaker' : ''].filter(Boolean).join(' and ')} from ${name}.` };
    }
  } catch (e) {
    if (st.wid !== wid) return;
    st.copyMsg = { text: e.code === 'permission-denied' ? `Couldn't copy: you're not an active member of ${name}.` : friendly(e) };
  }
  st.copying = false;
  draw();
}

function copyHtml() {
  const others = Object.entries(ctx.me.leagues || {}).filter(([id]) => id !== ctx.me.league.id);
  if (!others.length || !Object.keys(st.week.groups).some(k => !isLocked(k))) return '';
  return `<div class="pk-copy">
      ${others.length > 1 ? `<select id="copyFrom" aria-label="League to copy from">${others.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('')}</select>` : ''}
      <button type="button" id="copyBtn" data-only="${esc(others[0][0])}" ${st.copying ? 'disabled' : ''}>${st.copying ? 'Copying…' : others.length > 1 ? 'Copy picks from this league' : `Copy my picks from ${esc(others[0][1])}`}</button>
      ${st.copyMsg ? `<p class="${st.copyMsg.ok ? 'okmsg' : 'muted'} small" role="status">${esc(st.copyMsg.text)}</p>` : ''}
    </div>`;
}

function setTiebreak(raw) {
  const g = st.week.tiebreakGroup;
  if (!g || isLocked(g)) return;
  const t = raw.trim() === '' ? null : Number(raw);
  if (t !== null && !(Number.isInteger(t) && t >= 0 && t <= 200)) { st.status[g] = 'bad-tb'; drawStatus(g); return; }
  const c = cur(g);
  st.pending[g] = { picks: { ...c.picks }, tiebreak: t, mgr: c.mgr };
  queueSave(g, 900);
  drawStatus(g);
}

function queueSave(g, ms) {
  st.status[g] = 'unsaved';
  clearTimeout(st.timers[g]);
  st.timers[g] = setTimeout(() => flush(g), ms);
}

async function flush(g) {
  const p = st.pending[g];
  if (!p) return;
  const wid = st.wid;
  st.status[g] = 'saving'; drawStatus(g);
  try {
    await saveEntry(ctx.season, ctx.week, ctx.me.uid, g, st.week.groups[g].lockAtMs, p);
    if (st.wid !== wid) return;
    st.mine[g] = p;
    if (st.pending[g] === p) delete st.pending[g];
    st.status[g] = st.pending[g] ? 'unsaved' : 'saved';
  } catch (e) {
    if (st.wid !== wid) return;
    if (e.code === 'permission-denied') {
      // Either a manager set picks since this page loaded, or the group locked (by the server's clock) before this arrived.
      const latest = await loadMyEntries(ctx.season, ctx.week, ctx.me.uid).catch(() => null);
      if (st.wid !== wid) return;
      const changed = latest?.[g]?.mgr && latest[g].mgr.audit !== p.mgr?.audit;
      if (changed) st.mine[g] = latest[g];
      delete st.pending[g];
      st.status[g] = changed ? 'mgr-changed' : 'locked-late';
    } else {
      st.status[g] = 'error';
      st.msg[g] = friendly(e);
    }
  }
  if (!document.activeElement?.matches?.('.pk-tb input')) draw(); else drawStatus(g);
}

function statusChip(g) {
  const s = st.status[g];
  if (isLocked(g)) return '<span class="chip lockchip">Locked</span>';
  if (s === 'saving') return '<span class="chip">Saving…</span>';
  if (s === 'unsaved') return '<span class="chip">Saving…</span>';
  if (s === 'saved') return '<span class="chip okchip">Saved ✓</span>';
  if (s === 'bad-tb') return '<span class="chip badchip">Tiebreaker: a whole number, 0 to 200</span>';
  if (s === 'mgr-changed') return '<span class="chip badchip">The manager just changed these: check and pick again</span>';
  if (s === 'locked-late') return '<span class="chip badchip">Locked before that change saved</span>';
  if (s === 'error') return `<button type="button" class="chip badchip" data-retry="${esc(g)}">Not saved: tap to retry</button>`;
  return st.mine[g] ? '<span class="chip okchip">Saved ✓</span>' : '';
}

function drawStatus(g) {
  const el = view?.querySelector(`[data-status="${CSS.escape(g)}"]`);
  if (el) el.innerHTML = statusChip(g);
  el?.querySelector('[data-retry]')?.addEventListener('click', () => { st.pending[g] ||= cur(g); flush(g); });
}

// ---------- reveal after lock ----------
function maybeReveal() {
  if (!st.week) return;
  for (const [k, g] of Object.entries(st.week.groups)) {
    if (Date.now() < g.lockAtMs || st.reveal[k] || st.revealTry[k]) continue;
    st.revealTry[k] = Date.now();
    const wid = st.wid;
    (async () => {
      try {
        if (!st.roster) st.roster = await loadRoster();
        const entries = await revealGroup(ctx.season, ctx.week, k, g.lockAtMs);
        if (st.wid === wid) { st.reveal[k] = entries; draw(); }
      } catch {
        // The connection to the server was opened before the lock, and the server judges reads on it by that
        // earlier time. A fresh connection fixes it. Then try again after 5 s, 15 s, then each minute.
        const n = (st.revealFails[k] = (st.revealFails[k] || 0) + 1);
        if (n <= 2) await restartConnection();
        const wait = n === 1 ? 5e3 : n === 2 ? 15e3 : 60e3;
        setTimeout(() => { if (st.wid === wid) { delete st.revealTry[k]; draw(); } }, wait);
      }
    })();
  }
}

// ---------- drawing ----------
function draw() {
  if (!view || !ctx?.active()) return;
  const focused = document.activeElement?.matches?.('.pk-tb input') ? document.activeElement.selectionStart : null;
  view.innerHTML = html();
  wire();
  if (focused !== null) {
    const inp = view.querySelector('.pk-tb input');
    if (inp) { inp.focus(); try { inp.setSelectionRange(focused, focused); } catch { /* number inputs */ } }
  }
  maybeReveal();
  scheduleLockRedraw();
}

// Redraw the moment the next group locks (buttons turn off, then the pool's picks appear).
let lockTimer = null;
function scheduleLockRedraw() {
  clearTimeout(lockTimer);
  if (!st.week) return;
  const next = Object.values(st.week.groups).map(g => g.lockAtMs).filter(t => t > Date.now()).sort((a, b) => a - b)[0];
  if (next == null) return;
  // Long waits are re-checked hourly (a sleeping phone's timers drift); a few seconds' grace for the server's clock.
  lockTimer = setTimeout(draw, Math.min(next - Date.now() + 1500, 3600e3));
}

function html() {
  if (st.loading) return `<p class="muted">Loading week ${ctx.week}…</p>`;
  if (st.err) return `<p class="err">Couldn't load your picks: ${esc(st.err)}</p>`;
  if (!st.week) return notOpenHtml();

  const games = [...st.week.games].sort((a, b) => a.order - b.order);
  const groups = Object.entries(st.week.groups).sort((a, b) => a[1].lockAtMs - b[1].lockAtMs);
  const total = games.length;
  const picked = games.filter(g => cur(g.group).picks[g.id]).length;
  const openMissing = games.filter(g => !isLocked(g.group) && !cur(g.group).picks[g.id]).length;
  const tbOpen = st.week.tiebreakGroup && !isLocked(st.week.tiebreakGroup);
  const tbMissing = tbOpen && cur(st.week.tiebreakGroup).tiebreak == null;
  const evs = new Map((ctx.board?.events || []).map(e => [String(e.id), e]));

  return `
    <section class="pk-wrap">
      <div class="pk-progress">
        <div><b>Week ${ctx.week} picks</b><span class="muted"> · ${picked} of ${total} picked</span></div>
        <div class="meter"><i style="width:${total ? Math.round(picked / total * 100) : 0}%"></i></div>
        ${openMissing || tbMissing ? `<p class="pk-need">Still to do: ${[openMissing ? `${openMissing} ${openMissing === 1 ? 'game' : 'games'}` : '', tbMissing ? 'the tiebreaker' : ''].filter(Boolean).join(' and ')}.</p>`
          : picked === total ? '<p class="okmsg small">All picks in. You can change them until each lock.</p>' : ''}
      </div>
      ${copyHtml()}
      ${mgrNoticeHtml(groups, games)}
      ${groups.map(([k, g]) => `
        <section class="pk-group">
          <div class="pk-ghead">
            <div><b>${esc(g.label)}</b>
              <span class="muted small">${isLocked(k) ? `Locked ${esc(fmtWhen(g.lockAtMs))}` : `Lock ${esc(fmtWhen(g.lockAtMs))} · ${untilText(g.lockAtMs)}`}</span></div>
            <span data-status="${esc(k)}">${statusChip(k)}</span>
          </div>
          ${games.filter(x => x.group === k).map(x => gameHtml(x, evs.get(x.id), k)).join('')}
        </section>`).join('')}
      <p class="muted small">Picks save by themselves. Lock times are shown in your time zone; the server's clock decides.</p>
    </section>`;
}

/** The notice a player gets when a manager set picks for them. */
function mgrNoticeHtml(groups, games) {
  const marked = groups.filter(([k]) => cur(k).mgr);
  if (!marked.length) return '';
  const what = marked.flatMap(([k]) => {
    const m = cur(k).mgr;
    return [...games.filter(g => m.picks?.[g.id]).map(g => `${m.picks[g.id]} (${g.away} at ${g.home})`), ...(m.tiebreak != null ? [`tiebreaker ${m.tiebreak}`] : [])];
  });
  const at = Math.max(...marked.map(([k]) => cur(k).mgr.at?.toMillis?.() ?? 0));
  const open = marked.some(([k]) => !isLocked(k));
  return `<p class="warn pk-notice"><b>The manager set picks for you</b>${at ? ` (${esc(fmtWhen(at))})` : ''}: ${esc(what.join(', '))}.
    ${open ? 'You can still change them until the lock.' : ''} Any you keep show "set by manager" to everyone after the lock.</p>`;
}

function teamBtn(game, side, ev, mine, locked, result) {
  const abbr = game[side];
  const t = ev?.[side];
  const on = mine === abbr;
  const mark = result && on ? (result === abbr ? '<span class="res ok">✓</span>' : '<span class="res bad">✗</span>') : '';
  return `<button type="button" class="pk-team ${on ? 'on' : ''}" data-g="${esc(game.id)}" data-t="${esc(abbr)}" ${locked ? 'disabled' : ''} aria-pressed="${on}">
      ${t?.logo ? `<img src="${esc(t.logo)}" alt="" width="34" height="34" loading="lazy">` : ''}
      <span class="nm"><b>${esc(abbr)}</b><span class="muted small">${esc(game[side + 'Name'] || '')}${t?.record ? ` · ${esc(t.record)}` : ''}</span></span>
      ${ev && ev.state !== 'pre' && t?.score != null ? `<span class="sc">${esc(t.score)}</span>` : ''}${mark}
    </button>`;
}

function gameHtml(game, ev, k) {
  const locked = isLocked(k);
  const mine = cur(k).picks[game.id];
  const result = ev?.state === 'post' && ev.completed
    ? (ev.away.score === ev.home.score ? 'TIE' : ev.away.score > ev.home.score ? game.away : game.home) : null;
  const tb = game.id === st.week.tiebreakGameId;
  const status = ev ? (ev.state === 'pre' ? fmtKick(game.kickoff) : esc(ev.detail)) : fmtKick(game.kickoff);
  const line = ev?.line?.details ? ` · ${esc(ev.line.details)}${ev.line.overUnder != null ? `, O/U ${ev.line.overUnder}` : ''}` : '';
  const myTb = cur(k).tiebreak;

  let pool = '';
  const rev = st.reveal[k];
  if (locked && rev) {
    const by = t => rev.filter(e => e.picks[game.id] === t);
    const none = rev.filter(e => !e.picks[game.id]);
    const names = list => list.map(e => esc(st.roster?.[e.uid] || 'Player') + (byMgr(e, game.id) ? MARK : '')).sort().join(', ') || '<span class="muted">nobody</span>';
    pool = `<details class="pk-pool"><summary>League: ${esc(game.away)} ${by(game.away).length} · ${esc(game.home)} ${by(game.home).length}${none.length ? ` · ${none.length} no pick` : ''}</summary>
      <p><b>${esc(game.away)}:</b> ${names(by(game.away))}</p><p><b>${esc(game.home)}:</b> ${names(by(game.home))}</p>
      ${tb ? `<p><b>Tiebreak guesses:</b> ${rev.filter(e => e.tiebreak != null).sort((a, b) => a.tiebreak - b.tiebreak).map(e => `${esc(st.roster?.[e.uid] || 'Player')} ${e.tiebreak}${e.mgr?.tiebreak === e.tiebreak ? MARK : ''}`).join(', ') || 'none'}</p>` : ''}
    </details>`;
  } else if (locked) {
    pool = '<p class="muted small">Loading the league\'s picks…</p>';
  }

  return `
    <article class="pk-game ${locked ? 'locked' : ''} ${!locked && !mine ? 'need' : ''}">
      <div class="pk-meta"><span class="${ev?.state === 'in' ? 'live' : ''}">${status}</span><span class="muted">${ev?.broadcast ? esc(ev.broadcast) : ''}${line}</span>
        ${tb ? '<span class="tag tb">Tiebreaker</span>' : ''}${byMgr(cur(k), game.id) ? '<span class="tag warn">Set by manager</span>' : ''}</div>
      <div class="pk-teams">
        ${teamBtn(game, 'away', ev, mine, locked, result)}
        <span class="pk-at">at</span>
        ${teamBtn(game, 'home', ev, mine, locked, result)}
      </div>
      ${locked && !mine ? '<p class="small badtext">No pick</p>' : ''}
      ${tb ? (locked
        ? `<p class="pk-tb small">Your tiebreaker (total points): <b>${myTb ?? 'none'}</b></p>`
        : `<label class="pk-tb"><span>Tiebreaker: total points in this game</span>
            <input type="number" inputmode="numeric" min="0" max="200" step="1" placeholder="e.g. 44" value="${myTb ?? ''}" aria-label="Tiebreaker total points"></label>`) : ''}
      ${pool}
    </article>`;
}

function notOpenHtml() {
  const mgr = ctx.me.role === 'manager' || ctx.me.role === 'admin';
  if (!mgr) return `<p class="empty">Picks for week ${ctx.week} aren't open yet. The manager opens each week a few days ahead.</p>`;
  const evs = ctx.board?.events || [];
  if (!evs.length) return `<p class="empty">Week ${ctx.week} isn't open for picks, and the game list couldn't be loaded from ESPN. Try again in a minute.</p>`;
  const p = planWeek(evs);
  const groups = Object.values(p.groups).sort((a, b) => a.lockAtMs - b.lockAtMs);
  const tbGame = p.games.find(g => g.id === p.tiebreakGameId);
  const past = groups.filter(g => g.lockAtMs <= Date.now());
  return `
    <section class="empty pk-open">
      <h2>Week ${ctx.week} isn't open for picks yet</h2>
      <p>${p.games.length} games from ESPN. Picks will lock:</p>
      <ul>${groups.map(g => `<li><b>${esc(g.label)}</b> (${g.games.length}): ${esc(fmtWhen(g.lockAtMs))}${g.lockAtMs <= Date.now() ? ' <span class="badtext">(already passed)</span>' : ''}</li>`).join('')}</ul>
      <p>Tiebreaker: <b>${esc(tbGame ? `${tbGame.awayName} at ${tbGame.homeName}` : '?')}</b>, ${tbGame ? esc(fmtKick(tbGame.kickoff)) : ''}</p>
      ${past.length ? '<p class="warn">Some lock times have already passed, so nobody could pick those games.</p>' : ''}
      <p><button type="button" class="primary" id="openWeek" ${st.opening ? 'disabled' : ''}>${st.opening ? 'Opening…' : `Open week ${ctx.week} for picks`}</button></p>
      <p class="muted small">Only managers see this. Players see "not open yet" until you open it.</p>
      <p id="openMsg" class="errmsg" hidden></p>
    </section>`;
}

function wire() {
  view.querySelectorAll('.pk-team[data-g]').forEach(b => b.onclick = () => choose(b.dataset.g, b.dataset.t));
  const tb = view.querySelector('.pk-tb input');
  if (tb) {
    tb.oninput = () => setTiebreak(tb.value);
    tb.onblur = () => { const g = st.week?.tiebreakGroup; if (g && st.pending[g]) { clearTimeout(st.timers[g]); flush(g); } };
  }
  view.querySelectorAll('[data-retry]').forEach(b => b.onclick = () => { const g = b.dataset.retry; st.pending[g] ||= cur(g); flush(g); });
  const cb = view.querySelector('#copyBtn');
  if (cb) cb.onclick = () => copyFrom(view.querySelector('#copyFrom')?.value || cb.dataset.only);
  const ob = view.querySelector('#openWeek');
  if (ob) ob.onclick = async () => {
    st.opening = true; draw();
    try {
      await openWeek(ctx.season, ctx.week, ctx.board.events, ctx.me);
      st.opening = false; st.loading = true; draw();
      await load(st.wid);
    } catch (e) {
      st.opening = false; draw();
      const m = view.querySelector('#openMsg'); if (m) { m.hidden = false; m.textContent = friendly(e); }
    }
  };
}
