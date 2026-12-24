// Reads what the loser pool needs (the sums are in loser.js).
//
// Read budget: a finished week is kept in the browser and never asked for again. For the week being played: the week, and
// one read per pick once it has locked (only people still in have one). Scores come from ESPN.
import { getDoc } from './fb.js';
import { ldoc, openLeague } from './league.js';
import { loadWeek, loadRoster, revealSafe, loserDoc } from './picks.js';
import { fetchScoreboard } from './espn.js';
import { LOSER, outcomes, loserStanding } from './loser.js';

const keepKey = (lid, season) => `cc.loser1.${lid}.${season}`;
const read = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const byId = board => new Map(board.events.map(e => [String(e.id), e]));
let mem = null;   // { id, docs: { week: doc }, roster, rosterAt, used, checked }

/** One week for loserStanding. Finished ones are added to `kept`. */
async function oneWeek(m, kept, season, w, currentWeek, board) {
  if (kept[w]) return kept[w];
  // A week that isn't open yet is looked up again every few minutes.
  if (!m.docs[w] && !(m.checked[w] > Date.now() - 5 * 60e3)) { m.checked[w] = Date.now(); m.docs[w] = await loadWeek(season, w); }
  const doc = m.docs[w], g = doc?.groups[LOSER];
  if (!g) { const skip = { week: w, skip: true }; if (w < currentWeek) kept[w] = skip; return skip; }
  if (Date.now() < g.lockAtMs) return { week: w, locked: false };
  const picks = Object.fromEntries((await revealSafe(season, w, LOSER, g.lockAtMs)).filter(e => e.picks[LOSER]).map(e => [e.uid, e.picks[LOSER]]));
  const out = outcomes(doc.games, byId(board || await fetchScoreboard(season, w)));
  const week = { week: w, locked: true, picks, out }, how = Object.values(picks).map(t => out[t]);
  // A game that wasn't played may still be moved to another day, so that week isn't kept.
  if (how.every(x => x && x !== 'off') && (how.length || w < currentWeek)) kept[w] = week;
  return week;
}

/** { standing, used: { '2027-01': team } (mine), names, active }. board: the current week's scores, if they're at hand. */
export async function loadLoser({ season, currentWeek, uid, board = null }) {
  const lid = openLeague().id, id = `${lid}|${season}|${uid}`;
  if (mem?.id !== id) mem = { id, docs: {}, checked: {}, roster: null, rosterAt: 0, used: null };
  const m = mem, k = keepKey(lid, season), kept = read(k), had = Object.keys(kept).length;
  if (!m.roster || Date.now() - m.rosterAt > 10 * 60e3) { m.roster = await loadRoster(); m.rosterAt = Date.now(); }
  const nums = Array.from({ length: currentWeek }, (_, i) => i + 1);
  const [used, ...weeks] = await Promise.all([
    m.used || getDoc(loserDoc(season, uid)).then(s => (s.exists() ? s.data().teams : {})),
    ...nums.map(w => oneWeek(m, kept, season, w, currentWeek, w === currentWeek ? board : null)),
  ]);
  m.used = used;
  if (Object.keys(kept).length !== had) try { localStorage.setItem(k, JSON.stringify(kept)); } catch { /* full or private mode */ }
  return { standing: loserStanding({ uids: m.roster.active, weeks }), used, names: m.roster.names, active: m.roster.active };
}

/** The week was just opened, or people changed: look again next time. */
export const forget = () => { mem = null; };
