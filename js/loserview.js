// What the loser pool looks like. Pure, like pickview.js (tests/ui.html shows every state).
//
// x = {
//   now, weekNo, games, events: Map,          this week's games
//   lockAtMs,                                 when loser picks lock
//   pick, save, mgr,                          my team this week | '', 'saving' | 'waiting' | 'failed' | '', set by a manager?
//   standing, used, names, me, err            from loserdata.js; standing null until it has loaded
// }
import { esc } from './ui.js';
import { logo, teamStyle } from './look.js';
import { LAST_WEEK } from './loser.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayName = ms => new Date(ms).toLocaleDateString([], { weekday: 'long' });
const time = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
const img = (abbr, size = 72) => `<img src="${esc(logo(abbr))}" alt="" width="${size}" height="${size}" decoding="async">`;
const gameOf = (x, abbr) => x.games.find(g => g.away === abbr || g.home === abbr);
const teamName = (x, abbr) => { const g = gameOf(x, abbr); return (g && (g.away === abbr ? g.awayName : g.homeName)) || NAMES[abbr] || abbr; };
// For teams used in earlier weeks (this week's games may not have them: byes).
const NAMES = { ARI: 'Cardinals', ATL: 'Falcons', BAL: 'Ravens', BUF: 'Bills', CAR: 'Panthers', CHI: 'Bears', CIN: 'Bengals', CLE: 'Browns', DAL: 'Cowboys', DEN: 'Broncos', DET: 'Lions', GB: 'Packers', HOU: 'Texans', IND: 'Colts', JAX: 'Jaguars', KC: 'Chiefs', LAC: 'Chargers', LAR: 'Rams', LV: 'Raiders', MIA: 'Dolphins', MIN: 'Vikings', NE: 'Patriots', NO: 'Saints', NYG: 'Giants', NYJ: 'Jets', PHI: 'Eagles', PIT: 'Steelers', SEA: 'Seahawks', SF: '49ers', TB: 'Buccaneers', TEN: 'Titans', WSH: 'Commanders' };
export const nick = abbr => NAMES[abbr] || abbr;

const why = (o, name) => (o.how === 'none' ? `no pick in week ${o.week}` : `the ${name(o.team)} ${o.how === 'tie' ? 'tied' : 'won'} in week ${o.week}`);
const join = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

/** "5 of 12 still in", or who won. */
export function loserLine(standing, names, me) {
  if (!standing) return '';
  const who = u => (u === me ? 'You' : names[u] || 'Player');
  if (standing.over) return `${join([...standing.winners].sort((a, b) => (b === me) - (a === me)).map(who))} ${standing.winners.length > 1 ? 'split' : 'won'} the loser pool`;
  return `${standing.alive.length} of ${Object.keys(standing.rows).length} still in`;
}

/** Weeks I've used each team in, leaving out this one: { abbr: week }. */
export const usedBefore = (used, wid) => Object.fromEntries(Object.entries(used || {}).filter(([w]) => w !== wid).map(([w, t]) => [t, +w.slice(5)]));

/** Do I still have to pick? */
export const needsPick = x => !!x?.standing && !x.pick && x.now < x.lockAtMs && !x.standing.over && !!x.standing.rows[x.me]?.in;

const SAVE = { saving: 'Saving…', waiting: 'Not saved yet', failed: 'Not saved' };

