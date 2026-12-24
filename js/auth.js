// Sign-in gate. The app shows only once the person is signed in AND an active member of the league they opened.
//
// Screens: not configured -> sign in / create account -> your name -> your leagues (join, start, switch;
//          the site admin also approves new leagues here) -> waiting for approval -> the app.
// Your own member record in the open league is watched live, so approval (or removal) takes effect at once.
import {
  configured, auth, db, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signInWithPopup, signInWithRedirect, GoogleAuthProvider, signOut, updateProfile,
  doc, setDoc, updateDoc, onSnapshot, serverTimestamp, friendly, query, where, getDocs,
} from './fb.js';
import {
  setOpenLeague, openLeague, ldoc, lcol, lastLeague, rememberLeague, loadAccount, createAccount, saveAccount, isSiteAdmin,
  loadRequest, askForLeague, clearRequest, makeLeague, declineRequest, loadSite, loadLeague, loadMembership, joinLeague, LEAGUE_SEASON,
} from './league.js';
import { openSheet, esc } from './ui.js';
import { ROLE } from './state.js';
import { wipe, lastSeen } from './keep.js';

export const POOL_NAME = "Coach's Corner";
const JOIN_KEY = 'cc.join', NAME_KEY = 'cc.name', HUB_KEY = 'cc.hub';
const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** The invite from ?league=...&join=..., kept for this browser tab until it has been used: { lid, code } or null. */
function captureJoin() {
  const p = new URLSearchParams(location.search);
  if (p.get('join')) {
    ss.set(JOIN_KEY, JSON.stringify({ lid: p.get('league') || '', code: p.get('join') }));
    p.delete('join'); p.delete('league');
    history.replaceState(null, '', location.pathname + (p.toString() ? `?${p}` : '') + location.hash);
  }
  try { return JSON.parse(ss.get(JOIN_KEY)); } catch { return null; }
}

/** The name on one side, one thing to do on the other. */
export const gateHtml = inner => `<div class="authmark"><h1>Coach's<br>Corner</h1></div><div class="authbox"><div>${inner}</div></div>`;
function shell(root, inner) {
  document.body.classList.add('gated');
  root.hidden = false;
  root.innerHTML = gateHtml(inner);
}

/** While something loads: clears the sign-in form. If the page is already showing what was kept, it stays as it is. */
function waiting(root) { if (document.body.classList.contains('gated')) root.innerHTML = ''; }

function signedInAs(user) {
  return `<p class="signed">Signed in as ${esc(user.email || user.displayName || 'you')}. <button type="button" class="linkbtn" data-signout>Sign out</button></p>`;
}
function wire(root) {
  root.querySelectorAll('[data-signout]').forEach(b => b.onclick = async () => { wipe(); await signOut(auth); location.reload(); });
  root.querySelectorAll('[data-hub]').forEach(b => b.onclick = goToHub);
}
/** Back to the list of leagues. A reload clears everything held for the league that was open. */
function goToHub() { ss.set(HUB_KEY, '1'); location.reload(); }

const cleanName = s => s.trim().replace(/\s+/g, ' ');
const nameOk = n => n.length >= 2 && n.length <= 60;

/**
 * Runs a form: checks, disables its button while `go(form)` runs, and shows any problem under it.
 * explain(e) can turn an error into a better message.
 */
function onSubmit(root, sel, go, explain = friendly) {
  const form = root.querySelector(sel);
  form.onsubmit = async ev => {
    ev.preventDefault();
    const msg = form.querySelector('.errmsg'), btn = form.querySelector('[type=submit]');
    const say = t => { msg.hidden = !t; msg.textContent = t || ''; };
    say(''); btn.disabled = true;
    try { const problem = await go(form); if (problem) say(problem); }
    catch (e) { say(explain(e)); }
    btn.disabled = false;
  };
}

/**
 * Starts the gate. onReady(me) runs once, when the person has opened a league they're an active member of.
 * me = their member record + { uid, league: { id, name }, leagues: { id: name } }.
 * onChange(me) runs if their own record changes later (for example, a new role).
 * onEarly(uid, lid) runs as soon as we know who they are and which league they had open last, so their picks can be
 * asked for at the same moment as their account instead of after it. (The rules still decide what they get.)
 */
