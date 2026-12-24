// Leagues: which one is open, and making, asking for, approving and joining them.
// Everything a league owns lives under leagues/{id}, so ldoc/lcol are the only way the rest of the app reaches it.
import { db, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, writeBatch, serverTimestamp, newCode } from './fb.js';

export const LEAGUE_SEASON = 2027;

let current = null;   // { id, name }
export const openLeague = () => current;
export const setOpenLeague = l => { current = l; };

/** A document or collection inside the open league (or inside `lid`, for copying picks from another league). */
export const ldoc = (...path) => doc(db, 'leagues', current.id, ...path);
export const lcol = (...path) => collection(db, 'leagues', current.id, ...path);
export const lcolIn = (lid, ...path) => collection(db, 'leagues', lid, ...path);

const LAST = uid => `cc.league.${uid}`;
export const lastLeague = uid => { try { return localStorage.getItem(LAST(uid)); } catch { return null; } };
export const rememberLeague = (uid, lid) => { try { lid ? localStorage.setItem(LAST(uid), lid) : localStorage.removeItem(LAST(uid)); } catch { /* private mode */ } };

export const inviteUrl = (lid, code) => `${location.origin}${location.pathname}?league=${encodeURIComponent(lid)}&join=${encodeURIComponent(code)}`;

// ---------- your account ----------
/** Your account ({ name, email, leagues }), or null if you don't have one yet. */
export async function loadAccount(user) {
  const s = await getDoc(doc(db, 'users', user.uid));
  if (!s.exists()) return null;
  const a = s.data();
  return { name: a.name, email: a.email, leagues: a.leagues || {} };
}

export const createAccount = (user, name) => setDoc(doc(db, 'users', user.uid), {
  name, email: user.email, leagues: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});

/** Saves changes to your account: { name } and/or { leagues } (the whole list). */
export const saveAccount = (uid, changes) => updateDoc(doc(db, 'users', uid), { ...changes, updatedAt: serverTimestamp() });

export async function isSiteAdmin(uid) {
  const s = await getDoc(doc(db, 'settings', 'pool'));
  return { exists: s.exists(), admin: s.exists() && s.data().ownerUid === uid };
}

// ---------- starting a league ----------
export async function loadRequest(uid) {
  const s = await getDoc(doc(db, 'requests', uid));
  return s.exists() ? s.data() : null;
}
export const askForLeague = (user, name, leagueName) => setDoc(doc(db, 'requests', user.uid), {
  name, email: user.email, leagueName, status: 'waiting', createdAt: serverTimestamp(),
});
export const clearRequest = uid => deleteDoc(doc(db, 'requests', uid));

/**
 * Site admin: make a league with `owner` ({ uid, name, email }) as its manager. Returns its id.
 * fromRequest also marks their request approved. It all happens in one step or not at all.
 */
export async function makeLeague(me, owner, leagueName, fromRequest) {
  const ref = doc(collection(db, 'leagues')), b = writeBatch(db);
  b.set(ref, { name: leagueName, season: LEAGUE_SEASON, ownerUid: owner.uid, ownerName: owner.name, createdAt: serverTimestamp() });
  b.set(doc(ref, 'members', owner.uid), { name: owner.name, email: owner.email, role: 'admin', status: 'active', inviteCode: '', createdAt: serverTimestamp() });
  b.set(doc(ref, 'info', 'invite'), { code: newCode(), updatedAt: serverTimestamp(), updatedBy: me });
  b.set(doc(ref, 'info', 'roster'), { names: { [owner.uid]: owner.name } });
  if (fromRequest) b.update(doc(db, 'requests', owner.uid), { status: 'approved', lid: ref.id });
  await b.commit();
  return ref.id;
}

export const declineRequest = uid => updateDoc(doc(db, 'requests', uid), { status: 'declined' });

/** Site admin: every request still waiting, and every league. */
export async function loadSite() {
  const [rq, lg] = await Promise.all([getDocs(collection(db, 'requests')), getDocs(collection(db, 'leagues'))]);
  return {
    waiting: rq.docs.map(d => ({ uid: d.id, ...d.data() })).filter(r => r.status === 'waiting'),
    leagues: lg.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ---------- joining ----------
export async function loadLeague(lid) {
  const s = await getDoc(doc(db, 'leagues', lid));
  return s.exists() ? { id: lid, ...s.data() } : null;
}
export async function loadMembership(lid, uid) {
  const s = await getDoc(doc(db, 'leagues', lid, 'members', uid));
  return s.exists() ? s.data() : null;
}
export const joinLeague = (lid, user, name, code) => setDoc(doc(db, 'leagues', lid, 'members', user.uid), {
  name, email: user.email, role: 'player', status: 'pending', inviteCode: code, createdAt: serverTimestamp(),
});
