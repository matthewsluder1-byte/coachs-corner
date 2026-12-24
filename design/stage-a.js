// Stage A: static designs for Pick and Live, drawn from real week 10 (2026) games. Not part of the app.
// Scores, clocks, odds and the "what I need" sentence are worked out by the app's own code (replay, odds).
// The players and everyone's picks are made up. ?s= chooses the case (see index.html).
import { rewindEvent } from '../js/replay.js';
import { weekOdds, rng, winProbHome } from '../js/odds.js';
import { gameResult, lockTime, tiebreakerGameId, HIDDEN, NONE } from '../js/scoring.js';

const data = await (await fetch('week10.json')).json();
const page = document.body.dataset.page, s = new URLSearchParams(location.search).get('s') || (page === 'pick' ? 'some' : 'sunday');
const $ = q => document.querySelector(q);
const esc = x => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- the moment ----------
const AT = {
  pick: { some: '2026-11-15T13:10Z', open: '2026-11-11T18:00Z', tb: '2026-11-15T13:10Z', hour: '2026-11-15T17:18Z', all32: '2026-09-08T18:00Z', locked: '2026-11-17T15:00Z', undo: '2026-11-15T13:10Z' },
  live: { sunday: new URLSearchParams(location.search).get('at') || '2026-11-15T23:40Z', late: '2026-11-17T03:52Z', nolive: '2026-11-16T18:00Z', none: '2026-11-14T20:00Z', saturday: '2026-11-14T20:00Z', done: '2026-11-17T15:00Z' },
}[page][s];
const now = Date.parse(AT);
const events = (s === 'all32' ? data.week1 : data.week10).map(e => rewindEvent(e, now)).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
const games = events.map((e, order) => ({ id: e.id, order, kickoff: e.date, away: e.away.abbr, home: e.home.abbr }));
const byId = new Map(events.map(e => [e.id, e]));
const locks = id => lockTime(games.find(g => g.id === id));
const tb = tiebreakerGameId(games);

// ---------- teams ----------
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const DARK = new Set(['LAR', 'NYG', 'NYJ']);        // their scoreboard logos vanish on their own color
const U = 'https://a.espncdn.com/i/teamlogos/nfl/';
const logo = t => `${U}500/${t.abbr.toLowerCase()}.png`;
const onColor = t => `${U}${DARK.has(t.abbr) ? '500-dark' : '500/scoreboard'}/${t.abbr.toLowerCase()}.png`;
const colors = t => { const L = lum(t.color); return `--c:${t.color};--t:${1.05 / (L + .05) >= (L + .05) / .05 ? '#fff' : '#111'}`; };
const team = (e, a) => (e.away.abbr === a ? e.away : e.home);
const img = (t, src = logo(t), c = '') => `<img class="${c}" src="${src}" alt="">`;
const tick = '<svg class="tick" viewBox="0 0 15 12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M1.5 6.2l4 4L13.5 1.6"/></svg>';

// ---------- picks ----------
const W10 = ['WSH', 'DET', 'KC', 'HOU', 'MIN', 'JAX', 'IND', 'NO', 'BUF', 'SEA', 'LAR', 'SF', 'CIN', 'BAL'];
const pickOf = new Map();
if (s === 'all32') games.forEach((g, i) => { if (i % 4 !== 3) pickOf.set(g.id, i % 2 ? g.home : g.away); });
else if (!['open', 'none'].includes(s)) games.forEach(g => { const p = W10.find(x => x === g.away || x === g.home); if (p) pickOf.set(g.id, p); });
if (s === 'some' || s === 'undo') for (const a of ['MIN', 'NO', 'BAL']) pickOf.delete(games.find(g => g.away === a || g.home === a).id);
if (s === 'hour') pickOf.delete(games.find(g => g.away === 'SF').id);
if (s === 'locked') pickOf.delete(games.find(g => g.home === 'NO').id);
let total = ['some', 'open', 'tb', 'none', 'all32', 'undo'].includes(s) ? '' : '41';

