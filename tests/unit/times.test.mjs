// A week must not open while ESPN is only showing made-up kickoff times (all of week 18, until the week before).
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { documentElement: { dataset: {} }, addEventListener: () => {} }; globalThis.addEventListener = () => {};
const { normScoreboard, timesMissing } = await import('../../js/espn.js');
const { notOpenHtml } = await import('../../js/pickview.js');

const game = (id, timeValid, state = 'pre') => ({ id, date: '2027-01-10T05:00Z', shortName: 'A @ B', competitions: [{ timeValid, status: { type: { state } }, competitors: [{ homeAway: 'away', team: { abbreviation: 'A', name: 'As' } }, { homeAway: 'home', team: { abbreviation: 'B', name: 'Bs' } }] }] });
const events = list => normScoreboard({ season: { year: 2026, type: 2 }, week: { number: 18 }, events: list }).events;
test('games without a real kickoff time are counted; a feed that says nothing about it counts as fine', () => {
  assert.equal(timesMissing(events([game('1', false), game('2', true), game('3', undefined)])), 1);
  assert.equal(timesMissing(events([game('1', false, 'post')])), 0);
});
const page = noTime => notOpenHtml({ weekNo: 18, now: 0, notOpen: { manager: true, plan: { games: [{ id: '1' }, { id: '2' }], groups: {}, noTime } } });
test('no way to open it until every time is set, and it says why', () => {
  assert.match(page(2), /can't open yet.*kickoff time for any of its games/s);
  assert.match(page(1), /kickoff time for 1 game,/);
  assert.ok(!page(1).includes('data-open-week') && page(0).includes('data-open-week'));
});
