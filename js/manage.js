// "Manage" (manager and co-manager): who still has picks to make, setting picks for a player, the log of those changes,
// and the players. Shows which games are picked, never which team, until the lock. What it looks like is in manageview.js.
//
// Read budget: one visit reads the members list, one status per person per lock group, and the week's log.
// It does not reload by itself; there is a Refresh button.
import { getDocs, friendly } from './fb.js';
import { lcol } from './league.js';
import { loadWeek, loadStatus, loadAudit, setPicksFor, weekId } from './picks.js';
import { weekStatus, nextLock } from './weekstatus.js';
import { renderMembers, copy } from './members.js';
import { syncLoser, loserNow } from './loserui.js';
import { nick, usedBefore } from './loserview.js';
import { esc, morph, openSheet, toast } from './ui.js';
import { S } from './state.js';
import { plural } from './pickview.js';
import { theWeek } from './weeks.js';
import { weekHtml, setGamesHtml, waitHtml, problemHtml } from './manageview.js';

const readMembers = () => getDocs(lcol('members')).then(s => s.docs.map(d => ({ uid: d.id, ...d.data() })));

/** c = { season, week, me } */
export function renderManage(v, c) {
  v.innerHTML = '<div class="manage"><div><div id="mgWait"></div><div id="mgWeek"></div></div><div id="mgMembers"></div></div>';
  const users = readMembers();
  renderMembers(v.querySelector('#mgMembers'), v.querySelector('#mgWait'), c.me, users);
  renderWeek(v.querySelector('#mgWeek'), c, users);
}

