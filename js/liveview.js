// What the Live tab looks like. Pure: a description goes in, HTML comes out (tests/ui.html shows every state).
//
// m = {
//   weekNo, now, wide, me,
//   events: [ESPN games], byId: Map,          null if there are no scores at all
//   wk,                                       everyone's picks (poolweek.js), or null
//   P,                                        weekPlace(wk)
//   odds,                                     weekOdds(wk) or null (not worked out yet, or nothing picked)
//   head: { head, place },                    standing.js status()
//   hero, order: [ids],                       the main game, and the order of the other games on now
//   names(uid), left: { missing, tb } | null  what I still have to pick
//   chart: HTML, season: text,                added when they're ready
//   po, round,                                in a playoff round: the playoffs so far (playoffs.js), and the round's key
//   none: { title, text, pick }               shown instead of my place when there are no picks to talk about
// }
import { esc } from './ui.js';
import { logo, logoOnColor, teamStyle } from './look.js';
import { gameClock, clockTime, dayName, TICK, plural } from './pickview.js';
import { playoffOut } from './playoffs.js';
import { effect, pc, pcShort, isTeam, HIDDEN, gameResult, eliminatedBy } from './standing.js';

const img = (src, size = 72) => `<img src="${esc(src)}" alt="" width="${size}" height="${size}" decoding="async">`;
const short = ms => new Date(ms).toLocaleDateString([], { weekday: 'short' });
const upper = s => s[0].toUpperCase() + s.slice(1);
export const when = e => `${short(Date.parse(e.date))} ${upper(clockTime(Date.parse(e.date)))}`;
const nameOf = (m, id, abbr) => { const g = m.wk?.games.find(x => x.id === id), e = m.byId.get(id); return (g && (abbr === g.away ? g.awayName : g.homeName)) || (e?.away.abbr === abbr ? e.away.name : e?.home.name) || abbr; };
const pickOf = (m, id) => { const p = m.wk?.picks[m.me]?.[id]; return isTeam(p) ? p : null; };
/** A whole game in words, for a screen reader. */
function said(m, e) {
  const p = pickOf(m, e.id), res = gameResult(e), score = e.state === 'pre' ? when(e) : `${e.away.name} ${e.away.score}, ${e.home.name} ${e.home.score}, ${res ? 'final' : gameClock(e)}`;
  return `${e.away.name} at ${e.home.name}. ${score}. ${p ? `You picked the ${nameOf(m, e.id, p)}${!res || res === 'VOID' ? '' : res === p ? ', right' : res === 'TIE' ? ', a tie, no point' : ', lost'}` : 'No pick'}. See more`;
}
const opener = (m, e) => `<button type="button" class="open" data-sheet="${esc(e.id)}" aria-label="${esc(said(m, e))}"></button>`;
const ball = (e, t) => (e.state === 'in' && e.possession === t.abbr ? '<svg class="ball" viewBox="0 0 14 9" aria-hidden="true"><ellipse cx="7" cy="4.5" rx="6.6" ry="4"/></svg>' : '');

