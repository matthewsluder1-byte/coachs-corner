import { test, eq, ok } from './harness.js';
import { scorePlayers, lockTime, gameResult, tiebreakerGameId } from '../js/scoring.js';
import { normScoreboard, parseLine } from '../js/espn.js';

const board = normScoreboard(await (await fetch('fixtures/scoreboard-2026-w10.json')).json());
const evs = new Map(board.events.map(e => [e.id, e]));
const games = board.events.map((e, order) => ({ id: e.id, order, kickoff: e.date, away: e.away.abbr, home: e.home.abbr }));
const tnf = games.find(g => g.away === 'WSH' && g.home === 'NYG').id;
const all = team => Object.fromEntries(games.map(g => [g.id, team(g)]));
const week = { games, picks: { a: { ...all(g => g.home), [tnf]: 'WSH' }, b: all(g => g.home), c: { ...all(() => 'NONE'), [tnf]: 'WSH' } } };
const sat = Date.parse('2026-11-14T20:00:00Z'), tue = Date.parse('2026-11-18T12:00:00Z');
const row = (w, e, at, pid) => { const s = scorePlayers(w, e, at).find(r => r.pid === pid); return [s.correct, s.max]; };

// ---------- scoring ----------
test('Thursday final in the feed: WSH beat NYG', () => eq(gameResult(evs.get(tnf)), 'WSH'));
test('Saturday: right on Thursday can still get all 14; wrong tops out at 13', () => {
  eq([row(week, evs, sat, 'a'), row(week, evs, sat, 'b')], [[1, 14], [0, 13]]);
});
test('a missing pick can still be made before the lock, and is wrong after it', () => {
  eq([row(week, evs, sat, 'c'), row(week, evs, tue, 'c')], [[1, 14], [1, 1]]);
});
test('NFL tie counts for nobody', () => {
  const e = evs.get(tnf), tied = new Map(evs).set(tnf, { ...e, home: { ...e.home, score: e.away.score } });
  eq(gameResult(tied.get(tnf)), 'TIE');
  eq([row(week, tied, sat, 'a'), row(week, tied, sat, 'b')], [[0, 13], [0, 13]]);
});

// ---------- tiebreaker game ----------
test('tiebreaker = the only Monday game', () => eq(games.find(g => g.id === tiebreakerGameId(games)).home, 'BAL'));
test('tiebreaker with two Monday games = the second listed', () => {
  eq(tiebreakerGameId([
    { id: 'a', order: 0, kickoff: '2026-11-15T18:00Z' },
    { id: 'b', order: 1, kickoff: '2026-11-17T01:15Z' },   // Mon 8:15 PM ET
    { id: 'c', order: 2, kickoff: '2026-11-17T00:00Z' },   // Mon 7:00 PM ET, listed second
  ]), 'c');
});

// ---------- locks ----------
const lock = kickoff => new Date(lockTime({ kickoff })).toISOString();
test('Thursday game locks at kickoff', () => eq(lock('2026-11-13T01:15Z'), '2026-11-13T01:15:00.000Z'));
test('Sunday 1 PM ET game locks at noon Central Sunday (18:00 UTC in November)', () => eq(lock('2026-11-15T18:00Z'), '2026-11-15T18:00:00.000Z'));
test('Sunday 4:25 PM ET game also locks at noon Central', () => eq(lock('2026-11-15T21:25Z'), '2026-11-15T18:00:00.000Z'));
test('Monday game locks at noon Central Sunday', () => eq(lock('2026-11-17T01:15Z'), '2026-11-15T18:00:00.000Z'));
test('London 9:30 AM ET game locks at its kickoff', () => eq(lock('2026-11-15T14:30Z'), '2026-11-15T14:30:00.000Z'));
test('September (CDT) noon lock is 17:00 UTC', () => eq(lock('2026-09-13T20:25Z'), '2026-09-13T17:00:00.000Z'));

// ---------- ESPN feed ----------
test('line parsing', () => {
  eq(parseLine('DET -3', 49.5, 'DraftKings'), { favorite: 'DET', spread: 3, overUnder: 49.5, details: 'DET -3', provider: 'DraftKings' });
  eq(parseLine('EVEN', 44, '').spread, 0);
});
test('feed normalizes teams, lines and state', () => {
  eq(games.length, 14);
  const e = board.events.find(x => x.home.abbr === 'BAL');
  eq([e.away.abbr, e.state], ['LAC', 'pre']); eq(e.line.favorite, 'BAL'); eq(e.line.overUnder, 38.5);
  ok(board.events.every(x => x.id && x.date), 'ids and dates');
});