export function gate(onReady, onChange = () => {}, onEarly = () => {}) {
  const root = document.getElementById('gate');
  if (!configured) {
    shell(root, `<h2>Almost ready</h2><p>This site isn't connected to Firebase yet. Follow <b>SETUP.md</b> (step 4: paste the web app settings into <code>js/firebase-config.js</code>).</p>`);
    return;
  }
  const invite = captureJoin();
  let signedIn = null;
  onAuthStateChanged(auth, async user => {
    if (signedIn && signedIn !== user?.uid) { wipe(); location.reload(); return; }   // signed out, or switched account
    // What was kept on this device belongs to whoever was here last. If that isn't who this is, it goes now.
    const kept = lastSeen();
    if (kept && kept.uid !== user?.uid) { wipe(); if (!document.body.classList.contains('gated')) { location.reload(); return; } }
    if (!user) { showSignIn(root, !!invite); return; }
    if (signedIn) return;
    signedIn = user.uid;
    waiting(root);
    try { await afterSignIn(root, user, onReady, onChange, onEarly); }
    catch (e) { showProblem(root, user, e); }
  });
}

// ---------- Sign in / create account ----------
/** mode 'in', or 'up' for a new account. keep: the name and email they had typed before switching. */
export const signInHtml = (mode, invited, keep = {}) => `
  <h2>${invited ? "You're invited" : mode === 'up' ? 'Create your account' : 'Sign in'}</h2>
  ${invited ? `<p>${mode === 'up' ? 'Create an account' : 'Sign in'} to join the league.</p>` : ''}
  <button type="button" class="btn wide google" id="gBtn"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Continue with Google</button>
  <div class="or"><span>or use email</span></div>
  <form id="pwForm" class="authform" novalidate>
    ${mode === 'up' ? `<label>Your name<input name="name" autocomplete="name" placeholder="First and last" value="${esc(keep.name)}" required></label>` : ''}
    <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" value="${esc(keep.email)}" required></label>
    <label>Password<input name="password" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}" required>
      ${mode === 'up' ? '<span class="dim">At least 6 characters</span>' : ''}</label>
    <p id="authMsg" class="errmsg" role="alert" hidden></p>
    <button class="btn dark wide" type="submit">${mode === 'up' ? 'Create account' : 'Sign in'}</button>
  </form>
  <div class="authmore">${mode === 'up' ? '<span>Already have an account?</span><button type="button" class="linkbtn" data-mode="in">Sign in</button>'
    : '<button type="button" class="linkbtn" id="forgot">Forgot password?</button><button type="button" class="linkbtn" data-mode="up">Create an account</button>'}</div>`;