// ---------- the main game ----------
export function heroHtml(m, e) {
  const p = pickOf(m, e.id), res = gameResult(e), pre = e.state === 'pre', lost = p && res && res !== 'VOID' && res !== p;
  const side = (t, w) => {
    const mine = p === t.abbr;
    return `<div class="big ${w}${mine ? ' mine' : p ? '' : ' none'}${mine && lost ? ' lost' : ''}" style="${teamStyle(t.color)}">${img(mine && !lost ? logoOnColor(t.abbr) : logo(t.abbr), 216)}
      <div class="foot"><span class="score" data-v="h-${esc(e.id)}-${w}">${pre ? '' : esc(t.score)}</span><span class="name">${ball(e, t)}${esc(t.name)}</span></div></div>`;
  };
  const clock = pre ? when(e) : e.state === 'in' ? gameClock(e) : res === 'VOID' ? 'Not played' : 'Final';
  const field = e.state === 'in' && e.downDistance && e.downDistance !== 'Replay' ? `${esc(e.downDistance)}${e.redZone ? ', in the red zone' : ''}` : '';
  const split = splitText(m, e);
  return `<section class="main-game${p === e.away.abbr ? ' a-on' : p ? ' h-on' : ''}" id="hero" data-a="hero">${side(e.away, 'away')}${side(e.home, 'home')}
    <div class="clock num${e.state === 'in' ? '' : ' soon'}">${esc(clock)}</div>${opener(m, e)}</section>
    ${field || split ? `<div class="field"><span class="num">${field}</span><span class="num">${esc(split)}</span></div>` : ''}`;
}
/** How the league split, once everyone's picks for the game show. */
function splitText(m, e) {
  if (!m.wk) return '';
  const all = Object.values(m.wk.picks).map(x => x[e.id]);
  if (all.includes(HIDDEN)) return '';
  const n = t => all.filter(x => x === t.abbr).length;
  return `${n(e.away)} picked the ${e.away.name}, ${n(e.home)} the ${e.home.name}`;
}

// ---------- the other games ----------
export function gameRow(m, e) {
  const p = pickOf(m, e.id), res = gameResult(e), pre = e.state === 'pre', lost = p && res && res !== 'VOID' && res !== p;
  const half = (t, w) => {
    const mine = p === t.abbr;
    return `<div class="half ${w}${mine ? ' mine' : p || res ? '' : ' none'}${mine && lost ? ' lost' : ''}" style="${teamStyle(t.color)}">${img(mine && !lost ? logoOnColor(t.abbr) : logo(t.abbr))}<span class="name${t.name.length > 8 ? ' long' : ''}">${esc(t.name)}</span>${ball(e, t)}${pre || t.score == null ? '' : `<span class="score" data-v="g-${esc(e.id)}-${w}">${esc(t.score)}</span>`}</div>`;
  };
  const [q, c = ''] = e.state === 'in' ? gameClock(e).split(' ') : [];
  const end = res === 'VOID' ? ['Not', 'played'] : ['Final', !p ? (m.wk ? 'No pick' : '') : lost ? (res === 'TIE' ? 'Tie' : 'Lost') : `${TICK}<span class="vh">Right</span>`];
  const mid = res ? end : pre ? [short(Date.parse(e.date)), upper(clockTime(Date.parse(e.date)))] : [q, c];
  const x = res || !m.wk || m.out ? null : effect(m.wk, m.odds, e.id, m.me), tb = e.id === m.wk?.tiebreakGameId && !res && m.wk.tiebreak[m.me] != null;
  const say = x && x.gain >= 0.01;
  const eff = say || tb ? `<div class="eff num">${say ? `<span>${x.mine ? `${esc(nameOf(m, e.id, x.team))} win` : `Root for the ${esc(nameOf(m, e.id, x.team))}`} <b data-p="e-${esc(e.id)}" data-n="${x.win}">${pc(x.win)}</b></span>` : ''}${tb ? `<span>Your total <b>${m.wk.tiebreak[m.me]}</b></span>` : ''}${say ? `<span>${x.mine ? 'Lose' : 'If they lose'} <b>${pc(x.lose)}</b></span>` : ''}</div>` : '';
  return `<div class="lg" id="lg-${esc(e.id)}" data-k="g-${esc(e.id)}" data-a="g-${esc(e.id)}"><div class="lgrow">${half(e.away, 'away')}<div class="mid num${e.state === 'in' ? '' : ' soon'}"><span>${mid[0]}</span><span>${mid[1]}</span></div>${half(e.home, 'home')}</div>${eff}${opener(m, e)}</div>`;
}

