// The playoff screens, played through last season's real playoffs with made-up people: what they say must be true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.addEventListener = () => {}; globalThis.scrollY = 0;
globalThis.document = { documentElement: { dataset: {} }, addEventListener: () => {}, getElementById: () => null };
const { ROUNDS, planRound, roundNow, sayWeek, theWeek, weekName, weekTitle, weekOrder, parseWeek } = await import('../../js/weeks.js');
const { playoffNow, playoffOut, playoffStatus, playoffResult } = await import('../../js/playoffs.js');
const { shortNames } = await import('../../js/standing.js');
const { liveHtml, wonHtml } = await import('../../js/liveview.js');
const { leagueHtml, playerHtml } = await import('../../js/leagueview.js');
const { pickHtml, panelHtml, barHtml } = await import('../../js/pickview.js');
const { rng } = await import('../../js/odds.js');
const { normScoreboard, fetchWeek } = await import('../../js/espn.js');

const real = JSON.parse(readFileSync(new URL('../fixtures/playoffs-2025.json', import.meta.url)));
const plans = Object.fromEntries(ROUNDS.map(r => [r.key, planRound(r.key, real[r.key])]));
const NAMES = { me: 'Pat Me', a: 'Ann Archer', b: 'Bo Baker', c: 'Cy Cole', d: 'Di Dunn' }, uids = Object.keys(NAMES);
const names = u => (u === 'me' ? 'You' : NAMES[u]), call = shortNames(u => NAMES[u], uids);
const won = e => (e.away.score > e.home.score ? e.away.abbr : e.home.abbr);
const HOURS = 3600e3;
/** The game as it stood at `now`: over after 3.5 hours. */
const at = (e, now) => { const k = Date.parse(e.date), post = now > k + 3.5 * HOURS, pre = now < k; return { ...e, state: post ? 'post' : pre ? 'pre' : 'in', completed: post, detail: '', period: 2, clock: 300, displayClock: '5:00', line: null, away: { ...e.away, score: pre ? null : e.away.score }, home: { ...e.home, score: pre ? null : e.home.score } }; };

/** Made-up picks, the same for a seed; some games skipped. */
function league(seed) {
  const r = rng(seed);
  return Object.fromEntries(uids.map(u => [u, Object.fromEntries(ROUNDS.map(({ key }) => [key, {
    uid: u, tiebreak: key === 'P4' && r() > 0.2 ? 30 + Math.floor(r() * 30) : null, mgr: null,
    picks: Object.fromEntries(real[key].filter(() => r() > 0.08).map(e => [e.id, r() < 0.5 ? e.away.abbr : e.home.abbr])),
  }]))]));
}
/** The playoffs at a moment: rounds open two days before they lock. */
function po(all, now) {
  const rounds = ROUNDS.filter(({ key }) => now > Object.values(plans[key].groups)[0].lockAtMs - 48 * HOURS).map(({ key }) => {
    const week = plans[key], [gid, g] = Object.entries(week.groups)[0];
    return { key, week, mine: { [gid]: all.me[key] }, reveals: now >= g.lockAtMs ? { [gid]: uids.map(u => all[u][key]) } : {}, events: new Map(real[key].map(e => [e.id, at(e, now)])) };
  });
  return playoffNow({ rounds, uids, me: 'me', now });
}
const T = s => Date.parse(s);
const MOMENTS = { before: T('2026-01-10T12:00Z'), locked: T('2026-01-10T21:40Z'), 'round 1': T('2026-01-11T19:00Z'), between: T('2026-01-14T12:00Z'), 'round 2': T('2026-01-18T16:00Z'), 'round 3': T('2026-01-25T21:00Z'), 'super bowl': T('2026-02-09T00:30Z'), over: T('2026-02-10T00:00Z') };
const right = (all, u, now) => ROUNDS.reduce((n, { key }) => n + real[key].filter(e => now > T(e.date) + 3.5 * HOURS && all[u][key].picks[e.id] === won(e)).length, 0);

function model(p, key, now, wide, tab) {
  const o = p.rounds[key] || {}, events = real[key].map(e => at(e, now)), byId = new Map(events.map(e => [e.id, e])), hero = events.find(e => e.state === 'in')?.id || events.find(e => e.state === 'pre')?.id || events.at(-1).id;
  return { weekNo: key, round: key, po: p, now, wide, me: 'me', events, byId, wk: o.wk || null, P: o.P, odds: null, names, left: { missing: [], tb: false }, none: o.wk ? null : { title: `${theWeek(key)} isn't open yet`, text: 'Soon.' }, order: [], hero, out: !!playoffOut(p, 'me'),
    head: playoffStatus(p, { me: 'me', names, call, key, heroId: tab === 'grid' ? null : hero }) };
}

