// Security-rules tests for Phase 2 (picks and locks). Run with: npm run test:rules
// Locks are checked against the server's clock, so these weeks have one group that locked an hour ago
// ("past") and one that locks in an hour ("open").
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp, Timestamp, writeBatch,
} from 'firebase/firestore';

const WID = '2027-01';
let env, PAST, OPEN;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-cc-picks',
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
    await setDoc(doc(db, 'leagues/L1/info/roster'), { names: { admin: 'Admin Name', p1: 'Player One', p2: 'Player Two' } });
    await setDoc(doc(db, 'leagues/L1/weeks', WID), weekDoc());
    // Player 2 already picked both groups.
    await setDoc(doc(db, 'leagues/L1/weeks', WID, 'entries', 'p2_thu'), { uid: 'p2', group: 'thu', lockAt: PAST, picks: { g1: 'KC' }, tiebreak: null, updatedAt: new Date() });
    await setDoc(doc(db, 'leagues/L1/weeks', WID, 'entries', 'p2_sun'), { uid: 'p2', group: 'sun', lockAt: OPEN, picks: { g2: 'BUF', g3: 'DAL' }, tiebreak: 44, updatedAt: new Date() });
    // Player 1 picked the Thursday game before it locked.
    await setDoc(doc(db, 'leagues/L1/weeks', WID, 'entries', 'p1_thu'), { uid: 'p1', group: 'thu', lockAt: PAST, picks: { g1: 'BAL' }, tiebreak: null, updatedAt: new Date() });
  });
});

function weekDoc() {
  return {
    season: 2027, week: 1, seasonType: 2,
    games: [
      { id: 'g1', away: 'BAL', home: 'KC', group: 'thu' },
      { id: 'g2', away: 'NYJ', home: 'BUF', group: 'sun' },
      { id: 'g3', away: 'DAL', home: 'PHI', group: 'sun' },
      { id: 'g4', away: 'DEN', home: 'LV', group: 'sat' },
    ],
    groups: {
      thu: { lockAt: PAST, games: ['g1'], label: 'Thursday' },
      sat: { lockAt: OPEN, games: ['g4'], label: 'Saturday' },
      sun: { lockAt: OPEN, games: ['g2', 'g3'], label: 'Sunday' },
    },
    tiebreakGameId: 'g3', tiebreakGroup: 'sun', openedBy: 'mgr', openedAt: new Date(), updatedAt: new Date(),
  };
}

const as = uid => uid ? env.authenticatedContext(uid, { email: `${uid}@test.com` }).firestore() : env.unauthenticatedContext().firestore();
const entry = (uid, group, over = {}) => ({
  uid, group, lockAt: group === 'thu' ? PAST : OPEN,
  picks: group === 'thu' ? { g1: 'KC' } : { g2: 'BUF' }, tiebreak: null, updatedAt: serverTimestamp(), ...over,
});
/** Saves picks the way the app does: the entry and its status in one step. */
function save(uid, group, over = {}, id = `${uid}_${group}`) {
  const db = as(uid), e = entry(uid, group, over), b = writeBatch(db);
  b.set(doc(db, 'leagues/L1/weeks', WID, 'entries', id), e);
  b.set(doc(db, 'leagues/L1/weeks', WID, 'status', id), { uid: e.uid, group: e.group, games: Object.keys(e.picks), tiebreak: e.tiebreak != null, updatedAt: serverTimestamp() });
  return b.commit();
}

