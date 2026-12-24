// Weeks and picks in Firestore (Phase 2). See firestore.rules for who can do what.
//
// Read budget: a week is one read; your own picks are one small query; after a lock, each group's
// picks are read once per device and then kept in the browser (they can't change after the lock).
import { db, doc, getDoc, getDocs, setDoc, query, where, serverTimestamp, Timestamp, writeBatch, arrayUnion, restartConnection } from './fb.js';
import { ldoc, lcol, lcolIn, openLeague } from './league.js';
import { lockTime, tiebreakerGameId } from './scoring.js';
import { timesMissing } from './espn.js';
import { LOSER } from './loser.js';
export { timesMissing };
import { planRound } from './weeks.js';

/** week: 1-18, or a playoff round's key ('P1' to 'P4'). Everything below that takes a week takes either. */
export const weekId = (season, week) => `${season}-${String(week).padStart(2, '0')}`;

const dayName = ms => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'long' }).format(new Date(ms));

/**
 * Builds the week from ESPN's games: games in kickoff order, grouped by lock time
 * (Thursday game at kickoff; Sunday + Monday games at noon Central Sunday), and the tiebreaker game.
 * Pure: lock times are plain milliseconds here (lockAtMs).
 */
export function planWeek(events) {
  const sorted = [...events].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || String(a.id).localeCompare(String(b.id)));
  const games = sorted.map((e, i) => ({
    id: String(e.id), order: i, kickoff: new Date(e.date).toISOString(),
    away: e.away.abbr, home: e.home.abbr, awayName: e.away.name, homeName: e.home.name,
  }));
  const groups = {};
  for (const g of games) {
    const t = lockTime(g);
    g.group = `L${t}`;
    (groups[g.group] ||= { lockAtMs: t, games: [], days: [] }).games.push(g.id);
    const d = dayName(Date.parse(g.kickoff));
    if (!groups[g.group].days.includes(d)) groups[g.group].days.push(d);
  }
  for (const gr of Object.values(groups)) {
    gr.label = `${gr.days.join(' & ')} ${gr.games.length === 1 ? 'game' : 'games'}`;
    delete gr.days;
  }
  const tb = tiebreakerGameId(games);
  return { games, groups, tiebreakGameId: tb, tiebreakGroup: games.find(g => g.id === tb)?.group ?? null };
}

/** Manager/admin: write the week so players can pick. */
export async function openWeek(season, week, events, me) {
  if (timesMissing(events)) throw new Error('The NFL hasn\'t set every kickoff time yet, so picks can\'t open.');
  await writeWeek(season, week, 2, planWeek(events), me);
}

/** Manager/admin: open a playoff round. Never twice: a new lock time would leave picks already made behind. */
export async function openRound(season, key, events, me) {
  const p = planRound(key, events);
  if (p.waiting) throw new Error(p.waiting);
  if (await loadWeek(season, key)) throw new Error('This round is already open.');
  await writeWeek(season, key, 3, p, me);
}

