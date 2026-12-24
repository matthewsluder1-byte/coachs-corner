// The week menu hides weeks that are more than a week away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { menuWeeks } from '../../js/weeks.js';

const upTo = n => Array.from({ length: n }, (_, i) => i + 1);

test('the menu stops at next week', () => {
  assert.deepEqual(menuWeeks(1, 1), [1, 2]);
  assert.deepEqual(menuWeeks(16, 16), upTo(17));
  assert.deepEqual(menuWeeks(17, 3), upTo(18));
});
test('week 18 offers the first playoff round, and each round the next', () => {
  assert.deepEqual(menuWeeks(18, 18), [...upTo(18), 'P1']);
  assert.deepEqual(menuWeeks('P2', 'P2'), [...upTo(18), 'P1', 'P2', 'P3']);
  assert.deepEqual(menuWeeks('P4', 'P4'), [...upTo(18), 'P1', 'P2', 'P3', 'P4']);
});
test('a week that is already open on the page stays in the menu', () => {
  assert.deepEqual(menuWeeks(5, 9), [...upTo(6), 9]);
  assert.deepEqual(menuWeeks(18, 'P3'), [...upTo(18), 'P1', 'P3']);
});