// ---------- making picks ----------
test('pick: you can save picks for games that have not locked', async () => {
  await assertSucceeds(save('p1', 'sun'));
});
test('pick: you can change them again before the lock', async () => {
  await assertSucceeds(save('p1', 'sun'));
  await assertSucceeds(save('p1', 'sun', { picks: { g2: 'NYJ', g3: 'PHI' } }));
});
test('pick: you can enter the Monday-total tiebreaker with the group that has that game', async () => {
  await assertSucceeds(save('p1', 'sun', { tiebreak: 47 }));
});
test('lock: after the lock, a new pick is refused', async () => {
  await assertFails(save('p1', 'thu', { picks: { g1: 'KC' } }));
});
test('lock: after the lock, changing an existing pick is refused', async () => {
  await assertFails(updateDoc(doc(as('p2'), 'leagues/L1/weeks', WID, 'entries', 'p2_thu'), { picks: { g1: 'BAL' }, updatedAt: serverTimestamp() }));
});
test('lock: you cannot fake a later lock time for a locked game', async () => {
  await assertFails(save('p1', 'thu', { lockAt: OPEN }));
});
test('lock: you cannot sneak a locked game into an open group', async () => {
  await assertFails(save('p1', 'sun', { picks: { g1: 'KC', g2: 'BUF' } }));
});
test('lock: you cannot invent a group', async () => {
  await assertFails(save('p1', 'late', { lockAt: OPEN, picks: { g1: 'KC' } }));
});
test('pick: the save time must be the server\'s, not one you choose', async () => {
  await assertFails(save('p1', 'sun', { updatedAt: Timestamp.fromMillis(Date.now() - 7200e3) }));
});
test('pick: you cannot save picks as someone else', async () => {
  await assertFails(save('p1', 'sun', {}, 'p2_sun'));
  await assertFails(setDoc(doc(as('p1'), 'leagues/L1/weeks', WID, 'entries', 'p1_sun'), entry('p2', 'sun')));
});
test('pick: you cannot overwrite another player\'s picks', async () => {
  await assertFails(updateDoc(doc(as('p1'), 'leagues/L1/weeks', WID, 'entries', 'p2_sun'), { picks: { g2: 'NYJ' }, updatedAt: serverTimestamp() }));
});
test('pick: the entry name must match you and the group', async () => {
  await assertFails(save('p1', 'sun', {}, 'p1_whatever'));
});
test('tiebreak: not allowed with a group that has no Monday game (even while it is open)', async () => {
  await assertSucceeds(save('p1', 'sat', { lockAt: OPEN, picks: { g4: 'LV' } }));
  await assertFails(save('p1', 'sat', { lockAt: OPEN, picks: { g4: 'LV' }, tiebreak: 40 }));
});
test('tiebreak: must be a whole number from 0 to 200', async () => {
  await assertFails(save('p1', 'sun', { tiebreak: 45.5 }));
  await assertFails(save('p1', 'sun', { tiebreak: 500 }));
  await assertFails(save('p1', 'sun', { tiebreak: -3 }));
  await assertFails(save('p1', 'sun', { tiebreak: '45' }));
});
test('pick: extra fields are refused', async () => {
  await assertFails(save('p1', 'sun', { bonus: 3 }));
});
test('pick: pending and removed members cannot pick', async () => {
  await assertFails(save('pend', 'sun'));
  await assertFails(save('gone', 'sun'));
});
test('pick: entries can never be deleted', async () => {
  await assertFails(deleteDoc(doc(as('p2'), 'leagues/L1/weeks', WID, 'entries', 'p2_sun')));
  await assertFails(deleteDoc(doc(as('admin'), 'leagues/L1/weeks', WID, 'entries', 'p2_sun')));
});

// ---------- hidden until the lock ----------
test('hidden: you can always see your own picks', async () => {
  await assertSucceeds(getDocs(query(collection(as('p2'), 'leagues/L1/weeks', WID, 'entries'), where('uid', '==', 'p2'))));
});
test('hidden: before the lock, nobody can see another player\'s picks', async () => {
  await assertFails(getDoc(doc(as('p1'), 'leagues/L1/weeks', WID, 'entries', 'p2_sun')));
  await assertFails(getDocs(query(collection(as('p1'), 'leagues/L1/weeks', WID, 'entries'), where('group', '==', 'sun'))));
});
test('hidden: not even the manager or admin can see picks before the lock', async () => {
  await assertFails(getDoc(doc(as('mgr'), 'leagues/L1/weeks', WID, 'entries', 'p2_sun')));
  await assertFails(getDoc(doc(as('admin'), 'leagues/L1/weeks', WID, 'entries', 'p2_sun')));
});
test('hidden: you cannot list every entry at once', async () => {
  await assertFails(getDocs(collection(as('p1'), 'leagues/L1/weeks', WID, 'entries')));
});
test('reveal: after the lock, every member can see everyone\'s picks for those games', async () => {
  await assertSucceeds(getDoc(doc(as('p1'), 'leagues/L1/weeks', WID, 'entries', 'p2_thu')));
  const q = query(collection(as('p1'), 'leagues/L1/weeks', WID, 'entries'), where('group', '==', 'thu'), where('lockAt', '==', PAST));
  await assertSucceeds(getDocs(q));
});
test('reveal: pending, removed and signed-out people still cannot see picks', async () => {
  await assertFails(getDoc(doc(as('pend'), 'leagues/L1/weeks', WID, 'entries', 'p2_thu')));
  await assertFails(getDoc(doc(as('gone'), 'leagues/L1/weeks', WID, 'entries', 'p2_thu')));
  await assertFails(getDoc(doc(as(null), 'leagues/L1/weeks', WID, 'entries', 'p2_thu')));
});