const time = iso => { const d = new Date(iso); const t = d.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }); return t === '12:00 PM' ? 'Noon' : t.replace(':00', ''); };
const dow = (iso, w = 'long') => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: w });
const lockWord = (id, day) => { const L = new Date(locks(id)).toISOString(), t = time(L).replace('Noon', 'noon'), d = dow(L); return d === day ? `at ${t}` : `${d} at ${t}`; };
const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// ---------- Pick ----------
const fav = (e, t) => (e.line?.favorite === t.abbr && e.line.spread ? `favored by ${e.line.spread}` : '');
const missing = () => games.filter(g => !pickOf.has(g.id) && now < locks(g.id));

function side(e, t, where) {
  const p = pickOf.get(e.id), res = gameResult(e), locked = now >= locks(e.id), mine = p === t.abbr;
  const wrong = mine && res && res !== t.abbr;
  const cls = p ? (mine ? (wrong ? 'on lost' : 'on') : 'off') : locked ? 'off' : '';
  const long = t.name.length > 9 ? 'long' : '';
  const rec = `${esc(t.record)}`;
  const line = res ? `<b class="num">${t.score}</b>${mine ? (wrong ? (res === 'TIE' ? ' Tie, no point' : ' &nbsp;Lost') : `${tick}Right`) : !p && where === 'away' ? ' &nbsp;No pick' : ''}`
    : `${rec}${fav(e, t) ? `<span class="fav">${rec ? ', ' : ''}${fav(e, t)}</span>` : ''}`;
  const inner = `<span class="flood"></span><span class="logo">${img(t, logo(t), 'a')}${img(t, onColor(t), 'b')}</span><span class="txt"><span class="name">${esc(t.name)}</span><span class="sub">${line}</span></span>`;
  const label = `${t.displayName}${t.record ? `, ${t.record}` : ''}${fav(e, t) ? `, ${fav(e, t)}` : ''}`;
  return locked ? `<div class="side ${where} ${cls} ${long}" style="${colors(t)}">${inner}</div>`
    : `<button type="button" class="side ${where} ${cls} ${long}" style="${colors(t)}" data-team="${t.abbr}" aria-pressed="${mine}" aria-label="${esc(label)}">${inner}</button>`;
}
const rowHtml = e => side(e, e.away, 'away') + side(e, e.home, 'home');

function tbHtml(where) {
  const e = byId.get(tb), done = now >= locks(tb);
  return `<label class="tb"><span><strong>Tiebreaker</strong><span class="dim">Total points, ${esc(e.away.name)} at ${esc(e.home.name)}.${e.line?.overUnder ? ` Over/under is ${e.line.overUnder}.` : ''}</span></span>
    <input class="num" inputmode="numeric" maxlength="3" id="${where}" value="${total}" ${done ? 'disabled' : ''} aria-label="Tiebreaker, total points"></label>`;
}

