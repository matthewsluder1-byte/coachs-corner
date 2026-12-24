// Security-rules tests for accounts and leagues. They run against Firebase's local emulator, never the real project:
//   npm run test:rules
// Each test tries something through the rules as a particular person and checks it is allowed or refused.
// Two leagues: L1 (manager m1, co-manager co, players p1 p2, pending pend, removed gone) and L2 (manager m2, player q1).
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, collectionGroup, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

const CODE = { L1: 'invite-code-0123456789', L2: 'other-league-code-98765' };
let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-cc-accounts',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const now = () => serverTimestamp();
const as = uid => uid ? env.authenticatedContext(uid, { email: `${uid}@test.com` }).firestore() : env.unauthenticatedContext().firestore();
const member = (db, lid, uid) => doc(db, 'leagues', lid, 'members', uid);

async function seed() {
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db, 'settings/pool'), { name: "Coach's Corner", season: 2027, ownerUid: 'site', createdAt: new Date() });
    const leagues = {
      L1: { m1: ['admin', 'active'], co: ['manager', 'active'], p1: ['player', 'active'], p2: ['player', 'active'], pend: ['player', 'pending'], gone: ['player', 'removed'] },
      L2: { m2: ['admin', 'active'], q1: ['player', 'active'] },
    };
    for (const [lid, people] of Object.entries(leagues)) {
      const owner = Object.keys(people)[0];
      await setDoc(doc(db, 'leagues', lid), { name: `League ${lid}`, season: 2027, ownerUid: owner, ownerName: owner, createdAt: new Date() });
      await setDoc(doc(db, 'leagues', lid, 'info/invite'), { code: CODE[lid], updatedAt: new Date(), updatedBy: owner });
      await setDoc(doc(db, 'leagues', lid, 'info/roster'), { names: Object.fromEntries(Object.keys(people).map(u => [u, u])) });
      await setDoc(doc(db, 'leagues', lid, 'audit/a1'), { wid: '2027-01' });
      await setDoc(doc(db, 'leagues', lid, 'weeks/2027-01'), { week: 1, groups: {}, games: [] });
      await setDoc(doc(db, 'leagues', lid, 'weeks/2027-01/entries/x_thu'), { uid: owner, group: 'thu', picks: { g1: 'KC' }, lockAt: Timestamp.fromMillis(Date.now() - 1000) });
      await setDoc(doc(db, 'leagues', lid, 'weeks/2027-01/status/x_thu'), { uid: owner, group: 'thu', games: ['g1'] });
      for (const [uid, [role, status]] of Object.entries(people)) {
        await setDoc(member(db, lid, uid), { name: `${uid} Name`, email: `${uid}@test.com`, role, status, inviteCode: '', createdAt: new Date() });
      }
    }
  });
}

const joining = (uid, over = {}) => ({ name: 'New Person', email: `${uid}@test.com`, role: 'player', status: 'pending', inviteCode: CODE.L1, createdAt: now(), ...over });
const asking = (uid, over = {}) => ({ name: 'New Manager', email: `${uid}@test.com`, leagueName: 'Office League', status: 'waiting', createdAt: now(), ...over });
const ask = (uid, over) => setDoc(doc(as(uid), 'requests', uid), asking(uid, over));

/** Making a league the way the app does it. */
function makeLeague(by, lid, owner, { request = false, member: m = {}, skipMember = false } = {}) {
  const db = as(by), b = writeBatch(db);
  b.set(doc(db, 'leagues', lid), { name: 'Office League', season: 2027, ownerUid: owner, ownerName: 'New Manager', createdAt: now() });
  if (!skipMember) b.set(member(db, lid, owner), { name: 'New Manager', email: `${owner}@test.com`, role: 'admin', status: 'active', inviteCode: '', createdAt: now(), ...m });
  b.set(doc(db, 'leagues', lid, 'info/invite'), { code: 'fresh-code-0123456789', updatedAt: now(), updatedBy: by });
  b.set(doc(db, 'leagues', lid, 'info/roster'), { names: { [owner]: 'New Manager' } });
  if (request) b.update(doc(db, 'requests', owner), { status: 'approved', lid });
  return b.commit();
}

