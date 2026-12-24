// Made-up people for tests/desk.html and the unit tests: every state of Manage.
import { weekHtml, joiningHtml, playersHtml, editHtml, setGamesHtml, waitHtml, problemHtml } from '../js/manageview.js';
import { weekStatus } from '../js/weekstatus.js';
import { sheetHtml } from '../js/ui.js';

const first = ['Ray', 'Marcy', 'Theo', 'Joan', 'Curtis', 'Nell', 'Abe', 'Lupe', 'Glenn', 'Tess'], last = ['Boyle', 'Pratt', 'Ortega', 'Vance', 'Quill', 'Marsh', 'Doyle', 'Keane', 'Stroud', 'Wills'];
export const people = n => Array.from({ length: n }, (_, i) => ({ uid: `p${i}`, name: i === 3 ? 'Alexandria Featherstone-Montgomery' : i === 4 ? 'Jo <b>Jones</b>' : `${first[i % 10]} ${last[Math.floor(i / 10) % 10]}`, email: i === 3 ? 'alexandria.featherstone-montgomery@example.test' : `player${i}@example.test`, status: 'active', role: i === 0 ? 'admin' : i === 2 ? 'manager' : 'player' }));
const G = [['WSH', 'Commanders', 'TB', 'Buccaneers'], ['KC', 'Chiefs', 'BUF', 'Bills'], ['NO', 'Saints', 'TEN', 'Titans'], ['LV', 'Raiders', 'NYG', 'Giants']];
const colors = { WSH: '#5a1414', TB: '#bd1c36', KC: '#e31837', BUF: '#00338d', NO: '#d3bc8d', TEN: '#4495d1', LV: '#000000', NYG: '#003c7f' };
const lock = Date.now() + 30 * 3600e3;
const week = at => ({ games: G.map(([away, awayName, home, homeName], order) => ({ id: `g${order}`, order, group: 'a', away, awayName, home, homeName })), groups: { a: { lockAtMs: at } }, tiebreakGroup: 'a' });
/** How many of the four games each person has picked, by turns. */
const status = (users, some) => Object.fromEntries(users.map((u, i) => { const n = some ? [4, 4, 0, 2, 4, 4, 3, 4][i % 8] : 4; return [u.uid, { games: new Set(G.slice(0, n).map((_, k) => `g${k}`)), tiebreak: n === 4 && !(some && i === 5) }]; }));
const wk = (n, some, at = lock, log = []) => { const u = people(n); return weekHtml({ weekNo: 1, me: 'p0', rows: weekStatus(week(at), u, status(u, some)), next: at > Date.now() ? at : null, log }); };
const LOG = [{ at: lock - 9e7, by: 'Ray Boyle', to: 'Theo Boyle', what: ['the Commanders', 'the Bills', 'the tiebreaker to 44'] }];
const wait = n => [...people(8), ...Array.from({ length: n }, (_, i) => ({ uid: `w${i}`, name: ['Cora Lind', 'Bartholomew Featherstonehaugh'][i], email: `new${i}@example.test`, status: 'pending', role: 'player' }))];
const players = (users, admin = true) => playersHtml({ users, me: 'p0', league: 'Friday Night Picks', invite: 'https://example.test/coachs-corner/?league=abc123&join=local-invite-code', canEdit: u => u.uid !== 'p0' && (admin || u.role !== 'admin') });
const page = (a, b, c = '') => `<div class="manage"><div><div id="mgWait">${c}</div><div id="mgWeek">${a}</div></div><div id="mgMembers">${b}</div></div>`;
const sheet = (t, h) => `<div class="sheetbox sheet mg-dlg">${sheetHtml(t, h)}</div>`;

export const cases = {
  'manage': () => page(wk(8, true, lock, LOG), players(people(8)), joiningHtml(wait(2))),
  'manage 5 players': () => page(wk(5, true), players(people(5))),
  'manage 100 players': () => page(wk(100, true), players([...people(100), { uid: 'x', name: 'Gone Gary', email: 'gary@example.test', status: 'removed', role: 'player' }])),
  'manage all in': () => page(wk(8, false), players(people(8))),
  'manage locked': () => page(wk(8, true, Date.now() - 1e6), players(people(8))),
  'manage week not open': () => page(weekHtml({ weekNo: 1, me: 'p0', rows: null, next: null }), players(people(8), false)),
  'manage opening': () => page(waitHtml(), waitHtml()),
  'manage failed': () => page(problemHtml("Week 1 didn't load", "Can't reach the server. Check your connection and try again."), problemHtml("The players didn't load", "Can't reach the server.")),
  'edit player': () => sheet('Alexandria Featherstone-Montgomery', editHtml(people(4)[3], true)),
  'edit player co-manager': () => sheet('Marcy Boyle', editHtml(people(2)[1], false)),
  'set picks': () => sheet('Set picks for Theo Boyle', `<p>Tap only the games you want to set.</p><form class="mg-form"><div class="mg-games">${setGamesHtml(week(lock).games, { g0: 'TB', g1: 'KC' }, new Set(['g0', 'g3']), colors)}</div></form>`),
};