function pickMain() {
  const days = [];
  for (const e of events) { const d = dow(e.date); if (days.at(-1)?.d !== d) days.push({ d, ev: [] }); days.at(-1).ev.push(e); }
  return days.map(({ d, ev }) => {
    // The header carries the lock most of the day's games share; a kickoff band says so when its games differ.
    const count = {}; ev.forEach(e => { const w = lockWord(e.id, d); count[w] = (count[w] || 0) + 1; });
    const main = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
    const slots = []; for (const e of ev) { if (slots.at(-1)?.t !== e.date) slots.push({ t: e.date, ev: [] }); slots.at(-1).ev.push(e); }
    const allLocked = ev.every(e => now >= locks(e.id));
    const right = ev.filter(e => gameResult(e) && gameResult(e) === pickOf.get(e.id)).length;
    return `<section><div class="day"><h2>${d}</h2><span>${allLocked ? (ev.every(gameResult) ? `${right} of ${ev.length} right` : 'Locked') : `Locks ${main}`}</span></div>
      ${slots.map(sl => { const w = lockWord(sl.ev[0].id, d); return `${slots.length > 1 || w !== main ? `<div class="slot">${time(sl.t)}${w !== main && now < locks(sl.ev[0].id) ? `<span>Locks ${locks(sl.ev[0].id) === Date.parse(sl.t) ? 'at kickoff' : w}</span>` : ''}</div>` : ''}
        <div class="games ${sl.ev.length === 1 ? 'one' : ''}">${sl.ev.map(e => `<div class="row" id="game-${e.id}" data-g="${e.id}">${rowHtml(e)}</div>`).join('')}</div>`; }).join('')}
      ${ev.some(e => e.id === tb) ? tbHtml('tb1') : ''}</section>`;
  }).join('') + '<div class="pad"></div>';
}

function lockIn() {
  const next = Math.min(...missing().map(g => locks(g.id)), ...(total ? [] : [locks(tb)]).filter(t => t > now)), m = Math.round((next - now) / 60e3);
  if (!Number.isFinite(m)) return '';
  return m <= 60 ? `Locks in ${m} min` : m < 24 * 60 ? `Next lock in ${Math.floor(m / 60)} hr ${m % 60} min` : `Next lock is ${dow(new Date(next).toISOString())} at ${time(new Date(next).toISOString()).replace('Noon', 'noon')}`;
}
const pairImgs = g => { const e = byId.get(g.id); return img(e.away) + img(e.home); };

let undo = s === 'undo' ? { id: games.find(g => g.away === 'KC').id, from: 'ATL', to: 'KC' } : null, undoT;
function status() {
  const m = missing(), w = lockIn(), soon = /^Locks in/.test(w);
  const bar = $('#bar'), panel = $('#panel');
  if (page !== 'pick') return;
  const nm = a => { const e = events.find(x => x.away.abbr === a || x.home.abbr === a); return team(e, a).name; };
  bar.innerHTML = s === 'locked' ? '' : undo ? `<div class="bar" role="status"><span>Changed to ${esc(nm(undo.to))}</span><button class="act" data-undo>Undo</button></div>`
    : m.length ? `<div class="bar"><span class="heavy">${m.length} to pick</span>${soon && m.length < 3 ? `<span style="margin-left:12px">${w}</span>` : ''}<div class="pairs">${m.map(g => `<button class="pair" data-go="${g.id}" aria-label="${esc(byId.get(g.id).away.name)} at ${esc(byId.get(g.id).home.name)}">${pairImgs(g)}</button>`).join('')}</div></div>`
    : total === '' ? `<div class="bar"><span class="heavy">Tiebreaker left</span><button class="act" data-go="tb">Enter it</button></div>`
    : `<div class="bar"><span class="heavy">All in</span><span style="margin-left:12px">${games.length} picks and your tiebreaker are saved.</span></div>`;
  const right = events.filter(e => gameResult(e) && gameResult(e) === pickOf.get(e.id)).length;
  panel.innerHTML = s === 'locked' ? `<div class="need"><p>${right} right this week</p><p class="place">Every game is final.</p></div>${weekStrip()}` : `<div class="need"><p>${m.length ? `${m.length} to pick` : total === '' ? 'Tiebreaker left' : 'All in'}</p><p class="place">${w || 'Your picks and tiebreaker are saved.'}</p></div>
    ${m.map(g => { const e = byId.get(g.id); return `<button class="todo" data-go="${g.id}">${pairImgs(g)}<span>${esc(e.away.name)} at ${esc(e.home.name)}</span></button>`; }).join('')}
    ${tbHtml('tb2')}`;
}

