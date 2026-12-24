import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMoney, parseMoney, split, planTotals, seasonTable, seasonShares, seasonPrizes, weeklyPrize, heldMoney, balance } from '../../js/money.js';

const S = { feeType: 'season', fee: 10000, weekly: 5000, prizeType: 'fixed', first: 60000, second: 30000, third: 10000 };
const wk = (week, players, shares = {}) => ({ week, players: Object.fromEntries(Object.entries(players).map(([u, [correct, miss]]) => [u, { correct, miss }])), shares });

test('reads and shows amounts', () => {
  assert.deepEqual(['25', '$1,250.50', '', '.5', '0.29'].map(parseMoney), [2500, 125050, 0, 50, 29]);
  assert.deepEqual(['abc', '-5', '1.234', '1e3', '1.2.3'].map(parseMoney), [null, null, null, null, null]);
  assert.deepEqual([2500, 125050, -500, 0].map(fmtMoney), ['$25', '$1,250.50', '-$5', '$0']);
});
test('split always adds up', () => {
  assert.deepEqual(split(5000, ['a', 'b', 'c']), { a: 1667, b: 1667, c: 1666 });
  assert.deepEqual(split(5000, ['a']), { a: 5000 });
});
test('plan: fees against prizes, once a season or weekly, fixed or percent', () => {
  assert.deepEqual(planTotals(S, 20), { income: 200000, week: 5000, weekly: 90000, held: { playoffs: 0, loser: 0 }, left: 110000, prizes: [60000, 30000, 10000], spare: 10000 });
  assert.equal(planTotals(S, 10).spare, -90000);
  const p = planTotals({ ...S, feeType: 'week', fee: 500, prizeType: 'percent', first: 60, second: 30, third: 10 }, 20);
  assert.deepEqual([p.income, p.prizes, p.spare], [180000, [54000, 27000, 9000], 0]);
  assert.deepEqual(seasonPrizes({ ...S, prizeType: 'percent', first: 60, second: 30, third: 10 }, -500), [0, 0, 0]);
});
test('weekly prize follows the number of players: per player or percent of the week\'s credits', () => {
  const s = { ...S, fee: 18000 };                                       // $180 a season = $10 a week
  assert.deepEqual([10, 40].map(n => weeklyPrize({ ...s, weeklyType: 'player', weekly: 1000 }, n)), [10000, 40000]);
  assert.deepEqual([10, 40].map(n => weeklyPrize({ ...s, weeklyType: 'percent', weekly: 70 }, n)), [7000, 28000]);
  assert.equal(weeklyPrize({ ...s, feeType: 'week', fee: 1000, weeklyType: 'percent', weekly: 70 }, 40), 28000);
  assert.equal(weeklyPrize(s, 40), 5000);                              // saved before the options existed: a set amount
  assert.equal(weeklyPrize({ ...s, weeklyType: 'percent', weekly: 70 }, 0), 0);
});
test('money held for the playoffs and loser pool comes off before the season prizes', () => {
  const s = { ...S, fee: 18000, weeklyType: 'percent', weekly: 70, playoffsType: 'percent', playoffs: 10, loserType: 'player', loser: 900, prizeType: 'percent', first: 60, second: 30, third: 10 };
  assert.deepEqual(heldMoney(s, 40), { playoffs: 72000, loser: 36000 });
  assert.deepEqual(planTotals(s, 40), { income: 720000, week: 28000, weekly: 504000, held: { playoffs: 72000, loser: 36000 }, left: 108000, prizes: [64800, 32400, 10800], spare: 0 });
  assert.deepEqual(seasonPrizes({ ...s, prizeType: 'player', first: 500, second: 200, third: 0 }, 0, 40), [20000, 8000, 0]);
  assert.equal(planTotals({ ...s, weeklyType: 'player', weekly: 1000 }, 40).spare, -108000);   // everything already went to the weekly winners
});
test('season table: most correct, then lowest average miss, no guesses last', () => {
  const t = seasonTable([wk(1, { a: [10, 5], b: [10, 2], c: [9, 0], d: [10, null] }), wk(2, { a: [5, 5], b: [5, 4], c: [9, 1], d: [5, null] })]);
  assert.deepEqual(t.map(r => [r.uid, r.total, r.avgMiss, r.rank]), [['c', 18, 0.5, 1], ['b', 15, 3, 2], ['a', 15, 5, 3], ['d', 15, null, 4]]);
});
test('season table can leave out people who left', () => assert.deepEqual(seasonTable([wk(1, { a: [10, 5], b: [9, 2] })], new Set(['b'])).map(r => r.uid), ['b']));
test('season prizes: tied people share the places they cover', () => {
  const rows = ranks => ranks.map(([uid, rank]) => ({ uid, rank }));
  const P = [60000, 30000, 10000];
  assert.deepEqual(seasonShares(P, rows([['a', 1], ['b', 2], ['c', 3], ['d', 4]])), { a: 60000, b: 30000, c: 10000 });
  assert.deepEqual(seasonShares(P, rows([['a', 1], ['b', 1], ['c', 3]])), { a: 45000, b: 45000, c: 10000 });
  assert.deepEqual(seasonShares(P, rows([['a', 1], ['b', 2], ['c', 3], ['d', 3]])), { a: 60000, b: 30000, c: 5000, d: 5000 });
  assert.deepEqual(seasonShares(P, rows([['a', 1]])), { a: 60000 });
});
test('balance: fees, payments, adjustments, prizes and payouts', () => {
  const ledger = [{ uid: 'a', type: 'payment', amount: 4000 }, { uid: 'a', type: 'adjust', amount: -2000 }, { uid: 'a', type: 'payout', amount: 1000 }, { uid: 'b', type: 'payment', amount: 9 }];
  const results = [wk(1, {}, { a: 2500 })];
  assert.deepEqual(balance('a', { settings: S, ledger, results, weeksDue: 3 }), { due: 8000, paid: 4000, owes: 4000, won: 2500, paidOut: 1000, toPay: 1500 });
  assert.equal(balance('a', { settings: { ...S, feeType: 'week', fee: 500 }, ledger: [], results: [], weeksDue: 3 }).owes, 1500);
});
test('balance: an undone payment counts for nothing, and people who left owe nothing', () => {
  const undone = [{ uid: 'a', type: 'payment', amount: 4000 }, { uid: 'a', type: 'payment', amount: -4000 }];
  assert.equal(balance('a', { settings: S, ledger: undone, results: [], weeksDue: 1 }).owes, 10000);
  assert.equal(balance('a', { settings: S, ledger: [], results: [], weeksDue: 1, active: false }).owes, 0);
});
