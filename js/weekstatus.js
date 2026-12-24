// Who still has picks to make. Pure (no database, no page), so it can be tested on its own.

/**
 * week:   { games: [{ id, group }], groups: { gid: { lockAtMs } }, tiebreakGroup }
 * users:  [{ uid, name, email, status }]
 * status: { uid: { games: Set, tiebreak } }  which games each person has picked (never which team)
 * loserIn: Set of people still in the loser pool, or null if that isn't known
 * Returns one row per active member, people with the most left to do first:
 *   state 'none'     nothing picked, and there is still something they can pick
 *         'partial'  some picked, something still open is missing
 *         'done'     nothing left that they can still do
 *   left   open games not picked;  needTb  tiebreaker missing and still open;  needLoser  the same for their loser pool pick;  missed  locked games never picked
 */
export function weekStatus(week, users, status, now = Date.now(), loserIn = null) {
  const lpOpen = !!week.groups.loser && !!loserIn && now < week.groups.loser.lockAtMs;
  const open = gid => now < week.groups[gid].lockAtMs;
  const tbOpen = !!week.tiebreakGroup && open(week.tiebreakGroup);
  const rank = { none: 0, partial: 1, done: 2 };
  return users.filter(u => u.status === 'active').map(u => {
    const s = status[u.uid] || { games: new Set(), tiebreak: false };
    const missing = week.games.filter(g => !s.games.has(g.id));
    const left = missing.filter(g => open(g.group)).length;
    const picked = week.games.length - missing.length;
    const needTb = tbOpen && !s.tiebreak;
    const needLoser = lpOpen && loserIn.has(u.uid) && !s.games.has('loser');
    const state = !left && !needTb && !needLoser ? 'done' : picked || s.tiebreak ? 'partial' : 'none';
    return { uid: u.uid, name: u.name, email: u.email, picked, total: week.games.length, left, needTb, needLoser, missed: missing.length - left, state };
  }).sort((a, b) => rank[a.state] - rank[b.state] || b.left - a.left || a.name.localeCompare(b.name));
}

/** When the next group locks (ms), or null when everything has locked. */
export const nextLock = (week, now = Date.now()) =>
  Object.values(week.groups).map(g => g.lockAtMs).filter(t => t > now).sort((a, b) => a - b)[0] ?? null;
