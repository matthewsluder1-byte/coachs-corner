// Sign-in gate. Nothing else on the page shows until the person is signed in AND an active member.
//
// Screens: not configured -> sign in / create account -> (first ever) set up the pool ->
//          join with invite link -> waiting for approval -> the app.
// The person's own users/{uid} document is watched live, so approval (or removal) takes effect at once.
import {
  configured, auth, db, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signInWithPopup, signInWithRedirect, GoogleAuthProvider, signOut, updateProfile,
  doc, getDoc, writeBatch, setDoc, updateDoc, onSnapshot, serverTimestamp, newCode, friendly,
} from './fb.js';

export const POOL_NAME = "Coach's Corner";
const JOIN_KEY = 'cc.join', NAME_KEY = 'cc.name';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** The invite code from ?join=..., kept for this browser tab until the person has joined. */
function captureJoin() {
  const p = new URLSearchParams(location.search);
  const code = p.get('join');
  if (code) {
    ss.set(JOIN_KEY, code);
    p.delete('join');
    history.replaceState(null, '', location.pathname + (p.toString() ? `?${p}` : '') + location.hash);
  }
  return ss.get(JOIN_KEY);
}

const LOGO = `<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9"/><ellipse cx="16" cy="16" rx="11" ry="7" transform="rotate(-35 16 16)"/><path d="M11 21l10-10M13 15l4 4M15 13l4 4M17 11l4 4"/></svg>`;

function shell(root, inner) {
  document.body.classList.add('gated');
  root.hidden = false;
  root.innerHTML = `<div class="authbox"><div class="brand authbrand">${LOGO}<span>${esc(POOL_NAME)}</span></div>${inner}</div>`;
}

function signedInAs(user) {
  return `<p class="muted small">Signed in as ${esc(user.email || user.displayName || 'you')} · <button type="button" class="linkbtn" data-signout>Sign out</button></p>`;
}

function wireSignOut(root) {
  root.querySelectorAll('[data-signout]').forEach(b => b.onclick = async () => { await signOut(auth); location.reload(); });
}

/**
 * Starts the gate. onReady(me) runs once, when the person is an active member.
 * onChange(me) runs if their own record changes later (for example, a new role).
 */
export function gate(onReady, onChange = () => {}) {
  const root = document.getElementById('gate');
  if (!configured) {
    shell(root, `<h2>Almost ready</h2><p>This site isn't connected to Firebase yet. Follow <b>SETUP.md</b> (step 4: paste the web app settings into <code>js/firebase-config.js</code>).</p>`);
    return;
  }
  const code = captureJoin();
  let started = false, unsub = null;

  onAuthStateChanged(auth, user => {
    if (unsub) { unsub(); unsub = null; }
    if (!user) {
      if (started) { location.reload(); return; }
      showSignIn(root, code);
      return;
    }
    shell(root, '<p class="muted">Loading…</p>');
    unsub = onSnapshot(doc(db, 'users', user.uid), { includeMetadataChanges: true }, async snap => {
      // Wait until the server has it (right after setup or joining, the first copy is only on this device).
      if (snap.metadata.hasPendingWrites) return;
      if (snap.exists()) {
        const me = { uid: user.uid, ...snap.data() };
        if (me.status === 'active') {
          ss.set(JOIN_KEY, null); ss.set(NAME_KEY, null);
          document.body.classList.remove('gated');
          root.hidden = true;
          if (!started) { started = true; mountAccount(me); onReady(me); }
          else { mountAccount(me); onChange(me); }
          return;
        }
        if (started) { location.reload(); return; }   // removed while using the app
        if (me.status === 'pending') return showPending(root, user, me);
        return showRemoved(root, user);
      }
      let setupDone = false;
      try { setupDone = (await getDoc(doc(db, 'settings', 'public'))).exists(); }
      catch (e) { return showProblem(root, user, e); }
      if (!setupDone) {
        return new URLSearchParams(location.search).has('setup') ? showSetup(root, user) : showNotSetUp(root, user);
      }
      if (ss.get(JOIN_KEY)) return showJoin(root, user, ss.get(JOIN_KEY));
      return showNoInvite(root, user);
    }, e => showProblem(root, user, e));
  });
}