test('totals, places and what can still be reached match a separate count, at every moment', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const all = league(seed);
    for (const now of Object.values(MOMENTS)) {
      const p = po(all, now);
      for (const r of p.rows) {
        assert.equal(r.total, right(all, r.uid, now));
        assert.ok(r.max >= r.total && r.max <= 13);
        const known = ROUNDS.every(({ key }) => p.rounds[key]?.wk.anyLocked);
        if (known) assert.equal(r.max, r.total + real.P4.filter(e => at(e, now).state !== 'post' && all[r.uid].P4.picks[e.id]).length);
      }
      if (now === MOMENTS.over) {
        const rounds = ROUNDS.map(({ key }) => ({ key, week: plans[key], entries: uids.map(u => all[u][key]), events: new Map(real[key].map(e => [e.id, e])) }));
        assert.deepEqual([...p.winners].sort(), playoffResult({ rounds, active: uids, prize: 100 }).winners);      // the screens and the money agree
      } else assert.deepEqual([p.final, p.winners], [false, []]);
    }
  }
});

test('"out" is only said when no way of finishing the games could save them, and always when one person is out of reach', () => {
  let outs = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const all = league(seed), now = MOMENTS['round 3'], p = po(all, now), open = [...real.P3];
    for (const u of uids) {
      const out = playoffOut(p, u);
      // Every way the two games can end; the Super Bowl isn't open, so it could be right for them and wrong for everyone else.
      let saved = false, perRival = Object.fromEntries(uids.map(s => [s, false]));
      for (let bits = 0; bits < 4; bits++) {
        const ends = open.map((e, i) => (bits >> i & 1 ? e.away.abbr : e.home.abbr));
        const tot = v => right(all, v, now) + open.filter((e, i) => all[v].P3.picks[e.id] === ends[i]).length, mine = tot(u) + 1;
        if (uids.every(s => mine >= tot(s))) saved = true;
        for (const s of uids) if (mine >= tot(s)) perRival[s] = true;
      }
      if (out) { outs++; assert.ok(!saved); }
      assert.equal(!!out, Object.values(perRival).includes(false));
    }
  }
  assert.ok(outs > 5);
});

