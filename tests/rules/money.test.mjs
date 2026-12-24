// Security-rules tests for Phase 4 (money). Run with: npm run test:rules
// League L1: boss (manager), co (co-manager), p1, p2 players, gone (removed). League L2: other (manager).
// Week 2027-01 has locked; week 2027-02 has not.
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, writeBatch, increment, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-cc-money',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    const leagues = { L1: { boss: ['admin', 'active'], co: ['manager', 'active'], p1: ['player', 'active'], p2: ['player', 'active'], gone: ['player', 'removed'] }, L2: { other: ['admin', 'active'] } };
    for (const [lid, people] of Object.entries(leagues)) for (const [uid, [role, status]] of Object.entries(people)) {
      await setDoc(doc(db, 'leagues', lid, 'members', uid), { name: uid, email: `${uid}@test.com`, role, status });
    }
    for (const [wid, ms] of [['2027-01', -3600e3], ['2027-02', 3600e3]]) {
      await setDoc(doc(db, 'leagues/L1/weeks', wid), { games: [], tiebreakGroup: 'sun', groups: { sun: { lockAt: Timestamp.fromMillis(Date.now() + ms), games: [] } } });
    }
  });
});

const as = uid => env.authenticatedContext(uid, { email: `${uid}@test.com` }).firestore();
const L = (db, ...p) => doc(db, 'leagues/L1', ...p);
const now = () => serverTimestamp();
let n = 0;

const plan = { feeType: 'season', fee: 10000, weekly: 5000, prizeType: 'fixed', first: 60000, second: 30000, third: 10000 };
function setPlan(by, settings = plan, { noLog = false, logged = settings, extra = {} } = {}) {
  const db = as(by), id = `m${++n}`, b = writeBatch(db);
  b.set(L(db, 'money/2027'), { settings, by, at: now(), log: id, ...extra });
  if (!noLog) b.set(L(db, 'moneylog', id), { action: 'settings', season: 2027, by, at: now(), settings: logged });
  return b.commit();
}

function entry(by, uid, type, amount, { id = `e${++n}`, inBy, outBy, noPot = false, extra = {} } = {}) {
  const db = as(by), b = writeBatch(db);
  b.set(L(db, 'ledger', id), { uid, season: 2027, type, amount, note: '', by, at: now(), ...extra });
  if (!noPot) b.set(L(db, 'pot/2027'), { in: increment(inBy ?? (type === 'payment' ? amount : 0)), out: increment(outBy ?? (type === 'payout' ? amount : 0)), last: id }, { merge: true });
  return b.commit();
}

function result(by, rid, { shares = { p1: 5000 }, logged = shares, noLog = false, season = 2027 } = {}) {
  const db = as(by), id = `r${++n}`, b = writeBatch(db);
  b.set(L(db, 'results', rid), { season, week: rid.endsWith('season') ? 'season' : 1, players: { p1: { correct: 9, miss: 2 } }, winners: Object.keys(shares), total: 44, prize: 5000, shares, by, at: now(), log: id });
  if (!noLog) b.set(L(db, 'moneylog', id), { action: 'result', season: 2027, by, at: now(), rid, shares: logged });
  return b.commit();
}

// ---------- fee and prizes ----------
test('plan: managers set it; players see it but cannot change it', async () => {
  await assertSucceeds(setPlan('boss'));
  await assertSucceeds(setPlan('co', { ...plan, fee: 5000 }));
  await assertSucceeds(getDoc(L(as('p1'), 'money/2027')));
  await assertFails(setPlan('p1'));
  await assertFails(setPlan('other'));
  await assertFails(getDoc(L(as('other'), 'money/2027')));
  await assertFails(getDoc(L(as('gone'), 'money/2027')));
});
test('plan: every change needs a truthful log line', async () => {
  await assertFails(setPlan('boss', plan, { noLog: true }));
  await assertFails(setPlan('boss', plan, { logged: { ...plan, fee: 1 } }));
});
test('plan: payouts can be a set amount, for each player, or a percent, with money held for the playoffs and loser pool', async () => {
  const full = { ...plan, weeklyType: 'percent', weekly: 70, playoffsType: 'player', playoffs: 2000, loserType: 'fixed', loser: 5000, prizeType: 'player' };
  await assertSucceeds(setPlan('boss', full));
  await assertSucceeds(setPlan('boss', plan));                         // the older form still saves
  await assertFails(setPlan('p1', full));
  for (const bad of [{ weekly: 101 }, { weeklyType: 'share' }, { playoffs: -1 }, { loserType: 'percent' }, { loser: 1.5 }, { playoffsType: 3 }]) await assertFails(setPlan('boss', { ...full, ...bad }));
});
test('plan: only sensible values', async () => {
  for (const bad of [{ fee: -1 }, { fee: 10.5 }, { fee: '100' }, { feeType: 'daily' }, { prizeType: 'lottery' }, { prizeType: 'percent', first: 60, second: 30, third: 20 }]) await assertFails(setPlan('boss', { ...plan, ...bad }));
  await assertFails(setPlan('boss', { ...plan, extra: 1 }));
  await assertFails(setPlan('boss', plan, { extra: { note: 'x' } }));
  await assertSucceeds(setPlan('boss', { ...plan, prizeType: 'percent', first: 60, second: 30, third: 10 }));
});