// ---------- my week, as a row of logos (also used on the player sheet) ----------
export function stripHtml(m, uid = m.me) {
  const mine = uid === m.me;
  return `<ul class="week">${[...m.wk.games].sort((a, b) => a.order - b.order).map(g => {
    const v = m.wk.picks[uid]?.[g.id], e = m.byId.get(g.id), res = gameResult(e), at = m.P.by[uid]?.cells.find(c => c.gameId === g.id)?.state;
    if (!isTeam(v)) return `<li class="wk1 soon"><span class="q">${v === HIDDEN ? 'Hidden' : at === 'pending-none' ? (mine ? 'Open' : 'Hidden') : 'No pick'}</span></li>`;
    const [cls, tag] = res === 'VOID' ? ['l', 'Off'] : res ? (res === v ? ['', `${TICK}<span class="vh">right</span>`] : ['l', res === 'TIE' ? 'Tie' : 'Lost'])
      : e?.state === 'in' ? ['live', `<b class="num">${esc(e.away.score)}-${esc(e.home.score)}</b>`] : ['soon', short(Date.parse(g.kickoff))];
    return `<li class="wk1 ${cls}">${img(logo(v))}<span class="vh">${esc(nameOf(m, g.id, v))} </span>${tag}</li>`;
  }).join('')}</ul>`;
}

// ---------- standings: the leaders here, everyone on the League tab ----------
/** Everyone in order: most right, then the best chance, then name. */
export function ranking(m) {
  const win = u => m.odds?.players[u]?.win ?? 0;
  return [...m.P.scored].map(s => s.pid).sort((a, b) => m.P.settled && m.P.winners.includes(b) - m.P.winners.includes(a) || m.P.right[b] - m.P.right[a] || win(b) - win(a) || m.names(a).localeCompare(m.names(b)));
}
/** Someone's chance for a table: "out" only when nothing left can save them. */
export function winText(m, uid) {
  if (m.P.final) return m.P.winners.includes(uid) ? 'Won' : '';
  if (eliminatedBy(m.wk, m.P.scored, m.byId, uid)) return 'Out';
  const w = m.odds?.players[uid]?.win;
  return w == null ? '' : pcShort(w);
}
export function raceHtml(m, uids, key = 'r') {
  const over = m.P.final;
  return `<ol class="race${over ? ' over' : ''}"><li class="hd" aria-hidden="true"><span></span><span></span><span class="r">Right</span><span class="r">${over ? '' : 'Chance'}</span></li>${uids.map(u => `<li data-k="${key}-${esc(u)}"${u === m.me ? ' class="you"' : ''}><button type="button" data-pid="${esc(u)}"><span class="num">${m.P.rank(u)}</span><span class="who">${esc(m.names(u))}</span><span class="r num" data-v="${key}-${esc(u)}">${m.P.right[u]}<span class="vh"> right</span></span><span class="r num" data-p="${key}p-${esc(u)}" data-n="${m.odds?.players[u]?.win ?? 0}">${winText(m, u)}</span></button></li>`).join('')}</ol>`;
}
/** The playoff table, for a phone: most right over all the rounds, and the most each can still finish with. */
export function playoffRaceHtml(m, rows, key = 'p') {
  const { po } = m;
  return `<ol class="race${po.final ? ' over' : ''}"><li class="hd" aria-hidden="true"><span></span><span></span><span class="r">Right</span><span class="r">${po.final ? '' : 'Can reach'}</span></li>${rows.map(r => `<li data-k="${key}-${esc(r.uid)}"${r.uid === m.me ? ' class="you"' : ''}><button type="button" data-pid="${esc(r.uid)}"><span class="num">${r.rank}</span><span class="who">${esc(m.names(r.uid))}</span><span class="r num" data-v="${key}-${esc(r.uid)}">${r.total}<span class="vh"> right</span></span><span class="r num">${reachText(m, r)}</span></button></li>`).join('')}</ol>`;
}
/** The end of someone's line in the playoff table. */
export const reachText = ({ po }, r) => (po.final ? (po.winners.includes(r.uid) ? 'Won' : '') : playoffOut(po, r.uid) ? 'Out' : r.max);
function playoffLeaders(m) {
  if (!m.po.locked) return '';
  const top = m.po.rows.slice(0, 6), mine = m.po.by[m.me];
  if (mine && !top.includes(mine)) top.splice(5, 1, mine);
  return `<div class="sec"><h2>${m.po.final ? 'Final playoff standings' : 'Playoff leaders'}</h2><button type="button" class="more" data-tab="grid">All ${m.po.rows.length}</button></div>${playoffRaceHtml(m, top)}`;
}
function leadersHtml(m) {
  if (m.po) return playoffLeaders(m);
  if (!m.wk?.anyLocked) return '';
  const all = ranking(m), top = all.slice(0, 6);
  if (!top.includes(m.me)) top.splice(5, 1, m.me);
  return `<div class="sec"><h2>${m.P.final ? 'Final standings' : 'Leaders'}</h2><button type="button" class="more" data-tab="grid">All ${m.P.n}</button></div>${raceHtml(m, top)}`;
}

