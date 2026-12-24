import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playoffTable, playoffResult } from '../../js/playoffs.js';
import { ROUNDS, planRound } from '../../js/weeks.js';
import { heldMoney, seasonTable } from '../../js/money.js';

// The real 2025 season playoffs (played January and February 2026), and the 2026 wild card games before the teams were known.
const real = JSON.parse(readFileSync(new URL('../fixtures/playoffs-2025.json', import.meta.url)));
const won = e => (e.away.score > e.home.score ? e.away.abbr : e.home.abbr), lost = e => (won(e) === e.away.abbr ? e.home.abbr : e.away.abbr);
const early = e => ({ ...e, state: 'pre', completed: false, away: { ...e.away, score: 0 }, home: { ...e.home, score: 0 } });
const lockOf = w => Object.values(w.groups)[0].lockAtMs, gid = w => Object.keys(w.groups)[0];
const AFTER = Date.parse('2026-02-10T00:00:00Z');

/** wrong: { uid: { P1: how many of the round's games they get wrong } }; guess: { uid: Super Bowl total }. */
function round(key, wrong, guess = {}, events = real[key]) {
  const week = planRound(key, real[key]);
  const entries = Object.keys(wrong).map(uid => ({
    uid, tiebreak: key === 'P4' ? guess[uid] ?? null : null,
    picks: Object.fromEntries(real[key].map((e, i) => [e.id, i < (wrong[uid][key] || 0) ? lost(e) : won(e)])),
  }));
  return { key, week, entries, mine: {}, reveals: { [gid(week)]: entries }, events: new Map(events.map(e => [e.id, e])) };
}
const all = (wrong, guess) => ROUNDS.map(r => round(r.key, wrong, guess));

test('a round locks at its first kickoff, all games together; only the Super Bowl has a tiebreaker', () => {
  const p = ROUNDS.map(r => planRound(r.key, real[r.key]));
  assert.deepEqual(p.map(w => [w.games.length, Object.keys(w.groups).length, new Date(lockOf(w)).toISOString()]), [
    [6, 1, '2026-01-10T21:30:00.000Z'], [4, 1, '2026-01-17T21:30:00.000Z'], [2, 1, '2026-01-25T20:00:00.000Z'], [1, 1, '2026-02-08T23:30:00.000Z']]);
  assert.ok(p.every(w => w.games.every(g => w.groups[g.group].games.includes(g.id))));
  assert.deepEqual(p.map(w => !!w.tiebreakGroup), [false, false, false, true]);
});
test('a round can\'t open until every team and time is known', () => {
  assert.ok(planRound('P1', real.notSetYet).waiting);
  assert.ok(planRound('P1', real.P1.slice(1)).waiting);
  assert.ok(planRound('P4', []).waiting);
  assert.ok(planRound('P4', [{ ...real.P4[0], away: { abbr: 'TBD' } }]).waiting);
  assert.ok(planRound('P4', [{ ...real.P4[0], date: '2026-02-08T05:00Z' }]).waiting);       // teams set, time still midnight Eastern
});
test('most right over all four rounds wins the held money', () => {
  const prize = heldMoney({ feeType: 'season', fee: 18000, playoffsType: 'percent', playoffs: 10 }, 3).playoffs;
  const r = playoffResult({ rounds: all({ a: { P1: 2 }, b: { P1: 1, P3: 2 }, c: { P2: 1 } }, { a: 42, b: 42, c: 0 }), active: ['a', 'b', 'c'], prize });
  assert.deepEqual([r.final, r.total, r.winners, r.shares], [true, 42, ['c'], { c: 5400 }]);
  assert.deepEqual(['a', 'b', 'c'].map(u => r.players[u].correct), [11, 10, 12]);
});
test('every game counts the same: a wrong Super Bowl costs one, like a wrong wild card game', () => {
  assert.deepEqual(playoffResult({ rounds: all({ a: { P4: 1 }, b: { P1: 1 } }), active: ['a', 'b'], prize: 1001 }).shares, { a: 501, b: 500 });
});
test('ties: closest to the Super Bowl total, either side; the same distance splits it', () => {
  const run = guess => playoffResult({ rounds: all({ a: {}, b: {} }, guess), active: ['a', 'b'], prize: 1000 }).shares;
  assert.deepEqual([run({ a: 50, b: 40 }), run({ a: 45, b: 39 }), run({ a: 60 }), run({})], [{ b: 1000 }, { a: 500, b: 500 }, { a: 1000 }, { a: 500, b: 500 }]);
});
test('no winner before the Super Bowl is over, or with a round missing', () => {
  const rounds = all({ a: {}, b: { P1: 1 } }), sb = round('P4', { a: {} }, {}, real.P4.map(early));
  for (const some of [rounds.slice(0, 3), [...rounds.slice(0, 3), sb], rounds.slice(1)]) {
    const r = playoffResult({ rounds: some, active: ['a', 'b'], prize: 1000 });
    assert.deepEqual([r.final, r.winners, r.shares], [false, [], {}]);
  }
});
test('missing picks are wrong, and people who left don\'t count', () => {
  const rounds = all({ a: { P1: 1 }, gone: {} });
  const r = playoffResult({ rounds, active: ['a', 'late'], prize: 1000 });
  assert.deepEqual([r.winners, r.players.late.correct, 'gone' in r.players], [['a'], 0, false]);
});
test('table: others\' picks stay hidden until the round locks, then a missing pick can\'t be right any more', () => {
  const p1 = round('P1', { a: { P1: 1 }, b: {} }, {}, real.P1.map(early)), lock = lockOf(p1.week);
  p1.mine = { [gid(p1.week)]: p1.entries[0] };
  const max = (now, over = {}) => Object.fromEntries(playoffTable([{ ...p1, ...over }], ['a', 'b', 'c'], 'a', now).map(r => [r.uid, r.max]));
  assert.deepEqual(max(lock - 1, { reveals: {} }), { a: 13, b: 13, c: 13 });
  assert.deepEqual(max(lock), { a: 13, b: 13, c: 7 });                                       // c never picked: 13 games - 6, Sunday's included
});
test('table: totals by round, ranks, and the Super Bowl guess', () => {
  const t = playoffTable(all({ a: { P1: 1 }, b: { P2: 1 }, c: { P1: 3 } }, { a: 30, b: 44 }), ['a', 'b', 'c'], 'a', AFTER);
  assert.deepEqual(t.map(r => [r.uid, r.total, r.max, r.miss, r.rank]), [['b', 12, 12, 2, 1], ['a', 12, 12, 12, 2], ['c', 10, 10, null, 3]]);
  assert.deepEqual(t[0].byRound, { P1: { correct: 6, max: 6 }, P2: { correct: 3, max: 3 }, P3: { correct: 2, max: 2 }, P4: { correct: 1, max: 1 } });
});
test('a saved playoff result stays out of the season table', () => {
  assert.deepEqual(seasonTable([{ week: 1, players: { a: { correct: 5, miss: 1 } } }, { week: 'playoffs', players: { a: { correct: 13, miss: 0 } } }]).map(r => r.total), [5]);
});
