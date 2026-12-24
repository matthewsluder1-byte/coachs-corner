import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolWeek } from '../../js/poolweek.js';
import { leagueStandings } from '../../js/season.js';
import { scorePlayers, HIDDEN, NONE } from '../../js/scoring.js';

const THU = Date.parse('2027-09-10T00:20:00Z'), SUN = Date.parse('2027-09-12T17:00:00Z');
const week = {
  games: [
    { id: 'g1', order: 0, group: 'thu', kickoff: '2027-09-10T00:20:00Z', away: 'A', home: 'B' },
    { id: 'g2', order: 1, group: 'sun', kickoff: '2027-09-12T17:00:00Z', away: 'C', home: 'D' },
  ],
  groups: { thu: { lockAtMs: THU }, sun: { lockAtMs: SUN } }, tiebreakGameId: 'g2', tiebreakGroup: 'sun',
};
const mine = { thu: { picks: { g1: 'A' } }, sun: { picks: { g2: 'C' }, tiebreak: 41 } };
const reveals = {
  thu: [{ uid: 'me', picks: { g1: 'A' } }, { uid: 'b', picks: { g1: 'B' }, mgr: { picks: { g1: 'B' } } }],
  sun: [{ uid: 'me', picks: { g2: 'C' }, tiebreak: 41 }, { uid: 'b', picks: { g2: 'D' }, tiebreak: 50 }, { uid: 'left', picks: { g2: 'D' } }],
};
const build = (now, over = {}) => poolWeek({ week, uids: ['me', 'b', 'c'], me: 'me', mine, reveals, now, ...over });

test('before any lock: only my own picks show', () => {
  const w = build(THU - 1, { reveals: {} });
  assert.deepEqual(w.picks, { me: { g1: 'A', g2: 'C' }, b: { g1: HIDDEN, g2: HIDDEN }, c: { g1: HIDDEN, g2: HIDDEN } });
  assert.deepEqual([w.tiebreak, w.anyLocked], [{ me: 41 }, false]);
});
test('after Thursday locks: that game is revealed, Sunday stays hidden; no pick is NONE', () => {
  const w = build(THU, { reveals: { thu: reveals.thu } });
  assert.deepEqual([w.picks.b, w.picks.c], [{ g1: 'B', g2: HIDDEN }, { g1: NONE, g2: HIDDEN }]);
  assert.deepEqual([w.tiebreak, w.anyLocked], [{ me: 41 }, true]);
});
test('replaying an earlier moment hides groups that lock later, even if they are loaded', () => {
  const w = build(THU + 1);
  assert.deepEqual([w.picks.b.g2, w.tiebreak.b], [HIDDEN, undefined]);
});
test('locked but not loaded yet stays hidden, not "no pick"', () => assert.equal(build(SUN, { reveals: {} }).picks.b.g2, HIDDEN));
test('after every lock: all picks and guesses; people who left are not counted', () => {
  const w = build(SUN);
  assert.deepEqual([Object.keys(w.picks), w.picks.b, w.tiebreak], [['me', 'b', 'c'], { g1: 'B', g2: 'D' }, { me: 41, b: 50 }]);
});
test('a pick set by a manager is marked only while it is still that team', () => {
  assert.deepEqual(build(SUN).mgr, { b: { g1: true } });
  assert.deepEqual(build(SUN, { reveals: { ...reveals, thu: [{ uid: 'b', picks: { g1: 'A' }, mgr: { picks: { g1: 'B' } } }] } }).mgr, {});
});
test('my unpicked open game can still be right; after the lock it cannot', () => {
  const s = now => scorePlayers(build(now, { mine: {}, reveals: {} }), new Map(), now).find(x => x.pid === 'me').max;
  assert.deepEqual([s(THU - 1), s(THU), s(SUN)], [2, 1, 0]);
});

const ev = (id, a, h, state = 'post') => [id, { id, state, completed: state === 'post', away: { abbr: week.games.find(g => g.id === id).away, score: a }, home: { abbr: week.games.find(g => g.id === id).home, score: h } }];
const res = (w, players, winners) => ({ week: w, players: Object.fromEntries(Object.entries(players).map(([u, [correct, miss]]) => [u, { correct, miss }])), winners });

test('standings: saved weeks plus the week being played', () => {
  const live = { week: 3, data: build(SUN), events: new Map([ev('g1', 20, 10), ev('g2', 0, 0, 'in')]) };
  const st = leagueStandings([res(2, { me: [9, 4], b: [9, 2], left: [15, 0] }, ['me', 'b']), res(1, { me: [8, 6], b: [9, 0] }, ['b'])], live, ['me', 'b', 'c']);
  assert.deepEqual(st.weeks, [1, 2, 3]);
  assert.deepEqual(st.rows.map(r => [r.pid, r.total, r.wins, r.avgMiss, r.rank]), [['b', 18, 1.5, 1, 1], ['me', 18, 0.5, 5, 2], ['c', 0, 0, null, 3]]);
  assert.deepEqual([st.rows[1].byWeek[3].correct, st.rows[1].byWeek[3].final, st.rows[0].wonWeeks], [1, false, [1, 2]]);
});
test('standings: a saved week is never counted twice, and exact ties share a rank', () => {
  const live = { week: 1, data: build(SUN), events: new Map([ev('g1', 20, 10), ev('g2', 3, 0)]) };
  const st = leagueStandings([res(1, { me: [5, 1], b: [5, 1] }, ['me', 'b'])], live, ['me', 'b']);
  assert.deepEqual(st.rows.map(r => [r.total, r.rank]), [[5, 1], [5, 1]]);
});
