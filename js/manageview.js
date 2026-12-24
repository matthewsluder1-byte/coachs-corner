// What Manage looks like: who still has to pick, people waiting to join, players and the invite link. HTML only, no database,
// so tests/desk.html can show every state. manage.js and members.js read and save.
import { esc, skeleton } from './ui.js';
import { logo, logoOnColor, teamStyle } from './look.js';
import { plural, dayName, clockTime } from './pickview.js';
import { ROLE } from './state.js';
import { isRound, theWeek } from './weeks.js';

const soon = ms => (ms - Date.now() < 6 * 864e5 ? dayName(ms) : new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }));
const when = ms => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const sec = (title, note = '') => `<header class="sec"><h2>${title}</h2>${note}</header>`;
const you = (uid, me) => (uid === me ? ' <span class="dim">(you)</span>' : '');
const person = (id, name, sub, acts = '') => `<li class="prow" id="${esc(id)}"><div class="who"><b>${name}</b><span>${sub}</span></div>${acts ? `<div class="acts">${acts}</div>` : ''}</li>`;

export const waitHtml = () => skeleton(4);
export const problemHtml = (what, why) => `<section class="msg"><h2>${esc(what)}</h2><p>${esc(why)}</p></section>`;

/** m: { weekNo, me (uid), rows (weekStatus), next (ms of the next lock, or null), log: [{ at, by, to, what: [text] }] }. rows null: not open. */
export function weekHtml({ weekNo, me, rows, next, log = [] }) {
  if (!rows) return `<section class="need"><p class="need-big heavy">${theWeek(weekNo)} isn't open yet.</p><p class="place">Open it on the Pick tab and everyone can pick.</p></section>`;
  const todo = rows.filter(r => r.state !== 'done'), late = rows.filter(r => r.state === 'done' && r.missed), done = rows.filter(r => r.state === 'done' && !r.missed);
  const left = r => (r.state === 'none' && r.left ? 'No picks yet' : [r.left ? `${plural(r.left, 'game')} left` : '', r.needTb ? 'no tiebreaker' : '', r.needLoser ? 'no loser pick' : ''].filter(Boolean).join(', ').replace(/^n/, 'N'));
  const row = (r, sub) => person(`wk-${r.uid}`, esc(r.name) + you(r.uid, me), sub, next != null && r.uid !== me ? `<button type="button" class="btn slim" data-set="${esc(r.uid)}" aria-label="Set picks for ${esc(r.name)}">Set picks</button>` : '');
  const all = !todo.length && next != null;
  return `
    <section class="need"><p class="need-big heavy">${next == null ? `${theWeek(weekNo)} is locked.` : all ? `All ${rows.length} have picked.` : `${plural(todo.length, 'person', 'people')} still ${todo.length === 1 ? 'has' : 'have'} picks to make.`}</p>
      <p class="place">${next == null ? 'Nobody can change picks now.' : `${all ? '' : `${done.length + late.length} of ${rows.length} are done. `}The next lock is ${soon(next)} at ${clockTime(next).replace(" ", "\u00a0")}.`}</p></section>
    ${todo.length ? `${sec('Still picking', '<button type="button" class="more" data-refresh>Refresh</button>')}<ul class="plist">${todo.map(r => row(r, left(r))).join('')}</ul>
      <div class="strip"><button type="button" class="btn wide" data-copy="todo">Copy ${todo.length === 1 ? 'their email' : `${todo.length} emails`}</button><p class="dim">Paste into Bcc so players don't see each other's addresses.</p></div>` : ''}
    ${late.length ? `${sec('Missed games')}<ul class="plist">${late.map(r => row(r, `Missed ${plural(r.missed, 'game')}`)).join('')}</ul>` : ''}
    ${done.length ? `<details class="fold"><summary>Picked everything (${done.length})</summary><ul class="plist">${done.map(r => row(r, `All ${r.total} picked`)).join('')}</ul></details>` : ''}
    ${log.length ? `<details class="fold"><summary>Manager changes this ${isRound(weekNo) ? 'round' : 'week'} (${log.length})</summary><ul class="plist log">${log.map(l => `<li><b>${esc(l.by)}</b> set ${l.what.map(esc).join(', ')} for <b>${esc(l.to)}</b><span>${esc(when(l.at))}</span></li>`).join('')}</ul></details>` : ''}
    <p class="fine">You see how many games each person has picked, not which teams, until the lock.</p>`;
}

