// The new shell: which tab opens, what the Pick tab says, what's kept on the device, and the file list in index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.localStorage = new Proxy({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
globalThis.addEventListener = () => {};
globalThis.document = { documentElement: { dataset: {} }, addEventListener: () => {}, getElementById: () => null };

const { todo, openingTab } = await import('../../js/moment.js');
const { pickHtml, panelHtml, barHtml, rowHtml, lockText, gameSheetHtml } = await import('../../js/pickview.js');
const { keep, lastKept, plainMe, plainWeek, plainMine, wipe } = await import('../../js/keep.js');
const { textOn, luminance, teamStyle } = await import('../../js/look.js');
const { stamped } = await import('../../tools/stamp.mjs');

const THU = Date.parse('2027-09-10T00:20:00Z'), SUN = Date.parse('2027-09-12T17:00:00Z');
const week = {
  season: 2027, week: 1,
  games: [
    { id: 'g1', order: 0, group: 'thu', kickoff: new Date(THU).toISOString(), away: 'BUF', home: 'KC', awayName: 'Bills', homeName: 'Chiefs' },
    { id: 'g2', order: 1, group: 'sun', kickoff: new Date(SUN).toISOString(), away: 'GB', home: 'CHI', awayName: 'Packers', homeName: '<b>Bears</b>' },
  ],
  groups: { thu: { lockAtMs: THU, games: ['g1'], label: 'Thu' }, sun: { lockAtMs: SUN, games: ['g2'], label: 'Sun' } }, tiebreakGameId: 'g2', tiebreakGroup: 'sun',
};
const entries = o => g => o[g] || { picks: {}, tiebreak: null, mgr: null };
const all = entries({ thu: { picks: { g1: 'KC' } }, sun: { picks: { g2: 'GB' }, tiebreak: 40 } });
const ev = (id, state, a = null, h = null) => ({ id, state, completed: state === 'post', detail: '', period: 2, displayClock: '3:10', away: { abbr: week.games.find(g => g.id === id).away, score: a, color: '#00338d' }, home: { abbr: week.games.find(g => g.id === id).home, score: h, color: '#e31837' } });
const model = (over = {}) => ({ weekNo: 1, now: THU - 1000, week, entry: all, events: new Map(), save: {}, names: {}, reveal: {}, ...over });