test('every playoff page draws at every moment, phone and computer, with nothing undefined in it', () => {
  for (const seed of [3, 4, 5]) for (const [name, now] of Object.entries(MOMENTS)) for (const { key } of ROUNDS) for (const wide of [false, true]) {
    const p = po(league(seed), now), live = liveHtml(model(p, key, now, wide, 'live')), lg = model(p, key, now, wide, 'grid');
    const html = [live.view, live.panel, leagueHtml(lg), ...uids.map(u => playerHtml(lg, u))].join('');
    assert.ok(!/undefined|NaN|\[object|>null</.test(html), `${name} ${key}: ${/.{30}(undefined|NaN|\[object|>null<).{20}/.exec(html)?.[0]}`);
    assert.ok(!/week/i.test(html.replace(/class="[^"]*"/g, '').replace(/data-\w+="[^"]*"/g, '')), `${name} ${key}: ${/.{30}week.{20}/i.exec(html.replace(/class="[^"]*"/g, ''))?.[0]}`);
  }
});

test('before a round locks, nobody else\'s pick is anywhere on the page', () => {
  const now = MOMENTS.before, all = league(7), p = po(all, now);
  for (const u of ['a', 'b', 'c', 'd']) assert.ok(Object.values(p.rounds.P1.wk.picks[u]).every(v => v === 'HIDDEN'));
});

test('what the top of the page says', () => {
  const pick = (u, n, sb = 40) => Object.fromEntries(ROUNDS.map(({ key }) => [key, { uid: u, tiebreak: key === 'P4' ? sb : null, mgr: null, picks: Object.fromEntries(real[key].map((e, i) => [e.id, i < (n[key] || 0) ? (won(e) === e.away.abbr ? e.home.abbr : e.away.abbr) : won(e)])) }]));
  const lg = { me: pick('me', { P1: 1 }), a: pick('a', {}), b: pick('b', { P1: 3 }), c: pick('c', { P1: 6 }), d: pick('d', { P1: 6, P2: 4 }) };
  const say = (now, key, who = 'me', heroId = null) => playoffStatus(po(lg, now), { me: who, names, call, key, heroId });
  assert.deepEqual(say(MOMENTS.locked, 'P1'), { head: "You're in with 4 others.", place: 'No results yet. Most right over all four rounds wins.' });
  assert.deepEqual(say(MOMENTS.between, 'P2'), { head: "You're 2nd of 5 in the playoffs.", place: '5 right, 1 behind Ann. You can still reach 12.' });
  assert.equal(say(MOMENTS['super bowl'], 'P4').head, "You can't win the playoffs from here.");
  assert.deepEqual(say(MOMENTS.over, 'P4'), { head: 'Ann Archer won the playoffs with 13 right.', place: 'You finished 2nd of 5 with 12 right.' });
  assert.equal(say(MOMENTS.over, 'P4', 'a').head, 'You won the playoffs.');
  lg.me = pick('me', {}, 42); assert.equal(say(MOMENTS.over, 'P4').place, '13 right. You were closest to the Super Bowl total.');
  lg.a = pick('a', {}, 42); assert.equal(say(MOMENTS.over, 'P4').head, 'You split the playoffs with Ann.');
  assert.match(wonHtml(model(po(lg, MOMENTS.over), 'P4', MOMENTS.over, false, 'live')), /13 right out of 13/);
});

const pickModel = (key, now, over = {}) => ({ weekNo: key, now, week: plans[key], entry: () => ({ picks: {}, tiebreak: null, mgr: null }), events: new Map(real[key].map(e => [e.id, at(e, now)])), save: {}, reveal: {}, names: {}, meId: 'me', loser: null, copy: null, ...over });
test('Pick: one lock for the whole round, and a tiebreaker only in the Super Bowl', () => {
  const p1 = pickHtml(pickModel('P1', MOMENTS.before)), p4 = pickHtml(pickModel('P4', T('2026-01-27T12:00Z')));
  assert.match(p1, /Round 1 of 4/); assert.match(p1, /They all lock at the first kickoff, Saturday at/); assert.ok(!/Tiebreaker|Loser pool/.test(p1));
  assert.match(p4, /guess the total points/); assert.match(p4, /Tiebreaker/); assert.match(p4, /Sunday, Feb 8/);          // two weeks ahead: "Sunday" alone would mislead
  assert.match(barHtml(pickModel('P1', MOMENTS.before)), /6 to pick/);
  const done = pickModel('P1', MOMENTS.before, { entry: () => ({ picks: Object.fromEntries(real.P1.map(e => [e.id, e.home.abbr])), tiebreak: null, mgr: null }) });
  assert.match(panelHtml(done), /Your picks are saved/); assert.ok(!/tiebreaker/i.test(panelHtml(done)));
});
test('Pick: a round that isn\'t open says what each person needs', () => {
  const show = (key, notOpen, now = MOMENTS.before) => pickHtml(pickModel(key, now, { week: null, notOpen }));
  assert.match(show('P2', { manager: false }), /The divisional round isn(&#39;|')t open yet/);
  assert.match(show('P2', { manager: true, plan: planRound('P2', real.notSetYet) }), /can(&#39;|')t open yet/);
  const open = show('P1', { manager: true, plan: plans.P1 });
  assert.match(open, /Open the wild card round/); assert.ok(!/Loser pool/.test(open));
});

test('names and order', () => {
  assert.deepEqual(['P1', 'P3', 'P4', 5].map(sayWeek), ['the wild card round', 'the conference championship round', 'the Super Bowl', 'week 5']);
  assert.deepEqual([theWeek('P4'), theWeek(5), weekName('P2'), weekTitle('P3')], ['The Super Bowl', 'Week 5', 'Divisional round', 'Conference']);
  assert.ok(weekOrder(18) < weekOrder('P1') && weekOrder('P1') < weekOrder('P4'));
  assert.deepEqual([parseWeek('P2'), parseWeek('12')], ['P2', 12]);
});
test('which round ESPN is on: the Super Bowl is its week 4 or 5, and stays up in the off-season', () => {
  assert.deepEqual([[3, 1], [3, 3], [3, 4], [3, 5], [4, 1], [2, 18], [1, 3]].map(([seasonType, week]) => roundNow({ seasonType, week })), ['P1', 'P3', 'P4', 'P4', 'P4', null, null]);
});
test('finds the Super Bowl whichever week ESPN files it under, and never the Pro Bowl', async () => {
  const game = (id, a, h) => ({ id, date: '2027-02-14T23:30Z', competitions: [{ competitors: [{ homeAway: 'away', team: { abbreviation: a } }, { homeAway: 'home', team: { abbreviation: h } }], status: { type: { state: 'pre' } } }] });
  const run = async feed => { const asked = []; globalThis.fetch = async u => { const w = new URL(u).searchParams.get('week'); asked.push(w); return { ok: true, json: async () => ({ season: { year: 2026, type: 3 }, events: feed[w] || [] }) }; }; return [(await fetchWeek(2026, 'P4')).events.map(e => e.id), asked]; };
  assert.deepEqual((await run({ 4: [game('pro', 'AFC', 'NFC')], 5: [game('sb', 'KC', 'SF')] }))[0], ['sb']);
  assert.deepEqual((await run({ 4: [game('sb', 'KC', 'SF')] }))[0], ['sb']);
  assert.deepEqual((await run({ 4: [game('pro', 'AFC', 'NFC')] }))[0], []);
  assert.ok(normScoreboard);
});
