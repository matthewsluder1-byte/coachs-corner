// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekStatus, nextLock } from '../../js/weekstatus.js';

const week = {
  games: [{ id: 'g1', group: 'thu' }, { id: 'g2', group: 'sun' }, { id: 'g3', group: 'sun' }],
  groups: { thu: { lockAtMs: 100 }, sun: { lockAtMs: 200 } }, tiebreakGroup: 'sun',
};
const u = (uid, status = 'active') => ({ uid, name: uid.toUpperCase(), email: `${uid}@test.com`, status });
const s = (games, tiebreak = false) => ({ games: new Set(games), tiebreak });
const one = (status, now) => weekStatus(week, [u('a')], { a: status }, now)[0];

test('no picks before any lock', () => {
  const r = weekStatus(week, [u('a')], {}, 50)[0];
  assert.deepEqual([r.state, r.left, r.needTb, r.missed], ['none', 3, true, 0]);
});
test('everything in', () => assert.equal(one(s(['g1', 'g2', 'g3'], true), 50).state, 'done'));
test('only the tiebreaker missing still counts as not done', () => {
  const r = one(s(['g1', 'g2', 'g3']), 50);
  assert.deepEqual([r.state, r.left, r.needTb], ['partial', 0, true]);
});
test('a locked game nobody can pick any more is "missed", not "left"', () => {
  const r = one(s(['g2', 'g3'], true), 150);
  assert.deepEqual([r.state, r.left, r.missed], ['done', 0, 1]);
});
test('at the exact lock time the group is locked', () => assert.equal(one(s(['g2', 'g3'], true), 100).left, 0));
test('after every lock nobody is reminded', () => {
  const r = weekStatus(week, [u('a')], {}, 300)[0];
  assert.deepEqual([r.state, r.missed, r.needTb], ['done', 3, false]);
});
test('only active members; most left to do first', () => {
  const rows = weekStatus(week, [u('done'), u('some'), u('none'), u('pend', 'pending'), u('gone', 'removed')],
    { done: s(['g1', 'g2', 'g3'], true), some: s(['g1']) }, 50);
  assert.deepEqual(rows.map(r => r.uid), ['none', 'some', 'done']);
});
test('next lock', () => {
  assert.deepEqual([nextLock(week, 50), nextLock(week, 100), nextLock(week, 200)], [100, 200, null]);
});