// ---------- opening a week ----------
test('week: members can read the week; the manager and admin can open it', async () => {
  await assertSucceeds(getDoc(doc(as('p1'), 'leagues/L1/weeks', WID)));
  await assertSucceeds(setDoc(doc(as('mgr'), 'leagues/L1/weeks', '2027-02'), { ...weekDoc(), week: 2, updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(as('admin'), 'leagues/L1/weeks', '2027-03'), { ...weekDoc(), week: 3, updatedAt: serverTimestamp() }));
});
test('week: players cannot open a week or move a lock time', async () => {
  await assertFails(setDoc(doc(as('p1'), 'leagues/L1/weeks', '2027-02'), { ...weekDoc(), week: 2, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('p1'), 'leagues/L1/weeks', WID), { groups: { thu: { lockAt: OPEN, games: ['g1'] } }, updatedAt: serverTimestamp() }));
});
test('week: pending members cannot read it', async () => {
  await assertFails(getDoc(doc(as('pend'), 'leagues/L1/weeks', WID)));
});

// ---------- names ----------
test('roster: members can read everyone\'s names; pending cannot', async () => {
  await assertSucceeds(getDoc(doc(as('p1'), 'leagues/L1/info/roster')));
  await assertFails(getDoc(doc(as('pend'), 'leagues/L1/info/roster')));
});
test('roster: you can change your own name, not anyone else\'s', async () => {
  await assertSucceeds(updateDoc(doc(as('p1'), 'leagues/L1/info/roster'), { 'names.p1': 'Player Uno' }));
  await assertFails(updateDoc(doc(as('p1'), 'leagues/L1/info/roster'), { 'names.p2': 'Loser' }));
});
test('roster: the manager can update any name', async () => {
  await assertSucceeds(updateDoc(doc(as('mgr'), 'leagues/L1/info/roster'), { 'names.p2': 'Player Two Jr' }));
});

// ---------- playoff rounds ----------
test('playoffs: a round locks as one, hides picks until then, and only the Super Bowl takes a total', async () => {
  const open = (wid, lockAt, tb) => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'leagues/L1/weeks', wid), {
    season: 2027, week: wid.slice(5), seasonType: 3, games: [], groups: { r: { lockAt, games: ['x1', 'x2'], label: 'Round' } }, tiebreakGameId: tb ? 'x1' : null, tiebreakGroup: tb ? 'r' : null }));
  await open('2027-P1', PAST, false); await open('2027-P2', OPEN, false); await open('2027-P4', OPEN, true);
  const put = (uid, wid, lockAt, tiebreak = null, picks = { x1: 'KC', x2: 'BUF' }) => {
    const db = as(uid), b = writeBatch(db);
    b.set(doc(db, 'leagues/L1/weeks', wid, 'entries', uid + '_r'), { uid, group: 'r', lockAt, picks, tiebreak, updatedAt: serverTimestamp() });
    b.set(doc(db, 'leagues/L1/weeks', wid, 'status', uid + '_r'), { uid, group: 'r', games: Object.keys(picks), tiebreak: tiebreak != null, updatedAt: serverTimestamp() });
    return b.commit();
  };
  await assertFails(put('p1', '2027-P1', PAST));                         // the first game has kicked off: the later games are closed too
  await assertFails(put('p1', '2027-P1', OPEN));                         // and claiming a later lock doesn't help
  await assertFails(put('p1', '2027-P1', PAST, null, { x2: 'BUF' }));
  await assertSucceeds(put('p1', '2027-P2', OPEN));
  await assertFails(put('p1', '2027-P2', OPEN, 44));
  await assertSucceeds(put('p1', '2027-P4', OPEN, 44, { x1: 'KC' }));
  await assertFails(put('pend', '2027-P2', OPEN));
  await assertSucceeds(getDoc(doc(as('p1'), 'leagues/L1/weeks/2027-P2/entries/p1_r')));
  await assertFails(getDoc(doc(as('p2'), 'leagues/L1/weeks/2027-P2/entries/p1_r')));
  await assertFails(getDoc(doc(as('mgr'), 'leagues/L1/weeks/2027-P2/entries/p1_r')));
});
