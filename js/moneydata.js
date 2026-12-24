// Reading and writing a league's money (Phase 4). See firestore.rules for who can do what.
// Each write saves its log line (or moves the pot) in the same step; the rules refuse one without the other.
import { doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, increment } from './fb.js';
import { ldoc, lcol } from './league.js';

const rows = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const newest = (a, b) => (b.at?.toMillis?.() ?? 0) - (a.at?.toMillis?.() ?? 0);

/** What any member may see: the fee and prizes, the pot, saved results, and their own entries (all entries for a manager). */
export async function loadMoney(season, uid, manager) {
  const mine = manager ? [] : [where('uid', '==', uid)];
  const [plan, pot, results, ledger] = await Promise.all([
    getDoc(ldoc('money', String(season))),
    getDoc(ldoc('pot', String(season))),
    getDocs(query(lcol('results'), where('season', '==', season))),
    getDocs(query(lcol('ledger'), where('season', '==', season), ...mine)),
  ]);
  return {
    settings: plan.exists() ? plan.data().settings : null,
    pot: pot.exists() ? { in: pot.data().in, out: pot.data().out } : { in: 0, out: 0 },
    results: rows(results).sort((a, b) => (a.week === 'season' ? 99 : a.week) - (b.week === 'season' ? 99 : b.week)),
    ledger: rows(ledger).sort(newest),
  };
}

export const loadMoneyLog = async season => rows(await getDocs(query(lcol('moneylog'), where('season', '==', season)))).sort(newest);

export function savePlan(season, by, settings) {
  const b = writeBatch(ldoc().firestore), log = doc(lcol('moneylog')), at = serverTimestamp();
  b.set(ldoc('money', String(season)), { settings, by, at, log: log.id });
  b.set(log, { action: 'settings', season, by, at, settings });
  return b.commit();
}

/** type: payment | payout | adjust. undoes: the entry this takes back (amount is then its opposite). */
export function addEntry(season, by, { uid, type, amount, note = '' }, undoes = null) {
  const b = writeBatch(ldoc().firestore), ref = undoes ? ldoc('ledger', `undo_${undoes}`) : doc(lcol('ledger'));
  b.set(ref, { uid, season, type, amount, note, by, at: serverTimestamp(), ...(undoes ? { undoes } : {}) });
  b.set(ldoc('pot', String(season)), {
    in: increment(type === 'payment' ? amount : 0), out: increment(type === 'payout' ? amount : 0), last: ref.id,
  }, { merge: true });
  return b.commit();
}

/** rid: '2027-01' for a week, '2027-season' for the season prizes. */
export function saveResult(season, by, rid, { week, players, winners, total = null, prize, shares }) {
  const b = writeBatch(ldoc().firestore), log = doc(lcol('moneylog')), at = serverTimestamp();
  b.set(ldoc('results', rid), { season, week, players, winners, total, prize, shares, by, at, log: log.id });
  b.set(log, { action: 'result', season, by, at, rid, shares });
  return b.commit();
}
