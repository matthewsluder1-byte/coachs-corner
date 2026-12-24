// Security-rules tests for Phase 3 (manager view). Run with: npm run test:rules
// "thu" locked an hour ago; "sat" and "sun" lock in an hour.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, writeBatch, arrayUnion, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const WID = '2027-01';
let env, PAST, OPEN, n = 0;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-cc-manager',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  PAST = Timestamp.fromMillis(Date.now() - 3600e3);
  OPEN = Timestamp.fromMillis(Date.now() + 3600e3);
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    const people = { admin: ['admin', 'active'], mgr: ['manager', 'active'], p1: ['player', 'active'], p2: ['player', 'active'], pend: ['player', 'pending'], gone: ['player', 'removed'] };
    for (const [uid, [role, status]] of Object.entries(people)) {
      await setDoc(doc(db, 'leagues/L1/members', uid), { name: `${uid} Name`, email: `${uid}@test.com`, role, status, inviteCode: '', createdAt: new Date() });
    }
    await setDoc(doc(db, 'leagues/L1/weeks', WID), {
      season: 2027, week: 1, seasonType: 2,
      games: [{ id: 'g1', group: 'thu' }, { id: 'g2', group: 'sun' }, { id: 'g3', group: 'sun' }, { id: 'g4', group: 'sat' }],
      groups: {
        thu: { lockAt: PAST, games: ['g1'], label: 'Thursday' },
        sat: { lockAt: OPEN, games: ['g4'], label: 'Saturday' },
        sun: { lockAt: OPEN, games: ['g2', 'g3'], label: 'Sunday' },
      },
      tiebreakGameId: 'g3', tiebreakGroup: 'sun', openedBy: 'mgr', openedAt: new Date(), updatedAt: new Date(),
    });
  });
});

const as = uid => uid ? env.authenticatedContext(uid, { email: `${uid}@test.com` }).firestore() : env.unauthenticatedContext().firestore();
const lockOf = g => (g === 'thu' ? PAST : OPEN);
const E = (db, id) => doc(db, 'leagues/L1/weeks', WID, 'entries', id);
const ST = (db, id) => doc(db, 'leagues/L1/weeks', WID, 'status', id);

/** A player's own save, as the app does it. */
function own(uid, group, picks, { tiebreak = null, mgr, status = {} } = {}) {
  const db = as(uid), id = `${uid}_${group}`, b = writeBatch(db);
  b.set(E(db, id), { uid, group, lockAt: lockOf(group), picks, tiebreak, updatedAt: serverTimestamp(), ...(mgr ? { mgr } : {}) });
  b.set(ST(db, id), { uid, group, games: Object.keys(picks), tiebreak: tiebreak != null, updatedAt: serverTimestamp(), ...status });
  return b.commit();
}

/** A manager's save for someone else, as the app does it. The options leave out or change one piece. */
function setFor(by, uid, group, picks, { tiebreak = null, mark = {}, noMark = false, noLog = false, log = {}, lockAt } = {}) {
  const db = as(by), id = `${uid}_${group}`, aid = `a${++n}`, b = writeBatch(db);
  b.set(E(db, id), {
    uid, group, lockAt: lockAt ?? lockOf(group), picks, updatedAt: serverTimestamp(),
    ...(tiebreak != null ? { tiebreak } : {}),
    ...(noMark ? {} : { mgr: { by, at: serverTimestamp(), audit: aid, picks, ...(tiebreak != null ? { tiebreak } : {}), ...mark } }),
  }, { merge: true });
  b.set(ST(db, id), { uid, group, games: arrayUnion(...Object.keys(picks)), ...(tiebreak != null ? { tiebreak: true } : {}), updatedAt: serverTimestamp() }, { merge: true });
  if (!noLog) b.set(doc(db, 'leagues/L1/audit', aid), { action: 'setPicks', by, at: serverTimestamp(), uid, wid: WID, group, entry: id, picks, tiebreak, ...log });
  return b.commit();
}

async function stored(id) {
  let e;
  await env.withSecurityRulesDisabled(async c => { e = (await getDoc(E(c.firestore(), id))).data(); });
  return e;
}