// ---------- payments ----------
test('payments: managers record them and the pot moves by the same amount', async () => {
  await assertSucceeds(entry('boss', 'p1', 'payment', 5000));
  await assertSucceeds(entry('co', 'p2', 'payment', 2500));
  await assertSucceeds(entry('boss', 'p1', 'payout', 1000));
  await assertSucceeds(entry('boss', 'p1', 'adjust', -1500));
  const pot = (await getDoc(L(as('p1'), 'pot/2027'))).data();
  if (pot.in !== 7500 || pot.out !== 1000) throw new Error(JSON.stringify(pot));
});
test('payments: the pot cannot be changed without an entry, or by a different amount', async () => {
  await assertFails(entry('boss', 'p1', 'payment', 5000, { noPot: true }));
  await assertFails(entry('boss', 'p1', 'payment', 5000, { inBy: 4000 }));
  await assertFails(entry('boss', 'p1', 'adjust', 5000, { inBy: 5000 }));
  await assertSucceeds(entry('boss', 'p1', 'payment', 5000, { id: 'real' }));
  await assertFails(updateDoc(L(as('boss'), 'pot/2027'), { in: 1 }));
  await assertFails(setDoc(L(as('boss'), 'pot/2027'), { in: 10000, out: 0, last: 'real' }));
  await assertFails(deleteDoc(L(as('boss'), 'pot/2027')));
});
test('payments: players cannot record any, and other leagues\' managers cannot either', async () => {
  await assertFails(entry('p1', 'p1', 'payment', 5000));
  await assertFails(entry('other', 'p1', 'payment', 5000));
});
test('payments: only for members, with real types and amounts', async () => {
  await assertFails(entry('boss', 'stranger', 'payment', 5000));
  await assertFails(entry('boss', 'p1', 'gift', 5000));
  for (const amt of [0, -500, 10.5]) await assertFails(entry('boss', 'p1', 'payment', amt));
  await assertFails(entry('boss', 'p1', 'payment', 500, { extra: { by: 'co' } }));
  await assertFails(entry('boss', 'p1', 'payment', 500, { extra: { note: 'x'.repeat(201) } }));
});
test('payments: entries can never be edited or deleted', async () => {
  await assertSucceeds(entry('boss', 'p1', 'payment', 5000, { id: 'e' }));
  await assertFails(updateDoc(L(as('boss'), 'ledger/e'), { amount: 1 }));
  await assertFails(deleteDoc(L(as('boss'), 'ledger/e')));
});
test('undo: takes back exactly one entry, once', async () => {
  await assertSucceeds(entry('boss', 'p1', 'payment', 5000, { id: 'e' }));
  await assertFails(entry('boss', 'p1', 'payment', -4000, { id: 'undo_e', extra: { undoes: 'e' } }));
  await assertFails(entry('boss', 'p2', 'payment', -5000, { id: 'undo_e', extra: { undoes: 'e' } }));
  await assertFails(entry('boss', 'p1', 'payout', -5000, { id: 'undo_e', extra: { undoes: 'e' } }));
  await assertFails(entry('boss', 'p1', 'payment', -5000, { id: 'other', extra: { undoes: 'e' } }));
  await assertFails(entry('boss', 'p1', 'payment', -5000, { id: 'undo_x', extra: { undoes: 'x' } }));
  await assertSucceeds(entry('boss', 'p1', 'payment', -5000, { id: 'undo_e', extra: { undoes: 'e' } }));
  await assertFails(entry('boss', 'p1', 'payment', -5000, { id: 'undo_e', extra: { undoes: 'e' } }));
  await assertFails(entry('boss', 'p1', 'payment', 5000, { id: 'undo_undo_e', extra: { undoes: 'undo_e' } }));
});
test('privacy: a player sees only their own entries; managers see all', async () => {
  await assertSucceeds(entry('boss', 'p1', 'payment', 5000, { id: 'e1' }));
  await assertSucceeds(entry('boss', 'p2', 'payment', 5000, { id: 'e2' }));
  const led = db => collection(db, 'leagues/L1/ledger');
  await assertSucceeds(getDocs(query(led(as('p1')), where('uid', '==', 'p1'), where('season', '==', 2027))));
  await assertFails(getDoc(L(as('p1'), 'ledger/e2')));
  await assertFails(getDocs(led(as('p1'))));
  await assertFails(getDocs(query(led(as('p1')), where('uid', '==', 'p2'))));
  await assertSucceeds(getDocs(query(led(as('co')), where('season', '==', 2027))));
  await assertFails(getDocs(led(as('other'))));
});