async function writeWeek(season, week, seasonType, p, me) {
  const groups = Object.fromEntries(Object.entries(p.groups).map(([k, g]) => [k, { lockAt: Timestamp.fromMillis(g.lockAtMs), games: g.games, label: g.label }]));
  // The loser pool's pick is one more group, locking with the week's first game (see loser.js). It isn't played in the playoffs.
  if (seasonType === 2) groups[LOSER] = { lockAt: Timestamp.fromMillis(Math.min(...Object.values(p.groups).map(g => g.lockAtMs))), games: [LOSER], teams: p.games.flatMap(g => [g.away, g.home]), label: 'Loser pool' };
  await setDoc(ldoc('weeks', weekId(season, week)), {
    season, week, seasonType, games: p.games, groups,
    tiebreakGameId: p.tiebreakGameId, tiebreakGroup: p.tiebreakGroup,
    openedBy: me.uid, openedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
}

/** The week, with lock times as milliseconds (groups[k].lockAtMs), or null if not opened yet. */
export async function loadWeek(season, week) {
  const s = await getDoc(ldoc('weeks', weekId(season, week)));
  if (!s.exists()) return null;
  const w = s.data();
  for (const g of Object.values(w.groups)) g.lockAtMs = g.lockAt.toMillis();
  return w;
}

/** My saved picks for the week: { groupId: { picks, tiebreak, mgr } }. mgr = the mark left when a manager set picks.
 *  lid: another league of yours, to copy from. */
export async function loadMyEntries(season, week, uid, lid = openLeague().id) {
  const q = query(lcolIn(lid, 'weeks', weekId(season, week), 'entries'), where('uid', '==', uid));
  const out = {};
  (await getDocs(q)).forEach(d => { const e = d.data(); out[e.group] = { picks: e.picks || {}, tiebreak: e.tiebreak ?? null, mgr: e.mgr ?? null }; });
  return out;
}

/** The teams someone has used in the loser pool: { uid, season, wid (the last one changed), teams: { wid: team } }. Only they can read it. */
export const loserDoc = (season, uid) => ldoc('loser', `${season}_${uid}`);
/** Every loser pick is saved here too, in the same step: it's how the rules refuse a team that was already used. */
const useTeam = (b, season, wid, uid, team) => b.set(loserDoc(season, uid), { uid, season, wid, teams: { [wid]: team }, updatedAt: serverTimestamp() }, { merge: true });

/**
 * Saves one group's picks (the whole group at once), plus the status the manager sees (which games, never which teams).
 * Throws 'permission-denied' once the group has locked, or if a manager changed the picks since they were loaded.
 */
export function saveEntry(season, week, uid, groupId, lockAtMs, { picks, tiebreak, mgr }) {
  const wid = weekId(season, week), id = `${uid}_${groupId}`, b = writeBatch(db);
  b.set(ldoc('weeks', wid, 'entries', id), {
    uid, group: groupId, lockAt: Timestamp.fromMillis(lockAtMs), picks,
    tiebreak: tiebreak ?? null, updatedAt: serverTimestamp(), ...(mgr ? { mgr } : {}),
  });
  b.set(ldoc('weeks', wid, 'status', id), {
    uid, group: groupId, games: Object.keys(picks), tiebreak: tiebreak != null, updatedAt: serverTimestamp(),
  });
  if (groupId === LOSER) useTeam(b, season, wid, uid, picks[LOSER]);
  return b.commit();
}

// ---------- manager ----------
/** Manager/admin: who has picked which games: { uid: { games: Set, groups: Set, tiebreak } }. One read per person per lock group. */
export async function loadStatus(season, week) {
  const out = {};
  (await getDocs(lcol('weeks', weekId(season, week), 'status'))).forEach(d => {
    const s = d.data(), o = (out[s.uid] ||= { games: new Set(), groups: new Set(), tiebreak: false });
    o.groups.add(s.group);
    s.games.forEach(g => o.games.add(g));
    if (s.tiebreak) o.tiebreak = true;
  });
  return out;
}

/** Manager/admin: changes managers made this week, newest first. */
export async function loadAudit(season, week) {
  const q = query(lcol('audit'), where('wid', '==', weekId(season, week)));
  return (await getDocs(q)).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.at.toMillis() - a.at.toMillis());
}

/**
 * Manager/admin: set picks in one lock group for a player. Only the games given change; the rest of the player's picks stay.
 * hasEntry: the player already has something saved in this group (loadStatus().groups).
 * The entry gets a permanent "set by manager" mark and the change is logged, all in one step (the rules insist).
 */
export function setPicksFor(season, week, me, uid, groupId, lockAtMs, picks, tiebreak, hasEntry) {
  const wid = weekId(season, week), id = `${uid}_${groupId}`, games = Object.keys(picks), b = writeBatch(db);
  const log = doc(lcol('audit'));
  const t = tiebreak ?? null, now = serverTimestamp();
  // Merging an empty picks map would wipe the player's picks, so a tiebreaker-only change leaves it out.
  const p = games.length || !hasEntry ? { picks } : {};
  b.set(ldoc('weeks', wid, 'entries', id), {
    uid, group: groupId, lockAt: Timestamp.fromMillis(lockAtMs), ...p, updatedAt: now,
    ...(t != null ? { tiebreak: t } : {}),
    mgr: { by: me.uid, at: now, audit: log.id, ...(games.length ? { picks } : {}), ...(t != null ? { tiebreak: t } : {}) },
  }, { merge: true });
  b.set(ldoc('weeks', wid, 'status', id), {
    uid, group: groupId, games: arrayUnion(...games), updatedAt: now, ...(t != null ? { tiebreak: true } : {}),
  }, { merge: true });
  b.set(log, { action: 'setPicks', by: me.uid, at: now, uid, wid, group: groupId, entry: id, picks, tiebreak: t });
  if (groupId === LOSER) useTeam(b, season, wid, uid, picks[LOSER]);
  return b.commit();
}

const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private mode */ } },
};

const revealKey = (lid, season, week, groupId) => `cc.reveal3.${lid}.${weekId(season, week)}.${groupId}`;
/** Everyone's picks for a locked group if they're already on this device, or null. */
export const keptReveal = (lid, season, week, groupId, lockAtMs) => { const c = ls.get(revealKey(lid, season, week, groupId)); return c?.lockAtMs === lockAtMs ? c.entries : null; };

/** Everyone's picks for a locked group: [{ uid, picks, tiebreak, mgr: { picks, tiebreak } | null }]. Read once per device, then cached. */
export async function revealGroup(season, week, groupId, lockAtMs) {
  const key = revealKey(openLeague().id, season, week, groupId);
  const cached = ls.get(key);
  if (cached?.lockAtMs === lockAtMs) return cached.entries;
  const q = query(lcol('weeks', weekId(season, week), 'entries'),
    where('group', '==', groupId), where('lockAt', '==', Timestamp.fromMillis(lockAtMs)));
  const entries = (await getDocs(q)).docs.map(d => { const e = d.data(); return { uid: e.uid, picks: e.picks || {}, tiebreak: e.tiebreak ?? null, mgr: e.mgr ? { picks: e.mgr.picks || {}, tiebreak: e.mgr.tiebreak ?? null } : null }; });
  ls.set(key, { lockAtMs, entries });
  return entries;
}

/** revealGroup, trying once more on a new connection if the server refuses (see restartConnection). */
export async function revealSafe(...args) {
  try { return await revealGroup(...args); }
  catch (e) {
    if (e.code !== 'permission-denied') throw e;
    await restartConnection();
    return revealGroup(...args);
  }
}

/** { names: { uid: name } (people who left included, for old picks), active: [uid] }. See syncRoster in members.js. */
export async function loadRoster() {
  const s = await getDoc(ldoc('info', 'roster')), names = {}, active = [];
  for (const [k, name] of Object.entries((s.exists() && s.data().names) || {})) {
    const left = k.startsWith(FORMER);
    names[left ? k.slice(FORMER.length) : k] = name;
    if (!left) active.push(k);
  }
  return { names, active };
}
export const FORMER = 'former:';
