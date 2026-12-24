// The players' half of Manage: approvals, invite link, roles, removing and restoring people. (Looks: manageview.js.)
// One read of the members list per visit; every change updates the list in place without re-reading.
import { getDoc, setDoc, updateDoc, serverTimestamp, newCode, friendly } from './fb.js';
import { ldoc, openLeague, inviteUrl as urlFor } from './league.js';
import { FORMER } from './picks.js';
import { setWaiting } from './auth.js';
import { ask, morph, openSheet, toast } from './ui.js';
import { ROLE } from './state.js';
import { joiningHtml, playersHtml, editHtml, waitHtml, problemHtml } from './manageview.js';

/**
 * Keeps info/roster (the names every member can see) in step with approved members.
 * Names of removed players stay, filed under "former:", so their old picks still show a name but they no longer count.
 */
async function syncRoster(users) {
  const ref = ldoc('info', 'roster');
  const s = await getDoc(ref);
  const names = s.exists() ? { ...(s.data().names || {}) } : {};
  let changed = !s.exists();
  for (const u of users) {
    const old = FORMER + u.uid;
    if (u.status === 'active') {
      if (names[u.uid] !== u.name || old in names) { names[u.uid] = u.name; delete names[old]; changed = true; }
    } else if (u.uid in names) { names[old] = names[u.uid]; delete names[u.uid]; changed = true; }
  }
  if (changed) await setDoc(ref, { names });
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

/** Can `me` change this person's status? Never yourself; co-managers can't touch the manager. */
export const canManage = (me, u) => me.uid !== u.uid && (me.role === 'admin' || u.role !== 'admin');

/** v: the players' box. top: the box above the week, for people waiting to join. usersPromise: the members list, already being read. */
export async function renderMembers(v, top, me, usersPromise) {
  v.innerHTML = waitHtml();
  let users, invite;
  try {
    const [us, inv] = await Promise.all([usersPromise, getDoc(ldoc('info', 'invite'))]);
    users = us;
    invite = inv.exists() ? inv.data().code : '';
  } catch (e) { v.innerHTML = problemHtml("The players didn't load", friendly(e)); return; }
  syncRoster(users).catch(() => { /* retried on the next visit */ });
  const inviteUrl = () => urlFor(openLeague().id, invite), find = uid => users.find(u => u.uid === uid);
  const say = (text, ms = 4000) => toast({ id: 'manage', text, ms }), trouble = e => say(friendly(e), 8000);

  const draw = () => {
    if (!v.isConnected) return;
    morph(top, joiningHtml(users));
    morph(v, playersHtml({ users, me: me.uid, league: openLeague().name, invite: inviteUrl(), canEdit: u => canManage(me, u) }));
  };

  async function setStatus(u, status) {
    const before = u.status;
    await updateDoc(ldoc('members', u.uid), { status, statusBy: me.uid, statusAt: serverTimestamp(), updatedAt: serverTimestamp() });
    u.status = status;
    syncRoster(users).catch(() => {});
    if (before === 'pending') setWaiting(users.filter(x => x.status === 'pending').length);
    draw();
    say(status === 'active' ? `${u.name} is in the league.` : before === 'pending' ? `${u.name} was declined.` : `${u.name} was removed.`);
  }

  top.onclick = v.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { act, uid, edit, copy: what } = b.dataset;
    if (edit) return openEdit(find(edit));
    if (what) {
      const active = users.filter(u => u.status === 'active'), ok = await copy(what === 'invite' ? inviteUrl() : active.map(u => u.email).join(', '));
      return say(!ok ? "Couldn't copy." : what === 'invite' ? 'Invite link copied.' : `Copied ${active.length} emails. Paste into Bcc.`);
    }
    if (act) {
      b.disabled = true;
      try { await setStatus(find(uid), act); } catch (x) { b.disabled = false; trouble(x); }
    }
    if ('newlink' in b.dataset) {
      if (!await ask({ title: 'Make a new invite link?', text: "The current link stops working for anyone who hasn't signed up yet.", yes: 'Make a new link' })) return;
      const code = newCode();
      try {
        await updateDoc(ldoc('info', 'invite'), { code, updatedAt: serverTimestamp(), updatedBy: me.uid });
        invite = code; draw(); say('New link made. The old one no longer works.');
      } catch (x) { trouble(x); }
    }
  };
  v.onsubmit = async e => {
    e.preventDefault();
    const name = e.target.name.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { say('Use at least 2 letters.'); return; }
    try {
      await updateDoc(ldoc(), { name, updatedAt: serverTimestamp() });
      openLeague().name = name;
      document.getElementById('leagueName').textContent = name;
      draw(); say('League name saved.');
    } catch (x) { trouble(x); }
  };

  /** One player: their role (the manager only) and removing them. */
  function openEdit(u) {
    const d = openSheet({ title: u.name, html: editHtml(u, me.role === 'admin') });
    const sel = d.querySelector('[data-role]'), save = d.querySelector('[data-saverole]'), msg = d.querySelector('.errmsg');
    const tell = x => { msg.hidden = false; msg.textContent = friendly(x); };
    if (sel) sel.onchange = () => { save.disabled = sel.value === u.role; };
    if (save) save.onclick = async () => {
      const role = sel.value;
      if (role === 'admin' && !await ask({ title: `Make ${u.name} a manager too?`, text: "They could change everyone's roles, including yours. To just get help running the league, choose Co-manager.", yes: 'Make manager' })) { sel.value = u.role; save.disabled = true; return; }
      save.disabled = true;
      try {
        await updateDoc(ldoc('members', u.uid), { role, updatedAt: serverTimestamp() });
        u.role = role; draw(); d.close(); say(`${u.name} is now a ${ROLE[role].toLowerCase()}.`);
      } catch (x) { save.disabled = false; tell(x); }
    };
    d.querySelector('[data-remove]').onclick = async e => {
      if (!await ask({ title: `Remove ${u.name}?`, text: "They won't be able to see the league or make picks. You can restore them later.", yes: 'Remove' })) return;
      e.target.disabled = true;
      try { await setStatus(u, 'removed'); d.close(); } catch (x) { e.target.disabled = false; tell(x); }
    };
  }
  draw();
}