// ---------- the site ----------
test('setup: the first person becomes the site admin; nobody can take over later', async () => {
  const set = uid => setDoc(doc(as(uid), 'settings/pool'), { name: 'x', season: 2027, ownerUid: uid, createdAt: now() });
  await assertFails(setDoc(doc(as('a'), 'settings/pool'), { name: 'x', season: 2027, ownerUid: 'b', createdAt: now() }));
  await assertSucceeds(set('a'));
  await assertFails(set('b'));
  await assertFails(updateDoc(doc(as('b'), 'settings/pool'), { ownerUid: 'b' }));
});
test('account: you can make and change your own, and only you can see it', async () => {
  await seed();
  const mine = { name: 'P One', email: 'p1@test.com', leagues: {}, createdAt: now(), updatedAt: now() };
  await assertSucceeds(setDoc(doc(as('p1'), 'users/p1'), mine));
  await assertSucceeds(updateDoc(doc(as('p1'), 'users/p1'), { 'leagues.L1': 'League L1', updatedAt: now() }));
  await assertFails(setDoc(doc(as('p2'), 'users/p1'), mine));
  await assertFails(getDoc(doc(as('m1'), 'users/p1')));
  await assertFails(getDoc(doc(as('site'), 'users/p1')));
  await assertFails(getDocs(collection(as('site'), 'users')));
});
test('account: an account from before leagues can be brought over', async () => {
  await seed();
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'users/p1'), { name: 'P One', email: 'p1@test.com', role: 'admin', status: 'active', inviteCode: '', provider: 'password', createdAt: new Date() }));
  await assertSucceeds(updateDoc(doc(as('p1'), 'users/p1'), { leagues: {}, updatedAt: now() }));
  await assertFails(getDocs(collection(as('p1'), 'leagues')));   // its old "admin" role means nothing now
});
test('account: listing a league in your account gives no access to it', async () => {
  await seed();
  await assertSucceeds(setDoc(doc(as('q1'), 'users/q1'), { name: 'Q One', email: 'q1@test.com', leagues: { L1: 'League L1' }, createdAt: now(), updatedAt: now() }));
  await assertFails(getDoc(doc(as('q1'), 'leagues/L1/info/roster')));
});

// ---------- starting a league ----------
test('request: anyone signed in can ask; only they and the site admin see it', async () => {
  await seed();
  await assertSucceeds(ask('new1'));
  await assertSucceeds(getDoc(doc(as('new1'), 'requests/new1')));
  await assertSucceeds(getDocs(collection(as('site'), 'requests')));
  await assertFails(getDoc(doc(as('m1'), 'requests/new1')));
  await assertFails(getDocs(collection(as('m1'), 'requests')));
});
test('request: cannot be approved by the person asking, or sent as someone else', async () => {
  await seed();
  await assertFails(ask('new1', { status: 'approved' }));
  await assertFails(ask('new1', { email: 'site@test.com' }));
  await assertSucceeds(ask('new1'));
  await assertFails(updateDoc(doc(as('new1'), 'requests/new1'), { status: 'approved', lid: 'L9' }));
  await assertFails(makeLeague('new1', 'L9', 'new1', { request: true }));
});
test('request: the site admin approves it by making the league', async () => {
  await seed();
  await assertSucceeds(ask('new1'));
  await assertFails(updateDoc(doc(as('site'), 'requests/new1'), { status: 'approved', lid: 'L9' }));   // no league made
  await assertFails(updateDoc(doc(as('site'), 'requests/new1'), { status: 'approved', lid: 'L1' }));   // someone else's league
  await assertSucceeds(makeLeague('site', 'L9', 'new1', { request: true }));
  await assertSucceeds(getDocs(collection(as('new1'), 'leagues/L9/members')));
  await assertSucceeds(deleteDoc(doc(as('new1'), 'requests/new1')));
});
test('request: the site admin can decline, and the person can ask again', async () => {
  await seed();
  await assertSucceeds(ask('new1'));
  await assertSucceeds(updateDoc(doc(as('site'), 'requests/new1'), { status: 'declined' }));
  await assertSucceeds(ask('new1'));
});
test('league: only the site admin can make one, always with its manager', async () => {
  await seed();
  await assertFails(makeLeague('m1', 'L9', 'm1'));
  await assertFails(makeLeague('site', 'L9', 'new1', { skipMember: true }));
  await assertFails(makeLeague('site', 'L9', 'new1', { member: { role: 'player' } }));
  await assertSucceeds(makeLeague('site', 'L8', 'site'));
});
test('league: the site admin cannot make over or add themself to an existing league', async () => {
  await seed();
  await assertFails(makeLeague('site', 'L1', 'site'));
  await assertFails(setDoc(member(as('site'), 'L1', 'site'), { name: 'Site', email: 'site@test.com', role: 'admin', status: 'active', inviteCode: '', createdAt: now() }));
});
test('league: its managers can rename it; players and other managers cannot', async () => {
  await seed();
  const rename = uid => updateDoc(doc(as(uid), 'leagues/L1'), { name: 'New Name', updatedAt: now() });
  await assertSucceeds(rename('m1'));
  await assertSucceeds(rename('co'));
  await assertFails(rename('p1'));
  await assertFails(rename('m2'));
  await assertFails(updateDoc(doc(as('m1'), 'leagues/L1'), { ownerUid: 'x', updatedAt: now() }));
});
test('league: only the site admin can list the leagues', async () => {
  await seed();
  await assertSucceeds(getDocs(collection(as('site'), 'leagues')));
  await assertFails(getDocs(collection(as('m1'), 'leagues')));
  await assertFails(getDoc(doc(as(null), 'leagues/L1')));
});

