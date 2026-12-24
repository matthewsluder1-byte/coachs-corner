// Security-rules tests for the loser pool: one team a week, each team once, hidden and locked like any other pick.
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, collection, query, where, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';

let env, PAST, OPEN;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-cc-loser', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env.cleanup());
const TEAMS = ['BAL', 'KC', 'NYJ', 'BUF'];
beforeEach(async () => {
  await env.clearFirestore();
  PAST = Timestamp.fromMillis(Date.now() - 3600e3); OPEN = Timestamp.fromMillis(Date.now() + 3600e3);
  const week = (n, at) => ({
    season: 2027, week: n, seasonType: 2, games: [{ id: 'g1', away: 'BAL', home: 'KC', group: 'thu' }, { id: 'g2', away: 'NYJ', home: 'BUF', group: 'sun' }],
    groups: { thu: { lockAt: at, games: ['g1'], label: 'Thu' }, sun: { lockAt: OPEN, games: ['g2'], label: 'Sun' }, loser: { lockAt: at, games: ['loser'], teams: TEAMS, label: 'Loser pool' } },
    tiebreakGameId: 'g2', tiebreakGroup: 'sun', openedBy: 'mgr', openedAt: new Date(), updatedAt: new Date(),
  });
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    for (const [uid, role, status] of [['mgr', 'manager', 'active'], ['p1', 'player', 'active'], ['p2', 'player', 'active'], ['gone', 'player', 'removed']]) {
      await setDoc(doc(db, 'leagues/L1/members', uid), { name: uid, email: `${uid}@test.com`, role, status, inviteCode: '', createdAt: new Date() });
    }
    await setDoc(doc(db, 'leagues/L1/weeks/2027-01'), week(1, PAST));
    await setDoc(doc(db, 'leagues/L1/weeks/2027-02'), week(2, OPEN));
    await setDoc(doc(db, 'leagues/L1/weeks/2027-03'), week(3, OPEN));
    // Both used the Jets in week 1; player 2 has a pick in week 2 that hasn't locked.
    for (const u of ['p1', 'p2']) await setDoc(doc(db, `leagues/L1/weeks/2027-01/entries/${u}_loser`), { uid: u, group: 'loser', lockAt: PAST, picks: { loser: 'NYJ' }, tiebreak: null, updatedAt: new Date() });
    await setDoc(doc(db, 'leagues/L1/weeks/2027-02/entries/p2_loser'), { uid: 'p2', group: 'loser', lockAt: OPEN, picks: { loser: 'KC' }, tiebreak: null, updatedAt: new Date() });
    await setDoc(doc(db, 'leagues/L1/loser/2027_p1'), { uid: 'p1', season: 2027, wid: '2027-01', teams: { '2027-01': 'NYJ' }, updatedAt: new Date() });
    await setDoc(doc(db, 'leagues/L1/loser/2027_p2'), { uid: 'p2', season: 2027, wid: '2027-02', teams: { '2027-01': 'NYJ', '2027-02': 'KC' }, updatedAt: new Date() });
  });
});
const as = uid => env.authenticatedContext(uid, { email: `${uid}@test.com` }).firestore();

/** Saves a loser pick the way the app does. by: a manager setting it for `uid`. over: { entry, used, status } to break one part. */
function pick(uid, team, { wid = '2027-02', by = null, over = {}, skip = [] } = {}) {
  const db = as(by || uid), b = writeBatch(db), at = serverTimestamp(), id = `${uid}_loser`, m = { merge: true }, L = 'leagues/L1';
  const log = by && doc(collection(db, `${L}/audit`)), picks = { loser: team };
  b.set(doc(db, `${L}/weeks/${wid}/entries/${id}`), { uid, group: 'loser', lockAt: wid === '2027-01' ? PAST : OPEN, picks, updatedAt: at, ...(by ? { mgr: { by, at, audit: log.id, picks } } : { tiebreak: null }), ...over.entry }, by ? m : {});
  b.set(doc(db, `${L}/weeks/${wid}/status/${id}`), { uid, group: 'loser', games: ['loser'], tiebreak: false, updatedAt: at }, m);
  if (!skip.includes('used')) b.set(doc(db, `${L}/loser/2027_${uid}`), { uid, season: 2027, wid, teams: { [wid]: team }, updatedAt: at, ...over.used }, m);
  if (by) b.set(log, { action: 'setPicks', by, at, uid, wid, group: 'loser', entry: id, picks, tiebreak: null });
  return b.commit();
}