// ---------- Live ----------
const first = ['Ray', 'Marcy', 'Theo', 'Joan', 'Curtis', 'Nell', 'Abe', 'Lupe', 'Glenn', 'Tess'], last = ['Boyle', 'Pratt', 'Ortega', 'Vance'];
const names = { me: 'You' };
function pool() {
  const r = rng(11), picks = { me: {} }, tie = { me: Number(total) || undefined };
  const n = 39;
  for (let i = 0; i < n; i++) names[`p${i}`] = `${first[i % 10]} ${last[Math.floor(i / 10)]}`;
  for (const g of games) {
    const e = byId.get(g.id), open = now < locks(g.id), pre = data.saturday.find(x => x.id === g.id);
    const pH = winProbHome({ ...rewindEvent(pre, 0) }, e.line);
    picks.me[g.id] = pickOf.get(g.id) ?? NONE;
    for (let i = 0; i < n; i++) { const v = r() < .5 + 1.5 * (pH - .5) ? g.home : g.away; (picks[`p${i}`] ||= {})[g.id] = open ? HIDDEN : v; }
  }
  for (let i = 0; i < n; i++) { const t = 30 + Math.floor(r() * 25); if (now >= locks(tb)) tie[`p${i}`] = t; }
  return { games, picks, tiebreakGameId: tb, tiebreak: tie };
}

function liveModel() {
  const wk = pool(), o = weekOdds(wk, byId, { now, focus: 'me', sims: 10000 });
  const right = Object.fromEntries(Object.keys(wk.picks).map(u => [u, games.filter(g => { const x = gameResult(byId.get(g.id)); return x && x === wk.picks[u][g.id]; }).length]));
  const rank = c => 1 + Object.values(c).filter(v => v > c.me).length;
  const with_ = c => Object.keys(c).filter(u => u !== 'me' && c[u] === c.me);
  const gain = x => (x.ifTeam ?? 0) - (x.ifOther ?? 0);
  return { wk, o, right, rank, with_, gain };
}

/** One true sentence about the main game, from the picks and the counts right now. '' if there's nothing to say. */
function needSentence(M, e) {
  const p = pickOf.get(e.id); if (!p || !e) return '';
  const them = M.wk.picks, t = team(e, p), after = { ...M.right };
  if (Object.values(them).some(x => x[e.id] === HIDDEN)) return '';
  for (const u in after) if (them[u][e.id] === p) after[u]++;
  const a = M.rank(after), b = M.rank(M.right), tied = M.with_(after), an = /^[AEIO8]/.test(t.name) ? 'An' : 'A';
  const T = `${an} ${t.name} win`, sole = u => names[u].split(' ')[0];
  if (a === 1 && b === 1) return tied.length ? `${T} keeps you tied for first.` : `${T} keeps you in first.`;
  if (a === 1) return tied.length === 0 ? `${T} puts you alone in first.` : tied.length === 1 ? `${T} ties you with ${sole(tied[0])} for first.` : `${T} puts you in ${[8, 11, 18].includes(tied.length + 1) ? 'an' : 'a'} ${tied.length + 1}-way tie for first.`;
  const x = M.o.swing.find(z => z.gameId === e.id), lose = x && (x.team === p ? x.ifOther : x.ifTeam), winP = x && (x.team === p ? x.ifTeam : x.ifOther);
  if (x && lose < .005 && winP >= .02) return `You need the ${t.name}. A loss all but ends your week.`;
  if (a < b) return `${T} moves you from ${ord(b)} to ${tied.length ? 'a tie for ' : ''}${ord(a)}.`;
  const ahead = Object.keys(after).filter(u => after[u] > after.me), caught = ahead.filter(u => them[u][e.id] !== p && M.right[u] > M.right.me);
  return caught.length ? `${T} gains you a game on ${caught.length === 1 ? sole(caught[0]) : `${caught.length} people ahead of you`}.` : '';
}

const pc = x => (x < .005 ? 'under 1%' : `${Math.round(100 * x)}%`);
const clockText = e => e.detail === 'Halftime' ? ['Half', ''] : [ord(e.period), e.displayClock];