/** The loser pool on the Pick tab. */
export function loserCard(x) {
  const s = x.standing, r = s?.rows[x.me], locked = x.now >= x.lockAtMs, name = a => teamName(x, a);
  const head = locked ? 'Locked' : `Locks ${dayName(x.lockAtMs)} at ${time(x.lockAtMs)}`;
  const wrap = (body, note = head) => `<section class="dayset" id="loser"><div class="day still"><h2>Loser pool</h2><span>${esc(note)}</span></div>${body}</section>`;
  const more = s ? `<button type="button" class="line" data-loser>${esc(loserLine(s, x.names, x.me))}<span class="go">See everyone</span></button>` : '';
  if (s?.over && s.endWeek < x.weekNo) return wrap(more, `Over since week ${s.endWeek}`);
  const outNow = r?.out && r.out.week === x.weekNo;
  if (r?.out && !outNow) return wrap(`<p class="lp-say">You're out: ${esc(why(r.out, name))}.</p>${more}`, '');
  const p = r?.picks.find(y => y.week === x.weekNo), pick = x.pick || p?.team;
  if (!pick) {
    if (locked) return wrap(`<p class="lp-say">${s ? "No pick, so you're out." : 'No pick.'}</p>${more}`);
    return wrap(`<div class="lp"><p>Pick one team to <b>lose</b>. ${s?.back.at(-1) === x.weekNo - 1 ? `Everyone went out in week ${x.weekNo - 1}, so everyone's back in. ` : ''}You can use each team once. If they win or tie, or you don't pick, you're out.</p>
      <button type="button" class="btn dark" data-loser-pick ${s ? '' : 'disabled'}>${s ? 'Choose a team' : x.err ? "Didn't load" : 'Loading…'}</button></div>${x.err ? `<p class="lp-say">${esc(x.err)}</p>` : ''}${more}`);
  }
  const g = gameOf(x, pick), vs = !g ? '' : g.away === pick ? `at the ${g.homeName}` : `against the ${g.awayName}`;
  const said = { lost: `They lost. ${s?.over && s.winners.includes(x.me) ? (s.winners.length > 1 ? 'You split the loser pool.' : 'You win the loser pool.') : "You're still in."}`, won: "They won. You're out.", tie: "They tied. You're out.", off: "Not played. You're still in." }[p?.how] || '';
  const back = p && ['won', 'tie'].includes(p.how) && r.in ? 'Everyone went out this week, so everyone\'s back in.' : outNow && s.pending === x.weekNo ? `${said} You'd be back in if everyone else goes out this week too.` : said;
  const note = x.save ? SAVE[x.save] : x.mgr ? 'Set by manager' : '';
  return wrap(`<div class="lp has">${img(pick, 108)}<div class="lp-t"><b class="heavy">${esc(name(pick))}</b><span>to lose ${esc(vs)}</span>${note ? `<span class="note ${esc(x.save || '')}">${note}</span>` : ''}</div>
      ${locked ? '' : `<button type="button" class="btn" data-loser-pick ${s ? '' : 'disabled'}>Change</button>`}</div>${back ? `<p class="lp-say">${esc(back)}</p>` : ''}${more}`);
}

/** The sheet for choosing a team. before: usedBefore() */
export function loserChoose(x, before) {
  const half = (g, side) => {
    const abbr = g[side], w = before[abbr], on = x.pick === abbr, e = x.events.get(String(g.id)), t = e?.[side];
    return `<button type="button" class="half ${side} ${on ? 'mine' : w ? 'spent' : 'none'}" style="${teamStyle(t?.color)}" data-lose="${esc(abbr)}" aria-pressed="${on}" ${w ? 'disabled' : ''} aria-label="${esc(`${g[`${side}Name`]}${t?.record ? `, ${t.record}` : ''}${w ? `, used in week ${w}` : ''}`)}">${img(abbr)}<span class="name${g[`${side}Name`].length > 8 ? ' long' : ''}">${esc(g[`${side}Name`])}<small>${w ? `Used week ${w}` : esc(t?.record || '')}</small></span></button>`;
  };
  const mid = g => { const l = x.events.get(String(g.id))?.line; return l?.favorite && l.spread ? `<span>${esc(l.favorite)}</span><span>by ${l.spread}</span>` : `<span>${esc(new Date(g.kickoff).toLocaleDateString([], { weekday: 'short' }))}</span>`; };
  return `<p>Tap the team you think will <b>lose</b>. The middle shows who's favored.</p>
    <div class="lp-games">${[...x.games].sort((a, b) => a.order - b.order).map(g => `<div class="lgrow">${half(g, 'away')}<div class="mid soon num">${mid(g)}</div>${half(g, 'home')}</div>`).join('')}</div>`;
}

/** Everyone: who's still in with the teams they've used, then who's out. */
export function loserStandings({ standing: s, names, me }) {
  const who = u => names[u] || 'Player', mine = u => (u === me ? ' (you)' : ''), sort = l => [...l].sort((a, b) => who(a).localeCompare(who(b)));
  const teams = u => s.rows[u].picks.map(p => `<span class="${p.how === null ? 'on' : ''}">${img(p.team, 28)}<span class="vh">${esc(nick(p.team))}, week ${p.week}</span></span>`).join('');
  const line = (u, sub) => `<li${u === me ? ' class="me"' : ''}><b>${esc(who(u))}${mine(u)}</b><span class="lp-used">${teams(u)}</span>${sub ? `<span class="dim">${esc(sub)}</span>` : ''}</li>`;
  const out = Object.keys(s.rows).filter(u => !s.alive.includes(u) && !s.winners.includes(u)).sort((a, b) => (s.rows[b].out?.week ?? 0) - (s.rows[a].out?.week ?? 0) || who(a).localeCompare(who(b)));
  const cap = t => t[0].toUpperCase() + t.slice(1);
  return `${s.pending ? `<p>Week ${s.pending} is still being played.</p>` : ''}${s.back.length ? `<p>Everyone went out in week ${join(s.back.map(String))}, so everyone who was left came back in.</p>` : ''}
    <h3 class="gs-h">${s.over ? `${s.winners.length > 1 ? 'Winners, splitting it' : 'Winner'}, week ${s.endWeek}` : `Still in (${s.alive.length})`}</h3>
    <ul class="lp-list">${sort(s.over ? s.winners : s.alive).map(u => line(u)).join('')}</ul>
    ${out.length ? `<h3 class="gs-h">Out (${out.length})</h3><ul class="lp-list">${out.map(u => line(u, s.rows[u].out ? cap(why(s.rows[u].out, nick)) : '')).join('')}</ul>` : ''}
    <p class="dim lp-rules">Pick one team to lose each week, each team once. A win, a tie or no pick and you're out. If everyone left goes out in the same week, they're all back in. Picks lock at the first game of the week and show here after that. More than one left after week ${LAST_WEEK} means they split it.</p>`;
}
