import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCopy } from '../../js/copypicks.js';

const week = {
  games: [{ id: 'g1', group: 'thu', away: 'A', home: 'B' }, { id: 'g2', group: 'sun', away: 'C', home: 'D' }, { id: 'g3', group: 'sun', away: 'E', home: 'F' }],
  groups: { thu: { lockAtMs: 100 }, sun: { lockAtMs: 200 } }, tiebreakGroup: 'sun', tiebreakGameId: 'g3',
};
const from = { thu: { picks: { g1: 'A' }, tiebreak: null }, sun: { picks: { g2: 'C', g3: 'F' }, tiebreak: 41 } };

test('copies everything into an empty league', () => {
  const r = planCopy(week, {}, from, 50);
  assert.deepEqual([r.added, r.replaced, r.tiebreak], [3, 0, true]);
  assert.deepEqual(r.groups.sun, { picks: { g2: 'C', g3: 'F' }, tiebreak: 41, mgr: null });
});
test('leaves locked games alone', () => {
  const r = planCopy(week, { thu: { picks: { g1: 'B' }, tiebreak: null } }, from, 100);
  assert.deepEqual([Object.keys(r.groups), r.added], [['sun'], 2]);
});
test('counts replaced picks, keeps picks the other league lacks, and keeps the manager mark', () => {
  const mgr = { by: 'm', picks: { g2: 'D' } };
  const r = planCopy(week, { sun: { picks: { g2: 'D', g3: 'E' }, tiebreak: 50, mgr } }, { sun: { picks: { g2: 'C' }, tiebreak: null } }, 50);
  assert.deepEqual([r.added, r.replaced, r.tiebreak], [0, 1, false]);
  assert.deepEqual(r.groups.sun, { picks: { g2: 'C', g3: 'E' }, tiebreak: 50, mgr });
});
test('nothing to do when both already match, or the other league is empty', () => {
  assert.deepEqual(planCopy(week, from, from, 50).groups, {});
  assert.deepEqual(planCopy(week, {}, {}, 50).groups, {});
});
test('ignores a team that is not in the game', () => assert.deepEqual(planCopy(week, {}, { sun: { picks: { g2: 'ZZ' }, tiebreak: null } }, 50).groups, {}));
