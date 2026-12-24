// Copying your picks from one league to another. Pure (no database, no page), so it can be tested on its own.

/**
 * week:  the league being copied INTO ({ games: [{ id, group, away, home }], groups: { gid: { lockAtMs } }, tiebreakGroup, tiebreakGameId })
 * mine:  my picks there now:            { gid: { picks, tiebreak, mgr } }
 * from:  my picks in the other league:  { gid: { picks, tiebreak } }
 * Only games still open here are touched; games not picked in the other league stay as they are.
 * Returns { groups: { gid: { picks, tiebreak, mgr } } (only the ones that change), added, replaced, tiebreak: bool }.
 */
export function planCopy(week, mine, from, now = Date.now()) {
  const theirs = Object.assign({}, ...Object.values(from).map(e => e.picks));
  const guess = Object.values(from).map(e => e.tiebreak).find(t => t != null) ?? null;
  const out = { groups: {}, added: 0, replaced: 0, tiebreak: false };
  const open = gid => now < week.groups[gid].lockAtMs;
  const at = gid => (out.groups[gid] ||= { picks: { ...(mine[gid]?.picks || {}) }, tiebreak: mine[gid]?.tiebreak ?? null, mgr: mine[gid]?.mgr ?? null });
  for (const g of week.games) {
    const team = theirs[g.id], had = mine[g.group]?.picks?.[g.id];
    if (!open(g.group) || team === had || ![g.away, g.home].includes(team)) continue;
    at(g.group).picks[g.id] = team;
    had ? out.replaced++ : out.added++;
  }
  const tg = week.tiebreakGroup;
  if (tg && open(tg) && guess != null && guess !== (mine[tg]?.tiebreak ?? null)) { at(tg).tiebreak = guess; out.tiebreak = true; }
  return out;
}
