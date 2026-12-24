// What the Pick tab looks like. Pure: a description of the week goes in, HTML comes out, so every state can be shown
// without signing in (tests/ui.html). Saving and loading are in pickui.js.
//
// m = {
//   weekNo, now, warm,          warm: also draw the on-color logos nobody needs yet, so the first tap fades smoothly
//   week,                       { games, groups: { gid: { lockAtMs } }, tiebreakGameId, tiebreakGroup } | null (not open)
//   entry(gid),                 my picks there: { picks, tiebreak, mgr }
//   events,                     Map of game id -> ESPN game
//   save: { gameId: 'saving' | 'waiting' | 'failed' }   picks that aren't safely on the server yet
//   tbNote,                     a problem with the tiebreaker box
//   reveal: { gid: entries }, names: { uid: name }, meId,
//   copy: { leagues: [[id, name]], busy } | null,
//   loser,                      the loser pool (see loserview.js) | null (this week doesn't have it)
//   notOpen: { manager, plan, opening, problem }
// }
import { esc } from './ui.js';
import { logo, logoOnColor, teamStyle } from './look.js';
import { gameResult } from './scoring.js';
import { todo } from './moment.js';
import { loserCard, needsPick } from './loserview.js';
import { ROUNDS, isRound, theWeek, sayWeek } from './weeks.js';

export const TICK = '<svg class="tick" viewBox="0 0 15 12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M1.5 6.2l4 4L13.5 1.6"/></svg>';
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const clockTime = ms => {
  const d = new Date(ms);
  return d.getHours() === 12 && !d.getMinutes() ? 'noon' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
};
/** The day of a lock, with the date once "Sunday" could mean another one (the Super Bowl opens two weeks ahead). */
export const lockDay = (ms, now = Date.now()) => new Date(ms).toLocaleDateString([], ms - now > 6 * 864e5 ? { weekday: 'long', month: 'short', day: 'numeric' } : { weekday: 'long' });
export const dayName = ms => new Date(ms).toLocaleDateString([], { weekday: 'long' });
const upper = s => s[0].toUpperCase() + s.slice(1);
const ord = n => ['1st', '2nd', '3rd', '4th'][n - 1] || (n === 5 ? 'OT' : `${n - 4}OT`);
export const gameClock = e => (/half/i.test(e.detail) ? 'Half' : /delay/i.test(e.detail) ? 'Delayed' : `${ord(e.period)} ${e.displayClock}`.trim());
const sorted = week => [...week.games].sort((a, b) => a.order - b.order);
const isLocked = (m, gid) => m.now >= m.week.groups[gid].lockAtMs;
const byMgr = (entry, id) => !!entry.picks[id] && entry.mgr?.picks?.[id] === entry.picks[id];
const nameOf = (g, side) => g[`${side}Name`] || g[side];

