// One league's week in the shape the odds, Live, Grid and Season pages use. Pure (no database, no page).
import { HIDDEN, NONE } from './scoring.js';

/**
 * week:    { games: [{ id, group, ... }], groups: { gid: { lockAtMs } }, tiebreakGameId, tiebreakGroup }
 * uids:    active members   me: my uid
 * mine:    my own picks, known before the lock too: { gid: { picks, tiebreak, mgr } }
 * reveals: everyone's picks for groups that have locked: { gid: [{ uid, picks, tiebreak, mgr }] }
 * now:     in replay mode, the moment being replayed: groups that lock later are treated as still open
 * Returns { games, tiebreakGameId, picks: { uid: { gameId: team | HIDDEN | NONE } }, tiebreak: { uid: guess },
 *           mgr: { uid: { gameId: true } }, anyLocked, updatedAt }.
 * Other people's picks are HIDDEN until their group locks (and until they have loaded).
 */
export function poolWeek({ week, uids, me, mine = {}, reveals = {}, now = Date.now() }) {
  const shown = gid => now >= week.groups[gid].lockAtMs && !!reveals[gid];
  const entry = {};   // gid -> uid -> entry
  for (const gid of Object.keys(week.groups)) {
    entry[gid] = shown(gid) ? Object.fromEntries(reveals[gid].map(e => [e.uid, e])) : {};
    if (!shown(gid) && mine[gid]) entry[gid][me] = mine[gid];
  }
  const picks = {}, tiebreak = {}, mgr = {};
  for (const uid of new Set([...uids, me])) {
    picks[uid] = {};
    for (const g of week.games) {
      const e = entry[g.group]?.[uid], team = e?.picks?.[g.id];
      picks[uid][g.id] = team || (uid !== me && !shown(g.group) ? HIDDEN : NONE);
      if (team && e.mgr?.picks?.[g.id] === team) (mgr[uid] ||= {})[g.id] = true;
    }
    const t = entry[week.tiebreakGroup]?.[uid]?.tiebreak;
    if (t != null) tiebreak[uid] = t;
  }
  const open = Object.keys(week.groups).filter(shown);
  return {
    games: week.games, tiebreakGameId: week.tiebreakGameId, picks, tiebreak, mgr,
    anyLocked: Object.values(week.groups).some(g => now >= g.lockAtMs),
    // Changes only when the picks do, so finished work (the chart, the odds) can be kept.
    updatedAt: JSON.stringify([open, Object.keys(picks).length, picks[me], tiebreak[me] ?? null]),
  };
}
