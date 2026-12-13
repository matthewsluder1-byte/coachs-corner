// Security-rules tests for Phase 1 (accounts). They run against Firebase's local emulator, never the real project:
//   npm run test:rules
// Each test tries something through the rules as a particular person and checks it is allowed or refused.
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, writeBatch, serverTimestamp } from 'firebase/firestore';

const CODE = 'invite-code-0123456789';
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-coachs-corner',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

/** Firestore as a signed-in person (uid), or signed out (null). */
const as = (uid, email) => uid
  ? env.authenticatedContext(uid, { email: email ?? `${uid}@test.com` }).firestore()
  : env.unauthenticatedContext().firestore();

/** A set-up pool: admin, manager, two active players, one pending, one removed. */
async function seedPool() {
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db, 'settings/pool'), { name: "Coach's Corner", season: 2027, ownerUid: 'admin', createdAt: new Date() });
    await setDoc(doc(db, 'settings/public'), { name: "Coach's Corner", setupDone: true });
    await setDoc(doc(db, 'settings/invite'), { code: CODE, updatedAt: new Date(), updatedBy: 'admin' });
    const people = {
      admin: ['admin', 'active'], mgr: ['manager', 'active'], p1: ['player', 'active'], p2: ['player', 'active'],
      pend: ['player', 'pending'], gone: ['player', 'removed'],
    };
    for (const [uid, [role, status]] of Object.entries(people)) {
      await setDoc(doc(db, 'users', uid), { name: `${uid} Name`, email: `${uid}@test.com`, role, status, inviteCode: '', provider: 'password', createdAt: new Date() });
    }
  });
}

const joining = (uid, over = {}) => ({
  name: 'New Person', email: `${uid}@test.com`, role: 'player', status: 'pending',
  inviteCode: CODE, provider: 'password', createdAt: serverTimestamp(), ...over,
});

function setupBatch(db, uid, { role = 'admin' } = {}) {
  const b = writeBatch(db);
  b.set(doc(db, 'settings/pool'), { name: "Coach's Corner", season: 2027, ownerUid: uid, createdAt: serverTimestamp() });
  b.set(doc(db, 'settings/public'), { name: "Coach's Corner", setupDone: true });
  b.set(doc(db, 'settings/invite'), { code: CODE, updatedAt: serverTimestamp(), updatedBy: uid });
  b.set(doc(db, 'users', uid), { name: 'Matt Sluder', email: `${uid}@test.com`, role, status: 'active', inviteCode: '', provider: 'google.com', createdAt: serverTimestamp() });
  return b;
}

// ---------- one-time setup ----------
test('setup: the first person can create the pool and become admin', async () => {
  await assertSucceeds(setupBatch(as('matt'), 'matt').commit());
});
test('setup: once the pool exists, nobody else can set it up again', async () => {
  await seedPool();
  await assertFails(setupBatch(as('intruder'), 'intruder').commit());
});
test('setup: creating the pool without making yourself admin is refused', async () => {
  await assertFails(setupBatch(as('matt'), 'matt', { role: 'player' }).commit());
});
test('setup: you cannot make yourself admin without creating the pool in the same step', async () => {
  await assertFails(setDoc(doc(as('matt'), 'users/matt'), joining('matt', { role: 'admin', status: 'active', inviteCode: '' })));
});
test('setup: signed-out visitors cannot set up', async () => {
  await assertFails(setDoc(doc(as(null), 'settings/public'), { name: 'x', setupDone: true }));
});

// ---------- joining ----------
test('join: the current invite code makes you a pending player', async () => {
  await seedPool();
  await assertSucceeds(setDoc(doc(as('new1'), 'users/new1'), joining('new1')));
});
test('join: an old or wrong invite code is refused', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/new1'), joining('new1', { inviteCode: 'old-code-0000000000000' })));
});
test('join: you cannot join as already approved', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/new1'), joining('new1', { status: 'active' })));
});
test('join: you cannot join as a manager or admin', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/new1'), joining('new1', { role: 'manager' })));
  await assertFails(setDoc(doc(as('new2'), 'users/new2'), joining('new2', { role: 'admin' })));
});
test('join: you cannot sign up under someone else\'s email', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/new1'), joining('new1', { email: 'p1@test.com' })));
});
test('join: you cannot create an account for another person', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/someoneElse'), joining('new1')));
});
test('join: a blank or one-letter name is refused', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/new1'), joining('new1', { name: 'x' })));
});
test('join: extra fields (like a sneaky "paid: true") are refused', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('new1'), 'users/new1'), joining('new1', { paid: true })));
});