function bigGame(e) {
  const p = pickOf.get(e.id), pre = e.state === 'pre';
  const one = (t, w) => { const mine = p === t.abbr; return `<div class="big ${w} ${mine ? 'mine' : p ? '' : 'open'}" style="${colors(t)}">${img(t, mine ? onColor(t) : logo(t))}<div class="foot"><span class="score">${pre ? '' : t.score}</span><span class="name">${esc(t.name)}</span></div></div>`; };
  const [q, c] = clockText(e);
  return `<section class="main-game ${p === e.away.abbr ? 'a-on' : p ? 'h-on' : ''}" aria-label="${esc(e.away.name)} ${e.away.score ?? ''}, ${esc(e.home.name)} ${e.home.score ?? ''}">${one(e.away, 'away')}${one(e.home, 'home')}
    <div class="clock num ${e.state === 'in' ? '' : 'soon'}">${pre ? `${dow(e.date, 'short')} ${time(e.date)}` : e.state === 'in' ? `${q} ${c}` : 'Final'}</div></section>`;
}
function liveRow(e, M) {
  const p = pickOf.get(e.id), pre = e.state === 'pre', x = M.o.swing.find(z => z.gameId === e.id);
  const res = gameResult(e), lost = res && res !== p;
  const half = (t, w) => { const mine = p === t.abbr; return `<div class="half ${w} ${mine ? 'mine' : p || res ? '' : 'open'} ${mine && lost ? 'lost' : ''}" style="${colors(t)}">${img(t, mine && !lost ? onColor(t) : logo(t))}<span class="name">${esc(t.name)}</span>${pre ? '' : `<span class="score">${t.score}</span>`}</div>`; };
  const [q, c] = clockText(e);
  const w = x && p ? (x.team === p ? [x.ifTeam, x.ifOther] : [x.ifOther, x.ifTeam]) : null;
  const line = w && Math.abs(w[0] - w[1]) >= .01 ? `<div class="eff"><span>${esc(team(e, p).name)} win: <b>${pc(w[0])}</b></span>${e.id === tb && total ? `<span>Your total: <b>${total}</b></span>` : ''}<span>Lose: <b>${pc(w[1])}</b></span></div>` : '';
  return `<div class="lg" id="game-${e.id}"><div class="lgrow">${half(e.away, 'away')}<div class="mid num ${pre || res ? 'soon' : ''}">${res ? `<span>Final</span><span>${!p ? 'No pick' : lost ? 'Lost' : tick.replace('class="tick"', 'class="tick" style="margin:0"') + '<span class="vh">Right</span>'}</span>` : pre ? `<span>${dow(e.date, 'short')}</span><span>${time(e.date)}</span>` : `<span>${q}</span><span>${c}</span>`}</div>${half(e.home, 'home')}</div>${line}</div>`;
}
function weekStrip() {
  return `<ul class="week">${events.map(e => {
    const p = pickOf.get(e.id), res = gameResult(e);
    if (!p) return `<li class="wk1 soon"><span class="q">${now >= locks(e.id) ? 'No pick' : 'Open'}</span></li>`;
    const t = team(e, p), a = res ? (res === p ? ['', `${tick.replace('class="tick"', 'class="tick" style="margin:0"')}<span class="vh">Right</span>`] : ['l', res === 'TIE' ? 'Tie' : 'Lost']) : e.state === 'in' ? ['live', `<span class="num">${e.away.score}-${e.home.score}</span>`] : ['soon', dow(e.date, 'short')];
    return `<li class="wk1 ${a[0]}">${img(t)}${a[1]}</li>`;
  }).join('')}</ul>`;
}
function race(M) {
  const rows = Object.keys(M.right).sort((a, b) => M.right[b] - M.right[a] || M.o.players[b].win - M.o.players[a].win);
  let top = rows.slice(0, 6); if (!top.includes('me')) top = [...rows.slice(0, 5), 'me'];
  const rk = u => 1 + Object.values(M.right).filter(v => v > M.right[u]).length;
  return `<div class="sec"><h2>Leaders</h2><span>${rows.length} players</span></div><ol class="race"><li class="hd"><span></span><span></span><span class="r">Right</span><span class="r">${events.every(gameResult) ? '' : 'Win chance'}</span></li>
    ${top.map(u => `<li class="${u === 'me' ? 'you' : ''}"><span class="num">${rk(u)}</span><span class="who">${esc(names[u])}</span><span class="r">${M.right[u]}</span><span class="r">${events.every(gameResult) ? '' : pc(M.o.players[u].win).replace('under ', '<')}</span></li>`).join('')}</ol>`;
}

