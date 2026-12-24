// "Money" tab. Everyone: the fee and prizes, the pot, their own balance and entries, and who won each week.
// Managers also: the league's money settings, saving week results, everyone's balances, and recording payments.
//
// It does not reload by itself (score refreshes leave it alone); there is a Refresh button.
import { getDocs, friendly } from './fb.js';
import { lcol } from './league.js';
import { loadWeek, loadRoster, revealSafe, weekId } from './picks.js';
import { fetchScoreboard, fetchWeek } from './espn.js';
import { ROUNDS, isRound, sayWeek } from './weeks.js';
import { playoffResult } from './playoffs.js';
import { weekResult } from './results.js';
import { copy } from './members.js';
import { syncLoser, loserNow } from './loserui.js';
import { loserResult } from './loser.js';
import { loadMoney, loadMoneyLog, savePlan, addEntry, saveResult } from './moneydata.js';
import { WEEKS, fmtMoney, parseMoney, planTotals, weeklyPrize, heldMoney, weekCredit, seasonPrizes, seasonTable, seasonShares, balance } from './money.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = t => (t?.toDate ? t.toDate().toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
const TYPE = { payment: 'Paid in', payout: 'Prize paid out', adjust: 'Fee adjusted' };
const PLACE = ['1st', '2nd', '3rd'];
const sumShares = results => results.filter(r => typeof r.week === 'number').reduce((a, r) => a + Object.values(r.shares).reduce((x, y) => x + y, 0), 0);

/** "$10 a player", "70%" or "$400". */
const how = (type, x) => (type === 'percent' ? `${x}%` : type === 'player' ? `${fmtMoney(x)} a player` : fmtMoney(x));
let chosen = null;   // the season picked in the menu, if not the current one

