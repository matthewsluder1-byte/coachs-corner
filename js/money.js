// Money sums for one league and season. Pure (no database, no page). Every amount is a whole number of cents.
//
// settings: { feeType: 'season' | 'week', fee, weekly, prizeType: 'fixed' | 'percent', first, second, third }
//   fixed: first/second/third are cents. percent: a share of what's left of the money paid in after the weekly prizes.
// ledger:   [{ uid, type, amount }]  payment = player paid in; payout = prize money handed over;
//           adjust = changes what someone owes (minus = owes less). An undo is the same entry with the sign turned round.
// results:  [{ week: 1-18 | 'season', players: { uid: { correct, miss } }, winners: [uid], prize, shares: { uid: cents } }]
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

/** What the plan adds up to if everyone pays: { income, weekly, left, prizes: [1st, 2nd, 3rd], spare }. spare < 0 = prizes are more than the fees. */
export function planTotals(s, players) {
  const income = s.fee * players * (s.feeType === 'week' ? WEEKS : 1), weekly = s.weekly * WEEKS, left = income - weekly;
  const prizes = seasonPrizes(s, left);
  return { income, weekly, left, prizes, spare: left - prizes.reduce((a, b) => a + b, 0) };
}

/** 1st, 2nd and 3rd prize in cents. left = money paid in, minus the weekly prizes. */
export const seasonPrizes = (s, left) => [s.first, s.second, s.third].map(x => (s.prizeType === 'percent' ? Math.floor(Math.max(0, left) * x / 100) : x));

/** The season table from the saved weeks: most correct, then lowest average Monday-total miss. Exact ties share a rank. */
export function seasonTable(results, only = null) {
  const by = {};
  for (const r of results) {
    if (r.week === 'season') continue;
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