// ---------- reading ----------
test('read: anyone signed in can see that the pool exists; signed-out visitors cannot', async () => {
  await seedPool();
  await assertSucceeds(getDoc(doc(as('stranger'), 'settings/public')));
  await assertFails(getDoc(doc(as(null), 'settings/public')));
});
test('read: pool settings are for active members only', async () => {
  await seedPool();
  await assertSucceeds(getDoc(doc(as('p1'), 'settings/pool')));
  await assertFails(getDoc(doc(as('pend'), 'settings/pool')));
  await assertFails(getDoc(doc(as('gone'), 'settings/pool')));
});
test('read: you can see your own account, not other players\' (emails stay private)', async () => {
  await seedPool();
  await assertSucceeds(getDoc(doc(as('p1'), 'users/p1')));
  await assertFails(getDoc(doc(as('p1'), 'users/p2')));
  await assertFails(getDocs(collection(as('p1'), 'users')));
});
test('read: the manager and admin can list everyone', async () => {
  await seedPool();
  await assertSucceeds(getDocs(collection(as('mgr'), 'users')));
  await assertSucceeds(getDocs(collection(as('admin'), 'users')));
});
test('read: only the manager and admin can see the invite code', async () => {
  await seedPool();
  await assertSucceeds(getDoc(doc(as('mgr'), 'settings/invite')));
  await assertFails(getDoc(doc(as('p1'), 'settings/invite')));
  await assertFails(getDoc(doc(as('pend'), 'settings/invite')));
});

// ---------- changing accounts ----------
const now = () => serverTimestamp();
test('update: you can change your own name', async () => {
  await seedPool();
  await assertSucceeds(updateDoc(doc(as('p1'), 'users/p1'), { name: 'Better Name', updatedAt: now() }));
});
test('update: you cannot promote or approve yourself', async () => {
  await seedPool();
  await assertFails(updateDoc(doc(as('p1'), 'users/p1'), { role: 'admin', updatedAt: now() }));
  await assertFails(updateDoc(doc(as('pend'), 'users/pend'), { status: 'active', updatedAt: now() }));
  await assertFails(updateDoc(doc(as('gone'), 'users/gone'), { status: 'active', updatedAt: now() }));
});
test('update: you cannot change another player\'s name', async () => {
  await seedPool();
  await assertFails(updateDoc(doc(as('p1'), 'users/p2'), { name: 'Ha Ha', updatedAt: now() }));
});
test('update: the manager can approve, remove and restore players', async () => {
  await seedPool();
  const m = as('mgr');
  const st = s => ({ status: s, statusBy: 'mgr', statusAt: now(), updatedAt: now() });
  await assertSucceeds(updateDoc(doc(m, 'users/pend'), st('active')));
  await assertSucceeds(updateDoc(doc(m, 'users/p1'), st('removed')));
  await assertSucceeds(updateDoc(doc(m, 'users/p1'), st('active')));
});
test('update: the manager cannot change roles', async () => {
  await seedPool();
  await assertFails(updateDoc(doc(as('mgr'), 'users/p1'), { role: 'manager', updatedAt: now() }));
});
test('update: the manager cannot remove the admin or change their own status', async () => {
  await seedPool();
  const st = { status: 'removed', statusBy: 'mgr', statusAt: now(), updatedAt: now() };
  await assertFails(updateDoc(doc(as('mgr'), 'users/admin'), st));
  await assertFails(updateDoc(doc(as('mgr'), 'users/mgr'), st));
});
test('update: a removed manager has no manager powers', async () => {
  await seedPool();
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'users/mgr'), { status: 'removed' }));
  await assertFails(updateDoc(doc(as('mgr'), 'users/pend'), { status: 'active', statusBy: 'mgr', statusAt: now(), updatedAt: now() }));
  await assertFails(getDocs(collection(as('mgr'), 'users')));
});
test('update: the admin can change roles, but not their own', async () => {
  await seedPool();
  await assertSucceeds(updateDoc(doc(as('admin'), 'users/p1'), { role: 'manager', updatedAt: now() }));
  await assertFails(updateDoc(doc(as('admin'), 'users/admin'), { role: 'player', updatedAt: now() }));
});
test('update: role must be player, manager or admin', async () => {
  await seedPool();
  await assertFails(updateDoc(doc(as('admin'), 'users/p1'), { role: 'superuser', updatedAt: now() }));
});
test('invite: the manager can make a new invite link; players cannot', async () => {
  await seedPool();
  await assertSucceeds(updateDoc(doc(as('mgr'), 'settings/invite'), { code: 'brand-new-code-12345678', updatedAt: now(), updatedBy: 'mgr' }));
  await assertFails(updateDoc(doc(as('p1'), 'settings/invite'), { code: 'brand-new-code-87654321', updatedAt: now(), updatedBy: 'p1' }));
});
test('invite: a short, guessable code is refused', async () => {
  await seedPool();
  await assertFails(updateDoc(doc(as('mgr'), 'settings/invite'), { code: '1234', updatedAt: now(), updatedBy: 'mgr' }));
});
test('delete: only the admin can delete an account, and not their own', async () => {
  await seedPool();
  await assertFails(deleteDoc(doc(as('mgr'), 'users/p2')));
  await assertFails(deleteDoc(doc(as('admin'), 'users/admin')));
  await assertSucceeds(deleteDoc(doc(as('admin'), 'users/p2')));
});

// ---------- everything else ----------
test('closed: nothing outside settings and users can be read or written yet', async () => {
  await seedPool();
  await assertFails(setDoc(doc(as('admin'), 'picks/x'), { a: 1 }));
  await assertFails(getDoc(doc(as('admin'), 'anything/x')));
});