const day = t => (t?.toDate ? t.toDate().toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
/** People who used the invite link and need a yes or no. Nothing at all when nobody's waiting. */
export function joiningHtml(users) {
  const list = users.filter(u => u.status === 'pending').sort(byName);
  return list.length ? `${sec('Waiting to join', `<span>${plural(list.length, 'person', 'people')}</span>`)}<ul class="plist">${list.map(u => person(`join-${u.uid}`, esc(u.name), `${esc(u.email)}${day(u.createdAt) ? `<br>Signed up ${day(u.createdAt)}` : ''}`,
    `<button type="button" class="btn slim dark" data-act="active" data-uid="${esc(u.uid)}">Approve</button><button type="button" class="btn slim" data-act="removed" data-uid="${esc(u.uid)}">Decline</button>`)).join('')}</ul>` : '';
}
const byName = (a, b) => a.name.localeCompare(b.name);

/** canEdit(u): may I change this person at all? */
export function playersHtml({ users, me, league, invite, canEdit }) {
  const active = users.filter(u => u.status === 'active').sort(byName), gone = users.filter(u => u.status === 'removed').sort(byName);
  return `
    ${sec('Invite link')}
    <div class="strip"><input class="field-in" id="inviteUrl" readonly value="${esc(invite)}" aria-label="Invite link">
      <div class="copy"><button type="button" class="btn dark" data-copy="invite">Copy link</button><button type="button" class="btn" data-newlink>Make a new link</button></div>
      <p class="dim">People sign up with it, then wait for your OK. A new link turns the old one off.</p></div>
    <details class="fold"><summary>Players (${active.length})</summary>
      <ul class="plist">${active.map(u => person(`mem-${u.uid}`, esc(u.name) + you(u.uid, me), `${u.role === 'player' ? '' : `${ROLE[u.role]}<br>`}${esc(u.email)}`, canEdit(u) ? `<button type="button" class="btn slim" data-edit="${esc(u.uid)}" aria-label="Change ${esc(u.name)}">Change</button>` : '')).join('')}</ul>
      <div class="strip"><button type="button" class="btn wide" data-copy="all">Copy everyone's email</button></div></details>
    ${gone.length ? `<details class="fold"><summary>Removed or declined (${gone.length})</summary><ul class="plist">${gone.map(u => person(`mem-${u.uid}`, esc(u.name), esc(u.email), canEdit(u) ? `<button type="button" class="btn slim" data-act="active" data-uid="${esc(u.uid)}">Restore</button>` : '')).join('')}</ul></details>` : ''}
    ${sec('League name')}
    <form class="strip inline" id="lgName"><input class="field-in" name="name" value="${esc(league)}" maxlength="60" aria-label="League name" required><button type="submit" class="btn">Save</button></form>`;
}

/** The sheet for one player: their role (managers only) and removing them. */
export const editHtml = (u, roles) => `<p class="dim">${esc(u.email)}</p>
  ${roles ? `<label class="stack">Role<select class="field-in" data-role>${Object.entries(ROLE).map(([k, l]) => `<option value="${k}"${u.role === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <p class="dim small">Co-managers can approve players, open weeks, set picks and run the money.</p>` : ''}
  <p class="errmsg" role="alert" hidden></p>
  <div class="sh-acts"><button type="button" class="btn" data-remove>Remove player</button>${roles ? '<button type="button" class="btn dark" data-saverole disabled>Save role</button>' : ''}</div>`;

/** The games in the "set picks" sheet. chosen: { gameId: team }, has: Set of games the player has picked, colors: { team: hex }. */
export const setGamesHtml = (games, chosen, has, colors) => games.map(g => {
  const side = (abbr, name, where) => {
    const on = chosen[g.id] === abbr;
    return `<button type="button" class="half ${where} ${on ? 'on mine' : chosen[g.id] ? '' : 'none'}" style="${teamStyle(colors[abbr])}" data-g="${esc(g.id)}" data-t="${esc(abbr)}" aria-pressed="${on}"><img src="${esc(on ? logoOnColor(abbr) : logo(abbr))}" alt="" width="68" height="68"><span class="name${name.length > 8 ? ' long' : ''}">${esc(name)}</span></button>`;
  };
  return `<div class="lgrow mg-game" id="set-${esc(g.id)}" role="group" aria-label="${esc(g.awayName)} at ${esc(g.homeName)}, ${has.has(g.id) ? 'has a pick' : 'no pick'}">${side(g.away, g.awayName, 'away')}<div class="mid soon">${has.has(g.id) ? 'Has a pick' : 'No pick'}</div>${side(g.home, g.homeName, 'home')}</div>`;
}).join('');