// ---------- Sign in / create account ----------
function showSignIn(root, code) {
  let mode = 'in';
  const draw = msg => {
    shell(root, `
      ${code ? `<p class="invite">You've been invited to join <b>${esc(POOL_NAME)}</b>. Sign in, or create an account, to join.</p>` : ''}
      <button type="button" class="google" id="gBtn">
        <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Continue with Google
      </button>
      <div class="or"><span>or use email</span></div>
      <div class="seg" role="tablist">
        <button type="button" data-mode="in" class="${mode === 'in' ? 'on' : ''}">Sign in</button>
        <button type="button" data-mode="up" class="${mode === 'up' ? 'on' : ''}">Create account</button>
      </div>
      <form id="pwForm" class="authform" novalidate>
        ${mode === 'up' ? '<label>Your name<input name="name" autocomplete="name" placeholder="First Last" required></label>' : ''}
        <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
        <label>Password<input name="password" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}" required>
          ${mode === 'up' ? '<span class="muted small">At least 6 characters.</span>' : ''}</label>
        <button class="primary" type="submit">${mode === 'up' ? 'Create account' : 'Sign in'}</button>
        ${mode === 'in' ? '<button type="button" class="linkbtn" id="forgot">Forgot password?</button>' : ''}
      </form>
      <p id="authMsg" class="${msg?.ok ? 'okmsg' : 'errmsg'}" ${msg ? '' : 'hidden'}>${esc(msg?.text || '')}</p>`);
    root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; draw(); });
    const form = root.querySelector('#pwForm');
    const say = (text, ok = false) => { const m = root.querySelector('#authMsg'); m.hidden = false; m.className = ok ? 'okmsg' : 'errmsg'; m.textContent = text; };
    const busy = on => root.querySelectorAll('button').forEach(b => (b.disabled = on));

    root.querySelector('#gBtn').onclick = async () => {
      busy(true);
      try {
        await signInWithPopup(auth, new GoogleAuthProvider());
      } catch (e) {
        if (e.code === 'auth/popup-blocked') { await signInWithRedirect(auth, new GoogleAuthProvider()); return; }
        busy(false); say(friendly(e));
      }
    };
    form.onsubmit = async ev => {
      ev.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      const email = (f.email || '').trim();
      if (mode === 'up' && (f.name || '').trim().length < 2) { say('Enter your name, as the pool should show it.'); return; }
      busy(true);
      try {
        if (mode === 'up') {
          ss.set(NAME_KEY, f.name.trim());
          const cred = await createUserWithEmailAndPassword(auth, email, f.password || '');
          await updateProfile(cred.user, { displayName: f.name.trim() });
        } else {
          await signInWithEmailAndPassword(auth, email, f.password || '');
        }
      } catch (e) { busy(false); say(friendly(e)); }
    };
    const forgot = root.querySelector('#forgot');
    if (forgot) forgot.onclick = async () => {
      const email = form.email.value.trim();
      if (!email) { say('Type your email above first, then tap "Forgot password?".'); return; }
      busy(true);
      try {
        await sendPasswordResetEmail(auth, email);
        busy(false); say(`If there's an account for ${email}, a reset link is on its way. Check spam too.`, true);
      } catch (e) { busy(false); say(friendly(e)); }
    };
  };
  draw();
}

// ---------- After sign-in ----------
function showJoin(root, user, code) {
  const name = ss.get(NAME_KEY) || user.displayName || '';
  shell(root, `
    <h2>Join ${esc(POOL_NAME)}</h2>
    <p>This is the name everyone in the pool will see.</p>
    <form id="joinForm" class="authform">
      <label>Your name<input name="name" value="${esc(name)}" autocomplete="name" placeholder="First Last" required></label>
      <button class="primary" type="submit">Join the pool</button>
    </form>
    <p id="authMsg" class="errmsg" hidden></p>
    ${signedInAs(user)}`);
  wireSignOut(root);
  const form = root.querySelector('#joinForm');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const n = form.name.value.trim().replace(/\s+/g, ' ');
    const msg = root.querySelector('#authMsg');
    if (n.length < 2 || n.length > 60) { msg.hidden = false; msg.textContent = 'Enter a name between 2 and 60 characters.'; return; }
    form.querySelector('button').disabled = true;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        name: n, email: user.email, role: 'player', status: 'pending', inviteCode: code,
        provider: user.providerData?.[0]?.providerId || 'password', createdAt: serverTimestamp(),
      });
      // The live watcher switches to "waiting for approval".
    } catch (e) {
      form.querySelector('button').disabled = false;
      msg.hidden = false;
      msg.textContent = e.code === 'permission-denied'
        ? 'That invite link has expired (the manager made a new one). Ask the manager for the current link.'
        : friendly(e);
      if (e.code === 'permission-denied') ss.set(JOIN_KEY, null);
    }
  };
}

function showPending(root, user, me) {
  shell(root, `
    <h2>Thanks, ${esc(me.name.split(' ')[0])}!</h2>
    <p>You're signed up. The manager needs to approve you before you can see the pool and make picks.</p>
    <p class="muted">This page updates by itself as soon as you're approved.</p>
    ${signedInAs(user)}`);
  wireSignOut(root);
}

function showRemoved(root, user) {
  shell(root, `<h2>Account not active</h2><p>Your account isn't active in ${esc(POOL_NAME)} right now. If that's a mistake, ask the manager.</p>${signedInAs(user)}`);
  wireSignOut(root);
}

function showNoInvite(root, user) {
  shell(root, `<h2>You need an invite</h2><p>To join ${esc(POOL_NAME)}, open the invite link the manager sent you. It signs you in to the right place.</p>${signedInAs(user)}`);
  wireSignOut(root);
}