function showSignIn(root, invited) {
  let mode = invited ? 'up' : 'in', keep = {};   // most people opening an invite are new
  const draw = () => {
    shell(root, signInHtml(mode, invited, keep));
    const form = root.querySelector('#pwForm');
    root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { keep = { name: form.elements.name?.value ?? keep.name, email: form.email.value }; mode = b.dataset.mode; draw(); });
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
      if (mode === 'up' && (f.name || '').trim().length < 2) { say('Enter your name, as your league should show it.'); return; }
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
let early = null;   // the league opened last time, asked for at the same moment as the account

/** Watches your own member record in a league. What arrives before anyone listens is held for them. */
function watchMember(lid, uid) {
  const w = { snap: null, err: null, on: null, fail: null };
  onSnapshot(doc(db, 'leagues', lid, 'members', uid), { includeMetadataChanges: true },
    s => { if (w.on) w.on(s); else w.snap = s; }, e => { if (w.fail) w.fail(e); else w.err = e; });
  w.listen = (on, fail) => { w.on = on; w.fail = fail; if (w.err) fail(w.err); else if (w.snap) on(w.snap); };
  return w;
}

async function afterSignIn(root, user, onReady, onChange, onEarly) {
  const before = lastLeague(user.uid);
  if (before && !ss.get(JOIN_KEY) && !ss.get(HUB_KEY)) {
    early = { lid: before, league: loadLeague(before), member: watchMember(before, user.uid) };
    early.league.catch(() => { /* reported when it's opened */ });
    setOpenLeague({ id: before, name: '' });
    onEarly(user.uid, before);
  }
  let acct = await loadAccount(user);
  if (!acct) {
    const known = cleanName(ss.get(NAME_KEY) || user.displayName || '');
    const name = nameOk(known) ? known : await askName(root, user);
    await createAccount(user, name);
    ss.set(NAME_KEY, null);
    acct = { name, email: user.email, leagues: {} };
  }
  const app = { root, user, acct, onReady, onChange };

  let invite = null;
  try { invite = JSON.parse(ss.get(JOIN_KEY)); } catch { /* none */ }
  if (invite) {
    const league = invite.lid ? await loadLeague(invite.lid) : null;
    if (!league) { ss.set(JOIN_KEY, null); return showHub(app, 'That invite link is out of date. Ask the league\'s manager for the current one.'); }
    if (await loadMembership(league.id, user.uid)) { ss.set(JOIN_KEY, null); await addToMine(app, league); return enter(app, league.id); }
    return showJoin(app, league, invite.code);
  }

  const wantHub = ss.get(HUB_KEY) || new URLSearchParams(location.search).has('setup');
  ss.set(HUB_KEY, null);
  const mine = Object.keys(acct.leagues), last = lastLeague(user.uid);
  const lid = mine.includes(last) ? last : mine.length === 1 ? mine[0] : null;
  if (lid && !wantHub) return enter(app, lid);
  return showHub(app);
}

function askName(root, user) {
  return new Promise(done => {
    shell(root, `
      <h2>What's your name?</h2>
      <p>This is the name people in your leagues will see.</p>
      <form id="nameForm" class="authform">
        <label>Your name<input name="name" autocomplete="name" placeholder="First Last" required></label>
        <button class="btn dark wide" type="submit">Continue</button><p class="errmsg" role="alert" hidden></p>
      </form>${signedInAs(user)}`);
    wire(root);
    onSubmit(root, '#nameForm', async f => {
      const n = cleanName(f.name.value);
      if (!nameOk(n)) return 'Enter a name between 2 and 60 characters.';
      done(n);
    });
  });
}

/** Puts a league on your own list (or updates its name there). */
async function addToMine(app, league) {
  if (app.acct.leagues[league.id] === league.name) return;
  app.acct.leagues = { ...app.acct.leagues, [league.id]: league.name };
  await saveAccount(app.user.uid, { leagues: app.acct.leagues });
}

// ---------- Your leagues ----------
async function showHub(app, notice = '') {
  const { root, user, acct } = app;
  waiting(root);
  const site = await isSiteAdmin(user.uid);
  if (!site.exists) return new URLSearchParams(location.search).has('setup') ? showSetup(app) : showNotSetUp(app);
  let request = null, all = null;
  if (site.admin) all = await loadSite();
  else {
    request = await loadRequest(user.uid);
    if (request?.status === 'approved') {
      const league = await loadLeague(request.lid);
      if (league) { await addToMine(app, league); notice = `Your league "${league.name}" is ready.`; }
      await clearRequest(user.uid);
      request = null;
    }
  }
  const mine = Object.entries(acct.leagues).sort((a, b) => a[1].localeCompare(b[1]));
  shell(root, `
    ${notice ? `<p class="okmsg">${esc(notice)}</p>` : ''}
    <h2>Your leagues</h2>
    ${mine.length ? `<div class="lglist">${mine.map(([id, name]) => `<button type="button" data-open="${esc(id)}"><b>${esc(name)}</b><span>Open</span></button>`).join('')}</div>`
      : '<p>You\'re not in a league yet.</p>'}
    <p class="dim small">To join a league, open the invite link its manager sent you.</p>
    ${request?.status === 'waiting'
      ? `<p class="ask-note">You asked to start <b>${esc(request.leagueName)}</b>. The site admin needs to approve it. Check back here.</p>`
      : `<details class="fold lgstart" ${mine.length ? '' : 'open'}><summary>Start a league</summary>
        ${request?.status === 'declined' ? `<p class="dim small">Your request for "${esc(request.leagueName)}" wasn't approved. You can ask again.</p>` : ''}
        <p class="small">You'll be its manager: you invite the players, open each week and run the money.${site.admin ? '' : ' The site admin approves new leagues.'}</p>
        <form id="startForm" class="authform">
          <label>League name<input name="league" maxlength="60" placeholder="Friday Night Picks" required></label>
          <button class="btn dark wide" type="submit">${site.admin ? 'Create league' : 'Ask to start it'}</button><p class="errmsg" role="alert" hidden></p>
        </form></details>`}
    ${all ? siteHtml(all) : ''}
    ${signedInAs(user)}`);
  wire(root);
  root.querySelectorAll('[data-open]').forEach(b => b.onclick = () => enter(app, b.dataset.open).catch(e => showProblem(root, user, e)));
  if (root.querySelector('#startForm')) onSubmit(root, '#startForm', async f => {
    const n = cleanName(f.league.value);
    if (!nameOk(n)) return 'Enter a league name between 2 and 60 characters.';
    if (site.admin) {
      const id = await makeLeague(user.uid, { uid: user.uid, name: acct.name, email: user.email }, n, false);
      await addToMine(app, { id, name: n });
      await enter(app, id);
    } else {
      await askForLeague(user, acct.name, n);
      await showHub(app);
    }
  });
  if (all) wireSite(app, all);
}

// The site admin's part: requests to answer, and the list of leagues (names only: what's inside stays private).
function siteHtml({ waiting, leagues }) {
  return `<section class="lgsite">
    <h2>Leagues waiting for your OK</h2>
    ${waiting.map(r => `<div class="lgreq"><div><b>${esc(r.leagueName)}</b><br><span class="dim small">${esc(r.name)}, ${esc(r.email)}</span></div>
      <div class="acts"><button type="button" class="btn slim dark" data-yes="${esc(r.uid)}">Approve</button><button type="button" class="btn slim" data-no="${esc(r.uid)}">Decline</button></div></div>`).join('') || '<p>None right now.</p>'}
    <p class="errmsg" id="siteMsg" hidden></p>
    <details class="fold"><summary>All leagues (${leagues.length})</summary>${leagues.map(l => `<p class="small"><b>${esc(l.name)}</b> <span class="dim">started by ${esc(l.ownerName)}</span></p>`).join('')}</details>
  </section>`;
}
function wireSite(app, { waiting }) {
  const act = (sel, go) => app.root.querySelectorAll(sel).forEach(b => b.onclick = async () => {
    const r = waiting.find(x => x.uid === (b.dataset.yes || b.dataset.no));
    app.root.querySelectorAll('.lgsite button').forEach(x => (x.disabled = true));
    try { await showHub(app, await go(r)); }
    catch (e) { app.root.querySelectorAll('.lgsite button').forEach(x => (x.disabled = false)); const m = app.root.querySelector('#siteMsg'); if (m) { m.hidden = false; m.textContent = friendly(e); } }
  });
  act('[data-yes]', async r => { await makeLeague(app.user.uid, r, r.leagueName, true); return `"${r.leagueName}" is ready. Tell ${r.name} to sign in again.`; });
  act('[data-no]', async r => { await declineRequest(r.uid); return `Declined "${r.leagueName}".`; });
}

// ---------- Joining and opening a league ----------
function showJoin(app, league, code) {
  const { root, user, acct } = app;
  shell(root, `
    <h2>Join ${esc(league.name)}</h2>
    <p>This is the name everyone in the league will see.</p>
    <form id="joinForm" class="authform">
      <label>Your name<input name="name" value="${esc(acct.name)}" autocomplete="name" placeholder="First Last" required></label>
      <button class="btn dark wide" type="submit">Join the league</button><p class="errmsg" role="alert" hidden></p>
    </form>
    <p class="small"><button type="button" class="linkbtn" data-hub>Not now, show my leagues</button></p>
    ${signedInAs(user)}`);
  wire(root);
  root.querySelector('[data-hub]').onclick = () => { ss.set(JOIN_KEY, null); goToHub(); };
  onSubmit(root, '#joinForm', async f => {
    const n = cleanName(f.name.value);
    if (!nameOk(n)) return 'Enter a name between 2 and 60 characters.';
    await joinLeague(league.id, user, n, code);
    ss.set(JOIN_KEY, null);
    await addToMine(app, league);
    await enter(app, league.id);
  }, e => e.code === 'permission-denied' ? 'That invite link has expired (the manager made a new one). Ask the manager for the current link.' : friendly(e));
}

/** Opens a league: watches your member record there, and shows the app once (and while) you're active. */
async function enter(app, lid) {
  const { root, user, acct } = app;
  waiting(root);
  const league = await (early?.lid === lid ? early.league : loadLeague(lid));
  if (!league) { await dropLeague(app, lid); return showHub(app, 'That league no longer exists.'); }
  addToMine(app, league).catch(() => { /* only refreshes the name on your list */ });
  setOpenLeague({ id: lid, name: league.name });
  let started = false;
  (early?.lid === lid ? early.member : watchMember(lid, user.uid)).listen(snap => {
    // Wait until the server has it (right after joining, the first copy is only on this device).
    if (snap.metadata.hasPendingWrites || (!snap.exists() && snap.metadata.fromCache)) return;
    const rec = snap.exists() ? snap.data() : { status: 'removed', name: acct.name };
    if (rec.status === 'active') {
      const me = { uid: user.uid, ...rec, league: openLeague(), leagues: acct.leagues };
      rememberLeague(user.uid, lid);
      document.body.classList.remove('gated');
      root.hidden = true;
      mountAccount(me);
      if (!started) { started = true; app.onReady(me); } else app.onChange(me);
      return;
    }
    wipe();
    if (started || !document.body.classList.contains('gated')) { location.reload(); return; }   // removed, or no longer active since last time
    rec.status === 'pending' ? showPending(app, league, rec) : showRemoved(app, league);
  }, e => showProblem(root, user, e));
}

async function dropLeague(app, lid) {
  const { [lid]: _, ...rest } = app.acct.leagues;
  app.acct.leagues = rest;
  rememberLeague(app.user.uid, null);
  await saveAccount(app.user.uid, { leagues: rest });
}

function showPending({ root, user }, league, me) {
  shell(root, `
    <h2>Waiting for an OK</h2>
    <p>You asked to join <b>${esc(league.name)}</b>. Once its manager approves you, you can make picks.</p>
    <p>This page opens the league by itself when that happens.</p>
    <p class="small"><button type="button" class="linkbtn" data-hub>My leagues</button></p>
    ${signedInAs(user)}`);
  wire(root);
}

function showRemoved(app, league) {
  const { root, user } = app;
  shell(root, `<h2>Not active in this league</h2><p>You're not an active member of <b>${esc(league.name)}</b> right now. If that's a mistake, ask its manager.</p>
    <p class="small"><button type="button" class="linkbtn" data-hub>My leagues</button> <button type="button" class="linkbtn" id="dropLg">Take it off my list</button></p>${signedInAs(user)}`);
  wire(root);
  root.querySelector('#dropLg').onclick = async () => { try { await dropLeague(app, league.id); goToHub(); } catch (e) { showProblem(root, user, e); } };
}

function showNotSetUp({ root, user }) {
  shell(root, `<h2>Not open yet</h2><p>${esc(POOL_NAME)} hasn't been set up yet. Check back soon.</p>${signedInAs(user)}`);
  wire(root);
}

function showProblem(root, user, e) {
  console.error(e);
  shell(root, `<h2>Something went wrong</h2><p>${esc(friendly(e))}</p><p><button type="button" class="btn dark wide" onclick="location.reload()">Try again</button></p>${signedInAs(user)}`);
  wire(root);
}

// One-time: the first person to open a brand-new site with ?setup becomes the site admin.
function showSetup(app) {
  const { root, user } = app;
  shell(root, `
    <h2>Set up ${esc(POOL_NAME)}</h2>
    <p>You're the first one here. This makes <b>you the site admin</b>, who approves new leagues. It can only happen once.</p>
    <form id="setupForm" class="authform"><button class="btn dark wide" type="submit">Set up the site</button><p class="errmsg" role="alert" hidden></p></form>
    ${signedInAs(user)}`);
  wire(root);
  onSubmit(root, '#setupForm', async () => {
    await setDoc(doc(db, 'settings', 'pool'), { name: POOL_NAME, season: LEAGUE_SEASON, ownerUid: user.uid, createdAt: serverTimestamp() });
    const p = new URLSearchParams(location.search); p.delete('setup');
    history.replaceState(null, '', location.pathname + (p.toString() ? `?${p}` : ''));
    await showHub(app, 'Coach\'s Corner is set up.');
  }, e => e.code === 'permission-denied' ? 'The site is already set up, or the security rules aren\'t published yet (SETUP.md, step 6).' : friendly(e));
}

// ---------- Account (the initials at the top right) ----------
let waitingN = 0;
function showWaiting() {
  const b = document.getElementById('acctBtn');
  if (waitingN) b.dataset.waiting = waitingN; else delete b.dataset.waiting;
  b.setAttribute('aria-label', waitingN ? `Your account. ${waitingN} waiting to join` : 'Your account');
}
/** Managers: how many people are waiting to join. One small read per visit. */
export const setWaiting = n => { waitingN = n; showWaiting(); };
export async function countWaiting() {
  try { waitingN = (await getDocs(query(lcol('members'), where('status', '==', 'pending')))).size; showWaiting(); } catch { /* not important enough to say */ }
}

const isDark = () => document.documentElement.dataset.theme === 'dark';
function setTheme(dark) {
  if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name=theme-color]').content = dark ? '#141414' : '#ffffff';
  try { localStorage.setItem('cc.theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
  dispatchEvent(new Event('cc-theme'));
}

/** The account sheet's contents (also shown in tests/ui.html). */
export function accountHtml(me, email, waiting, dark) {
  const manager = me.role === 'manager' || me.role === 'admin', row = (attr, text, note, cls = '') => `<button type="button" class="acct-row ${cls}" ${attr}>${text}<span>${note}</span></button>`;
  return `<p><b>${esc(me.name)}</b><br><span class="dim">${esc(email)}</span></p>
    ${row('data-tab="money"', 'Money', 'Your balance and the prizes', 'first')}
    ${manager ? row('data-tab="members"', 'Manage', waiting ? `${waiting} waiting to join` : 'Picks, players and invites') : ''}
    ${row('data-hub', 'Leagues', esc(me.league.name))}
    ${row(`data-theme-set role="switch" aria-checked="${dark}"`, 'Dark mode', dark ? 'On' : 'Off')}
    <form class="acct-form" id="nameForm"><label for="acctName">Your name in this league</label>
      <div><input id="acctName" name="name" value="${esc(me.name)}" autocomplete="name" required><button type="submit" class="btn">Save</button></div><p class="errmsg" hidden></p></form>
    <button type="button" class="btn wide" data-signout>Sign out</button>`;
}

function mountAccount(me) {
  const btn = document.getElementById('acctBtn'), title = document.getElementById('leagueName');
  title.textContent = title.title = me.league.name;
  btn.textContent = me.name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  showWaiting();
  btn.onclick = () => {
    const d = openSheet({ title: `${ROLE[me.role]}, ${me.league.name}`, html: accountHtml(me, auth.currentUser?.email || me.email, waitingN, isDark()) });
    wire(d);
    d.querySelector('[data-theme-set]').onclick = e => {
      const b = e.currentTarget, dark = !isDark();
      setTheme(dark);
      b.setAttribute('aria-checked', dark); b.querySelector('span').textContent = dark ? 'On' : 'Off';
    };
    onSubmit(d, '#nameForm', async f => {
      const n = cleanName(f.name.value);
      if (!nameOk(n)) return 'Between 2 and 60 characters.';
      await updateDoc(ldoc('members', me.uid), { name: n, updatedAt: serverTimestamp() });
      // The name other players see.
      await updateDoc(ldoc('info', 'roster'), { [`names.${me.uid}`]: n });
      d.close();
    });
  };
}
