// Manage: the wording is true, names are escaped, and nothing undefined shows, in every state on tests/desk.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.addEventListener = () => {};
globalThis.document = { documentElement: { dataset: {} }, addEventListener: () => {}, getElementById: () => null };
const { cases, people } = await import('../deskcases.js');
const { weekHtml, joiningHtml, playersHtml } = await import('../../js/manageview.js');

const text = h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
test('every state draws, with names escaped and nothing undefined', () => {
  for (const [name, draw] of Object.entries(cases)) {
    const h = draw();
    assert.ok(h.length > 80, name);
    assert.ok(!/undefined|NaN|\[object|Invalid Date/.test(h), name);
    assert.ok(!h.includes('<b>Jones</b>'), name);
  }
});
const row = (state, o = {}) => ({ uid: 'a', name: 'Ann', email: 'a@x.test', picked: 3, total: 4, left: 0, needTb: false, missed: 0, state, ...o });
const draw = (rows, next = Date.now() + 1e7) => text(weekHtml({ weekNo: 3, me: 'me', rows, next }));
test('the headline says how many still have to pick', () => {
  assert.match(draw([row('partial', { left: 1 }), row('done', { uid: 'b' })]), /1 person still has picks to make\. 1 of 2 are done\./);
  assert.match(draw([row('none', { left: 4 }), row('partial', { left: 1, uid: 'b', needTb: true })]), /2 people still have picks to make\. 0 of 2 are done\..*No picks yet.*1 game left, no tiebreaker/);
  assert.match(draw([row('partial', { needTb: true })]), /No tiebreaker/);
  assert.match(draw([row('done')]), /All 1 have picked\./);
});
test('after the last lock nobody can be set, and missed games are told', () => {
  const h = weekHtml({ weekNo: 3, me: 'me', rows: [row('done', { missed: 2 })], next: null });
  assert.match(text(h), /Week 3 is locked\. Nobody can change picks now\..*Missed 2 games/);
  assert.ok(!h.includes('data-set'));
});
test('nobody waiting: no empty section; I never get a button to change myself', () => {
  assert.equal(joiningHtml(people(3)), '');
  const h = playersHtml({ users: people(3), me: 'p0', league: 'L', invite: 'x', canEdit: u => u.uid !== 'p0' });
  assert.ok(!h.includes('data-edit="p0"') && h.includes('data-edit="p1"'));
});
