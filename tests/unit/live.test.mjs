// Live, League and Season: what they say must be true, for every state on tests/live.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.addEventListener = () => {}; globalThis.scrollY = 0;
globalThis.document = { documentElement: { dataset: {} }, addEventListener: () => {}, getElementById: () => null };
const { cases, build } = await import('../livecases.js');
const { needSentence, weekPlace, status, shortNames, eliminatedBy, effect, wonSentence, pc } = await import('../../js/standing.js');
const { seasonOdds, seasonOddsGently, calibrate } = await import('../../js/seasonodds.js');
const { weekOdds, weekOddsGently } = await import('../../js/odds.js');
const { lineChart } = await import('../../js/chart.js');
const { HIDDEN, NONE } = await import('../../js/scoring.js');
const data = JSON.parse(readFileSync(new URL('../../design/week10.json', import.meta.url)));

test('every state draws, phone and computer, with nothing undefined in it', () => {
  for (const c of cases) for (const wide of [false, true]) {
    const r = build(c, data, { wide }), html = [r.view, r.panel, r.sheet, r.won].join('');
    assert.ok(html.length > 100, c);
    assert.ok(!/undefined|NaN|\[object|>null</.test(html), `${c}: ${/.{30}(undefined|NaN|\[object|>null<).{20}/.exec(html)?.[0]}`);
  }
});

// Four games; A and B decided, C live, D to come.
const G = ['A', 'B', 'C', 'D'].map((id, order) => ({ id, order, group: 'x', kickoff: '2027-09-12T17:00Z', away: `${id}1`, home: `${id}2`, awayName: `${id}-one`, homeName: `${id}-two` }));
const ev = (id, state, a, h) => [id, { id, date: '2027-09-12T17:00Z', state, completed: state === 'post', detail: '', period: 2, clock: 300, displayClock: '5:00', away: { abbr: `${id}1`, score: a }, home: { abbr: `${id}2`, score: h } }];
const events = new Map([ev('A', 'post', 7, 0), ev('B', 'post', 7, 0), ev('C', 'in', 3, 0), ev('D', 'pre', null, null)]);
const week = picks => ({ games: G, tiebreakGameId: 'D', tiebreak: {}, mgr: {}, anyLocked: true, picks: Object.fromEntries(Object.entries(picks).map(([u, p]) => [u, Object.fromEntries(p.split(' ').map((x, i) => [G[i].id, x === '?' ? HIDDEN : x === '-' ? NONE : `${G[i].id}${x}`]))])) });
const names = u => ({ me: 'Pat Me', ann: 'Ann Archer', bo: 'Bo Baker', bo2: 'Bo Cole' })[u];
const say = (picks, odds = null) => { const wk = week(picks), P = weekPlace(wk, events, Date.parse('2027-09-12T19:00Z')); return needSentence(wk, P, odds, 'C', 'me', shortNames(names, Object.keys(picks))); };

test('the headline: first, tied, moving up, catching someone, or silent', () => {
  assert.equal(say({ me: '1 1 1 1', ann: '1 2 2 1' }), 'A C-one win keeps you in first.');
  assert.equal(say({ me: '1 1 1 1', ann: '1 1 1 1' }), 'A C-one win keeps you tied for first.');
  assert.equal(say({ me: '1 1 1 1', ann: '1 1 2 1' }), 'A C-one win keeps you in first.');   // tied now, alone after
  assert.equal(say({ me: '1 2 1 1', ann: '1 1 2 1' }), 'A C-one win ties you with Ann for first.');
  assert.equal(say({ me: '1 2 1 1', bo: '1 1 2 1', bo2: '2 2 2 2' }), 'A C-one win ties you with Bo Baker for first.');   // two Bos: whole name
  assert.equal(say({ me: '1 2 1 1', ann: '1 1 1 1' }), '');                                   // same pick as the leader: nothing gained
  assert.equal(say({ me: '1 2 - 1', ann: '1 1 2 1' }), '');                                   // I didn't pick it
  assert.equal(say({ me: '1 2 1 1', ann: '1 1 ? 1' }), '');                                   // not everyone's pick is known yet
});
test('out only when nobody could still be caught by the games that differ', () => {
  const out = picks => { const wk = week(picks), P = weekPlace(wk, events, Date.parse('2027-09-12T19:00Z')); return eliminatedBy(wk, P.scored, events, 'me'); };
  assert.equal(out({ me: '2 2 1 1', ann: '1 1 2 2' }), null);                                  // 2 behind, 2 differ
  assert.deepEqual(out({ me: '2 2 1 1', ann: '1 1 2 1' }), { pid: 'ann', ahead: 2, differ: 1 });
  assert.equal(out({ me: '2 2 1 1', ann: '1 1 2 ?' }), null);                                  // a hidden pick could still differ
});
test('without a sentence the headline is my place; nobody is a winner until all picks are in', () => {
  const wk = week({ me: '1 2 - 1', ann: '1 1 2 1' }), now = Date.parse('2027-09-12T19:00Z'), P = weekPlace(wk, events, now), call = shortNames(names, ['me', 'ann']);
  assert.deepEqual(status({ wk, P, odds: null, events, me: 'me', weekNo: 1, names, call, heroId: 'C' }), { head: "You're 2nd of 2.", place: '1 right, 1 behind Ann.' });
  const over = new Map([...events, ev('C', 'post', 3, 0), ev('D', 'post', 3, 0)]), hidden = week({ me: '1 1 1 1', ann: '1 1 1 ?' }), Q = weekPlace(hidden, over, now);
  assert.deepEqual([Q.final, Q.settled, Q.winners], [true, false, []]);
  assert.ok(!/won/.test(status({ wk: hidden, P: Q, odds: null, events: over, me: 'me', weekNo: 1, names, call }).head));
  const R = weekPlace(week({ me: '1 1 1 1', ann: '1 1 1 1' }), over, now);
  const T = week({ me: '1 1 1 1', ann: '1 1 1 1' }); T.tiebreak = { me: 3, ann: 40 };
  assert.match(status({ wk: T, P: weekPlace(T, over, now), odds: null, events: over, me: 'me', weekNo: 1, names, call }).place, /4 right of 4\. You had the closest tiebreaker\./);
  assert.equal(wonSentence(R, 1, 'me', names), 'You split week 1 with Ann Archer.');
});
test('the effect of a game is told from the side I picked', () => {
  const odds = { swing: [{ gameId: 'C', team: 'C2', other: 'C1', ifTeam: 0.3, ifOther: 0.1 }] };
  const f = effect(week({ me: '1 1 1 1' }), odds, 'C', 'me');
  assert.deepEqual([f.team, f.win, f.lose], ['C1', 0.1, 0.3]);
  assert.equal(effect(week({ me: '1 1 - 1' }), odds, 'C', 'me').team, 'C2');
  assert.deepEqual([pc(0.004), pc(0.996), pc(1), pc(0.124)], ['under 1%', 'over 99%', '100%', '12%']);
});
test('season odds worked out in small steps are exactly the same numbers', async () => {
  const { m, st } = build('season-10-weeks', data), o = { rows: st.rows.slice(0, 12), futureWeeks: [16, 14], cal: calibrate([]), sims: 400, now: m.now, focus: 'me', current: { week: 10, data: m.wk, events: m.byId } };
  assert.deepEqual(await seasonOddsGently(o, 1), seasonOdds(o));
});
test('week odds worked out in small steps are exactly the same numbers', async () => {
  const { m } = build('live-sunday', data), o = { now: m.now, focus: 'me', sims: 1500 };
  assert.deepEqual(await weekOddsGently(m.wk, m.byId, o), weekOdds(m.wk, m.byId, o));
});
test('names are always escaped, and the chart needs two moments', () => {
  const r = build('league-sunday', data, { wide: true });
  r.m.names = () => '<img src=x>';
  assert.equal(lineChart([{ at: 1, players: {} }], [{ pid: 'a', label: 'A' }]), '');
  assert.ok(!/<img src=x>/.test(lineChart([{ at: 1, players: { a: 0 } }, { at: 2, players: { a: 0.2 } }], [{ pid: 'a', label: '<img src=x>' }])));
});
