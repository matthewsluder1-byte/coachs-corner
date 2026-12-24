// What the loser pool says, in every state on tests/ui.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.addEventListener = () => {};
globalThis.document = { documentElement: { dataset: {} }, addEventListener: () => {}, getElementById: () => null };
const { cases, at } = await import('../losercases.js');
const { needsPick, usedBefore, loserChoose, loserLine } = await import('../../js/loserview.js');
const text = n => cases.find(c => c[0] === n)[1].replace(/<[^>]*>/g, ' ').replaceAll('&#39;', "'").replace(/\s+/g, ' ');

test('every state draws, with names escaped and nothing undefined', () => {
  for (const [name, h] of cases) { assert.ok(h.length > 80, name); assert.ok(!/undefined|NaN|\[object|Invalid Date/.test(h), name); assert.ok(!h.includes('<b>Cole</b>'), name); }
});
test('it says whether I am in or out, and why', () => {
  assert.match(text('Loser pool: they lost'), /Saints to lose at the Titans.*They lost\. You're still in\./);
  assert.match(text('Loser pool: they won, others still playing'), /They won\. You're out\. You'd be back in if everyone else/);
  assert.match(text('Loser pool: out since week 1'), /You're out: the Cowboys won in week 1\./);
  assert.match(text('Loser pool: locked with no pick'), /No pick, so you're out\./);
  assert.match(text('Loser pool: won, this week and before'), /They lost\. You win the loser pool\..*Over since week 2 You won the loser pool/);
  assert.match(text('Loser pool: everyone is back in'), /Everyone went out in week 2, so everyone's back in\./);
});
test('a pick is asked for only while I am in and it is open', () => {
  assert.equal(needsPick(at([])), true);
  assert.equal(needsPick(at([], { pick: 'NO' })), false);
  assert.equal(needsPick(at([], { lockAtMs: 1 })), false);
  assert.equal(needsPick(at([{ week: 1, locked: true, picks: { b: 'NO', c: 'NO' }, out: { NO: 'lost' } }])), false);
  assert.equal(needsPick(at([], { standing: null })), false);
});
test('used teams are turned off, except the one picked this week', () => {
  const before = usedBefore({ '2027-01': 'BUF', '2027-03': 'NO' }, '2027-03');
  assert.deepEqual(before, { BUF: 1 });
  const h = loserChoose(at([], { pick: 'NO' }), before);
  assert.match(h, /data-lose="BUF"[^>]*disabled/);
  assert.ok(!/data-lose="NO"[^>]*disabled/.test(h));
  assert.equal(loserLine(at([]).standing, {}, 'me'), '5 of 5 still in');
});
