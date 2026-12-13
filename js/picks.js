// Weeks and picks in Firestore (Phase 2). See firestore.rules for who can do what.
//
// Read budget: a week is one read; your own picks are one small query; after a lock, each group's
// picks are read once per device and then kept in the browser (they can't change after the lock).
import { db, doc, getDoc, getDocs, setDoc, collection, query, where, serverTimestamp, Timestamp } from './fb.js';
import { lockTime } from './scoring.js';
import { tiebreakerGameId } from './parser.js';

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
  const p = planWeek(events);
  const groups = Object.fromEntries(Object.entries(p.groups).map(([k, g]) => [k, { lockAt: Timestamp.fromMillis(g.lockAtMs), games: g.games, label: g.label }]));
  await setDoc(doc(db, 'weeks', weekId(season, week)), {
    season, week, seasonType: 2, games: p.games, groups,
    tiebreakGameId: p.tiebreakGameId, tiebreakGroup: p.tiebreakGroup,
    openedBy: me.uid, openedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
}

/** The week, with lock times as milliseconds (groups[k].lockAtMs), or null if not opened yet. */
export async function loadWeek(season, week) {
  const s = await getDoc(doc(db, 'weeks', weekId(season, week)));
  if (!s.exists()) return null;
  const w = s.data();
  for (const g of Object.values(w.groups)) g.lockAtMs = g.lockAt.toMillis();
  return w;
}

/** My saved picks for the week: { groupId: { picks, tiebreak } }. */
export async function loadMyEntries(season, week, uid) {
  const q = query(collection(db, 'weeks', weekId(season, week), 'entries'), where('uid', '==', uid));
  const out = {};
  (await getDocs(q)).forEach(d => { const e = d.data(); out[e.group] = { picks: e.picks || {}, tiebreak: e.tiebreak ?? null }; });
  return out;
}

/** Saves one group's picks (the whole group at once). Throws 'permission-denied' once the group has locked. */
export function saveEntry(season, week, uid, groupId, lockAtMs, picks, tiebreak) {
  return setDoc(doc(db, 'weeks', weekId(season, week), 'entries', `${uid}_${groupId}`), {
    uid, group: groupId, lockAt: Timestamp.fromMillis(lockAtMs), picks,
    tiebreak: tiebreak ?? null, updatedAt: serverTimestamp(),
  });
}

const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private mode */ } },
};

/** Everyone's picks for a locked group: [{ uid, picks, tiebreak }]. Read once per device, then cached. */
export async function revealGroup(season, week, groupId, lockAtMs) {
  const key = `cc.reveal.${weekId(season, week)}.${groupId}`;
  const cached = ls.get(key);
  if (cached?.lockAtMs === lockAtMs) return cached.entries;
  const q = query(collection(db, 'weeks', weekId(season, week), 'entries'),
    where('group', '==', groupId), where('lockAt', '==', Timestamp.fromMillis(lockAtMs)));
  const entries = (await getDocs(q)).docs.map(d => { const e = d.data(); return { uid: e.uid, picks: e.picks || {}, tiebreak: e.tiebreak ?? null }; });
  ls.set(key, { lockAtMs, entries });
  return entries;
}

/** Everyone's display names: { uid: name }. */
export async function loadRoster() {
  const s = await getDoc(doc(db, 'settings', 'roster'));
  return s.exists() ? (s.data().names || {}) : {};
}