function showNotSetUp(root, user) {
  shell(root, `<h2>Not open yet</h2><p>${esc(POOL_NAME)} hasn't been set up yet. Check back soon.</p>${signedInAs(user)}`);
  wireSignOut(root);
}

function showProblem(root, user, e) {
  shell(root, `<h2>Something went wrong</h2><p class="errmsg">${esc(friendly(e))}</p><p><button type="button" class="primary" onclick="location.reload()">Try again</button></p>${signedInAs(user)}`);
  wireSignOut(root);
}

// One-time: the first person to open the site with ?setup becomes the admin.
function showSetup(root, user) {
  const name = ss.get(NAME_KEY) || user.displayName || '';
  shell(root, `
    <h2>Set up ${esc(POOL_NAME)}</h2>
    <p>You're the first one here. Creating the pool makes <b>you the admin</b>. This can only happen once.</p>
    <form id="setupForm" class="authform">
      <label>Your name<input name="name" value="${esc(name)}" required></label>
      <button class="primary" type="submit">Create the pool</button>
    </form>
    <p id="authMsg" class="errmsg" hidden></p>
    ${signedInAs(user)}`);
  wireSignOut(root);
  const form = root.querySelector('#setupForm');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const n = form.name.value.trim().replace(/\s+/g, ' ');
    const msg = root.querySelector('#authMsg');
    if (n.length < 2) { msg.hidden = false; msg.textContent = 'Enter your name.'; return; }
    form.querySelector('button').disabled = true;
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'settings', 'pool'), { name: POOL_NAME, season: 2027, ownerUid: user.uid, createdAt: serverTimestamp() });
      b.set(doc(db, 'settings', 'public'), { name: POOL_NAME, setupDone: true });
      b.set(doc(db, 'settings', 'invite'), { code: newCode(), updatedAt: serverTimestamp(), updatedBy: user.uid });
      b.set(doc(db, 'settings', 'roster'), { names: { [user.uid]: n } });
      b.set(doc(db, 'users', user.uid), {
        name: n, email: user.email, role: 'admin', status: 'active', inviteCode: '',
        provider: user.providerData?.[0]?.providerId || 'password', createdAt: serverTimestamp(),
      });
      await b.commit();
      const p = new URLSearchParams(location.search); p.delete('setup');
      history.replaceState(null, '', location.pathname + (p.toString() ? `?${p}` : ''));
    } catch (e) {
      form.querySelector('button').disabled = false;
      msg.hidden = false;
      msg.textContent = e.code === 'permission-denied' ? 'The pool is already set up, or the security rules aren\'t published yet (SETUP.md, step 6).' : friendly(e);
    }
  };
}

// ---------- Account menu (header) ----------
const ROLE = { player: 'Player', manager: 'Manager', admin: 'Admin' };

function mountAccount(me) {
  const btn = document.getElementById('acctBtn');
  const dlg = document.getElementById('acctDlg');
  if (!btn || !dlg) return;
  const initials = me.name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  btn.hidden = false;
  btn.textContent = initials;
  btn.title = `${me.name} (${ROLE[me.role]})`;
  document.querySelectorAll('[data-tab="members"]').forEach(t => (t.hidden = !(me.role === 'manager' || me.role === 'admin')));
  btn.onclick = () => {
    dlg.innerHTML = `
      <div class="head"><h2>Your account</h2><button type="button" data-close>Close</button></div>
      <div class="body">
        <p><b>${esc(me.name)}</b><br><span class="muted">${esc(auth.currentUser?.email || me.email)} · ${ROLE[me.role]}</span></p>
        <form id="nameForm" class="authform">
          <label>Name shown in the pool<input name="name" value="${esc(me.name)}" required></label>
          <button type="submit">Save name</button>
        </form>
        <p id="acctMsg" class="errmsg" hidden></p>
        <p><button type="button" class="primary" data-signout>Sign out</button></p>
      </div>`;
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    wireSignOut(dlg);
    const f = dlg.querySelector('#nameForm');
    f.onsubmit = async ev => {
      ev.preventDefault();
      const n = f.name.value.trim().replace(/\s+/g, ' ');
      const m = dlg.querySelector('#acctMsg');
      if (n.length < 2 || n.length > 60) { m.hidden = false; m.textContent = 'Between 2 and 60 characters.'; return; }
      try {
        await updateDoc(doc(db, 'users', me.uid), { name: n, updatedAt: serverTimestamp() });
        // The name other players see. If the list doesn't exist yet, the next Members visit creates it.
        await updateDoc(doc(db, 'settings', 'roster'), { [`names.${me.uid}`]: n }).catch(() => {});
        dlg.close();
      }
      catch (e) { m.hidden = false; m.textContent = friendly(e); }
    };
    dlg.showModal();
  };
}