function liveMain() {
  const M = liveModel(), left = events.filter(e => !gameResult(e)), on = left.filter(e => e.state === 'in'), soon = left.filter(e => e.state === 'pre');
  const sw = id => { const x = M.o.swing.find(z => z.gameId === id); return x ? Math.abs(M.gain(x)) : 0; };
  const best = l => [...l].sort((a, b) => sw(b.id) - sw(a.id))[0];
  const none = pickOf.size === 0, hidden = Object.values(M.wk.picks).some(p => Object.values(p).includes(HIDDEN));
  const hero = on.length ? best(on) : none ? soon[0] : soon.length ? soon[0] : byId.get(tb);
  const n = Object.keys(M.right).length, rk = M.rank(M.right), tied = M.with_(M.right).length;
  if (s === 'late') names[Object.keys(M.right).filter(u => u !== 'me').sort((a, b) => M.right[b] - M.right[a])[0]] = 'Alexandria Featherstone-Montgomery';   // long-name case
  const leader = Object.keys(M.right).filter(u => u !== 'me').sort((a, b) => M.right[b] - M.right[a])[0], behind = M.right[leader] - M.right.me;
  let place = `${tied ? `Tied for ${ord(rk)}` : ord(rk)} of ${n} with ${M.right.me} right${behind > 0 ? `, ${behind} behind the leader` : ''}.`;
  if (left.length) place += ` ${pc(M.o.players.me.win).replace(/^u/, 'U')} chance to win the week.`;
  let head = left.length ? needSentence(M, hero) : '';
  if (!left.length) {
    const miss = u => Math.abs((M.wk.tiebreak[u] ?? 999) - events.filter(e => e.id === tb).reduce((x, e) => x + e.away.score + e.home.score, 0));
    const top = Math.max(...Object.values(M.right)), t1 = Object.keys(M.right).filter(u => M.right[u] === top), bm = Math.min(...t1.map(miss)), w = t1.filter(u => miss(u) === bm);
    head = w.includes('me') ? 'You won week 10.' : `${w.map(u => names[u]).join(' and ')} won week 10 with ${top} right.`;
  }
  const firstLock = Math.min(...games.map(g => locks(g.id)).filter(t => t > now)), li = Number.isFinite(firstLock) ? new Date(firstLock).toISOString() : null;
  const need = none ? `<div class="need"><p>You haven't picked week 10 yet.</p><p class="place">${missing().length} games are still open. The first locks ${dow(li)} at ${time(li)}.</p><button class="go">Make your picks</button></div>`
    : `<div class="need">${head ? `<p>${esc(head)}</p>` : ''}<p class="place"${head ? '' : ' style="margin:0"'}>${place}</p></div>`;
  const others = on.filter(e => e !== hero).sort((a, b) => sw(b.id) - sw(a.id)), later = soon.filter(e => e !== hero), over = events.filter(e => gameResult(e) && e !== hero).reverse();
  const wrong = events.filter(e => gameResult(e) && pickOf.has(e.id) && gameResult(e) !== pickOf.get(e.id)).length;
  const strip = none ? '' : `<div class="sec"><h2>Your week</h2><span>${M.right.me} right, ${wrong} lost</span></div>${weekStrip()}`;
  const leaders = hidden && !events.some(gameResult) ? '' : race(M);
  $('#panel').innerHTML = need + strip + leaders;
  return `<div class="fresh"><span>${on.length ? 'Scores from 20 seconds ago' : left.length ? 'No games on right now' : 'Week 10 is final'}</span></div>
    ${bigGame(hero)}<div class="phone-only">${need}</div>
    ${others.length ? `<div class="sec"><h2>Also on now</h2><span>Your chance to win the week</span></div><div class="games ${others.length === 1 ? 'one' : ''}">${others.map(e => liveRow(e, M)).join('')}</div>` : ''}
    <div class="phone-only">${strip}</div>
    ${later.length ? `<div class="sec"><h2>Still to come</h2>${none ? '' : '<span>Your chance to win the week</span>'}</div><div class="games ${later.length === 1 ? 'one' : ''}">${later.map(e => liveRow(e, M)).join('')}</div>` : ''}
    <div class="phone-only">${leaders}</div>
    ${over.length ? `<div class="sec"><h2>Finished</h2></div><div class="games ${over.length === 1 ? 'one' : ''}">${over.map(e => liveRow(e, M)).join('')}</div>` : ''}<div class="pad" style="height:104px"></div>`;
}

