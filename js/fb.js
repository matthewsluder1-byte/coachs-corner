// Firebase connection. The SDK is loaded straight from Google's CDN (no build step).
// Version pinned on purpose: change all three URLs together.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signInWithPopup, signInWithRedirect, GoogleAuthProvider, signOut, updateProfile,
  connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {
  getFirestore, doc, getDoc, getDocs, collection, writeBatch, setDoc, updateDoc, onSnapshot, serverTimestamp,
  query, where, Timestamp, deleteDoc, connectFirestoreEmulator, disableNetwork, enableNetwork, arrayUnion, increment,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

// Local testing: http://localhost:8788/?emu uses the Firebase emulators on this computer (npm run emulators)
// instead of the real project, so test accounts and test picks never touch the real pool.
const onLocalhost = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let emuFlag = false;
try {
  if (onLocalhost && new URLSearchParams(location.search).has('emu')) sessionStorage.setItem('cc.emu', '1');
  emuFlag = onLocalhost && sessionStorage.getItem('cc.emu') === '1';
} catch { /* private mode */ }
export const usingEmulator = emuFlag;

export const configured = !!(firebaseConfig.apiKey && firebaseConfig.projectId);
const cfg = usingEmulator ? { ...firebaseConfig, apiKey: 'demo-key', projectId: 'demo-coachs-corner', authDomain: 'localhost' } : firebaseConfig;
export const app = configured ? initializeApp(cfg) : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
if (usingEmulator && app) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  signInWithPopup, signInWithRedirect, GoogleAuthProvider, signOut, updateProfile,
  doc, getDoc, getDocs, collection, writeBatch, setDoc, updateDoc, onSnapshot, serverTimestamp,
  query, where, Timestamp, deleteDoc, disableNetwork, enableNetwork, arrayUnion, increment,
};

/**
 * A connection opened before a lock is judged by that earlier time, so the server can go on refusing picks that have
 * just been revealed. Starting a new connection fixes it.
 */
export async function restartConnection() {
  try { await disableNetwork(db); } catch { /* already off */ }
  try { await enableNetwork(db); } catch { /* comes back by itself */ }
}

/** A random invite code (URL-safe, 22 characters). */
export function newCode() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Plain-English messages for the Firebase errors people actually hit. */
export function friendly(e) {
  const code = e?.code || '';
  const map = {
    'auth/invalid-credential': 'That email and password don\'t match. Check them, or use "Forgot password?".',
    'auth/wrong-password': 'That email and password don\'t match.',
    'auth/user-not-found': 'No account with that email. Use "Create account" first.',
    'auth/email-already-in-use': 'There is already an account with that email. Sign in instead (or use "Forgot password?").',
    'auth/weak-password': 'Pick a password of at least 6 characters.',
    'auth/invalid-email': 'That doesn\'t look like an email address.',
    'auth/missing-password': 'Enter your password.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
    'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
    'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
    'auth/unauthorized-domain': 'This web address isn\'t allowed to sign in yet. The admin needs to add it in Firebase (Authentication -> Settings -> Authorized domains).',
    'auth/operation-not-allowed': 'This sign-in method isn\'t turned on yet. The admin needs to enable it in Firebase (Authentication -> Sign-in method).',
    'permission-denied': "The server didn't allow that. Reload and try again; if it keeps happening, tell the admin.",
    'unavailable': 'Can\'t reach the server. Check your connection and try again.',
  };
  return map[code] || e?.message || String(e);
}