// ---------- leagues are separate ----------
const inside = ['members/m1', 'info/invite', 'info/roster', 'audit/a1', 'weeks/2027-01', 'weeks/2027-01/entries/x_thu', 'weeks/2027-01/status/x_thu'];
test('separate: a league\'s manager can read all of it', async () => {
  await seed();
  for (const p of inside) await assertSucceeds(getDoc(doc(as('m1'), `leagues/L1/${p}`)));
});
test('separate: another league\'s manager and players can read none of it', async () => {
  await seed();
  for (const uid of ['m2', 'q1']) {
    for (const p of inside) await assertFails(getDoc(doc(as(uid), `leagues/L1/${p}`)));
    await assertFails(getDocs(collection(as(uid), 'leagues/L1/members')));
  }
});
test('separate: neither can the site admin, unless they join', async () => {
  await seed();
  for (const p of inside) await assertFails(getDoc(doc(as('site'), `leagues/L1/${p}`)));
});
test('separate: nobody can search across leagues', async () => {
  await seed();
  for (const uid of ['m1', 'site']) for (const g of ['members', 'entries', 'status', 'audit']) await assertFails(getDocs(collectionGroup(as(uid), g)));
});
test('separate: a manager has no power in another league', async () => {
  await seed();
  await assertFails(updateDoc(member(as('m2'), 'L1', 'p1'), { status: 'removed', statusBy: 'm2', statusAt: now(), updatedAt: now() }));
  await assertFails(updateDoc(doc(as('m2'), 'leagues/L1/info/invite'), { code: 'brand-new-code-12345678', updatedAt: now(), updatedBy: 'm2' }));
  await assertFails(updateDoc(doc(as('m2'), 'leagues/L1/info/roster'), { 'names.p1': 'Ha Ha' }));
});

// ---------- joining ----------
test('join: the current invite code makes you a pending player', async () => {
  await seed();
  await assertSucceeds(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1')));
});
test('join: a wrong code, or another league\'s code, is refused', async () => {
  await seed();
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { inviteCode: 'old-code-0000000000000' })));
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { inviteCode: CODE.L2 })));
  await assertFails(setDoc(member(as('new1'), 'L7', 'new1'), joining('new1')));
});
test('join: one person can be in two leagues, with different roles', async () => {
  await seed();
  await assertSucceeds(setDoc(member(as('m1'), 'L2', 'm1'), joining('m1', { inviteCode: CODE.L2 })));
  await assertFails(getDocs(collection(as('m1'), 'leagues/L2/members')));
});
test('join: you cannot join already approved, or as a manager', async () => {
  await seed();
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { status: 'active' })));
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { role: 'manager' })));
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { role: 'admin' })));
});
test('join: not under another email, for another person, with a bad name or extra fields', async () => {
  await seed();
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { email: 'p1@test.com' })));
  await assertFails(setDoc(member(as('new1'), 'L1', 'someoneElse'), joining('new1')));
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { name: 'x' })));
  await assertFails(setDoc(member(as('new1'), 'L1', 'new1'), joining('new1', { paid: true })));
});
test('join: a removed player cannot rejoin with the link', async () => {
  await seed();
  await assertFails(setDoc(member(as('gone'), 'L1', 'gone'), joining('gone')));
});

