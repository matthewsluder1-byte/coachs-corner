// "Manage" tab (manager and admin): who still has picks to make, setting picks for a player, the log of
// those changes, and the members list. Shows which games are picked, never which team, until the lock.
//
// Read budget: one visit reads the members list, one status per person per lock group, and the week's log.
// It does not reload by itself; there is a Refresh button.
import { getDocs, updateDoc, serverTimestamp, friendly } from './fb.js';
import { lcol, ldoc, openLeague } from './league.js';
import { loadWeek, loadStatus, loadAudit, setPicksFor } from './picks.js';
import { weekStatus, nextLock } from './weekstatus.js';
import { renderMembers, copy } from './members.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtWhen = ms => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** c = { season, week, me } */
export function renderManage(v, c) {
  v.innerHTML = '<div id="mgWeek"></div><div id="mgMembers"></div>';
  const users = getDocs(lcol('members')).then(s => s.docs.map(d => ({ uid: d.id, ...d.data() })));
  renderMembers(v.querySelector('#mgMembers'), c.me, users);
  renderWeek(v.querySelector('#mgWeek'), c, users);
}

async function renderWeek(box, c, usersPromise) {
  box.innerHTML = `<p class="muted">Loading week ${c.week}…</p>`;
  let users, week, status, audit, flash = '';
  const load = async fresh => {
    [users, week, status, audit] = await Promise.all([
      fresh ? getDocs(lcol('members')).then(s => s.docs.map(d => ({ uid: d.id, ...d.data() }))) : usersPromise,
      loadWeek(c.season, c.week), loadStatus(c.season, c.week), loadAudit(c.season, c.week),
    ]);
  };
  const fail = e => { if (box.isConnected) box.innerHTML = `<p class="err">Couldn't load week ${c.week}: ${esc(friendly(e))}</p>`; };
  const reload = async () => { try { await load(true); draw(); } catch (e) { fail(e); } };
  const nameOf = uid => users.find(u => u.uid === uid)?.name || 'Someone';

  function draw() {
    if (!box.isConnected) return;
    if (!week) {
      box.innerHTML = `<section class="members"><h3>Week ${c.week}</h3><p class="empty">Week ${c.week} isn't open for picks yet. Open it from the Pick tab.</p></section>`;
      return;
    }
    const rows = weekStatus(week, users, status);
    const todo = rows.filter(r => r.state !== 'done');
    const next = nextLock(week);
    const chip = r => {
      const bits = [r.left ? `${plural(r.left, 'game')} left` : '', r.needTb ? 'no tiebreaker' : ''].filter(Boolean).join(', ');
      if (r.state === 'none') return '<span class="chip bad">No picks yet</span>';
      if (r.state === 'partial') return `<span class="chip mg-part">${bits}</span>`;
      return r.missed ? `<span class="chip">Missed ${plural(r.missed, 'game')}</span>` : '<span class="chip ok">All in ✓</span>';
    };
    box.innerHTML = `
      <section class="members mg-week">
        <div class="mg-head"><h3>Week ${c.week}: who has picked</h3><button type="button" id="mgRefresh">Refresh</button></div>
        ${flash ? `<p class="okmsg">${esc(flash)}</p>` : ''}
        <p><b>${next == null ? 'All games are locked.' : `${rows.length - todo.length} of ${rows.length} are all in.`}</b>
          ${next == null ? '' : `<span class="muted">Next lock: ${esc(fmtWhen(next))}</span>`}</p>
        ${todo.length ? `<p><button type="button" class="primary" id="mgCopy">Copy emails of ${todo.length} not done</button>
          <span class="muted small">Paste them into the Bcc box, so players don't see each other's addresses.</span></p>` : ''}
        <div class="mlist">${rows.map(r => `
          <div class="mrow">
            <div class="who"><b>${esc(r.name)}${r.uid === c.me.uid ? ' <span class="muted">(you)</span>' : ''}</b><span class="muted small">${r.picked} of ${r.total} picked</span></div>
            <div class="acts">${chip(r)}
              ${next != null && r.uid !== c.me.uid ? `<button type="button" data-set="${esc(r.uid)}">Set picks</button>` : ''}</div>
          </div>`).join('')}</div>
        <p class="muted small">You see how many games each person has picked, not which teams. Picks show to everyone after each lock.</p>
        ${audit.length ? `<details class="mg-log"><summary>Manager changes this week (${audit.length})</summary>${audit.map(logLine).join('')}</details>` : ''}
      </section>`;
    box.querySelector('#mgRefresh').onclick = e => { flash = ''; e.target.disabled = true; e.target.textContent = 'Refreshing…'; reload(); };
    const cp = box.querySelector('#mgCopy');
    if (cp) cp.onclick = async () => {
      const label = cp.textContent;
      cp.textContent = await copy(todo.map(r => r.email).join(', ')) ? `Copied ${plural(todo.length, 'email')}` : "Couldn't copy";
      setTimeout(() => (cp.textContent = label), 2000);
    };
    box.querySelectorAll('[data-set]').forEach(b => b.onclick = () => openEditor(rows.find(r => r.uid === b.dataset.set)));
  }

  function logLine(a) {
    const what = Object.entries(a.picks).map(([id, team]) => {
      const g = week.games.find(x => x.id === id);
      return `${esc(team)} (${esc(g ? `${g.away} at ${g.home}` : 'game')})`;
    });
    if (a.tiebreak != null) what.push(`tiebreaker ${a.tiebreak}`);
    return `<p class="small"><span class="muted">${esc(fmtWhen(a.at.toMillis()))}</span> · <b>${esc(nameOf(a.by))}</b> set ${what.join(', ')} for <b>${esc(nameOf(a.uid))}</b></p>`;
  }

  /** The dialog for setting someone's picks. Anything not touched is left as the player has it. */
  function openEditor(row) {
    const s = status[row.uid] || { games: new Set(), groups: new Set(), tiebreak: false };
    const isOpen = gid => Date.now() < week.groups[gid].lockAtMs;
    const games = [...week.games].sort((a, b) => a.order - b.order).filter(g => isOpen(g.group));
    const tbOpen = week.tiebreakGroup && isOpen(week.tiebreakGroup);
    const tbGame = week.games.find(g => g.id === week.tiebreakGameId);
    const chosen = {};
    const dlg = Object.assign(document.createElement('dialog'), { className: 'card mg-dlg' });
    dlg.setAttribute('aria-label', `Set picks for ${row.name}`);
    dlg.innerHTML = `
      <form method="dialog" class="mg-form">
        <h3>Set picks for ${esc(row.name)}</h3>
        <p class="warn">Everyone sees "set by manager" on these picks after the lock (unless ${esc(row.name)} changes them first). ${esc(row.name)} gets a notice, and it goes in the log for good.</p>
        <p class="muted small">Tap only the games you want to set. The rest stay as they are. You can't see teams already picked, so setting a game marked "has a pick" replaces that pick.</p>
        ${games.map(g => `
          <div class="mg-game" role="group" aria-label="${esc(g.awayName)} at ${esc(g.homeName)}">
            <button type="button" data-g="${esc(g.id)}" data-t="${esc(g.away)}" aria-pressed="false">${esc(g.away)}</button>
            <span class="muted small">at</span>
            <button type="button" data-g="${esc(g.id)}" data-t="${esc(g.home)}" aria-pressed="false">${esc(g.home)}</button>
            <span class="muted small mg-has">${s.games.has(g.id) ? 'has a pick' : 'no pick'}</span>
          </div>`).join('')}
        ${tbOpen ? `<label class="pk-tb"><span>Tiebreaker: total points in ${esc(tbGame.away)} at ${esc(tbGame.home)} <span class="muted small">(${s.tiebreak ? 'has a guess' : 'no guess'})</span></span>
          <input type="number" inputmode="numeric" min="0" max="200" step="1" placeholder="leave as is"></label>` : ''}
        <p class="errmsg" hidden></p>
        <div class="mg-acts"><button type="button" data-close>Cancel</button><button type="button" class="primary" data-save disabled>Set picks</button></div>
      </form>`;
    document.body.appendChild(dlg);
    const saveBtn = dlg.querySelector('[data-save]'), msg = dlg.querySelector('.errmsg'), tb = dlg.querySelector('.pk-tb input');
    const tbValue = () => (tb && tb.value.trim() !== '' ? Number(tb.value) : null);
    const sync = () => {
      dlg.querySelectorAll('[data-t]').forEach(b => {
        const on = chosen[b.dataset.g] === b.dataset.t;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      });
      const n = Object.keys(chosen).length, t = tbValue();
      const badTb = (t != null && !(Number.isInteger(t) && t >= 0 && t <= 200)) || !!tb?.validity.badInput;
      msg.hidden = !badTb;
      if (badTb) msg.textContent = 'The tiebreaker is a whole number from 0 to 200.';
      saveBtn.disabled = badTb || (!n && t == null);
      saveBtn.textContent = n ? `Set ${plural(n, 'pick')}${t != null ? ' and tiebreaker' : ''}` : t != null ? 'Set tiebreaker' : 'Set picks';
    };
    dlg.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
      if (chosen[b.dataset.g] === b.dataset.t) delete chosen[b.dataset.g]; else chosen[b.dataset.g] = b.dataset.t;
      sync();
    });
    if (tb) tb.oninput = sync;
    dlg.querySelector('form').onsubmit = e => e.preventDefault();   // Enter in the tiebreaker box doesn't close it
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.onclose = () => dlg.remove();

    saveBtn.onclick = async () => {
      const t = tbValue(), groups = {};
      for (const [id, team] of Object.entries(chosen)) (groups[week.games.find(g => g.id === id).group] ||= {})[id] = team;
      if (t != null) groups[week.tiebreakGroup] ||= {};
      const all = dlg.querySelectorAll('button, input');
      all.forEach(b => (b.disabled = true));
      saveBtn.textContent = 'Saving…';
      let saved = 0;
      try {
        // Each lock group is its own save, so one that has just locked doesn't block the others.
        for (const [gid, picks] of Object.entries(groups)) {
          await setPicksFor(c.season, c.week, c.me, row.uid, gid, week.groups[gid].lockAtMs, picks, gid === week.tiebreakGroup ? t : null, s.groups.has(gid));
          saved++;
          for (const id of Object.keys(picks)) delete chosen[id];
          if (gid === week.tiebreakGroup && tb) tb.value = '';
        }
        flash = `Picks set for ${row.name}.`;
        dlg.close();
        reload();
      } catch (e) {
        all.forEach(b => (b.disabled = false));
        sync();
        msg.hidden = false;
        msg.textContent = (saved ? 'Some picks were saved, but not all. ' : '')
          + (e.code === 'permission-denied' ? `The server didn't allow it. Those games may have just locked, or ${row.name} may have just changed their picks. Close this, press Refresh and try again.` : friendly(e));
        if (saved) reload();
      }
    };
    dlg.showModal();
  }

  try { await load(false); draw(); } catch (e) { fail(e); }
}
