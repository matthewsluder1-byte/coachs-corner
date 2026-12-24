import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekResult } from '../../js/results.js';

const game = (id, order, day) => ({ id, order, kickoff: `2027-09-${day}T20:00:00Z`, away: `A${id}`, home: `H${id}` });
const week = { games: [game('1', 0, 12), game('2', 1, 12), game('3', 2, 13)], tiebreakGameId: '3' };
const ev = (id, a, h, over = {}) => [id, { id, state: 'post', completed: true, away: { abbr: `A${id}`, score: a }, home: { abbr: `H${id}`, score: h }, ...over }];
const events = new Map([ev('1', 20, 10), ev('2', 14, 14), ev('3', 10, 34)]);   // A1 wins, a tie, H3 wins; Monday total 44
const e = (uid, picks, tiebreak = null) => ({ uid, picks, tiebreak });
const run = (entries, active = ['a', 'b', 'c'], over = {}) => weekResult({ week, entries, events, active, prize: 5000, ...over });

test('counts right picks across lock groups; a tie game and a missing pick count for nobody', () => {
  const r = run([e('a', { 1: 'A1' }), e('a', { 2: 'A2', 3: 'H3' }, 40), e('b', { 1: 'A1' }, 44)]);
  assert.deepEqual(r.players, { a: { correct: 2, miss: 4 }, b: { correct: 1, miss: 0 }, c: { correct: 0, miss: null } });
  assert.deepEqual([r.final, r.total, r.winners, r.shares], [true, 44, ['a'], { a: 5000 }]);
});
test('tied on correct picks: closest Monday total wins, either side', () => {
  assert.deepEqual(run([e('a', { 1: 'A1' }, 50), e('b', { 1: 'A1' }, 41)]).winners, ['b']);
});
test('still tied: the prize is split', () => {
  assert.deepEqual(run([e('a', { 1: 'A1' }, 47), e('b', { 1: 'A1' }, 41)]).shares, { a: 2500, b: 2500 });
});
test('no winner until every game is final, or when nobody is right', () => {
  const live = new Map([...events, ev('3', 10, 34, { state: 'in', completed: false })]);
  assert.deepEqual([run([e('a', { 1: 'A1' })], ['a'], { events: live }).final, run([e('a', { 1: 'A1' })], ['a'], { events: live }).winners], [false, []]);
  assert.deepEqual([run([]).winners, run([]).shares], [[], {}]);
});
test('people no longer in the league do not count', () => {
  const r = run([e('gone', { 1: 'A1', 3: 'H3' }), e('a', { 1: 'A1' })]);
  assert.deepEqual([r.winners, 'gone' in r.players], [['a'], false]);
});
