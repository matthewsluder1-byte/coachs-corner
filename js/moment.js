// Which tab to open, from what's going on right now. Pure (no database, no page).

/** What someone still has to do this week: { missing: [open games not picked], tb: tiebreaker missing, next: ms of the next lock that matters | null }. */
export function todo(week, entryOf, now = Date.now()) {
  const open = gid => now < week.groups[gid].lockAtMs;
  const missing = week.games.filter(g => open(g.group) && !entryOf(g.group)?.picks?.[g.id]).sort((a, b) => a.order - b.order);
  const tg = week.tiebreakGroup, tb = !!tg && open(tg) && entryOf(tg)?.tiebreak == null;
  const locks = [...missing.map(g => week.groups[g.group].lockAtMs), ...(tb ? [week.groups[tg].lockAtMs] : [])];
  return { missing, tb, next: locks.length ? Math.min(...locks) : null };
}

/**
 * Something left to pick -> Pick. Games on -> Live. Picks in and games still to come -> Live. Week over -> League.
 * loser: a loser pool pick is still to be made.
 * events: the week's games from the score feed (may be empty if it couldn't be reached).
 */
export function openingTab({ week, entryOf, events = [], loser = false, now = Date.now() }) {
  if (!week) return 'pick';
  const t = todo(week, entryOf, now);
  if (t.missing.length || t.tb || loser) return 'pick';
  if (events.length && events.every(e => e.state === 'post')) return 'grid';
  return 'live';
}