export function needHtml(m) {
  if (m.none) return `<div class="need" id="need"><p class="need-big">${esc(m.none.title)}</p>${m.none.text ? `<p class="place">${esc(m.none.text)}</p>` : ''}${m.none.pick ? '<button type="button" class="btn dark go" data-tab="pick">Make your picks</button>' : ''}</div>`;
  const n = m.left?.missing.length || 0, todo = n ? `${plural(n, 'game')} still to pick` : m.left?.tb ? 'Your tiebreaker is still empty' : '';
  return `<div class="need" id="need">${m.head.head ? `<p class="need-big">${esc(m.head.head)}</p>` : ''}<p class="place num">${esc(m.head.place)}</p>${todo ? `<button type="button" class="btn go" data-tab="pick">${todo}</button>` : ''}</div>`;
}

// ---------- the page ----------
const sec = (title, note = '') => `<div class="sec" data-a="${esc(title)}"><h2>${esc(title)}</h2>${note ? `<span>${esc(note)}</span>` : ''}</div>`;
const games = (m, list) => `<div class="games${list.length === 1 ? ' one' : ''}">${list.map(e => gameRow(m, e)).join('')}</div>`;

/** { view, panel }: on a phone my place, my week and the leaders sit between the games; on a computer they're in the panel. */
export function liveHtml(m) {
  const mine = m.wk && !m.none && m.P.by[m.me];
  const need = needHtml(m), lost = mine ? mine.cells.filter(c => c.state === 'loss' && isTeam(c.value)).length : 0, skipped = mine ? mine.cells.filter(c => ['loss', 'none'].includes(c.state) && !isTeam(c.value)).length : 0;
  const strip = mine ? `${sec(m.po ? 'Your picks' : 'Your week', m.events?.length ? `${mine.correct} right, ${lost} lost${skipped ? `, ${skipped} not picked` : ''}` : '')}${stripHtml(m)}` : '';
  const leaders = (m.wk || m.po) && !m.none?.pick ? leadersHtml(m) : '';
  if (!m.events?.length) return { view: `<section class="msg"><h2>No scores right now</h2><p>ESPN's score feed can't be reached. Scores come back by themselves when it can.</p></section>${m.wide ? '' : strip}`, panel: m.wide ? strip : '' };
  const hero = m.byId.get(m.hero), rest = m.events.filter(e => e !== hero), gain = m.wk && m.odds && !m.none && !m.out;
  const on = rest.filter(e => e.state === 'in').sort((a, b) => m.order.indexOf(a.id) - m.order.indexOf(b.id)), soon = rest.filter(e => e.state === 'pre'), over = rest.filter(e => e.state === 'post').reverse();
  const note = l => (gain && l.some(e => (effect(m.wk, m.odds, e.id, m.me)?.gain ?? 0) >= 0.01) ? 'Your chance to win the week' : '');
  const hidden = m.wk?.anyLocked && !m.P.final && Object.values(m.wk.picks).some(p => Object.values(p).includes(HIDDEN));
  const view = `${heroHtml(m, hero)}${m.wide ? '' : need}
    ${on.length ? sec('Also on now', note(on)) + games(m, on) : ''}
    ${m.wide ? '' : strip}
    ${soon.length ? sec('Still to come', note(soon)) + games(m, soon) : ''}
    ${m.wide ? '' : leaders}
    ${m.chart ? sec(`Chance to win week ${m.weekNo}`) + m.chart : ''}
    ${m.season ? `${sec('Your season')}<button type="button" class="line" data-tab="season">${esc(m.season)}</button>` : ''}
    ${over.length ? sec('Finished') + games(m, over) : ''}
    ${hidden && m.odds ? '<p class="fine">Picks stay hidden until each game locks. Until then, chances assume the hidden ones split like the rest of the league, leaning to the favorite.</p>' : ''}<div class="pad short"></div>`;
  return { view, panel: m.wide ? need + strip + leaders : '' };
}