test('what is left: open games only, then the tiebreaker, with the lock that matters', () => {
  assert.deepEqual([todo(week, entries({}), THU - 1).missing.length, todo(week, entries({}), THU - 1).next], [2, THU]);
  const after = todo(week, entries({}), THU);
  assert.deepEqual([after.missing.map(g => g.id), after.tb, after.next], [['g2'], true, SUN]);
  assert.deepEqual(todo(week, all, THU - 1), { missing: [], tb: false, next: null });
  assert.equal(todo(week, entries({}), SUN).next, null);
});
test('opening tab: Pick while something is missing, Live during the week, League when every game is over', () => {
  const at = (entryOf, events, now) => openingTab({ week, entryOf, events, now });
  assert.equal(at(entries({}), [], THU - 1), 'pick');
  assert.equal(at(all, [ev('g1', 'pre'), ev('g2', 'pre')], THU - 1), 'live');
  assert.equal(at(entries({}), [ev('g1', 'in'), ev('g2', 'pre')], THU + 1), 'pick');          // Sunday still to pick
  assert.equal(at(entries({}), [ev('g1', 'post'), ev('g2', 'in')], SUN + 1), 'live');         // nothing left they can do
  assert.equal(at(all, [ev('g1', 'post'), ev('g2', 'post')], SUN + 1), 'grid');
  assert.equal(openingTab({ week: null }), 'pick');
});
test('a locked game has no team buttons; an open one has two', () => {
  const locked = rowHtml(model({ now: THU }), week.games[0]), open = rowHtml(model(), week.games[0]);
  assert.equal((locked.match(/data-t=/g) || []).length, 0);
  assert.equal((open.match(/data-t=/g) || []).length, 2);
  assert.match(open, /aria-pressed="true"[^>]*aria-label="Chiefs"/);
});
test('right, wrong, tie, no pick and save problems are said in words', () => {
  const at = (a, h, over = {}) => rowHtml(model({ now: SUN, events: new Map([['g1', ev('g1', 'post', a, h)]]), ...over }), week.games[0]);
  assert.match(at(10, 20), /Right/); assert.match(at(20, 10), /Lost/); assert.match(at(20, 20), /Tie, no point/);
  assert.match(at(20, 10, { entry: entries({}) }), /No pick/);
  assert.match(rowHtml(model({ save: { g1: 'failed' } }), week.games[0]), /Not saved/);
  assert.match(rowHtml(model({ save: { g1: 'waiting' } }), week.games[0]), /Not saved yet/);
});
test('the panel never says All in while something is unsaved', () => {
  assert.match(panelHtml(model()), /All in/);
  for (const s of ['failed', 'waiting']) assert.ok(!/All in/.test(panelHtml(model({ save: { g1: s } }))));
});
test('names from the league or the feed are always escaped', () => {
  const m = model({ now: SUN, reveal: { sun: [{ uid: 'x', picks: { g2: 'GB' } }] }, names: { x: '<img src=x>' }, copy: { leagues: [['l', '<i>L</i>']] } });
  const html = pickHtml(m) + gameSheetHtml(m, 'g2') + pickHtml(model({ entry: entries({}), copy: m.copy }));
  assert.ok(!/<b>Bears|<img src=x>|<i>L/.test(html));
});
test('the bar counts down, then asks for the tiebreaker, then goes', () => {
  assert.match(barHtml(model({ entry: entries({}) })), /2 to pick/);
  assert.match(barHtml(model({ entry: entries({ thu: { picks: { g1: 'KC' } }, sun: { picks: { g2: 'GB' }, tiebreak: null } }) })), /Tiebreaker left/);
  assert.equal(barHtml(model()), '');
  assert.equal(lockText(THU, THU - 42 * 60e3), 'Locks in 42 min');
});
test('kept on the device: no email, and wiped completely', () => {
  store.set('other', '1'); store.set('cc.reveal3.lg.2027-01.thu', '{}'); store.set('cc.results1.lg.2027', '{}');
  const me = { uid: 'u1', name: 'Pat', email: 'pat@example.test', role: 'player', league: { id: 'lg', name: 'L' }, leagues: { lg: 'L' } };
  keep(me, { me: plainMe(me), week: plainWeek({ ...week, openedBy: 'boss' }), mine: plainMine({ thu: { picks: { g1: 'KC' }, tiebreak: null, mgr: null } }) });
  keep(me, { board: { events: [] } });
  assert.equal(lastKept().mine.thu.picks.g1, 'KC');
  assert.ok(lastKept().board && lastKept().week.groups.thu.lockAtMs === THU);
  assert.ok(![...store.values()].some(v => v.includes('example.test') || v.includes('boss')));
  wipe();
  assert.deepEqual([...store.keys()], ['other']);
});
test('text on a team color always reads (4.5 to 1)', () => {
  for (const c of ['#000000', '#a40227', '#fb4f14', '#d3bc8d', '#4495d2', '#0085ca', '#008e97', '#0076b6', '#ffffff']) {
    const a = luminance(c), b = luminance(textOn(c)), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    assert.ok(r >= 4.5, `${c} ${r.toFixed(2)}`);
  }
  assert.match(teamStyle('url(x)'), /#3a3a3a/);
});
test('index.html lists every js file and matches the files (if this fails: npm run stamp)', () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), s = stamped();
  for (const f of s.js) assert.ok(page.includes(`./${f}?v=`), f);
  assert.equal(page, s.html.replace(/\r\n/g, '\n'));
});
