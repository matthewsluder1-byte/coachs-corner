// Every state of the loser pool, with made-up people, for tests/ui.html and the unit tests.
import { loserCard, loserChoose, loserStandings } from '../js/loserview.js';
import { loserStanding } from '../js/loser.js';
import { barHtml } from '../js/pickview.js';
import { sheetHtml } from '../js/ui.js';

export const NOW = Date.parse('2027-09-23T15:20:00Z'), H = 3600e3;
const T = { BUF: ['Bills', '#00338d', '2-0'], KC: ['Chiefs', '#e31837', '1-1'], WSH: ['Commanders', '#5a1414', '0-2'], TB: ['Buccaneers', '#bd1c36', '1-1'], NO: ['Saints', '#d3bc8d', '0-2'], TEN: ['Titans', '#4495d2', '0-2'] };
export const games = [['BUF', 'KC'], ['WSH', 'TB'], ['NO', 'TEN']].map(([a, h], i) => ({ id: String(i), order: i, group: 'a', kickoff: new Date(NOW + 9 * H).toISOString(), away: a, home: h, awayName: T[a][0], homeName: T[h][0] }));
const events = new Map(games.map(g => [g.id, { id: g.id, away: { color: T[g.away][1], record: T[g.away][2] }, home: { color: T[g.home][1], record: T[g.home][2] }, line: g.id === '2' ? null : { favorite: g.home, spread: 3.5 } }]));
export const names = { me: 'Pat Player', b: 'Ann Archer', c: 'Bartholomew Featherstonehaugh-Montgomery', d: 'Cy <b>Cole</b>', e: 'Di Dunn' };
const uids = Object.keys(names), out = { NYJ: 'lost', CLE: 'lost', LV: 'lost', DAL: 'won', DET: 'tie', NO: 'lost', TEN: 'won', WSH: null };
const wk = (week, picks) => ({ week, locked: true, picks, out });
const W1 = wk(1, { me: 'NYJ', b: 'CLE', c: 'NYJ', d: 'DAL', e: 'LV' }), W2 = wk(2, { me: 'CLE', b: 'LV', c: 'DET' });
export const at = (weeks, over = {}) => ({ now: NOW, weekNo: 3, games, events, lockAtMs: NOW + 9 * H, pick: '', save: '', mgr: false, standing: loserStanding({ uids, weeks }), used: { '2027-01': 'NYJ', '2027-02': 'CLE' }, names, me: 'me', err: '', ...over });
const locked = { lockAtMs: NOW - H }, card = (...a) => loserCard(at(...a)), sheet = (t, h) => `<div class="sheetbox">${sheetHtml(t, h)}</div>`;
const everyone = weeks => loserStandings({ standing: loserStanding({ uids, weeks }), names, me: 'me' });

export const cases = [
  ['Loser pool: no pick yet', card([W1, W2])], ['Loser pool: picked', card([W1, W2], { pick: 'WSH' })], ['Loser pool: set by the manager', card([W1, W2], { pick: 'NO', mgr: true })],
  ['Loser pool: not saved', card([W1, W2], { pick: 'NO', save: 'failed' })], ['Loser pool: loading, and failed', card([], { standing: null }) + card([], { standing: null, err: "The loser pool didn't load. It tries again by itself." })],
  ['Loser pool: everyone is back in', card([W1, wk(2, { me: 'DAL', b: 'DET' })])],
  ['Loser pool: locked, still playing', card([W1, W2, wk(3, { me: 'WSH', b: 'NO' })], { ...locked, pick: 'WSH' })],
  ['Loser pool: they lost', card([W1, W2, wk(3, { me: 'NO', b: 'NO' })], { ...locked, pick: 'NO' })],
  ['Loser pool: they won, others still playing', card([W1, W2, wk(3, { me: 'TEN', b: 'WSH' })], { ...locked, pick: 'TEN' })],
  ['Loser pool: locked with no pick', card([W1, W2, wk(3, { b: 'NO' })], locked)],
  ['Loser pool: out since week 1', card([wk(1, { me: 'DAL', b: 'CLE', c: 'NYJ' }), wk(2, { b: 'LV', c: 'CLE' })])],
  ['Loser pool: won, this week and before', card([W1, W2, wk(3, { me: 'NO', b: 'TEN' })], { ...locked, pick: 'NO' }) + card([W1, wk(2, { me: 'CLE', b: 'DAL', c: 'DET' })])],
  ['Bar: loser pick', barHtml({ week: { games: [], groups: {} }, now: NOW, loser: at([W1, W2]) }) + barHtml({ week: { games, groups: { a: { lockAtMs: NOW + 9 * H } } }, entry: () => ({ picks: {} }), now: NOW, loser: at([W1, W2]) })],
  ['Choosing a team', sheet('Who will lose?', loserChoose(at([W1, W2], { pick: 'NO' }), { BUF: 1, WSH: 2 }))],
  ['Everyone in the loser pool', sheet('Loser pool', everyone([W1, W2, wk(3, { me: 'WSH', b: 'NO' })]))],
  ['Loser pool over', sheet('Loser pool', everyone([W1, wk(2, { me: 'DAL', b: 'DET', c: 'TEN', e: 'DAL' }), wk(3, { me: 'NO', b: 'TEN' })]))],
];