/** c = { season, week, seasonType, currentWeek, me } */
export async function renderMoney(v, c) {
  const { me } = c, manager = me.role === 'manager' || me.role === 'admin';
  const season = chosen ?? c.season;
  // Weekly fees due so far: one per week, up to the week being played.
  const weeksDue = season < c.season ? WEEKS : season > c.season ? 0 : c.seasonType >= 3 ? WEEKS : c.seasonType === 2 ? Math.min(c.currentWeek, WEEKS) : 0;
  let d, users = [], names = {}, count = 0, weekPanel = null, flash = '';

  async function load() {
    const [money, roster, people] = await Promise.all([
      loadMoney(season, me.uid, manager), loadRoster(),
      manager ? getDocs(lcol('members')).then(s => s.docs.map(x => ({ uid: x.id, ...x.data() }))) : [],
    ]);
    d = money; users = people;
    count = manager ? people.filter(u => u.status === 'active').length : roster.active.length;   // payouts can depend on how many are in
    names = { ...roster.names, ...Object.fromEntries(people.map(u => [u.uid, u.name])) };
  }
  // Drawing stops if the person has moved to another tab (this box is then gone from the page).
  const box = document.createElement('div');
  box.className = 'mo-wrap';
  const reload = async msg => { flash = msg || ''; try { await load(); draw(); } catch (e) { fail(e); } };
  const fail = e => { box.innerHTML = `<p class="err">Couldn't load money: ${esc(friendly(e))}</p>`; };
  const nameOf = uid => names[uid] || 'Former player';
  const actives = () => users.filter(u => u.status === 'active');
  const bal = (uid, active = true) => balance(uid, { ...d, weeksDue, active });
  const seasonDoc = () => d.results.find(r => r.week === 'season');

  function draw() {
    if (!box.isConnected) return;
    const s = d.settings;
    box.innerHTML = `
      <div class="mg-head"><h2>Money</h2>
        <div class="acts"><select id="moSeason" aria-label="Season">${[c.season - 1, c.season, c.season + 1].map(y => `<option ${y === season ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <button type="button" id="moRefresh">Refresh</button></div></div>
      ${flash ? `<p class="okmsg" role="status">${esc(flash)}</p>` : ''}
      ${s ? myHtml() + planHtml() : `<p class="empty">${manager ? `Set the ${season} entry fee and prizes below to get started.` : `The manager hasn't set up ${season} money yet.`}</p>`}
      ${s ? winnersHtml() : ''}
      ${manager ? `<h2 class="mo-mgr">For managers</h2>${settingsHtml()}${s ? `${season === c.season ? `<section class="mo-card" id="moWeek"></section><section class="mo-card" id="moLoser"></section>${c.seasonType >= 3 ? '<section class="mo-card" id="moPlayoffs"></section>' : ''}` : ''}${seasonHtml()}${peopleHtml()}` : ''}
        <details class="mo-card" id="moLog"><summary>Log of money changes</summary><div class="muted small">Loading…</div></details>` : ''}`;
    box.querySelector('#moSeason').onchange = e => { chosen = +e.target.value === c.season ? null : +e.target.value; renderMoney(v, c); };
    box.querySelector('#moRefresh').onclick = e => { e.target.disabled = true; weekPanel = null; reload(); };
    if (manager) wireManager();
  }

  // ---------- everyone ----------
  function owesText(b) {
    if (b.owes > 0) return `<b class="mo-bad">You owe ${fmtMoney(b.owes)}</b>`;
    return b.owes < 0 ? `<b class="mo-ok">Paid ${fmtMoney(-b.owes)} ahead</b>` : '<b class="mo-ok">All paid ✓</b>';
  }
  function myHtml() {
    const b = bal(me.uid), mine = d.ledger.filter(e => e.uid === me.uid);
    return `<section class="mo-card">
      <h3>Your balance</h3>
      <p class="mo-big">${owesText(b)}</p>
      <p class="muted small">Due so far ${fmtMoney(b.due)} · you've paid ${fmtMoney(b.paid)}</p>
      ${b.won || b.paidOut ? `<p>Prizes won: <b>${fmtMoney(b.won)}</b> <span class="muted small">${b.toPay > 0 ? `${fmtMoney(b.toPay)} still to come to you` : 'paid to you'}</span></p>` : ''}
      ${mine.length ? `<details><summary>Your payments (${mine.length})</summary>${mine.map(e => entryLine(e, false)).join('')}</details>` : ''}
      <p class="muted small">Only you and the managers see this. The app keeps track; it doesn't take payments.</p>
    </section>`;
  }
  function planHtml() {
    const s = d.settings, pct = s.prizeType === 'percent', week = weeklyPrize(s, count), held = heldMoney(s, count);
    const per = (type, x, of) => (type === 'player' ? `<br><span class="muted small">${fmtMoney(x)} for each of ${count} players</span>` : type === 'percent' ? `<br><span class="muted small">${x}% of ${of}, with ${count} players</span>` : '');
    const places = [s.first, s.second, s.third].map((x, i) => (x ? `${PLACE[i]} ${pct ? `${x}%` : fmtMoney(s.prizeType === 'player' ? x * count : x)}` : '')).filter(Boolean).join(' · ');
    return `<section class="mo-card">
      <h3>The pot</h3>
      <p class="mo-big"><b>${fmtMoney(d.pot.in)}</b> <span class="muted small">paid in so far${d.pot.out ? `, ${fmtMoney(d.pot.out)} paid out in prizes` : ''}</span></p>
      <dl class="mo-plan">
        <div><dt>Entry fee</dt><dd>${s.fee ? `${fmtMoney(s.fee)} ${s.feeType === 'week' ? 'a week' : 'for the season'}` : 'None'}</dd></div>
        <div><dt>Weekly winner</dt><dd>${week ? `${fmtMoney(week)} <span class="muted small">split if tied</span>${per(s.weeklyType, s.weekly, "the week's credits")}` : 'No weekly prize'}</dd></div>
        <div><dt>Season</dt><dd>${places || 'No season prizes'}${places && pct ? '<br><span class="muted small">of what\'s left after everything else</span>' : ''}</dd></div>
        ${held.playoffs ? `<div><dt>Held for the playoffs</dt><dd>${fmtMoney(held.playoffs)}${per(s.playoffsType, s.playoffs, 'the fees')}</dd></div>` : ''}
        ${held.loser ? `<div><dt>Held for the loser pool</dt><dd>${fmtMoney(held.loser)}${per(s.loserType, s.loser, 'the fees')}</dd></div>` : ''}
      </dl></section>`;
  }
  function winnersHtml() {
    const end = seasonDoc(), weeks = d.results.filter(r => typeof r.week === 'number').reverse();
    const lose = d.results.find(r => r.week === 'loser');
    const po = d.results.find(r => r.week === 'playoffs');
    if (!weeks.length && !end && !lose && !po) return '';
    const who = r => Object.entries(r.shares).sort((a, b) => b[1] - a[1]).map(([u, x]) => `${esc(nameOf(u))} <b>${fmtMoney(x)}</b>`).join(', ');
    return `<section class="mo-card"><h3>Winners</h3>
      ${po ? `<p><b>Playoffs:</b> ${who(po) || po.winners.map(u => esc(nameOf(u))).join(', ') || 'No winner'}</p>` : ''}
      ${lose ? `<p><b>Loser pool:</b> ${who(lose) || lose.winners.map(u => esc(nameOf(u))).join(', ')}</p>` : ''}
      ${end ? `<p><b>Season:</b> ${who(end) || 'no prizes'}</p>` : ''}
      ${weeks.map(r => `<p class="mo-line"><span class="muted">Week ${r.week}</span> <span>${who(r) || r.winners.map(u => esc(nameOf(u))).join(', ') || 'No winner'}</span></p>`).join('')}</section>`;
  }
  /** One ledger line. An undone entry and its undo are both kept, and marked. */
  function entryLine(e, withUndo) {
    const undone = d.ledger.some(x => x.undoes === e.id);
    return `<p class="mo-line ${undone || e.undoes ? 'dim' : ''}"><span class="muted small">${esc(day(e.at))}</span>
      <span>${e.undoes ? 'Undone: ' : ''}${TYPE[e.type]} <b>${fmtMoney(e.amount)}</b>${undone ? ' <span class="tag">undone</span>' : ''}${e.note ? ` <span class="muted small">${esc(e.note)}</span>` : ''}</span>
      ${withUndo && !undone && !e.undoes ? `<button type="button" data-undo="${esc(e.id)}">Undo</button>` : ''}</p>`;
  }

  // ---------- managers ----------
  function settingsHtml() {
    const s = { feeType: 'season', fee: 0, weeklyType: 'fixed', weekly: 0, prizeType: 'fixed', first: 0, second: 0, third: 0, playoffsType: 'fixed', playoffs: 0, loserType: 'fixed', loser: 0, ...d.settings };
    const amt = x => (x ? (x / 100).toFixed(x % 100 ? 2 : 0) : ''), shown = (type, x) => (type === 'percent' ? x || '' : amt(x));
    const kinds = (name, label, percent) => `<label>${label}<select name="${name}">${[['fixed', 'Set amount ($)'], ['player', '$ for each player'], ['percent', percent]].map(([k, t]) => `<option value="${k}" ${s[name] === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    const field = (name, label, val) => `<label>${label}<input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0" value="${val}"></label>`;
    return `<details class="mo-card" ${d.settings ? '' : 'open'}><summary>Entry fee and prizes</summary>
      <form id="moSet" class="authform">
        <div class="mo-two">${field('fee', 'Entry fee ($)', amt(s.fee))}
          <label>Charged<select name="feeType"><option value="season" ${s.feeType === 'season' ? 'selected' : ''}>Once a season</option><option value="week" ${s.feeType === 'week' ? 'selected' : ''}>Every week</option></select></label></div>
        <div class="mo-two">${field('weekly', 'Weekly prize, split if tied', shown(s.weeklyType, s.weekly))}${kinds('weeklyType', 'Paid as', "% of the week's credits")}</div>
        <div class="mo-two">${field('playoffs', 'Hold for the playoffs', shown(s.playoffsType, s.playoffs))}${kinds('playoffsType', 'Held as', '% of all fees')}</div>
        <div class="mo-two">${field('loser', 'Hold for the loser pool', shown(s.loserType, s.loser))}${kinds('loserType', 'Held as', '% of all fees')}</div>
        ${kinds('prizeType', 'Season prizes as', "% of what's left after the rest")}
        <div class="mo-three">${field('first', '1st', shown(s.prizeType, s.first))}${field('second', '2nd', shown(s.prizeType, s.second))}${field('third', '3rd', shown(s.prizeType, s.third))}</div>
        <p id="moSum" class="small"></p>
        <button type="submit" class="primary">Save fee and prizes</button>
        <p class="errmsg" hidden></p>
        <p class="muted small">Everyone in the league sees these. Payouts for each player or by percent go up and down with the number of players in the league. A week you've saved keeps the prize it had; each change is logged.</p>
      </form></details>`;
  }
  /** Reads the settings form: { s } or { problem }. */
  function readSettings(f) {
    const g = n => f.elements[n].value, s = { feeType: g('feeType'), fee: parseMoney(g('fee')) };
    const whole = t => { const x = t.replace(/[%\s]/g, ''); return /^\d{0,3}$/.test(x) && Number(x) <= 100 ? Number(x) : null; };
    for (const [type, fields] of [['weeklyType', ['weekly']], ['prizeType', ['first', 'second', 'third']], ['playoffsType', ['playoffs']], ['loserType', ['loser']]]) {
      s[type] = g(type);
      for (const n of fields) s[n] = s[type] === 'percent' ? whole(g(n)) : parseMoney(g(n));
    }
    if (Object.values(s).includes(null)) return { problem: 'Use dollar amounts like 25 or 12.50, and whole percents up to 100.' };
    if (s.prizeType === 'percent' && s.first + s.second + s.third > 100) return { problem: 'The season percents add up to more than 100.' };
    return { s };
  }

  function seasonHtml() {
    const end = seasonDoc(), weeks = d.results.filter(r => typeof r.week === 'number');
    if (!weeks.some(r => r.week === WEEKS)) return '';
    const p = seasonPlan(), missing = Array.from({ length: WEEKS }, (_, i) => i + 1).filter(w => !weeks.some(r => r.week === w));
    return `<section class="mo-card"><h3>Season prizes</h3>
      ${p.table.slice(0, 5).map(r => `<p class="mo-line"><span class="muted">${r.rank}.</span> <span>${esc(nameOf(r.uid))} <span class="muted small">${r.total} right${r.avgMiss != null ? `, average Monday miss ${r.avgMiss.toFixed(2)}` : ''}</span> ${p.shares[r.uid] ? `<b>${fmtMoney(p.shares[r.uid])}</b>` : ''}</span></p>`).join('')}
      ${missing.length ? `<p class="mo-warn small">Not counted, because no result is saved: week ${missing.join(', ')}.</p>` : ''}
      ${d.settings.prizeType === 'percent' ? `<p class="muted small">Based on ${fmtMoney(d.pot.in)} paid in, minus ${fmtMoney(sumShares(d.results))} in weekly prizes${p.held ? ` and ${fmtMoney(p.held)} held for the playoffs and loser pool` : ''}.</p>` : ''}
      <button type="button" class="${end ? '' : 'primary'}" id="moSeasonSave">${end ? 'Save season prizes again' : 'Save season prizes'}</button><p class="errmsg" hidden></p></section>`;
  }
  function seasonPlan() {
    const table = seasonTable(d.results, new Set(actives().map(u => u.uid)));
    const h = heldMoney(d.settings, count), held = h.playoffs + h.loser;
    const prizes = seasonPrizes(d.settings, d.pot.in - sumShares(d.results) - held, count);
    return { table, held, prizes, shares: seasonShares(prizes, table) };
  }

  function peopleHtml() {
    const has = uid => d.ledger.some(e => e.uid === uid) || d.results.some(r => r.shares[uid]);
    const list = [...actives().map(u => ({ ...u, on: true })), ...users.filter(u => u.status !== 'active' && has(u.uid))]
      .map(u => ({ ...u, b: bal(u.uid, !!u.on) })).sort((a, b) => b.b.owes - a.b.owes || b.b.toPay - a.b.toPay || a.name.localeCompare(b.name));
    const owing = list.filter(u => u.b.owes > 0), tot = f => list.reduce((a, u) => a + Math.max(0, f(u.b)), 0);
    return `<section class="mo-card"><h3>Who's paid</h3>
      <p><b>${fmtMoney(tot(b => b.owes))}</b> still owed by ${owing.length} ${owing.length === 1 ? 'person' : 'people'} · <b>${fmtMoney(tot(b => b.toPay))}</b> in prizes to hand out</p>
      ${owing.length ? `<p><button type="button" id="moCopy">Copy emails of ${owing.length} who owe</button></p>` : ''}
      <div class="mlist">${list.map(u => `
        <div class="mrow"><div class="who"><b>${esc(u.name)}${u.uid === me.uid ? ' <span class="muted">(you)</span>' : ''}</b>
            <span class="muted small">Paid ${fmtMoney(u.b.paid)} of ${fmtMoney(u.b.due)}${u.b.won ? ` · won ${fmtMoney(u.b.won)}` : ''}${u.on ? '' : ' · not in the league now'}</span></div>
          <div class="acts">${u.b.owes > 0 ? `<span class="chip bad">Owes ${fmtMoney(u.b.owes)}</span>` : u.b.owes < 0 ? `<span class="chip ok">${fmtMoney(-u.b.owes)} ahead</span>` : '<span class="chip ok">Paid ✓</span>'}
            ${u.b.toPay > 0 ? `<span class="chip mg-part">Give ${fmtMoney(u.b.toPay)}</span>` : ''}
            <button type="button" data-person="${esc(u.uid)}">Record</button></div></div>`).join('')}</div></section>`;
  }

  /** Runs one save: button off while it runs, any problem shown next to it. */
  async function run(btn, msg, go, done) {
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Saving…'; msg.hidden = true;
    try { await go(); await reload(done); return true; }
    catch (e) { msg.hidden = false; msg.textContent = friendly(e); btn.disabled = false; btn.textContent = label; return false; }
  }

  function wireManager() {
    const f = box.querySelector('#moSet'), sum = box.querySelector('#moSum'), err = f.querySelector('.errmsg');
    const show = () => {
      const { s, problem } = readSettings(f);
      if (problem) { sum.className = 'small mo-bad'; sum.textContent = problem; return; }
      const n = actives().length, t = planTotals(s, n);
      sum.className = `small ${t.spare < 0 ? 'mo-warn' : 'muted'}`;
      sum.textContent = `With ${n} ${n === 1 ? 'player' : 'players'}: ${fmtMoney(t.income)} in fees (${fmtMoney(Math.round(weekCredit(s)))} a week each). The weekly winner gets ${fmtMoney(t.week)}, ${fmtMoney(t.weekly)} over ${WEEKS} weeks. `
        + (t.held.playoffs || t.held.loser ? `Held: ${fmtMoney(t.held.playoffs)} for the playoffs, ${fmtMoney(t.held.loser)} for the loser pool. ` : '')
        + `Season prizes: ${t.prizes.map(fmtMoney).join(' / ')}. `
        + (t.spare < 0 ? `That's ${fmtMoney(-t.spare)} more than the fees bring in.` : t.spare ? `${fmtMoney(t.spare)} is left over.` : 'It adds up exactly.');
    };
    f.oninput = () => { err.hidden = true; show(); }; show();
    f.onsubmit = ev => {
      ev.preventDefault();
      const { s, problem } = readSettings(f);
      if (problem) { err.hidden = false; err.textContent = problem; return; }
      run(f.querySelector('[type=submit]'), err, () => savePlan(season, me.uid, s), 'Fee and prizes saved.');
    };

    const wk = box.querySelector('#moWeek');
    if (wk) drawWeek(wk);
    const lo = box.querySelector('#moLoser');
    if (lo) drawLoser(lo);
    const po = box.querySelector('#moPlayoffs');
    if (po) drawPlayoffs(po);

    const sv = box.querySelector('#moSeasonSave');
    if (sv) sv.onclick = () => {
      const p = seasonPlan();
      run(sv, sv.nextElementSibling, () => saveResult(season, me.uid, `${season}-season`, {
        week: 'season', players: {}, winners: Object.keys(p.shares), prize: p.prizes.reduce((a, b) => a + b, 0), shares: p.shares,
      }), 'Season prizes saved.');
    };

    const cp = box.querySelector('#moCopy');
    if (cp) cp.onclick = async () => {
      const label = cp.textContent;
      cp.textContent = await copy(actives().filter(u => bal(u.uid).owes > 0).map(u => u.email).join(', ')) ? 'Copied: paste into Bcc' : "Couldn't copy";
      setTimeout(() => (cp.textContent = label), 2500);
    };
    box.querySelectorAll('[data-person]').forEach(b => b.onclick = () => openPerson(users.find(u => u.uid === b.dataset.person)));

    const log = box.querySelector('#moLog');
    log.ontoggle = async () => {
      if (!log.open) return;
      const out = log.querySelector('div');
      try {
        const lines = [
          ...(await loadMoneyLog(season)).map(m => ({ at: m.at, by: m.by, text: m.action === 'settings' ? `set the fee to ${fmtMoney(m.settings.fee)} ${m.settings.feeType === 'week' ? 'a week' : 'for the season'}, weekly prize ${how(m.settings.weeklyType, m.settings.weekly)}, season prizes ${[m.settings.first, m.settings.second, m.settings.third].map(x => how(m.settings.prizeType, x)).join(' / ')}${m.settings.playoffs ? `, held for the playoffs ${how(m.settings.playoffsType, m.settings.playoffs)}` : ''}${m.settings.loser ? `, held for the loser pool ${how(m.settings.loserType, m.settings.loser)}` : ''}`
            : `saved ${m.rid.endsWith('season') ? 'the season prizes' : m.rid.endsWith('playoffs') ? 'the playoff winner' : m.rid.endsWith('loser') ? 'the loser pool winner' : `week ${+m.rid.slice(5)}`}: ${Object.entries(m.shares).map(([u, x]) => `${nameOf(u)} ${fmtMoney(x)}`).join(', ') || 'no prize'}` })),
          ...d.ledger.map(e => ({ at: e.at, by: e.by, text: `${e.undoes ? 'undid: ' : 'recorded: '}${TYPE[e.type].toLowerCase()} ${fmtMoney(Math.abs(e.amount))}${e.type === 'adjust' ? (e.amount < 0 ? ' less' : ' more') : ''} for ${nameOf(e.uid)}${e.note ? ` (${e.note})` : ''}` })),
        ].sort((a, b) => b.at.toMillis() - a.at.toMillis());
        out.innerHTML = lines.map(l => `<p class="small"><span class="muted">${esc(day(l.at))}</span> · <b>${esc(nameOf(l.by))}</b> ${esc(l.text)}</p>`).join('') || 'Nothing yet.';
      } catch (e) { out.textContent = friendly(e); }
    };
  }

  /** The chosen week's result: worked out from the picks and final scores, then saved by the manager. */
  async function drawWeek(el) {
    const weeksSaved = d.results.map(r => r.week).filter(w => typeof w === 'number');
    if (isRound(c.week)) { el.innerHTML = `<h3>Week results</h3><p class="muted">Choose a week at the top of the page to save its result. Saved so far: ${weeksSaved.length ? `week ${weeksSaved.join(', ')}` : 'none'}.</p>`; return; }
    const saved = d.results.find(r => r.week === c.week);
    const doneWeeks = weeksSaved;
    const head = `<h3>Week ${c.week} result</h3>`;
    const foot = `<p class="muted small">Choose another week at the top of the page. Saved so far: ${doneWeeks.length ? `week ${doneWeeks.join(', ')}` : 'none'}.</p>`;
    const put = html => { if (el.isConnected) el.innerHTML = head + html + foot; };
    put('<p class="muted">Checking the scores…</p>');
    try {
      if (!weekPanel) {
        const [week, board] = await Promise.all([loadWeek(season, c.week), fetchScoreboard(season, c.week)]);
        if (week && Object.values(week.groups).every(g => g.lockAtMs <= Date.now())) {
          const entries = (await Promise.all(Object.entries(week.groups).map(([gid, g]) => revealSafe(season, c.week, gid, g.lockAtMs)))).flat();
          weekPanel = { week, entries, events: new Map(board.events.map(e => [String(e.id), e])) };
        } else weekPanel = { week, waiting: true };
      }
    } catch (e) { put(`<p class="errmsg">${esc(friendly(e))}</p>`); return; }
    if (!weekPanel.week) return put(`<p class="muted">Week ${c.week} was never opened for picks.</p>`);
    if (weekPanel.waiting) return put('<p class="muted">Some games are still open for picks. The result is ready once every game is final.</p>');
    // A week saved before keeps its prize, even if the weekly prize has changed since.
    const r = weekResult({ ...weekPanel, active: actives().map(u => u.uid), prize: saved ? saved.prize : weeklyPrize(d.settings, count) });
    if (!r.final) return put('<p class="muted">Not every game is final yet. Press Refresh when they are.</p>');
    const same = saved && JSON.stringify(Object.entries(saved.shares).sort()) === JSON.stringify(Object.entries(r.shares).sort())
      && Object.keys(r.players).every(u => saved.players[u]?.correct === r.players[u].correct && (saved.players[u]?.miss ?? null) === r.players[u].miss);
    const top = Object.entries(r.players).sort((a, b) => b[1].correct - a[1].correct || (a[1].miss ?? 999) - (b[1].miss ?? 999)).slice(0, 5);
    put(`<p>${r.winners.length ? `<b>${r.winners.map(u => esc(nameOf(u))).join(' and ')}</b> ${r.winners.length > 1 ? 'tie' : 'wins'}${r.prize ? ` ${r.winners.length > 1 ? 'and split' : ''} <b>${fmtMoney(r.prize)}</b>` : ''}.` : 'No winner: nobody got a game right.'} <span class="muted small">Monday total: ${r.total ?? '–'}</span></p>
      ${top.map(([u, p]) => `<p class="mo-line"><span>${esc(nameOf(u))}</span> <span class="muted small">${p.correct} right${p.miss != null ? `, ${p.miss} off the Monday total` : ', no Monday guess'}</span></p>`).join('')}
      ${same ? '<p class="okmsg">Saved ✓</p>' : `${saved ? '<p class="mo-warn small">This differs from what was saved (scores or members changed).</p>' : ''}
        <button type="button" class="primary" id="moWeekSave">${saved ? 'Save it again' : `Save week ${c.week} result`}</button><p class="errmsg" hidden></p>`}`);
    const b = el.querySelector('#moWeekSave');
    if (b) b.onclick = () => run(b, b.nextElementSibling, () => saveResult(season, me.uid, weekId(season, c.week), { week: c.week, ...pick(r) }), `Week ${c.week} result saved.`);
  }
  /** The loser pool: how many are left, then the winner, saved by the manager. */
  async function drawLoser(el) {
    const put = html => { if (el.isConnected) el.innerHTML = `<h3>Loser pool</h3>${html}`; };
    const saved = d.results.find(r => r.week === 'loser'), names1 = l => l.map(u => esc(nameOf(u))).join(' and ');
    put('<p class="muted">Checking who\'s left…</p>');
    try { await syncLoser(); } catch (e) { if (!loserNow()) return put(`<p class="errmsg">${esc(friendly(e))}</p>`); }
    const s = loserNow()?.standing;
    if (!s) return put('<p class="muted">Not loaded yet. Press Refresh.</p>');
    const see = '<p><button type="button" data-loser>See everyone</button></p>';
    if (!s.over) return put(`<p><b>${s.alive.length} of ${Object.keys(s.rows).length}</b> still in. ${fmtMoney(heldMoney(d.settings, count).loser)} is held for the winner.</p>${saved ? `<p class="mo-warn small">${names1(saved.winners)} was saved as the winner, but the scores now say it isn't over.</p>` : ''}${see}`);
    // Saved before: it keeps its prize, even if the held money has changed since.
    const r = loserResult(s, saved ? saved.prize : heldMoney(d.settings, count).loser);
    const same = saved && JSON.stringify([...saved.winners].sort()) === JSON.stringify(r.winners);
    put(`<p><b>${names1(r.winners)}</b> ${r.winners.length > 1 ? 'are the last ones left and split' : 'is the last one left and wins'} <b>${fmtMoney(r.prize)}</b> (week ${r.total}).</p>
      ${same ? '<p class="okmsg">Saved ✓</p>' : `${saved ? `<p class="mo-warn small">This differs from what was saved: ${names1(saved.winners)}.</p>` : ''}<button type="button" class="primary" id="moLoserSave">${saved ? 'Save it again' : 'Save the winner'}</button><p class="errmsg" hidden></p>`}${see}`);
    const b = el.querySelector('#moLoserSave');
    if (b) b.onclick = () => run(b, b.nextElementSibling, () => saveResult(season, me.uid, `${season}-loser`, r), 'Loser pool winner saved.');
  }
  /** The playoffs: who leads, then the winner, saved by the manager. Only 1st is paid. */
  async function drawPlayoffs(el) {
    const put = html => { if (el.isConnected) el.innerHTML = `<h3>Playoffs</h3>${html}`; };
    const saved = d.results.find(r => r.week === 'playoffs'), names1 = l => l.map(u => esc(nameOf(u))).join(' and ');
    put('<p class="muted">Checking the scores…</p>');
    let all;
    try {
      all = await Promise.all(ROUNDS.map(async ({ key }) => {
        const week = await loadWeek(season, key), [gid, g] = week ? Object.entries(week.groups)[0] : [];
        if (!week || g.lockAtMs > Date.now()) return { key, week };
        const [entries, board] = await Promise.all([revealSafe(season, key, gid, g.lockAtMs), fetchWeek(season, key)]);
        return { key, week, entries, events: new Map(board.events.map(e => [String(e.id), e])) };
      }));
    } catch (e) { return put(`<p class="errmsg">${esc(friendly(e))}</p>`); }
    const rounds = all.filter(r => r.entries), held = heldMoney(d.settings, count).playoffs;
    if (!rounds.length) return put(`<p class="muted">No round has locked yet. ${fmtMoney(held)} is held for the winner.</p>`);
    // Saved before: it keeps its prize, even if the held money has changed since.
    const r = playoffResult({ rounds, active: actives().map(u => u.uid), prize: saved ? saved.prize : held });
    const top = Object.entries(r.players).sort((a, b) => b[1].correct - a[1].correct || (a[1].miss ?? 999) - (b[1].miss ?? 999)).slice(0, 5)
      .map(([u, p]) => `<p class="mo-line"><span>${esc(nameOf(u))}</span> <span class="muted small">${p.correct} right${p.miss != null ? `, ${p.miss} off the Super Bowl total` : ''}</span></p>`).join('');
    if (!r.final) {
      const closed = all.filter(x => !x.week).map(x => sayWeek(x.key));
      return put(`<p>${fmtMoney(held)} is held for the winner. It's settled after the Super Bowl.</p>${top}${closed.length ? `<p class="muted small">Not opened yet: ${closed.join(', ')}. The winner needs all four rounds.</p>` : ''}${saved ? `<p class="mo-warn small">${names1(saved.winners)} was saved as the winner, but the scores now say it isn't over.</p>` : ''}`);
    }
    const same = saved && JSON.stringify([...saved.winners].sort()) === JSON.stringify(r.winners);
    put(`<p>${r.winners.length ? `<b>${names1(r.winners)}</b> ${r.winners.length > 1 ? 'tie and split' : 'wins'} <b>${fmtMoney(r.prize)}</b>.` : 'No winner: nobody got a game right.'} <span class="muted small">Super Bowl total: ${r.total ?? '–'}</span></p>${top}
      ${same ? '<p class="okmsg">Saved ✓</p>' : `${saved ? `<p class="mo-warn small">This differs from what was saved: ${names1(saved.winners)}.</p>` : ''}<button type="button" class="primary" id="moPlayoffsSave">${saved ? 'Save it again' : 'Save the winner'}</button><p class="errmsg" hidden></p>`}`);
    const b = el.querySelector('#moPlayoffsSave');
    if (b) b.onclick = () => run(b, b.nextElementSibling, () => saveResult(season, me.uid, `${season}-playoffs`, { week: 'playoffs', ...pick(r) }), 'Playoff winner saved.');
  }
  const pick = ({ players, winners, total, prize, shares }) => ({ players, winners, total, prize, shares });

  /** The dialog for one person: record a payment, prize or adjustment, and undo mistakes. */
  function openPerson(u) {
    const b = bal(u.uid, u.status === 'active'), list = d.ledger.filter(e => e.uid === u.uid);
    const dlg = Object.assign(document.createElement('dialog'), { className: 'card' });
    dlg.setAttribute('aria-label', `Money for ${u.name}`);
    dlg.innerHTML = `<div class="head"><h2>${esc(u.name)}</h2><button type="button" data-close>Close</button></div>
      <div class="body">
        <p>Paid ${fmtMoney(b.paid)} of ${fmtMoney(b.due)}${b.owes > 0 ? `, <b class="mo-bad">owes ${fmtMoney(b.owes)}</b>` : ''}${b.won ? `<br>Won ${fmtMoney(b.won)}, given ${fmtMoney(b.paidOut)}` : ''}</p>
        <form class="authform">
          <label>What happened<select name="type">
            <option value="payment">${esc(u.name)} paid the entry fee</option><option value="payout" ${b.owes <= 0 && b.toPay > 0 ? 'selected' : ''}>I gave ${esc(u.name)} prize money</option>
            <option value="less">Lower what they owe</option><option value="more">Raise what they owe</option></select></label>
          <label>Amount ($)<input name="amount" inputmode="decimal" autocomplete="off" required></label>
          <label>Note (optional)<input name="note" maxlength="200" placeholder="e.g. cash, joined in week 5"></label>
          <button type="submit" class="primary">Record it</button><p class="errmsg" hidden></p>
        </form>
        ${list.length ? `<h3>Entries</h3>${list.map(e => entryLine(e, true)).join('')}` : ''}
        <p class="errmsg" id="undoMsg" hidden></p>
        <p class="muted small">${esc(u.name)} sees these entries and notes. They can't be edited, only undone, and the undo stays on the list.</p>
      </div>`;
    document.body.appendChild(dlg);
    const f = dlg.querySelector('form'), msg = f.querySelector('.errmsg'), el = f.elements;
    const prefill = () => { const x = el.type.value === 'payment' ? b.owes : el.type.value === 'payout' ? b.toPay : 0; el.amount.value = x > 0 ? (x / 100).toFixed(x % 100 ? 2 : 0) : ''; };
    el.type.onchange = prefill; prefill();
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.onclose = () => dlg.remove();
    f.onsubmit = async ev => {
      ev.preventDefault();
      const cents = parseMoney(el.amount.value), t = el.type.value;
      if (!cents) { msg.hidden = false; msg.textContent = 'Enter an amount like 25 or 12.50.'; return; }
      const entry = { uid: u.uid, type: t === 'less' || t === 'more' ? 'adjust' : t, amount: t === 'less' ? -cents : cents, note: el.note.value.trim() };
      if (await run(f.querySelector('[type=submit]'), msg, () => addEntry(season, me.uid, entry), `Recorded for ${u.name}.`)) dlg.close();
    };
    dlg.querySelectorAll('[data-undo]').forEach(x => x.onclick = async () => {
      const e = list.find(y => y.id === x.dataset.undo);
      if (await run(x, dlg.querySelector('#undoMsg'), () => addEntry(season, me.uid, { uid: e.uid, type: e.type, amount: -e.amount }, e.id), `Undone for ${u.name}.`)) dlg.close();
    });
    dlg.showModal();
  }

  box.innerHTML = '<p class="muted">Loading money…</p>';
  v.replaceChildren(box);
  await reload();
}