// ---------- page ----------
const tabs = ['Pick', 'Live', 'League', 'Season'].map(t => `<a href="${t === 'Pick' ? 'pick.html' : t === 'Live' ? 'live.html' : '#'}" ${t.toLowerCase() === page ? 'aria-current="page"' : ''}>${t}</a>`).join('');
document.body.innerHTML = `<header class="top"><span class="mark">Coach's Corner</span><nav aria-label="Sections">${tabs}</nav>
  <button class="wk" aria-label="Change week"><h1>Week ${s === 'all32' ? 1 : 10}</h1><svg width="12" height="8" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M1 1.5l5 5 5-5"/></svg></button><button class="me">Matt</button></header>
  <div class="cols"><main id="main"></main><aside class="panel" id="panel" aria-label="Your week"></aside></div>
  <div class="dockwrap"><div id="bar"></div><nav class="dock" aria-label="Sections">${tabs}</nav></div>`;
$('#main').innerHTML = page === 'pick' ? pickMain() : liveMain();
status();

function redrawRow(id) {   // only classes and labels change, so the takeover can animate
  const e = byId.get(id), p = pickOf.get(id);
  $(`#game-${id}`).querySelectorAll('.side').forEach(b => { const m = b.dataset.team === p; b.classList.toggle('on', m); b.classList.toggle('off', !!p && !m); b.setAttribute('aria-pressed', m); });
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.team) {
    const id = b.closest('.row').dataset.g, old = pickOf.get(id);
    if (old === b.dataset.team) return;
    pickOf.set(id, b.dataset.team); redrawRow(id);
    clearTimeout(undoT); undo = old ? { id, from: old, to: b.dataset.team } : null;
    if (undo) undoT = setTimeout(() => { undo = null; status(); }, 6000);
    status();
  } else if ('undo' in b.dataset && undo) { pickOf.set(undo.id, undo.from); redrawRow(undo.id); undo = null; status(); }
  else if (b.dataset.go) { const el = b.dataset.go === 'tb' ? $('#tb1') : $(`#game-${b.dataset.go}`); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); if (b.dataset.go === 'tb') el.focus({ preventScroll: true }); }
  else if (b.classList.contains('go')) location.href = 'pick.html?s=open';
});
document.addEventListener('change', ev => { if (ev.target.matches('.tb input')) { total = ev.target.value.replace(/\D/g, ''); document.querySelectorAll('.tb input').forEach(i => { i.value = total; }); status(); } });
window.ready = true;