test('loser: pick a team, then change it before the lock', async () => {
  await assertSucceeds(pick('p1', 'KC'));
  await assertSucceeds(pick('p1', 'BUF'));
  await assertSucceeds(pick('p1', 'KC', { wid: '2027-03' }));   // KC was let go again in week 2
});
test('loser: a team already used is refused, whichever week it was', async () => {
  await assertFails(pick('p1', 'NYJ'));
  await assertFails(pick('p2', 'KC', { wid: '2027-03' }));
});
test('loser: the used-teams list can\'t be skipped, rewritten or told a different team', async () => {
  await assertFails(pick('p1', 'NYJ', { skip: ['used'] }));
  await assertFails(pick('p1', 'KC', { skip: ['used'] }));
  await assertFails(pick('p1', 'NYJ', { over: { used: { teams: { '2027-02': 'KC' } } } }));
  await assertFails(pick('p1', 'NYJ', { over: { used: { teams: { '2027-01': 'BAL', '2027-02': 'NYJ' } } } }));
  await assertFails(setDoc(doc(as('p1'), 'leagues/L1/loser/2027_p1'), { uid: 'p1', season: 2027, wid: '2027-02', teams: {}, updatedAt: serverTimestamp() }));
});
test('loser: only one team, and one that plays that week', async () => {
  await assertFails(pick('p1', 'DAL'));
  await assertFails(pick('p1', 'KC', { over: { entry: { picks: { loser: 'KC', g1: 'KC' } } } }));
  await assertFails(pick('p1', 'KC', { over: { entry: { tiebreak: 40 } } }));
});
test('loser: refused after the lock, and for someone else', async () => {
  await assertFails(pick('p1', 'KC', { wid: '2027-01' }));
  await assertFails(pick('gone', 'KC'));
  const db = as('p1'), b = writeBatch(db);
  b.set(doc(db, 'leagues/L1/loser/2027_p2'), { uid: 'p2', season: 2027, wid: '2027-02', teams: { '2027-02': 'BUF' }, updatedAt: serverTimestamp() }, { merge: true });
  await assertFails(b.commit());
});
test('loser: hidden before the lock, from managers too; everyone sees it after', async () => {
  await assertFails(getDoc(doc(as('p1'), 'leagues/L1/weeks/2027-02/entries/p2_loser')));
  await assertFails(getDoc(doc(as('mgr'), 'leagues/L1/weeks/2027-02/entries/p2_loser')));
  await assertFails(getDoc(doc(as('mgr'), 'leagues/L1/loser/2027_p2')));
  await assertSucceeds(getDoc(doc(as('p2'), 'leagues/L1/loser/2027_p2')));
  await assertSucceeds(getDoc(doc(as('mgr'), 'leagues/L1/loser/2027_mgr')));   // nothing there yet
  await assertSucceeds(getDocs(query(collection(as('p1'), 'leagues/L1/weeks/2027-01/entries'), where('group', '==', 'loser'), where('lockAt', '==', PAST))));
});
test('loser: a manager can set it before the lock, marked and logged; not a used team, not after the lock', async () => {
  await assertSucceeds(pick('p1', 'KC', { by: 'mgr' }));
  await assertSucceeds(pick('p2', 'BUF', { by: 'mgr' }));
  await assertFails(pick('p1', 'NYJ', { by: 'mgr' }));
  await assertFails(pick('p1', 'BUF', { by: 'mgr', wid: '2027-01' }));
  await assertFails(pick('p1', 'BUF', { by: 'p2' }));
});
test('loser: managers save the winner once that week\'s picks have locked', async () => {
  const save = (uid, total) => {
    const db = as(uid), b = writeBatch(db), log = doc(collection(db, 'leagues/L1/moneylog')), at = serverTimestamp(), shares = { p1: 5000 };
    b.set(doc(db, 'leagues/L1/results/2027-loser'), { season: 2027, week: 'loser', players: { p1: { correct: 1, miss: null } }, winners: ['p1'], total, prize: 5000, shares, by: uid, at, log: log.id });
    b.set(log, { action: 'result', season: 2027, by: uid, at, rid: '2027-loser', shares });
    return b.commit();
  };
  await assertSucceeds(save('mgr', 1));
  await assertFails(save('mgr', 2));      // picks still open
  await assertFails(save('mgr', 10));     // no such week
  await assertFails(save('p1', 1));
});
