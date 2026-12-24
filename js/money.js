// Money sums for one league and season. Pure (no database, no page). Every amount is a whole number of cents.
//
// settings: { feeType: 'season' | 'week', fee, weeklyType, weekly, prizeType, first, second, third,
//             playoffsType, playoffs, loserType, loser }
//   Each type is 'fixed' (cents), 'player' (cents for each player in the league) or 'percent' (a whole number).
//   A season fee counts as 18 equal weekly credits. Percent means, for the weekly prize: of that week's credits;
//   for the money held for the playoffs and the loser pool: of all the fees; for the season prizes: of what's left
//   after the weekly prizes and the held money. Plans saved before these options have no types: those are 'fixed'.
// ledger:   [{ uid, type, amount }]  payment = player paid in; payout = prize money handed over;
//           adjust = changes what someone owes (minus = owes less). An undo is the same entry with the sign turned round.
// results:  [{ week: 1-18 | 'season' | 'playoffs' | 'loser', players: { uid: { correct, miss } }, winners: [uid], prize, shares: { uid: cents } }]
export const WEEKS = 18;

export const fmtMoney = c => {
  const a = Math.abs(c), s = (a / 100).toLocaleString('en-US', { minimumFractionDigits: a % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${c < 0 ? '-' : ''}$${s}`;
};

/** "25", "$1,250.50" -> cents. Empty -> 0. Anything else -> null. */
export function parseMoney(text) {
  const t = String(text ?? '').replace(/[$,\s]/g, '');
  if (!t) return 0;
  if (!/^\d{1,6}(\.\d{1,2})?$|^\.\d{1,2}$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Splits cents between people so it always adds up; odd cents go to the first ones. */
export function split(cents, uids) {
  const each = Math.floor(cents / uids.length), extra = cents - each * uids.length;
  return Object.fromEntries(uids.map((u, i) => [u, each + (i < extra ? 1 : 0)]));
}

/** An amount in cents: x as is, x for each player, or x percent of `whole`. */
const amount = (type, x, players, whole) => (type === 'player' ? x * players : type === 'percent' ? Math.floor(Math.max(0, whole) * x / 100) : x) || 0;

/** All the fees for the season, if everyone pays. */
const allFees = (s, players) => s.fee * players * (s.feeType === 'week' ? WEEKS : 1);

/** What one player's fee is worth each week (a season fee is 18 equal credits). Can have a fraction of a cent. */
export const weekCredit = s => s.fee / (s.feeType === 'week' ? 1 : WEEKS);

/** The weekly prize with this many players in the league. */
export const weeklyPrize = (s, players) => amount(s.weeklyType, s.weekly, players, allFees(s, players) / WEEKS);

/** Money set aside for the season: { playoffs, loser }. */
export const heldMoney = (s, players) => ({
  playoffs: amount(s.playoffsType, s.playoffs, players, allFees(s, players)),
  loser: amount(s.loserType, s.loser, players, allFees(s, players)),
});

/** What the plan adds up to if everyone pays: { income, week (one week's prize), weekly (all 18), held, left, prizes: [1st, 2nd, 3rd], spare }. spare < 0 = more goes out than comes in. */
export function planTotals(s, players) {
  const income = allFees(s, players), week = weeklyPrize(s, players), weekly = week * WEEKS, held = heldMoney(s, players);
  const left = income - weekly - held.playoffs - held.loser, prizes = seasonPrizes(s, left, players);
  return { income, week, weekly, held, left, prizes, spare: left - prizes.reduce((a, b) => a + b, 0) };
}

/** 1st, 2nd and 3rd prize in cents. left = money paid in, minus the weekly prizes and the held money. */
export const seasonPrizes = (s, left, players = 0) => [s.first, s.second, s.third].map(x => amount(s.prizeType, x, players, left));

/** The season table from the saved weeks: most correct, then lowest average Monday-total miss. Exact ties share a rank. */
export function seasonTable(results, only = null) {
  const by = {};
  for (const r of results) {
    if (typeof r.week !== 'number') continue;   // the season prizes, the playoffs and the loser pool
    for (const [uid, p] of Object.entries(r.players)) {
      if (only && !only.has(uid)) continue;
      const o = (by[uid] ||= { uid, total: 0, sum: 0, n: 0 });
      o.total += p.correct;
      if (p.miss != null) { o.sum += p.miss; o.n++; }
    }
  }
  const rows = Object.values(by).map(o => ({ uid: o.uid, total: o.total, avgMiss: o.n ? o.sum / o.n : null }));
  const miss = r => r.avgMiss ?? Infinity;
  rows.sort((a, b) => b.total - a.total || (miss(a) === miss(b) ? 0 : miss(a) - miss(b)) || a.uid.localeCompare(b.uid));
  rows.forEach((r, i) => { const p = rows[i - 1]; r.rank = p && p.total === r.total && miss(p) === miss(r) ? p.rank : i + 1; });
  return rows;
}

/** Season prizes per person. People tied for a place share the prizes for the places they cover. */
export function seasonShares(prizes, table) {
  const out = {};
  for (let i = 0; i < table.length && i < prizes.length;) {
    const tied = table.filter(r => r.rank === table[i].rank).map(r => r.uid);
    const pool = prizes.slice(i, i + tied.length).reduce((a, b) => a + b, 0);
    if (pool) Object.assign(out, split(pool, tied));
    i += tied.length;
  }
  return out;
}

/**
 * One person's money: { due, paid, owes (minus = paid ahead), won, paidOut, toPay }.
 * weeksDue: how many weekly fees are due so far. Someone no longer in the league owes nothing.
 */
export function balance(uid, { settings, ledger, results, weeksDue, active = true }) {
  const sum = type => ledger.filter(e => e.uid === uid && e.type === type).reduce((a, e) => a + e.amount, 0);
  const paid = sum('payment'), paidOut = sum('payout');
  const won = results.reduce((a, r) => a + (r.shares[uid] || 0), 0);
  const fees = settings ? settings.fee * (settings.feeType === 'week' ? weeksDue : 1) : 0;
  const due = active ? Math.max(0, fees + sum('adjust')) : paid;
  return { due, paid, owes: due - paid, won, paidOut, toPay: won - paidOut };
}
