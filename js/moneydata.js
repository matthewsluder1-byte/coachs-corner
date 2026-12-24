// Reading and writing a league's money (Phase 4). See firestore.rules for who can do what.
// Each write saves its log line (or moves the pot) in the same step; the rules refuse one without the other.
import { doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, increment, Timestamp } from './fb.js';
import { ldoc, lcol, openLeague } from './league.js';

const rows = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const newest = (a, b) => (b.at?.toMillis?.() ?? 0) - (a.at?.toMillis?.() ?? 0);

/**
 * Saved week results (and season prizes), in week order. Kept in the browser; each call asks only for ones saved
 * since the last, which costs about one read however far into the season it is.
 */
export async function loadResults(season) {
  const key = `cc.results1.${openLeague().id}.${season}`;
  let have = { last: 0, rows: [] };
  try { have = JSON.parse(localStorage.getItem(key)) || have; } catch { /* start over */ }
  const q = have.last ? query(lcol('results'), where('at', '>', Timestamp.fromMillis(have.last))) : query(lcol('results'));
  const byId = Object.fromEntries(have.rows.map(r => [r.id, r]));
  let last = have.last;
  (await getDocs(q)).forEach(d => {
    const r = d.data();
    last = Math.max(last, r.at.toMillis());
    if (r.season === season) byId[d.id] = { id: d.id, week: r.week, players: r.players, winners: r.winners, prize: r.prize, shares: r.shares };
  });
  const order = r => ({ season: 99, playoffs: 100, loser: 101 }[r.week] ?? r.week);
  const all = Object.values(byId).sort((a, b) => order(a) - order(b));
  try { localStorage.setItem(key, JSON.stringify({ last, rows: all })); } catch { /* full or private mode */ }
  return all;
}

/** What any member may see: the fee and prizes, the pot, saved results, and their own entries (all entries for a manager). */
export async function loadMoney(season, uid, manager) {
  const mine = manager ? [] : [where('uid', '==', uid)];
  const [plan, pot, results, ledger] = await Promise.all([
    getDoc(ldoc('money', String(season))),
    getDoc(ldoc('pot', String(season))),
    loadResults(season),
    getDocs(query(lcol('ledger'), where('season', '==', season), ...mine)),
  ]);
  return {
    settings: plan.exists() ? plan.data().settings : null,
    pot: pot.exists() ? { in: pot.data().in, out: pot.data().out } : { in: 0, out: 0 },
    results,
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

/** rid: '2027-01' for a week, '2027-season' for the season prizes, '2027-playoffs' for the playoffs, '2027-loser' for the loser pool. */
export function saveResult(season, by, rid, { week, players, winners, total = null, prize, shares }) {
  const b = writeBatch(ldoc().firestore), log = doc(lcol('moneylog')), at = serverTimestamp();
  b.set(ldoc('results', rid), { season, week, players, winners, total, prize, shares, by, at, log: log.id });
  b.set(log, { action: 'result', season, by, at, rid, shares });
  return b.commit();
}