/** What a game means, for the top of its sheet. x = { season: effect on my season, rivals: { up, down }, pHome } */
export function meansHtml(m, id, x = {}) {
  const e = m.byId.get(id), p = pickOf(m, id), res = gameResult(e), row = (k, v) => `<div><dt>${k}</dt><dd class="num">${esc(v)}</dd></div>`, out = [];
  const N = a => nameOf(m, id, a);
  if (m.wk) out.push(row('Your pick', p ? `${N(p)}${m.wk.mgr[m.me]?.[id] ? ', set by manager' : ''}` : 'None'));
  if (!res && e) {
    const f = m.wk && !m.out ? effect(m.wk, m.odds, id, m.me) : null, two = s => `${pc(s.win)} if the ${N(s.team)} win, ${pc(s.lose)} if the ${N(s.other)} do`;
    if (f && f.gain >= 0.005) out.push(row('Win the week', two(f)));
    if (x.season) out.push(row('Season top three', two(x.season)));
    if (x.rivals) out.push(row('Season rivals', x.rivals));
    if (x.pHome != null) { const home = x.pHome >= 0.5; out.push(row('Likely winner', `${home ? e.home.name : e.away.name}, ${pc(home ? x.pHome : 1 - x.pHome)}`)); }
    if (e.line) out.push(row('Line', `${e.line.favorite && e.line.spread ? `${N(e.line.favorite)} by ${e.line.spread}` : 'Even'}${e.line.overUnder != null ? `, over/under ${e.line.overUnder}` : ''}`));
    if (e.state === 'in' && e.downDistance && e.downDistance !== 'Replay') out.push(row('Ball', `${e.possession ? `${N(e.possession)}, ` : ''}${e.downDistance}`));
  }
  return out.length ? `<dl class="facts">${out.join('')}</dl>` : '';
}

/** Shown once, to whoever won the week or the playoffs. */
export function wonHtml(m) {
  const from = m.po ? Object.values(m.po.rounds) : [m], mine = from.flatMap(x => x.P.by[m.me].cells.filter(c => c.state === 'win').map(c => ({ ...c, e: x.byId.get(c.gameId) })));
  const played = from.reduce((n, x) => n + x.wk.games.length, 0);
  return `<div class="won-rows" aria-hidden="true">${mine.map((c, i) => { const { e } = c, t = e.away.abbr === c.value ? e.away : e.home; return `<div style="${teamStyle(t.color)};--i:${i}">${img(logoOnColor(t.abbr), 108)}</div>`; }).join('')}</div>
    <div class="won-say"><h2>${esc(m.head.head)}</h2><p>${mine.length} right out of ${played}.</p><button type="button" class="btn" data-close>Close</button></div>`;
}
