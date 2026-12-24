// What the League and Season tabs and the player sheet look like. Pure, like liveview.js (same m).
import { esc } from './ui.js';
import { logo, isDark } from './look.js';
import { TICK, plural, gameClock } from './pickview.js';
import { ROUNDS } from './weeks.js';
import { playoffOut } from './playoffs.js';
import { stripHtml, playoffRaceHtml, reachText, raceHtml, ranking, winText, needHtml, when } from './liveview.js';
import { eliminatedBy, effect, gameResult, isTeam, HIDDEN, ord, pc, pcShort } from './standing.js';

const small = (abbr, flip = false) => `<img src="${esc(logo(abbr, isDark() !== flip))}" alt="" width="28" height="28" decoding="async">`;
const upper = s => s[0].toUpperCase() + s.slice(1);
const wins = w => (Number.isInteger(w) ? String(w) : w.toFixed(1));

// ---------- League ----------
/** The playoffs: everyone's place over all the rounds, and on a computer their picks in the round being shown. */
function playoffHtml(m) {
  const need = needHtml(m);
  if (m.none?.pick || !m.po.locked) return need;
  return `<div class="top-need">${need}</div>${m.wide ? playoffGrid(m) : `<div class="sec"><h2>Playoffs</h2><span>All rounds</span></div>${playoffRaceHtml(m, m.po.rows, 'l')}`}
    <p class="fine">${m.po.final ? '' : 'Can reach: the most they could finish with if every pick left is right. '}Ties go to whoever is closest to the Super Bowl's total points.</p><div class="pad short"></div>`;
}
function playoffGrid(m) {
  const { po } = m, shown = m.wk?.anyLocked, opened = ROUNDS.filter(r => po.rounds[r.key]);
  const g = shown ? pickCols(m) : { head: '', cells: () => '', legend: '' }, tb = shown && m.wk.tiebreakGameId;
  return `${g.legend}<div class="scroller"><table class="lgx"><thead><tr><th class="rk"></th><th class="who" scope="col">Player</th><th scope="col" class="r">Right</th><th scope="col" class="r">${po.final ? '' : 'Can reach'}</th>${opened.map(r => `<th scope="col" class="r">${esc(r.title)}</th>`).join('')}${g.head}${tb ? '<th scope="col" class="r" title="Tiebreaker: total points in the Super Bowl">Total</th>' : ''}</tr></thead>
    <tbody>${po.rows.map(r => `<tr data-k="l-${esc(r.uid)}"${r.uid === m.me ? ' class="you"' : ''}><td class="rk num">${r.rank}</td><th class="who" scope="row"><button type="button" data-pid="${esc(r.uid)}">${esc(m.names(r.uid))}</button></th>
      <td class="r num" data-v="l-${esc(r.uid)}"><b>${r.total}</b></td><td class="r num">${reachText(m, r)}</td>${opened.map(x => `<td class="r num">${po.rounds[x.key].wk.anyLocked ? r.byRound[x.key].correct : ''}</td>`).join('')}${g.cells(r.uid)}${tb ? `<td class="r num">${m.wk.tiebreak[r.uid] ?? ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

export function leagueHtml(m) {
  if (m.po) return playoffHtml(m);
  const loser = m.loser ? `<button type="button" class="line" data-loser>${esc(m.loser)}<span class="go">See everyone</span></button>` : '';
  if (m.none?.pick || !m.wk || !m.wk.anyLocked) return needHtml(m) + loser;
  const all = ranking(m);
  const head = `<div class="top-need">${needHtml(m)}</div>${loser}`;
  return `${head}${m.wide ? gridHtml(m, all) : raceHtml(m, all, 'l')}<div class="pad short"></div>`;
}

/** The columns with everyone's picks, one game each: { legend, head, cells(uid) }.   In color with a check = right, gray = lost, in color = not over yet. */
function pickCols(m) {
  const games = [...m.wk.games].sort((a, b) => a.order - b.order), marks = Object.keys(m.wk.mgr).length > 0;
  const head = games.map(g => {
    const e = m.byId.get(g.id), res = gameResult(e), at = !e ? '' : e.state === 'in' ? gameClock(e).split(' ')[0] : res ? (res === 'VOID' ? 'Off' : `${e.away.score}-${e.home.score}`) : when(e).split(' ')[0];
    return `<th scope="col"><button type="button" data-sheet="${esc(g.id)}" aria-label="${esc(`${g.awayName} at ${g.homeName}`)}">${small(g.away)}${small(g.home)}<span class="num${e?.state === 'in' ? ' on' : ''}">${esc(at)}</span></button></th>`;
  }).join('');
  const cell = (uid, c) => {
    const g = games.find(x => x.id === c.gameId);
    if (!isTeam(c.value)) return `<td class="none">${c.value === HIDDEN || c.state === 'pending-none' && uid !== m.me ? '<span class="vh">Hidden</span>' : '<span aria-hidden="true">–</span><span class="vh">No pick</span>'}</td>`;
    const name = c.value === g.away ? g.awayName : g.homeName, set = m.wk.mgr[uid]?.[c.gameId];
    return `<td class="${c.state}">${small(c.value, uid === m.me)}<span class="vh">${esc(name)}${c.state === 'win' ? ', right' : c.state === 'loss' ? ', lost' : ''}${set ? ', set by manager' : ''}</span>${c.state === 'win' ? TICK : ''}${set ? '<sup aria-hidden="true">M</sup>' : ''}</td>`;
  };
  return { head, cells: uid => m.P.by[uid].cells.map(c => cell(uid, c)).join(''), legend: `<div class="legend"><span>${TICK} Right</span><span>Gray: lost</span>${m.po ? '' : '<span>Blank: hidden until it locks</span>'}${marks ? '<span>M: set by the manager</span>' : ''}</div>` };
}

/** Everyone's week in one table (computer). */
function gridHtml(m, all) {
  const over = m.P.final, tb = m.wk.games.find(g => g.id === m.wk.tiebreakGameId), { legend, head, cells } = pickCols(m);
  return `${legend}
    <div class="scroller"><table class="lgx"><thead><tr><th class="rk"></th><th class="who" scope="col">Player</th><th scope="col" class="r">Right</th>${over ? '' : '<th scope="col" class="r">Can reach</th>'}<th scope="col" class="r">${over ? '' : 'Chance'}</th>${head}<th scope="col" class="r"${tb ? ` title="Tiebreaker: total points, ${esc(tb.awayName)} at ${esc(tb.homeName)}"` : ''}>Total</th></tr></thead>
    <tbody>${all.map(u => `<tr data-k="l-${esc(u)}"${u === m.me ? ' class="you"' : ''}><td class="rk num">${m.P.rank(u)}</td><th class="who" scope="row"><button type="button" data-pid="${esc(u)}">${esc(m.names(u))}</button></th>
      <td class="r num" data-v="l-${esc(u)}"><b>${m.P.right[u]}</b></td>${over ? '' : `<td class="r num">${m.P.by[u].max}</td>`}<td class="r num" data-p="lp-${esc(u)}" data-n="${m.odds?.players[u]?.win ?? 0}">${winText(m, u)}</td>${cells(u)}<td class="r num">${m.wk.tiebreak[u] ?? ''}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- one player ----------
/** Someone's playoffs: their place, then their picks in each round, the latest first. */
function playoffPlayer(m, uid) {
  const { po } = m, r = po.by[uid];
  if (!r) return '<p>Not in the league now.</p>';
  const tie = po.rows.some(y => y.uid !== uid && y.rank === r.rank), won = po.winners.includes(uid);
  const line = po.final ? (won ? `${r.total} right.` : 'The playoffs are over.') : playoffOut(po, uid) ? 'Out of the running.' : `Can still reach ${r.max}.`;
  return `<p class="need-big num">${won ? (po.winners.length > 1 ? 'Split the playoffs' : 'Won the playoffs') : `${r.total} right, ${tie ? 'tied for ' : ''}${ord(r.rank)} of ${po.rows.length}`}</p><p class="place num">${line}</p>
    ${ROUNDS.filter(x => po.rounds[x.key]).reverse().map(x => {
      const o = po.rounds[x.key], t = o.wk.tiebreak[uid], set = o.wk.games.filter(g => o.wk.mgr[uid]?.[g.id]).map(g => (o.wk.picks[uid][g.id] === g.away ? g.awayName : g.homeName));
      return `<h3 class="gs-h">${esc(x.name)}${o.P.started ? `, ${r.byRound[x.key].correct} right` : ''}</h3>${stripHtml({ ...m, ...o }, uid)}${t != null ? `<p class="num sm">Tiebreaker total: <b>${t}</b></p>` : ''}${set.length ? `<p class="sm">Set by the manager: ${esc(set.join(', '))}</p>` : ''}`;
    }).join('')}`;
}
/** m.odds must be worked out for this player (its swing is theirs). x = { chart, season: { row, odds, n, weeks } } */
export function playerHtml(m, uid, x = {}) {
  if (m.po) return playoffPlayer(m, uid);
  const me = uid === m.me, parts = [], P = m.P, s = P?.by[uid];
  if (s && m.byId.size) {
    const out = P.final ? null : eliminatedBy(m.wk, P.scored, m.byId, uid), win = m.odds?.players[uid]?.win, tie = P.tied(uid).length;
    const spot = `${tie ? 'tied for ' : ''}${ord(P.rank(uid))}`;
    const head = P.settled && P.winners.includes(uid) ? (P.winners.length > 1 ? `Split week ${m.weekNo}` : `Won week ${m.weekNo}`) : `${s.correct} right, ${spot} of ${P.n}`;
    const line = P.final ? (P.winners.includes(uid) ? `${s.correct} right.` : 'The week is over.')
      : `${out ? 'Out of the running this week.' : win == null ? '' : `${upper(pc(win))} chance to win the week.`} ${m.wk.anyLocked ? `Can still reach ${s.max}.` : ''}`;
    const set = m.wk.games.filter(g => m.wk.mgr[uid]?.[g.id]).map(g => (m.wk.picks[uid][g.id] === g.away ? g.awayName : g.homeName)), t = m.wk.tiebreak[uid];
    parts.push(`<p class="need-big num">${esc(head)}</p><p class="place num">${esc(line)}</p>`,
      `<h3 class="gs-h">Week ${m.weekNo} picks</h3>${stripHtml(m, uid)}${t != null ? `<p class="num sm">Tiebreaker total: <b>${t}</b></p>` : ''}${set.length ? `<p class="sm">Set by the manager: ${esc(set.join(', '))}</p>` : ''}`);
    const needs = P.final || out ? [] : m.wk.games.map(g => ({ g, f: effect(m.wk, m.odds, g.id, uid) })).filter(n => n.f && n.f.gain >= 0.01).sort((a, b) => b.f.gain - a.f.gain).slice(0, 6);
    if (needs.length) {
      const N = (g, a) => (a === g.away ? g.awayName : g.homeName);
      parts.push(`<h3 class="gs-h">Games that matter most to ${me ? 'you' : 'them'}</h3><ul class="needs"><li class="hd" aria-hidden="true"><span></span><span></span><span>Win</span><span>Lose</span></li>${needs.map(({ g, f }) => {
        const better = f.win >= f.lose ? f : { team: f.other, other: f.team, win: f.lose, lose: f.win };
        return `<li>${small(better.team)}<span class="t">${esc(N(g, better.team))}${better.lose < 0.005 && better.win >= 0.02 ? ' <b>must win</b>' : ''}</span><b class="num">${pcShort(better.win)}</b><span class="num">${pcShort(better.lose)}</span></li>`;
      }).join('')}</ul>`);
    }
    if (x.chart) parts.push(`<h3 class="gs-h">Chance to win the week</h3>${x.chart}`);
  } else parts.push(`<p>No picks to show for week ${m.weekNo}.</p>`);
  const { row, odds, n, weeks = [] } = x.season || {};
  if (row) {
    parts.push(`<h3 class="gs-h">Season</h3><dl class="facts"><div><dt>Place</dt><dd class="num">${ord(row.rank)} of ${n}, ${row.total} right</dd></div>
      ${row.wins ? `<div><dt>Weeks won</dt><dd class="num">${wins(row.wins)} (week ${row.wonWeeks.join(', ')})</dd></div>` : ''}
      ${row.avgMiss != null ? `<div><dt>Average tiebreaker miss</dt><dd class="num">${row.avgMiss.toFixed(1)} points</dd></div>` : ''}
      ${odds ? `<div><dt>Chance to finish</dt><dd class="num">1st ${pcShort(odds.p1)}, 2nd ${pcShort(odds.p2)}, 3rd ${pcShort(odds.p3)}</dd></div><div><dt>Likely final total</dt><dd class="num">${odds.expTotal.toFixed(0)} right</dd></div>` : ''}</dl>
      <ul class="byweek num">${weeks.map(w => { const b = row.byWeek[w]; return `<li${b?.won ? ' class="won"' : ''}><span>Wk ${w}</span><b>${b ? b.correct : '–'}</b>${b?.won ? '<i>Won</i>' : b && !b.final ? '<i>So far</i>' : ''}</li>`; }).join('')}</ul>`);
  }
  return parts.join('');
}

// ---------- Season ----------
/** People near me in the season table, plus the top three. */
export function rivalRows(rows, me) {
  const mine = rows.find(r => r.pid === me);
  return mine ? rows.filter(r => r.pid !== me && (Math.abs(r.total - mine.total) <= 3 || r.rank <= 3)).sort((a, b) => b.total - a.total).slice(0, 8) : [];
}
/** My season in a line: "3rd of 40 with 112 right, 4 behind Ann. 22% chance to finish in the top three." */
export function seasonLine(st, me, call) {
  const r = st?.rows.find(x => x.pid === me);
  if (!r || !st.weeks.length) return '';
  return `${ord(r.rank)} of ${st.rows.length} with ${seasonGap(st, me, call)}`;
}
/** "112 right, 4 behind Ann. 22% chance to finish in the top three." */
export function seasonGap(st, me, call) {
  const r = st.rows.find(x => x.pid === me), lead = st.rows[0].total - r.total, top = st.rows.filter(x => x.total === st.rows[0].total), o = st.odds?.players[me];
  return `${r.total} right${lead ? `, ${lead} behind ${top.length === 1 ? call(top[0].pid) : 'the leaders'}` : ''}.${o && !st.over ? ` ${upper(pc(o.top3))} chance to finish in the top three.` : ''}`;
}

/** st = season table (season.js) + { odds, waiting, over, note }, sort = { key, dir }, call = short names */
export function seasonHtml(st, { me, names, call, sort, wide }) {
  if (!st.weeks.length) return '<section class="msg"><h2>The season starts with the first game</h2><p>Everyone\'s totals show here once it locks.</p></section>';
  const od = st.odds?.players, mine = st.rows.find(r => r.pid === me), hasMiss = st.rows.some(r => r.avgMiss != null);
  const val = r => ({ rank: r.rank, name: names(r.pid).toLowerCase(), total: r.total, wins: r.wins, miss: r.avgMiss ?? Infinity }[sort.key] ?? (sort.key[0] === 'w' ? r.byWeek[sort.key.slice(1)]?.correct ?? -1 : od?.[r.pid]?.[sort.key] ?? -1));
  const rows = [...st.rows].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.rank - b.rank; });
  const col = (k, label, cls = 'r', title = '') => `<th scope="col" class="${cls}"${sort.key === k ? ` aria-sort="${sort.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${k}"${title ? ` title="${esc(title)}"` : ''}>${label}</button></th>`;
  const ch = (r, k) => `<td class="r num" data-p="s${k}-${esc(r.pid)}" data-n="${od?.[r.pid]?.[k] ?? 0}">${od?.[r.pid] ? (od[r.pid][k] ? pcShort(od[r.pid][k]) : '–') : ''}</td>`;
  const odds = !st.over;
  const cols = [col('rank', '<span class="vh">Place</span>#', 'rk'), col('name', 'Player', 'who'), col('total', 'Right'),
    ...(odds ? (wide ? [col('p1', '1st', 'r', 'Chance to finish first'), col('p2', '2nd'), col('p3', '3rd')] : [col('top3', 'Top 3', 'r', 'Chance to finish in the top three')]) : []),
    ...(wide && hasMiss ? [col('miss', 'Avg miss', 'r', 'Average miss on the tiebreaker total. Breaks ties: lowest wins.')] : []), col('wins', wide ? 'Weeks won' : 'Won', 'r', 'Weeks won'), ...(wide ? st.weeks.map(w => col(`w${w}`, `<span class="vh">Week </span>${w}`, 'r wkc')) : [])];
  const line = mine ? seasonGap(st, me, call) : '', near = rivalRows(st.rows, me);
  const winners = st.weeks.filter(w => st.rows.some(r => r.byWeek[w]?.won)).reverse();
  return `${mine ? `<div class="top-need"><div class="need" id="need"><p class="need-big">${st.over ? 'You finished' : "You're"} ${ord(mine.rank)} of ${st.rows.length} this season.</p><p class="place num">${esc(line)}</p></div></div>` : ''}
    ${st.waiting.length ? `<p class="strip">${esc(`${st.waiting.length > 1 ? `Weeks ${st.waiting.join(', ')} aren't` : `Week ${st.waiting[0]} isn't`} counted yet. ${st.note}`)}</p>` : ''}
    <div class="scroller"><table class="lgx season"><thead><tr>${cols.join('')}</tr></thead><tbody>${rows.map(r => `<tr data-k="s-${esc(r.pid)}"${r.pid === me ? ' class="you"' : ''}><td class="rk num">${r.rank}</td><th class="who" scope="row"><button type="button" data-pid="${esc(r.pid)}">${esc(names(r.pid))}</button></th><td class="r num"><b>${r.total}</b></td>
      ${odds ? (wide ? ch(r, 'p1') + ch(r, 'p2') + ch(r, 'p3') : ch(r, 'top3')) : ''}${wide && hasMiss ? `<td class="r num">${r.avgMiss != null ? r.avgMiss.toFixed(1) : ''}</td>` : ''}<td class="r num">${r.wins ? wins(r.wins) : ''}</td>
      ${wide ? st.weeks.map(w => { const b = r.byWeek[w]; return `<td class="r num wkc${b?.won ? ' won' : ''}${b && !b.final ? ' soon' : ''}">${b ? b.correct : ''}${b?.won ? '<span class="vh"> won</span>' : ''}</td>`; }).join('') : ''}</tr>`).join('')}</tbody></table></div>
    ${wide ? '<p class="fine">Heavy underlined scores won that week. ' : '<p class="fine">'}${hasMiss ? 'Ties go to whoever has missed the tiebreaker total by less on average.' : ''}</p>
    <div class="two">${near.length && st.rows.length > 8 ? `<section><div class="sec"><h2>Near you</h2><span>${odds ? 'Chance to finish top three' : ''}</span></div><ul class="race near">${near.map(r => { const d = r.total - mine.total; return `<li><button type="button" data-pid="${esc(r.pid)}"><span class="num">${r.rank}</span><span class="who">${esc(names(r.pid))}</span><span class="r num">${d ? `${Math.abs(d)} ${d > 0 ? 'ahead' : 'behind'}` : 'Level'}</span><span class="r num">${od?.[r.pid] ? pcShort(od[r.pid].top3) : ''}</span></button></li>`; }).join('')}</ul></section>` : ''}
    ${winners.length ? `<section><div class="sec"><h2>Weekly winners</h2></div><ul class="winners">${winners.map(w => { const won = st.rows.filter(r => r.byWeek[w]?.won); return `<li><span class="num">Week ${w}</span><b>${esc(won.map(r => names(r.pid)).join(', '))}</b><span class="num">${plural(won[0].byWeek[w].correct, 'right', 'right')}</span></li>`; }).join('')}</ul></section>` : ''}</div><div class="pad short"></div>`;
}