const img = (src, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="${esc(src)}" alt="" width="108" height="108" decoding="async">`;

// ---------- one game ----------
const favored = (e, abbr) => (e?.line?.favorite === abbr && e.line.spread ? `favored by ${e.line.spread}` : '');
const SAVE = { saving: 'Saving…', waiting: 'Not saved yet', failed: 'Not saved' };

function half(m, g, side, e, locked, res) {
  const abbr = g[side], entry = m.entry(g.group), pick = entry.picks[g.id], mine = pick === abbr, name = nameOf(g, side), t = e?.[side];
  const counts = res && res !== 'VOID', lost = mine && counts && res !== abbr, save = mine ? m.save?.[g.id] : '';
  const cls = ['side', side, pick ? (mine ? 'on' : 'off') : locked ? 'off' : '', lost ? 'lost' : '', save || '', name.length > 9 ? 'long' : ''].filter(Boolean).join(' ');
  const started = e && e.state !== 'pre' && t?.score != null;
  const said = !mine || !res ? '' : !lost ? `${TICK}Right` : res === 'TIE' ? ' &nbsp;Tie, no point' : ' &nbsp;Lost';
  const line = res === 'VOID' ? 'Not played' : started ? `<b class="num">${esc(t.score)}</b>${said}` : [esc(t?.record || ''), favored(e, abbr) && `<span class="fav">${esc(favored(e, abbr))}</span>`].filter(Boolean).join('<span class="fav">, </span>');
  const note = save ? `<span class="note ${save}">${SAVE[save]}</span>` : mine && byMgr(entry, g.id) ? '<span class="note">Set by manager</span>'
    : locked && !pick && side === 'away' ? '<span class="note">No pick</span>' : '';
  const inner = `<span class="flood"></span><span class="logo">${img(logo(abbr), 'a')}${mine || m.warm ? img(logoOnColor(abbr), 'b') : ''}</span>`
    + `<span class="txt"><span class="name">${esc(name)}</span><span class="sub">${line}</span>${note}</span>`;
  if (locked) return `<div class="${cls}" style="${teamStyle(t?.color)}" aria-hidden="true">${inner}</div>`;
  const label = [name, t?.record, favored(e, abbr), save && SAVE[save]].filter(Boolean).join(', ');
  return `<button type="button" class="${cls}" style="${teamStyle(t?.color)}" data-g="${esc(g.id)}" data-t="${esc(abbr)}" aria-pressed="${mine}" aria-label="${esc(label)}">${inner}</button>`;
}

export function rowHtml(m, g) {
  const e = m.events.get(g.id), locked = isLocked(m, g.group), res = gameResult(e);
  let open = '';
  if (locked) {
    const pick = m.entry(g.group).picks[g.id], pickName = pick && (pick === g.away ? nameOf(g, 'away') : nameOf(g, 'home'));
    const score = e && e.state !== 'pre' && e.away.score != null ? ` ${e.away.score} to ${e.home.score}` : '';
    const how = !res || !pick || res === 'VOID' ? '' : res === pick ? ', right' : res === 'TIE' ? ', a tie, no point' : ', lost';
    open = `<button type="button" class="open" data-sheet="${esc(g.id)}" aria-label="${esc(`${nameOf(g, 'away')} at ${nameOf(g, 'home')}${score}. ${pickName ? `You picked the ${pickName}${how}` : 'No pick'}. See everyone's picks`)}"></button>`;
  }
  const clock = e?.state === 'in' ? `<span class="tab-clock num" aria-hidden="true">${esc(gameClock(e))}</span>` : '';
  return `<div class="row" id="game-${esc(g.id)}">${half(m, g, 'away', e, locked, res)}${half(m, g, 'home', e, locked, res)}${clock}${open}</div>`;
}

// ---------- the tiebreaker ----------
export function tiebreakHtml(m, where) {
  const g = m.week.games.find(x => x.id === m.week.tiebreakGameId), gid = m.week.tiebreakGroup;
  if (!g || !gid) return '';
  const e = m.events.get(g.id), locked = isLocked(m, gid), entry = m.entry(gid), t = entry.tiebreak, save = m.save?.tiebreak;
  const total = gameResult(e) && gameResult(e) !== 'VOID' ? e.away.score + e.home.score : null;
  const note = m.tbNote || (save === 'waiting' || save === 'failed' ? SAVE[save] : '');
  const says = `Total points, ${esc(nameOf(g, 'away'))} at ${esc(nameOf(g, 'home'))}. ${total != null ? `It was ${total}.` : e?.line?.overUnder != null ? `Over/under is ${esc(e.line.overUnder)}.` : ''}`;
  return `<label class="tbk" for="tb-${where}"><span><strong>Tiebreaker</strong><span class="dim">${says}</span>${note ? `<span class="tb-note" role="alert">${esc(note)}</span>` : entry.mgr?.tiebreak != null && entry.mgr.tiebreak === t ? '<span class="tb-note">Set by manager</span>' : ''}</span>
    ${locked ? `<b class="tb-done num">${t ?? 'None'}</b>` : `<input class="num" id="tb-${where}" data-tb inputmode="numeric" autocomplete="off" maxlength="3" value="${t ?? ''}" aria-label="Tiebreaker, total points">`}</label>`;
}

// ---------- the week ----------
/** The part of a day's games that lock at the same time as most of that day, in words. */
function lockWords(m, g, day) {
  const at = m.week.groups[g.group].lockAtMs, d = dayName(at);
  return d === day ? `at ${clockTime(at)}` : `${d} at ${clockTime(at)}`;
}

export function pickHtml(m) {
  if (!m.week) return notOpenHtml(m);
  const games = sorted(m.week), days = [];
  for (const g of games) {
    const d = dayName(Date.parse(g.kickoff));
    if (days.at(-1)?.d !== d) days.push({ d, games: [] });
    days.at(-1).games.push(g);
  }
  return `${mgrNoticeHtml(m)}${copyHtml(m)}${m.loser ? loserCard(m.loser) : ''}${roundHtml(m)}${days.map(({ d, games: list }) => dayHtml(m, d, list)).join('')}<div class="pad"></div>`;
}

/** What a playoff round is, above its games. */
function roundHtml(m) {
  if (!isRound(m.weekNo)) return '';
  const i = ROUNDS.findIndex(r => r.key === m.weekNo), at = Object.values(m.week.groups)[0].lockAtMs, sb = m.weekNo === 'P4';
  const lock = `${sb ? 'Your pick locks' : 'They all lock'} at ${sb ? 'kickoff' : 'the first kickoff'}, ${lockDay(at, m.now)} at ${clockTime(at)}.`;
  return `<section id="round"><div class="day"><h2>Playoffs</h2><span>Round ${i + 1} of 4</span></div>
    <p class="lp-say">${m.now >= at ? '' : `${sb ? 'Pick the winner and guess the total points, which break ties.' : 'Pick every game.'} ${lock} `}Every game counts the same, and most right over all four rounds wins.</p></section>`;
}

function dayHtml(m, d, list) {
  const atKick = g => m.week.groups[g.group].lockAtMs === Date.parse(g.kickoff);
  const count = {};
  for (const g of list) { const w = lockWords(m, g, d); count[w] = (count[w] || 0) + 1; }
  const main = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  const each = Object.keys(count).length > 1 && list.every(atKick);   // a holiday: every game locks as it starts
  const results = list.map(g => gameResult(m.events.get(g.id))), right = list.filter((g, i) => results[i] && results[i] === m.entry(g.group).picks[g.id]).length;
  const over = results.every(Boolean), locked = list.every(g => isLocked(m, g.group));
  const head = over ? `${right} of ${list.length} right` : locked ? 'Locked' : each ? 'Each locks at kickoff' : `Locks ${main}`;
  const slots = [];
  for (const g of list) { if (slots.at(-1)?.t !== g.kickoff) slots.push({ t: g.kickoff, games: [] }); slots.at(-1).games.push(g); }
  return `<section class="dayset" id="day-${esc(list[0].id)}"><div class="day"><h2>${esc(isRound(m.weekNo) ? lockDay(Date.parse(list[0].kickoff), m.now) : d)}</h2><span>${esc(head)}</span></div>${slots.map(s => {
    const g = s.games[0], w = lockWords(m, g, d);
    const own = locked || each || w === main ? '' : isLocked(m, g.group) ? 'Locked' : atKick(g) ? 'Locks at kickoff' : `Locks ${w}`;
    const band = slots.length > 1 || own ? `<div class="slot"><b>${esc(upper(clockTime(Date.parse(s.t))))}</b><span>${esc(own)}</span></div>` : '';
    return `${band}<div class="games${s.games.length === 1 ? ' one' : ''}">${s.games.map(x => rowHtml(m, x)).join('')}</div>`;
  }).join('')}${list.some(g => g.id === m.week.tiebreakGameId) ? tiebreakHtml(m, 'list') : ''}</section>`;
}

const nameIn = (week, abbr) => { const g = week.games.find(x => x.away === abbr || x.home === abbr); return g ? nameOf(g, g.away === abbr ? 'away' : 'home') : abbr; };
/** The notice a player gets when a manager set picks for them. */
function mgrNoticeHtml(m) {
  const marked = Object.keys(m.week.groups).filter(k => m.entry(k).mgr);
  if (!marked.length) return '';
  const what = marked.flatMap(k => {
    const g = m.entry(k).mgr;
    return [...sorted(m.week).filter(x => g.picks?.[x.id]).map(x => (g.picks[x.id] === x.away ? nameOf(x, 'away') : nameOf(x, 'home'))), ...(g.tiebreak != null ? [`tiebreaker ${g.tiebreak}`] : []), ...(g.picks?.loser ? [`the ${nameIn(m.week, g.picks.loser)} in the loser pool`] : [])];
  });
  const at = Math.max(...marked.map(k => m.entry(k).mgr.atMs ?? m.entry(k).mgr.at?.toMillis?.() ?? 0));
  const open = marked.some(k => !isLocked(m, k));
  return `<p class="strip" id="mgr-notice"><b>The manager set picks for you</b>${at ? ` on ${esc(new Date(at).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }))}` : ''}: ${esc(what.join(', '))}. ${open ? 'You can change them until they lock. ' : ''}Any you keep show "Set by manager" to everyone after the lock.</p>`;
}

/** Offered while there's something left to pick. */
function copyHtml(m) {
  const c = m.copy;
  if (!c?.leagues.length || !todo(m.week, m.entry, m.now).missing.length) return '';
  const many = c.leagues.length > 1;
  return `<div class="strip copy" id="copy">${many ? `<select id="copyFrom" aria-label="League to copy from">${c.leagues.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('')}</select>` : ''}
    <button type="button" class="btn" data-copy="${esc(c.leagues[0][0])}" ${c.busy ? 'disabled' : ''}>${c.busy ? 'Copying…' : many ? 'Copy my picks' : `Copy my picks from ${esc(c.leagues[0][1])}`}</button></div>`;
}

// ---------- what's left: the bar on a phone, the panel on a computer ----------
export const LAST_HOUR = 60 * 60e3;
export function lockText(next, now) {
  if (next == null) return '';
  const min = Math.max(1, Math.ceil((next - now) / 60e3));
  if (min <= 60) return `Locks in ${min} min`;
  if (min < 24 * 60) return `Next lock in ${Math.floor(min / 60)} hr${min % 60 ? ` ${min % 60} min` : ''}`;
  return `Next lock is ${lockDay(next, now)} at ${clockTime(next)}`;
}
const pairLogos = g => img(logo(g.away)) + img(logo(g.home));
const pairName = g => `${nameOf(g, 'away')} at ${nameOf(g, 'home')}`;

const saved = m => (m.week.tiebreakGroup ? 'Your picks and tiebreaker are saved.' : 'Your picks are saved.');
export function barHtml(m, { allIn = false } = {}) {
  if (!m.week) return '';
  const t = todo(m.week, m.entry, m.now), lp = needsPick(m.loser), next = lp ? Math.min(t.next ?? Infinity, m.loser.lockAtMs) : t.next, soon = next != null && next - m.now <= LAST_HOUR ? lockText(next, m.now) : '';
  if (t.missing.length) {
    const n = t.missing.length;
    return `<div class="fbar" id="pickbar"><b class="heavy num">${soon && n > 2 ? `${n} left` : `${n} to pick`}</b>${soon ? `<span class="soon num">${soon}</span>` : ''}<div class="pairs">${lp ? '<button type="button" class="pair words" data-go="loser">Loser pool</button>' : ''}${t.missing.map(g => `<button type="button" class="pair" data-go="${esc(g.id)}" aria-label="${esc(pairName(g))}">${pairLogos(g)}</button>`).join('')}</div></div>`;
  }
  if (lp) return `<div class="fbar" id="pickbar"><b class="heavy">Loser pick left</b>${soon ? `<span class="soon num">${soon}</span>` : ''}<button type="button" class="act" data-go="loser">Choose</button></div>`;
  if (t.tb) return `<div class="fbar" id="pickbar"><b class="heavy">Tiebreaker left</b>${soon ? `<span class="soon num">${soon}</span>` : ''}<button type="button" class="act" data-go="tb">Enter it</button></div>`;
  return allIn ? `<div class="fbar" id="pickbar"><b class="heavy">All in</b><span>${saved(m)}</span></div>` : '';
}

export function panelHtml(m) {
  if (!m.week) return '';
  const t = todo(m.week, m.entry, m.now), games = sorted(m.week), locked = games.every(g => isLocked(m, g.group));
  const unsaved = Object.values(m.save || {}), n = t.missing.length, lp = needsPick(m.loser), next = lp ? Math.min(t.next ?? Infinity, m.loser.lockAtMs) : t.next;
  const done = games.filter(g => gameResult(m.events.get(g.id))), right = done.filter(g => gameResult(m.events.get(g.id)) === m.entry(g.group).picks[g.id]).length;
  const head = locked ? (done.length ? `${right} right this ${isRound(m.weekNo) ? 'round' : 'week'}` : 'All locked') : n ? `${n} to pick` : lp ? 'Loser pick left' : t.tb ? 'Tiebreaker left' : unsaved.includes('failed') ? 'Not saved' : unsaved.includes('waiting') ? 'Not saved yet' : 'All in';
  const under = locked ? (done.length === games.length ? 'Every game is final.' : `${plural(games.length - done.length, 'game')} still to finish.`)
    : next != null ? lockText(next, m.now) : unsaved.includes('failed') ? "Your last change didn't save." : unsaved.includes('waiting') ? "Keep this page open; it saves when you're back online." : unsaved.length ? 'Saving…' : saved(m);
  return `<div class="need"><p class="need-big num">${head}</p><p>${under}</p></div>
    ${lp ? '<button type="button" class="todo" id="todo-loser" data-go="loser"><span>Loser pool pick</span></button>' : ''}
    ${t.missing.map(g => `<button type="button" class="todo" id="todo-${esc(g.id)}" data-go="${esc(g.id)}">${pairLogos(g)}<span>${esc(pairName(g))}</span></button>`).join('')}
    ${tiebreakHtml(m, 'panel')}`;
}

// ---------- one locked game, in a sheet ----------
/** extra: HTML shown above everyone's picks (what the game means for you, on Live). */
export function gameSheetHtml(m, id, extra = '') {
  const g = m.week.games.find(x => x.id === id), e = m.events.get(id), rev = m.reveal?.[g.group];
  const started = e && e.state !== 'pre' && e.away.score != null;
  const status = !e ? '' : e.state === 'in' ? gameClock(e) : e.state === 'post' ? (e.completed ? 'Final' : e.detail || 'Not played') : `${dayName(Date.parse(g.kickoff))} at ${clockTime(Date.parse(g.kickoff))}`;
  const who = list => list.map(x => ({ n: x.uid === m.meId ? 'You' : m.names?.[x.uid] || 'Player', mgr: byMgr({ picks: x.picks || {}, mgr: x.mgr }, id), me: x.uid === m.meId }))
    .sort((a, b) => b.me - a.me || a.n.localeCompare(b.n)).map(x => `<li>${esc(x.n)}${x.mgr ? ' <span class="dim">(set by manager)</span>' : ''}</li>`).join('');
  const team = side => {
    const list = rev?.filter(x => x.picks[id] === g[side]);
    return `<section><div class="gs-team">${img(logo(g[side]))}<h3>${esc(nameOf(g, side))}</h3>${started ? `<b class="heavy num">${esc(e[side].score)}</b>` : ''}</div>
      ${list ? `<p class="gs-n num">${plural(list.length, 'pick')}</p>${list.length ? `<ul class="gs-who">${who(list)}</ul>` : ''}` : ''}</section>`;
  };
  const none = rev?.filter(x => !x.picks[id]) || [], tb = id === m.week.tiebreakGameId && rev?.filter(x => x.tiebreak != null).sort((a, b) => a.tiebreak - b.tiebreak);
  return `<p class="${e?.state === 'in' ? 'tab-clock still num' : 'dim'}">${esc(status)}${e?.broadcast && e.state !== 'post' ? ` on ${esc(e.broadcast)}` : ''}</p>${extra}
    <div class="gs">${team('away')}${team('home')}</div>
    ${rev ? '' : `<p class="dim gs-wait">${isLocked(m, g.group) ? "Everyone's picks will show here in a moment." : "Everyone's picks show here once this game locks."}</p>`}
    ${none.length ? `<h3 class="gs-h">No pick</h3><ul class="gs-who">${who(none)}</ul>` : ''}
    ${tb?.length ? `<h3 class="gs-h">Tiebreaker guesses</h3><ul class="gs-tb">${tb.map(x => `<li><b class="num">${x.tiebreak}</b> ${esc(x.uid === m.meId ? 'You' : m.names?.[x.uid] || 'Player')}${x.mgr?.tiebreak === x.tiebreak ? ' <span class="dim">(set by manager)</span>' : ''}</li>`).join('')}</ul>` : ''}`;
}

// ---------- a week that isn't open ----------
const lockLine = (m, at) => (at <= m.now ? 'Already locked' : `Locks ${lockDay(at, m.now)} at ${clockTime(at)}`);
export function notOpenHtml(m) {
  const { manager, plan, opening, problem } = m.notOpen || {};
  const round = isRound(m.weekNo), closed = `<h2>${theWeek(m.weekNo)} isn't open yet</h2>`;
  if (!manager) return `<section class="msg">${closed}<p>${round ? 'Your manager opens each round once its teams and times are set.' : 'Your manager opens each week a few days before the first game.'}</p></section>`;
  if (!plan) return `<section class="msg">${closed}<p>The list of games couldn't be loaded from ESPN, so it can't be opened right now. Try again in a minute.</p></section>`;
  if (plan.waiting) return `<section class="msg"><h2>${theWeek(m.weekNo)} can't open yet</h2><p>${esc(plan.waiting)} Picks lock at the first kickoff, so every game has to be known first. Look again once the round before it is over.</p></section>`;
  if (plan.noTime) return `<section class="msg"><h2>Week ${m.weekNo} can't open yet</h2><p>The NFL hasn't set the kickoff time for ${plan.noTime === plan.games.length ? 'any of its games' : plural(plan.noTime, 'game')}, and picks lock by kickoff. For the last week of the season, times usually come out the Sunday night before.</p></section>`;
  const groups = Object.values(plan.groups).sort((a, b) => a.lockAtMs - b.lockAtMs), tb = plan.games.find(g => g.id === plan.tiebreakGameId);
  return `<section class="msg">${closed}
    <p>Open it and everyone can pick ${plan.games.length === 1 ? `the ${esc(pairName(plan.games[0]))}` : `these ${plan.games.length} games`}. Only managers see this.</p>
    <ul class="msg-list">${groups.map(g => `<li><b>${esc(g.label)}</b><span>${lockLine(m, g.lockAtMs)}</span></li>`).join('')}
      ${groups.length && !round ? `<li><b>Loser pool</b><span>${lockLine(m, groups[0].lockAtMs)}</span></li>` : ''}
      ${tb ? `<li><b>Tiebreaker</b><span>${esc(pairName(tb))}</span></li>` : ''}</ul>
    ${!groups.some(g => g.lockAtMs <= m.now) ? '' : round ? `<p>It has already locked, so nobody will be able to pick it. Everyone gets none right here, and the other rounds decide the playoffs.</p>` : '<p>Nobody will be able to pick the games that have already locked.</p>'}
    <button type="button" class="btn dark wide" data-open-week ${opening ? 'disabled' : ''}>${opening ? 'Opening…' : `Open ${sayWeek(m.weekNo)}`}</button>
    ${problem ? `<p class="problem" role="alert">${esc(problem)}</p>` : ''}</section>`;
}