// ---------- reading ----------
test('read: you see your own membership, not other players\' (emails stay private)', async () => {
  await seed();
  await assertSucceeds(getDoc(member(as('p1'), 'L1', 'p1')));
  await assertFails(getDoc(member(as('p1'), 'L1', 'p2')));
  await assertFails(getDocs(collection(as('p1'), 'leagues/L1/members')));
});
test('read: the manager and co-manager can list everyone and see the invite code; players cannot', async () => {
  await seed();
  for (const uid of ['m1', 'co']) {
    await assertSucceeds(getDocs(collection(as(uid), 'leagues/L1/members')));
    await assertSucceeds(getDoc(doc(as(uid), 'leagues/L1/info/invite')));
  }
  await assertFails(getDoc(doc(as('p1'), 'leagues/L1/info/invite')));
});
test('read: pending and removed people cannot see inside', async () => {
  await seed();
  for (const uid of ['pend', 'gone']) for (const p of inside) await assertFails(getDoc(doc(as(uid), `leagues/L1/${p}`)));
});

// ---------- changing members ----------
const st = (by, status) => ({ status, statusBy: by, statusAt: now(), updatedAt: now() });
test('update: you can change your own name, and nobody else\'s', async () => {
  await seed();
  await assertSucceeds(updateDoc(member(as('p1'), 'L1', 'p1'), { name: 'Better Name', updatedAt: now() }));
  await assertFails(updateDoc(member(as('p1'), 'L1', 'p2'), { name: 'Ha Ha', updatedAt: now() }));
});
test('update: you cannot promote or approve yourself', async () => {
  await seed();
  await assertFails(updateDoc(member(as('p1'), 'L1', 'p1'), { role: 'admin', updatedAt: now() }));
  await assertFails(updateDoc(member(as('co'), 'L1', 'co'), { role: 'admin', updatedAt: now() }));
  await assertFails(updateDoc(member(as('pend'), 'L1', 'pend'), { status: 'active', updatedAt: now() }));
  await assertFails(updateDoc(member(as('gone'), 'L1', 'gone'), { status: 'active', updatedAt: now() }));
});
test('update: a co-manager can approve, remove and restore players, but not change roles', async () => {
  await seed();
  await assertSucceeds(updateDoc(member(as('co'), 'L1', 'pend'), st('co', 'active')));
  await assertSucceeds(updateDoc(member(as('co'), 'L1', 'p1'), st('co', 'removed')));
  await assertSucceeds(updateDoc(member(as('co'), 'L1', 'p1'), st('co', 'active')));
  await assertFails(updateDoc(member(as('co'), 'L1', 'p1'), { role: 'manager', updatedAt: now() }));
});
test('update: a co-manager cannot remove the manager or change their own status', async () => {
  await seed();
  await assertFails(updateDoc(member(as('co'), 'L1', 'm1'), st('co', 'removed')));
  await assertFails(updateDoc(member(as('co'), 'L1', 'co'), st('co', 'removed')));
});
test('update: a removed co-manager has no powers', async () => {
  await seed();
  await env.withSecurityRulesDisabled(c => updateDoc(member(c.firestore(), 'L1', 'co'), { status: 'removed' }));
  await assertFails(updateDoc(member(as('co'), 'L1', 'pend'), st('co', 'active')));
  await assertFails(getDocs(collection(as('co'), 'leagues/L1/members')));
});
test('update: the manager can change roles, but not their own, and only to real roles', async () => {
  await seed();
  await assertSucceeds(updateDoc(member(as('m1'), 'L1', 'p1'), { role: 'manager', updatedAt: now() }));
  await assertFails(updateDoc(member(as('m1'), 'L1', 'm1'), { role: 'player', updatedAt: now() }));
  await assertFails(updateDoc(member(as('m1'), 'L1', 'p1'), { role: 'superuser', updatedAt: now() }));
});
test('invite: managers can make a new link; players cannot; short codes are refused', async () => {
  await seed();
  const set = (uid, code) => updateDoc(doc(as(uid), 'leagues/L1/info/invite'), { code, updatedAt: now(), updatedBy: uid });
  await assertSucceeds(set('co', 'brand-new-code-12345678'));
  await assertFails(set('p1', 'brand-new-code-87654321'));
  await assertFails(set('m1', '1234'));
});
test('delete: only the league\'s manager can delete a member, and not themself', async () => {
  await seed();
  await assertFails(deleteDoc(member(as('co'), 'L1', 'p2')));
  await assertFails(deleteDoc(member(as('m1'), 'L1', 'm1')));
  await assertSucceeds(deleteDoc(member(as('m1'), 'L1', 'p2')));
});

// ---------- everything else ----------
test('closed: the old single-pool data and anything unknown is closed to everyone', async () => {
  await seed();
  for (const p of ['weeks/2026-14', 'settings/invite', 'settings/roster', 'audit/x', 'anything/x']) {
    await assertFails(getDoc(doc(as('site'), p)));
    await assertFails(setDoc(doc(as('site'), p), { a: 1 }));
  }
});