// ---------- results ----------
test('results: managers save a week once it has locked; members see it', async () => {
  await assertSucceeds(result('boss', '2027-01'));
  await assertSucceeds(result('co', '2027-01', { shares: { p2: 5000 } }));
  await assertSucceeds(getDoc(L(as('p1'), 'results/2027-01')));
  await assertFails(getDoc(L(as('other'), 'results/2027-01')));
  await assertFails(result('p1', '2027-01'));
  await assertFails(deleteDoc(L(as('boss'), 'results/2027-01')));
});
test('results: not before the week locks, for a week never opened, or under a made-up name', async () => {
  await assertFails(result('boss', '2027-02'));
  await assertFails(result('boss', '2027-03'));
  await assertFails(result('boss', 'bonus'));
  await assertFails(result('boss', '2028-season'));
});
test('results: season prizes can be saved, and everything needs a truthful log line', async () => {
  await assertSucceeds(result('boss', '2027-season'));
  await assertFails(result('boss', '2027-01', { noLog: true }));
  await assertFails(result('boss', '2027-01', { logged: { p2: 5000 } }));
});
test('results: the playoff winner, only once the Super Bowl has locked', async () => {
  const sb = ms => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'leagues/L1/weeks/2027-P4'), { games: [], tiebreakGroup: 'x', groups: { x: { lockAt: Timestamp.fromMillis(Date.now() + ms), games: [] } } }));
  await assertFails(result('boss', '2027-playoffs'));                    // the Super Bowl was never opened
  await sb(3600e3);
  await assertFails(result('boss', '2027-playoffs'));
  await sb(-3600e3);
  await assertFails(result('p1', '2027-playoffs'));
  await assertFails(result('boss', '2027-playoffs', { noLog: true }));
  await assertFails(result('boss', '2027-playoffs', { logged: { p2: 5000 } }));
  await assertFails(result('boss', '2026-playoffs'));                    // another season's name
  await assertFails(result('boss', '2027-P4'));                          // a round has no result of its own
  await assertSucceeds(result('boss', '2027-playoffs'));
  await assertSucceeds(getDoc(L(as('p2'), 'results/2027-playoffs')));
  await assertFails(getDoc(L(as('other'), 'results/2027-playoffs')));
});
test('log: managers read it; nobody changes it or adds a line on its own', async () => {
  await assertSucceeds(setPlan('boss'));
  await assertSucceeds(getDocs(query(collection(as('co'), 'leagues/L1/moneylog'), where('season', '==', 2027))));
  await assertFails(getDocs(collection(as('p1'), 'leagues/L1/moneylog')));
  await assertFails(deleteDoc(L(as('boss'), 'moneylog', `m${n}`)));
  await assertFails(setDoc(L(as('boss'), 'moneylog/fake'), { action: 'settings', season: 2027, by: 'boss', at: now(), settings: plan }));
});
