// The loser pool's rules. Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loserStanding, loserResult, outcomes } from '../../js/loser.js';

const L = 'lost', W = 'won';
/** picks: { uid: team }; a team starting with W won, T tied, X wasn't played, P is still playing, anything else lost. */
const wk = (week, picks) => ({ week, locked: true, picks, out: Object.fromEntries(Object.values(picks).map(t => [t, { W, T: 'tie', X: 'off', P: null }[t[0]] ?? (t[0] === 'P' ? null : L)])) });
const run = (weeks, uids = ['a', 'b', 'c']) => loserStanding({ uids, weeks });

test('a loss keeps you in; a win, a tie and no pick put you out', () => {
  const s = run([wk(1, { a: 'NYJ', b: 'W1', c: 'T1', d: 'CLE' })], ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(s.alive, ['a', 'd']);
  assert.deepEqual([s.rows.b.out, s.rows.c.out, s.rows.e.out], [{ week: 1, team: 'W1', how: 'won' }, { week: 1, team: 'T1', how: 'tie' }, { week: 1, team: null, how: 'none' }]);
  assert.equal(s.over, false);
});
test('it ends when one is left, and nothing after that counts', () => {
  const s = run([wk(1, { a: 'NYJ', b: 'W1', c: 'CLE' }), wk(2, { a: 'LV', c: 'W2' }), wk(3, { a: 'W3' })]);
  assert.deepEqual([s.over, s.winners, s.endWeek], [true, ['a'], 2]);
  assert.equal(s.rows.a.picks.length, 2);
});
test('everyone left out in the same week: they are all back in, earlier ones stay out', () => {
  const s = run([wk(1, { a: 'NYJ', b: 'CLE', c: 'W1' }), wk(2, { a: 'W2' })]);   // b forgot, a won
  assert.deepEqual([s.alive, s.back, s.over], [['a', 'b'], [2], false]);
  assert.equal(s.rows.c.in, false);
  assert.equal(s.rows.a.picks.length, 2);   // both teams stay used
});
test('someone who joined late starts out, and comes in only when everyone is back in', () => {
  const uids = ['a', 'b', 'c', 'late'], one = wk(1, { a: 'NYJ', b: 'CLE', c: 'W1' });
  assert.equal(run([one], uids).rows.late.in, false);
  const s = run([one, wk(2, { a: 'W2', b: 'W3' })], uids);
  assert.deepEqual(s.alive, ['a', 'b', 'late']);
});
test('while games are on: out for now, back if the others go out too', () => {
  const now = run([wk(1, { a: 'W1', b: 'P1', c: 'P2' })]);
  assert.deepEqual([now.pending, now.alive, now.rows.a.in, now.over], [1, ['b', 'c'], false, false]);
  assert.deepEqual(run([wk(1, { a: 'W1', b: 'W2', c: 'W3' })]).alive, ['a', 'b', 'c']);
  assert.equal(run([wk(1, { a: 'W1', b: 'W2', c: 'P2' })]).over, false);   // c isn't the winner until that team loses
});
test('after week 18 whoever is left splits it, also when they all go out that week', () => {
  const s = run([wk(1, { a: 'NYJ', b: 'CLE', c: 'W1' }), wk(18, { a: 'LV', b: 'NYG' })]);
  assert.deepEqual([s.over, s.winners], [true, ['a', 'b']]);
  assert.deepEqual(loserResult(s, 1001).shares, { a: 501, b: 500 });
  assert.deepEqual(run([wk(1, { a: 'NYJ', b: 'CLE', c: 'W1' }), wk(18, { a: 'W2' })], ['a', 'b', 'c', 'late']).winners, ['a', 'b']);
});
test('weeks from before the loser pool, weeks nobody played, and open weeks change nothing', () => {
  assert.deepEqual(run([{ week: 1, skip: true }, wk(2, {}), { week: 3, locked: false }, wk(4, {})]), run([]));
});
test('a game that was not played keeps you in; a league of one never ends early', () => {
  assert.deepEqual(run([wk(1, { a: 'X1', b: 'W1', c: 'NYJ' })]).alive, ['a', 'c']);
  assert.equal(run([wk(1, { a: 'NYJ' })], ['a']).over, false);
});
test('someone removed from the league stops counting', () => {
  assert.deepEqual(run([wk(1, { a: 'NYJ', gone: 'CLE', b: 'W1' })], ['a', 'b']).winners, ['a']);
});
test('outcomes from the final scores', () => {
  const g = (id, away, home) => ({ id, away, home }), e = (id, a, h, x = {}) => [id, { id, state: 'post', completed: true, away: { abbr: 'A' + id, score: a }, home: { abbr: 'H' + id, score: h }, ...x }];
  const o = outcomes([1, 2, 3, 4, 5].map(i => g(String(i), 'A' + i, 'H' + i)), new Map([e('1', 3, 10), e('2', 7, 7), e('3', 0, 0, { completed: false }), e('4', 9, 3, { state: 'in' })]));
  assert.deepEqual(o, { A1: 'lost', H1: 'won', A2: 'tie', H2: 'tie', A3: 'off', H3: 'off', A4: null, H4: null, A5: null, H5: null });
});