// ---------- status: who has picked, never what ----------
test('status: the manager and admin can see which games everyone has picked', async () => {
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF' }));
  await assertSucceeds(getDocs(collection(as('mgr'), 'leagues/L1/weeks', WID, 'status')));
  await assertSucceeds(getDocs(collection(as('admin'), 'leagues/L1/weeks', WID, 'status')));
});
test('status: it never contains a team', async () => {
  await assertFails(own('p1', 'sun', { g2: 'BUF' }, { status: { picks: { g2: 'BUF' } } }));
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF' }));
  const s = (await getDoc(ST(as('mgr'), 'p1_sun'))).data();
  assert.ok(!JSON.stringify(s).includes('BUF'));
});
test('status: the manager still cannot see the picks themselves before the lock', async () => {
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF' }));
  await assertFails(getDoc(E(as('mgr'), 'p1_sun')));
});
test('status: players see only their own', async () => {
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF' }));
  await assertSucceeds(getDoc(ST(as('p1'), 'p1_sun')));
  await assertFails(getDoc(ST(as('p2'), 'p1_sun')));
  await assertFails(getDocs(collection(as('p2'), 'leagues/L1/weeks', WID, 'status')));
});
test('status: it has to match the picks (no claiming games you did not pick)', async () => {
  await assertFails(own('p1', 'sun', { g2: 'BUF' }, { status: { games: ['g2', 'g3'] } }));
  await assertFails(own('p1', 'sun', { g2: 'BUF' }, { status: { games: [] } }));
  await assertFails(own('p1', 'sun', { g2: 'BUF' }, { status: { tiebreak: true } }));
});
test('status: picks cannot be saved without it, or it without picks', async () => {
  const db = as('p1');
  await assertFails(setDoc(E(db, 'p1_sun'), { uid: 'p1', group: 'sun', lockAt: OPEN, picks: { g2: 'BUF' }, tiebreak: null, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(ST(db, 'p1_sun'), { uid: 'p1', group: 'sun', games: ['g2'], tiebreak: false, updatedAt: serverTimestamp() }));
});

// ---------- manager sets picks ----------
test('manager: can set picks for a player who has none', async () => {
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g2: 'BUF', g3: 'DAL' }, { tiebreak: 44 }));
  await assertSucceeds(setFor('admin', 'p2', 'sat', { g4: 'LV' }));
});
test('manager: adding a pick keeps the player\'s other picks and tiebreaker', async () => {
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF' }, { tiebreak: 51 }));
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g3: 'DAL' }));
  const e = await stored('p1_sun');
  assert.deepEqual(e.picks, { g2: 'BUF', g3: 'DAL' });
  assert.equal(e.tiebreak, 51);
  assert.deepEqual(e.mgr.picks, { g3: 'DAL' });
});
test('manager: a tiebreaker-only change keeps the picks, and a later pick keeps the tiebreaker mark', async () => {
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF' }));
  const change = (aid, picks, tb) => {
    const db = as('mgr'), b = writeBatch(db), games = Object.keys(picks), t = tb != null ? { tiebreak: true } : {};
    b.set(E(db, 'p1_sun'), { uid: 'p1', group: 'sun', lockAt: OPEN, ...(games.length ? { picks } : {}), updatedAt: serverTimestamp(), ...(tb != null ? { tiebreak: tb } : {}),
      mgr: { by: 'mgr', at: serverTimestamp(), audit: aid, ...(games.length ? { picks } : {}), ...(tb != null ? { tiebreak: tb } : {}) } }, { merge: true });
    b.set(ST(db, 'p1_sun'), { uid: 'p1', group: 'sun', games: arrayUnion(...games), updatedAt: serverTimestamp(), ...t }, { merge: true });
    b.set(doc(db, 'leagues/L1/audit', aid), { action: 'setPicks', by: 'mgr', at: serverTimestamp(), uid: 'p1', wid: WID, group: 'sun', entry: 'p1_sun', picks, tiebreak: tb });
    return b.commit();
  };
  await assertSucceeds(change('t1', {}, 44));
  await assertSucceeds(change('t2', { g3: 'DAL' }, null));
  const e = await stored('p1_sun');
  assert.deepEqual(e.picks, { g2: 'BUF', g3: 'DAL' });
  assert.equal(e.tiebreak, 44);
  assert.deepEqual([e.mgr.tiebreak, e.mgr.picks], [44, { g3: 'DAL' }]);
});
test('manager: a second change keeps the first mark', async () => {
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g3: 'DAL' }, { mark: { picks: { g2: 'NYJ', g3: 'DAL' } } }));
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g3: 'DAL' }));
  assert.deepEqual((await stored('p1_sun')).mgr.picks, { g2: 'BUF', g3: 'DAL' });
});
test('manager: refused after the lock', async () => {
  await assertFails(setFor('mgr', 'p1', 'thu', { g1: 'KC' }));
  await assertFails(setFor('mgr', 'p1', 'thu', { g1: 'KC' }, { lockAt: OPEN }));
  await assertFails(setFor('admin', 'p1', 'thu', { g1: 'KC' }));
});
test('manager: refused without the "set by manager" mark', async () => {
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { noMark: true }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { mark: { picks: {} } }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { mark: { picks: { g2: 'NYJ' } } }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { tiebreak: 44, mark: { tiebreak: 45 } }));
});
test('manager: refused without a log entry', async () => {
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { noLog: true }));
});
test('manager: the log has to say what really changed', async () => {
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { log: { picks: { g2: 'NYJ' } } }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF', g3: 'DAL' }, { log: { picks: { g2: 'BUF' } } }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { log: { uid: 'p2' } }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { tiebreak: 44, log: { tiebreak: null } }));
});
test('manager: changing an existing pick or tiebreaker without logging it is refused', async () => {
  await assertSucceeds(own('p1', 'sun', { g2: 'BUF', g3: 'PHI' }, { tiebreak: 51 }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'NYJ', g3: 'DAL' }, { log: { picks: { g2: 'NYJ' } } }));
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'NYJ' }, { tiebreak: 40, log: { tiebreak: null } }));
});
test('manager: cannot sign the change as someone else', async () => {
  await assertFails(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }, { mark: { by: 'admin' }, log: { by: 'admin' } }));
});
test('manager: cannot set picks for pending or removed people', async () => {
  await assertFails(setFor('mgr', 'pend', 'sun', { g2: 'BUF' }));
  await assertFails(setFor('mgr', 'gone', 'sun', { g2: 'BUF' }));
});
test('manager: players cannot set picks for each other', async () => {
  await assertFails(setFor('p2', 'p1', 'sun', { g2: 'BUF' }));
});

