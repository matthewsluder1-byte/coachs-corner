// The last things this person saw, kept in their browser so the app can show them at once next time.
// One copy per account and league: the current week's games, their own picks, the scores, and the members' names.
// Nothing the rules wouldn't let them read: nobody else's picks (those are kept apart by picks.js, only after the lock).
// Everything here is wiped when they sign out or lose access.
const LAST = 'cc.last';
const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full, or private mode */ } };
const key = (uid, lid) => `cc.snap.${uid}.${lid}`;

/** Who was signed in here last, and in which league: { uid, lid } or null. index.html looks at the same thing. */
export const lastSeen = () => get(LAST);
/** What was kept for them, or null. */
export function lastKept() {
  const l = lastSeen(), s = l && get(key(l.uid, l.lid));
  return s?.v === 1 ? s : null;
}

/** Remembers `parts` (me, week, mine, board, season...) on top of what's already kept for this person and league. */
export function keep(me, parts) {
  const k = key(me.uid, me.league.id), old = get(k);
  put(k, { ...(old?.v === 1 ? old : {}), v: 1, ...parts });
  put(LAST, { uid: me.uid, lid: me.league.id });
}

/** Just what the page needs of someone's record (no email). */
export const plainMe = me => ({ uid: me.uid, name: me.name, role: me.role, league: { id: me.league.id, name: me.league.name }, leagues: me.leagues || {} });
export const plainWeek = w => w && {
  season: w.season, week: w.week, games: w.games, tiebreakGameId: w.tiebreakGameId, tiebreakGroup: w.tiebreakGroup,
  groups: Object.fromEntries(Object.entries(w.groups).map(([k, g]) => [k, { lockAtMs: g.lockAtMs, games: g.games, label: g.label, ...(g.teams ? { teams: g.teams } : {}) }])),
};
export const plainMine = mine => Object.fromEntries(Object.entries(mine).map(([k, e]) => [k, {
  picks: e.picks, tiebreak: e.tiebreak,
  mgr: e.mgr ? { picks: e.mgr.picks || {}, tiebreak: e.mgr.tiebreak ?? null, atMs: e.mgr.atMs ?? e.mgr.at?.toMillis?.() ?? null } : null,
}]));

/** Forgets everything kept from any league: on sign-out, on switching accounts, and when someone is removed. */
export function wipe() {
  try {
    for (const k of Object.keys(localStorage)) if (k === LAST || /^cc\.(snap|reveal\d*|results\d*|loser\d*)\./.test(k)) localStorage.removeItem(k);
  } catch { /* private mode */ }
}