async function renderWeek(box, c, usersPromise) {
  box.innerHTML = waitHtml();
  let users, week, status, audit;
  const load = async fresh => {
    [users, week, status, audit] = await Promise.all([fresh ? readMembers() : usersPromise, loadWeek(c.season, c.week), loadStatus(c.season, c.week), loadAudit(c.season, c.week), syncLoser().catch(e => console.warn('loser pool', e))]);
  };
  const fail = e => { if (box.isConnected) box.innerHTML = problemHtml(`${theWeek(c.week)} didn't load`, friendly(e)); };
  const reload = async () => { try { await load(true); draw(); } catch (e) { toast({ id: 'manage', text: friendly(e), ms: 6000 }); } };
  const nameOf = uid => users.find(u => u.uid === uid)?.name || 'Someone';
  const loserIn = () => { const s = loserNow()?.standing; return s && !s.over ? new Set(s.alive) : null; };
  const rowsNow = () => weekStatus(week, users, status, Date.now(), loserIn());

  function draw() {
    if (!box.isConnected) return;
    morph(box, weekHtml({ weekNo: c.week, me: c.me.uid, rows: week && rowsNow(), next: week && nextLock(week), log: audit.map(logLine) }));
  }
  function logLine(a) {
    const what = Object.entries(a.picks).map(([id, team]) => {
      if (id === 'loser') return `the ${nick(team)} in the loser pool`;
      const g = week.games.find(x => x.id === id);
      return g ? `the ${team === g.away ? g.awayName : g.homeName}` : team;
    });
    if (a.tiebreak != null) what.push(`the tiebreaker to ${a.tiebreak}`);
    return { at: a.at.toMillis(), by: nameOf(a.by), to: nameOf(a.uid), what };
  }

  box.onclick = async e => {
    const b = e.target.closest('button');
    if (!b || !week) return;
    if (b.dataset.set) openEditor(rowsNow().find(r => r.uid === b.dataset.set));
    if ('refresh' in b.dataset) { b.disabled = true; await reload(); b.disabled = false; toast({ id: 'manage', text: 'Up to date.', ms: 2500 }); }
    if (b.dataset.copy) {
      const todo = rowsNow().filter(r => r.state !== 'done');
      toast({ id: 'manage', text: await copy(todo.map(r => r.email).join(', ')) ? `Copied ${plural(todo.length, 'email')}.` : "Couldn't copy.", ms: 3000 });
    }
  };

  /** The sheet for setting someone's picks. Anything not touched is left as the player has it. */
  function openEditor(row) {
    const s = status[row.uid] || { games: new Set(), groups: new Set(), tiebreak: false }, chosen = {};
    const isOpen = gid => Date.now() < week.groups[gid].lockAtMs;
    const games = [...week.games].sort((a, b) => a.order - b.order).filter(g => isOpen(g.group));
    const tbOpen = week.tiebreakGroup && isOpen(week.tiebreakGroup), tbGame = week.games.find(g => g.id === week.tiebreakGameId);
    const colors = Object.fromEntries((S.board?.events || []).flatMap(e => [[e.away.abbr, e.away.color], [e.home.abbr, e.home.color]]));
    const lp = week.groups.loser, lpOpen = lp && isOpen('loser') && loserIn()?.has(row.uid);
    // Teams they've used, from the weeks everyone can see. The server refuses any other repeat.
    const spent = lpOpen ? usedBefore(Object.fromEntries(loserNow().standing.rows[row.uid].picks.map(p => [weekId(c.season, p.week), p.team])), weekId(c.season, c.week)) : {};
    const dlg = openSheet({ title: `Set picks for ${row.name}`, cls: 'mg-dlg', html: `
      <p>Tap only the games you want to set. The rest stay as they are, and picking a game marked "Has a pick" replaces that pick.</p>
      <p class="dim small">After the lock everyone sees "set by manager" on these. ${esc(row.name)} gets a notice, and it stays in the log.</p>
      <form class="mg-form"><div class="mg-games"></div>
        ${tbOpen ? `<label class="tbk pk-tb"><span><strong>Tiebreaker</strong>Total points, ${esc(tbGame.awayName)} at ${esc(tbGame.homeName)} <span class="dim">(${s.tiebreak ? 'has a guess' : 'no guess'})</span></span>
          <input type="number" inputmode="numeric" min="0" max="200" step="1" aria-label="Tiebreaker total"></label>` : ''}
        ${lpOpen ? `<label class="stack">Loser pool, a team to lose (${s.games.has('loser') ? 'has a pick' : 'no pick'})<select class="field-in" data-lp><option value="">Leave as it is</option>${[...lp.teams].sort((a, b) => nick(a).localeCompare(nick(b))).map(t => `<option value="${esc(t)}" ${spent[t] ? 'disabled' : ''}>${esc(nick(t))}${spent[t] ? ` (used week ${spent[t]})` : ''}</option>`).join('')}</select></label>` : ''}
        <p class="errmsg" role="alert" hidden></p>
        <div class="sh-acts"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn dark" data-save disabled>Set picks</button></div></form>` });
    const list = dlg.querySelector('.mg-games'), saveBtn = dlg.querySelector('[data-save]'), msg = dlg.querySelector('.errmsg'), tb = dlg.querySelector('.pk-tb input'), lpSel = dlg.querySelector('[data-lp]');
    const tbValue = () => (tb && tb.value.trim() !== '' ? Number(tb.value) : null);
    const sync = () => {
      morph(list, setGamesHtml(games, chosen, s.games, colors));
      const n = Object.keys(chosen).length, t = tbValue();
      const badTb = (t != null && !(Number.isInteger(t) && t >= 0 && t <= 200)) || !!tb?.validity.badInput;
      msg.hidden = !badTb;
      if (badTb) msg.textContent = 'The tiebreaker is a whole number from 0 to 200.';
      const lose = !!lpSel?.value, k = n + (lose ? 1 : 0);
      saveBtn.disabled = badTb || (!k && t == null);
      saveBtn.textContent = k ? `Set ${plural(k, 'pick')}${t != null ? ' and tiebreaker' : ''}` : t != null ? 'Set tiebreaker' : 'Set picks';
    };
    sync();
    list.onclick = e => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      if (chosen[b.dataset.g] === b.dataset.t) delete chosen[b.dataset.g]; else chosen[b.dataset.g] = b.dataset.t;
      sync();
    };
    if (tb) tb.oninput = sync;
    if (lpSel) lpSel.onchange = sync;
    dlg.querySelector('form').onsubmit = e => { e.preventDefault(); tb?.blur(); };   // Enter in the tiebreaker box only puts the keyboard away
    saveBtn.onclick = async () => {
      const t = tbValue(), groups = {};
      for (const [id, team] of Object.entries(chosen)) (groups[week.games.find(g => g.id === id).group] ||= {})[id] = team;
      if (t != null) groups[week.tiebreakGroup] ||= {};
      if (lpSel?.value) groups.loser = { loser: lpSel.value };
      const all = [...dlg.querySelectorAll('form button, form input, form select')];
      all.forEach(b => (b.disabled = true));
      saveBtn.textContent = 'Saving';
      let saved = 0;
      try {
        // Each lock group is its own save, so one that has just locked doesn't block the others.
        for (const [gid, picks] of Object.entries(groups)) {
          await setPicksFor(c.season, c.week, c.me, row.uid, gid, week.groups[gid].lockAtMs, picks, gid === week.tiebreakGroup ? t : null, s.groups.has(gid));
          saved++;
          for (const id of Object.keys(picks)) delete chosen[id];
          if (gid === week.tiebreakGroup && tb) tb.value = '';
          if (gid === 'loser') lpSel.value = '';
        }
        toast({ id: 'manage', text: `Picks set for ${row.name}.`, ms: 4000 });
        dlg.close();
        reload();
      } catch (e2) {
        all.forEach(b => (b.disabled = false));
        sync();
        msg.hidden = false;
        msg.textContent = (saved ? 'Some picks were saved, but not all. ' : '')
          + (e2.code === 'permission-denied' ? `The server didn't allow it. Those games may have just locked, or ${row.name} may have just changed their picks${lpSel?.value ? ', or already used that team in the loser pool' : ''}. Close this, press Refresh and try again.` : friendly(e2));
        if (saved) reload();
      }
    };
  }

  try { await load(false); draw(); } catch (e) { fail(e); }
}
