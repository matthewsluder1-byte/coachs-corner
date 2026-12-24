// Members page (manager and admin): invite link, approvals, roles, removing and restoring players.
// One read of the users list per visit; every change updates the list in place without re-reading.
import { db, doc, getDoc, setDoc, updateDoc, serverTimestamp, newCode, friendly } from './fb.js';

/**
 * Keeps settings/roster (the names every member can see) in step with approved members.
 * Names of removed players stay, so their old picks still show a name.
 */
async function syncRoster(users) {
  const ref = doc(db, 'settings', 'roster');
  const s = await getDoc(ref);
  const names = s.exists() ? { ...(s.data().names || {}) } : {};
  let changed = !s.exists();
  for (const u of users) if (u.status === 'active' && names[u.uid] !== u.name) { names[u.uid] = u.name; changed = true; }
  if (changed) await setDoc(ref, { names });
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLE = { player: 'Player', manager: 'Manager', admin: 'Admin' };
const when = t => t?.toDate ? t.toDate().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

/** Can `me` change this person's status? Never yourself; managers can't touch admins. */
export const canManage = (me, u) => me.uid !== u.uid && (me.role === 'admin' || u.role !== 'admin');

/** usersPromise: the members list, already being read by the page around this one. */
export async function renderMembers(v, me, usersPromise) {
  v.innerHTML = '<p class="muted">Loading members…</p>';
  let users, invite;
  try {
    const [us, inv] = await Promise.all([usersPromise, getDoc(doc(db, 'settings', 'invite'))]);
    users = us;
    invite = inv.exists() ? inv.data().code : '';
  } catch (e) {
    v.innerHTML = `<p class="err">Couldn't load members: ${esc(friendly(e))}</p>`;
    return;
  }
  syncRoster(users).catch(() => { /* retried on the next visit */ });
  const inviteUrl = () => `${location.origin}${location.pathname}?join=${encodeURIComponent(invite)}`;
  let flash = '';

  const draw = () => {
    if (!v.isConnected) return;
    const byName = (a, b) => a.name.localeCompare(b.name);
    const pending = users.filter(u => u.status === 'pending').sort(byName);
    const active = users.filter(u => u.status === 'active').sort(byName);
    const removed = users.filter(u => u.status === 'removed').sort(byName);
    const roleCell = u => me.role === 'admin' && u.uid !== me.uid
      ? `<select data-role="${esc(u.uid)}" aria-label="Role for ${esc(u.name)}">${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : `<span class="tag ${u.role !== 'player' ? 'warn' : ''}">${ROLE[u.role]}</span>`;

    v.innerHTML = `
      <section class="members">
        ${flash ? `<p class="okmsg">${esc(flash)}</p>` : ''}
        <h3>Invite link</h3>
        <div class="invitebox">
          <input id="inviteUrl" readonly value="${esc(inviteUrl())}" aria-label="Invite link">
          <button type="button" id="copyInvite" class="primary">Copy</button>
          <button type="button" id="newInvite">New link</button>
        </div>
        <p class="muted small">Send this to people you want in the pool. They sign up with it and wait for your approval.
          "New link" turns the old one off (people already signed up aren't affected).</p>

        <h3>Waiting for approval (${pending.length})</h3>
        ${pending.length ? `<div class="mlist">${pending.map(u => `
          <div class="mrow">
            <div class="who"><b>${esc(u.name)}</b><span class="muted small">${esc(u.email)} · signed up ${when(u.createdAt)}</span></div>
            <div class="acts">
              <button type="button" class="primary" data-act="active" data-uid="${esc(u.uid)}">Approve</button>
              <button type="button" data-act="removed" data-uid="${esc(u.uid)}">Decline</button>
            </div>
          </div>`).join('')}</div>` : '<p class="muted">Nobody waiting.</p>'}

        <h3>Members (${active.length})</h3>
        <div class="mlist">${active.map(u => `
          <div class="mrow">
            <div class="who"><b>${esc(u.name)}${u.uid === me.uid ? ' <span class="muted">(you)</span>' : ''}</b><span class="muted small">${esc(u.email)}</span></div>
            <div class="acts">${roleCell(u)}
              ${canManage(me, u) ? `<button type="button" data-act="removed" data-uid="${esc(u.uid)}">Remove</button>` : ''}</div>
          </div>`).join('')}</div>
        <p><button type="button" id="copyEmails">Copy all members' emails</button></p>

        ${removed.length ? `<h3>Removed or declined (${removed.length})</h3>
        <div class="mlist">${removed.map(u => `
          <div class="mrow dim">
            <div class="who"><b>${esc(u.name)}</b><span class="muted small">${esc(u.email)}</span></div>
            <div class="acts">${canManage(me, u) ? `<button type="button" data-act="active" data-uid="${esc(u.uid)}">Restore</button>` : ''}</div>
          </div>`).join('')}</div>` : ''}
        <p id="memMsg" class="errmsg" hidden></p>
      </section>`;

    const err = e => { const m = v.querySelector('#memMsg'); m.hidden = false; m.textContent = friendly(e); };
    v.querySelector('#copyInvite').onclick = async e => { if (await copy(inviteUrl())) { e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1500); } };
    v.querySelector('#copyEmails').onclick = async e => {
      if (await copy(active.map(u => u.email).join(', '))) { e.target.textContent = `Copied ${active.length} emails`; setTimeout(() => (e.target.textContent = "Copy all members' emails"), 2000); }
    };
    v.querySelector('#newInvite').onclick = async () => {
      if (!confirm('Make a new invite link? The current link will stop working for anyone who hasn\'t signed up yet.')) return;
      const code = newCode();
      try {
        await updateDoc(doc(db, 'settings', 'invite'), { code, updatedAt: serverTimestamp(), updatedBy: me.uid });
        invite = code; flash = 'New invite link made. The old one no longer works.'; draw();
      } catch (e) { err(e); }
    };
    v.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const u = users.find(x => x.uid === b.dataset.uid);
      const status = b.dataset.act;
      if (status === 'removed' && u.status === 'active' && !confirm(`Remove ${u.name} from the pool? They won't be able to see it or make picks. You can restore them later.`)) return;
      b.disabled = true;
      try {
        await updateDoc(doc(db, 'users', u.uid), { status, statusBy: me.uid, statusAt: serverTimestamp(), updatedAt: serverTimestamp() });
        u.status = status;
        if (status === 'active') syncRoster(users).catch(() => {});
        flash = status === 'active' ? `${u.name} can now use the pool.` : `${u.name} removed.`;
        draw();
      } catch (e) { b.disabled = false; err(e); }
    });
    v.querySelectorAll('[data-role]').forEach(s => s.onchange = async () => {
      const u = users.find(x => x.uid === s.dataset.role);
      const role = s.value;
      if (role === 'admin' && !confirm(`Make ${u.name} an admin? Admins can change everyone's roles, including yours.`)) { s.value = u.role; return; }
      try {
        await updateDoc(doc(db, 'users', u.uid), { role, updatedAt: serverTimestamp() });
        u.role = role; flash = `${u.name} is now ${ROLE[role] === 'Admin' ? 'an' : 'a'} ${ROLE[role]}.`; draw();
      } catch (e) { s.value = u.role; err(e); }
    });
  };
  draw();
}