// ---------- the mark stays ----------
test('mark: the player sees it before the lock, and can still change the pick', async () => {
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }));
  const mgr = (await getDoc(E(as('p1'), 'p1_sun'))).data().mgr;
  assert.equal(mgr.by, 'mgr');
  await assertSucceeds(own('p1', 'sun', { g2: 'NYJ', g3: 'DAL' }, { mgr }));
});
test('mark: the player cannot remove, change or invent it', async () => {
  await assertFails(own('p2', 'sun', { g2: 'BUF' }, { mgr: { by: 'mgr', at: Timestamp.now(), audit: 'x', picks: { g2: 'BUF' } } }));
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }));
  const mgr = (await getDoc(E(as('p1'), 'p1_sun'))).data().mgr;
  await assertFails(own('p1', 'sun', { g2: 'BUF' }));
  await assertFails(own('p1', 'sun', { g2: 'BUF' }, { mgr: { ...mgr, picks: {} } }));
});

// ---------- log ----------
test('log: only the manager and admin can read it', async () => {
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }));
  await assertSucceeds(getDocs(query(collection(as('admin'), 'leagues/L1/audit'), where('wid', '==', WID))));
  await assertSucceeds(getDocs(query(collection(as('mgr'), 'leagues/L1/audit'), where('wid', '==', WID))));
  await assertFails(getDocs(query(collection(as('p1'), 'leagues/L1/audit'), where('wid', '==', WID))));
});
test('log: nobody can edit, delete or fake an entry', async () => {
  await assertSucceeds(setFor('mgr', 'p1', 'sun', { g2: 'BUF' }));
  const id = `a${n}`;
  await assertFails(updateDoc(doc(as('mgr'), 'leagues/L1/audit', id), { picks: {} }));
  await assertFails(deleteDoc(doc(as('admin'), 'leagues/L1/audit', id)));
  await assertFails(setDoc(doc(as('mgr'), 'leagues/L1/audit', 'fake'), { action: 'setPicks', by: 'mgr', at: serverTimestamp(), uid: 'p1', wid: WID, group: 'sun', entry: 'p1_sun', picks: { g3: 'DAL' }, tiebreak: null }));
});
