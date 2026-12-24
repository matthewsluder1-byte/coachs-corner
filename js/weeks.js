// Weeks and playoff rounds: what they're called, their order, and which games a round has. Pure (no database, no page).
//
// A "week" anywhere in the app is a number from 1 to 18, or a playoff round's key, 'P1' to 'P4'. A round is stored like a
// week (weeks/2027-P1) with a single lock group, so saving picks, Manage and "everyone sees them after the lock" are shared.
export const LAST_WEEK = 18;

/** espn: where ESPN's postseason feed has the round. The Super Bowl is week 5 when the Pro Bowl gets a week of its own, else 4. */
export const ROUNDS = [
  { key: 'P1', title: 'Wild card', name: 'Wild card round', espn: [1], games: 6 },
  { key: 'P2', title: 'Divisional', name: 'Divisional round', espn: [2], games: 4 },
  { key: 'P3', title: 'Conference', name: 'Conference championship round', espn: [3], games: 2 },
  { key: 'P4', title: 'Super Bowl', name: 'Super Bowl', espn: [5, 4], games: 1 },
];
export const PLAYOFF_GAMES = ROUNDS.reduce((n, r) => n + r.games, 0);
export const roundOf = w => ROUNDS.find(r => r.key === w) || null;
export const isRound = w => !!roundOf(w);
/** 1 to 18 for weeks, 19 to 22 for the rounds. */
export const weekOrder = w => (isRound(w) ? LAST_WEEK + 1 + ROUNDS.indexOf(roundOf(w)) : w);
/** What the menu offers: everything up to next week (or the next round), and the one being shown. */
export const menuWeeks = (now, showing) => [...Array.from({ length: LAST_WEEK }, (_, i) => i + 1), ...ROUNDS.map(r => r.key)]
  .filter(w => weekOrder(w) <= weekOrder(now) + 1 || w === showing);
/** From the menu: '12' -> 12, 'P1' -> 'P1'. */
export const parseWeek = v => (isRound(v) ? v : +v);

export const weekTitle = w => roundOf(w)?.title ?? `Week ${w}`;                    // the page's title
export const weekName = w => roundOf(w)?.name ?? `Week ${w}`;                      // starting a sentence: "Wild card round"
export const sayWeek = w => (!isRound(w) ? `week ${w}` : w === 'P4' ? 'the Super Bowl' : `the ${roundOf(w).name[0].toLowerCase()}${roundOf(w).name.slice(1)}`);   // inside one
/** "The wild card round", "Week 5": the subject of a sentence. */
export const theWeek = w => { const s = sayWeek(w); return s[0].toUpperCase() + s.slice(1); };

/** The round ESPN's feed is on (it stays on the Super Bowl until the next season's games are up), or null outside the playoffs. */
export const roundNow = ({ seasonType, week }) => (seasonType === 3 ? ROUNDS[Math.min(week || 1, 4) - 1].key : seasonType === 4 ? 'P4' : null);

/** The Pro Bowl isn't part of the contest. */
export const proBowl = e => [e.away?.abbr, e.home?.abbr].some(t => t === 'AFC' || t === 'NFC');
/** Until ESPN knows the teams they are "TBD", and until it knows the time a game sits at midnight Eastern. */
const known = e => [e.away, e.home].every(t => t?.abbr && t.abbr !== 'TBD') && e.timeSet !== false
  && new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(e.date)) !== '00';

/**
 * A round built from ESPN's games, in the same shape as planWeek, or { waiting: 'why' } while it can't be opened:
 * the lock comes from the first kickoff, so every game has to be known first.
 */
export function planRound(key, events) {
  const round = roundOf(key), list = events.filter(e => !proBowl(e));
  if (!round) throw new Error(`No playoff round "${key}"`);
  if (list.length < round.games || !list.every(known)) return { waiting: 'The teams and times for this round aren\'t all set yet.' };
  const sorted = [...list].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || String(a.id).localeCompare(String(b.id)));
  const lockAtMs = Date.parse(sorted[0].date), group = `L${lockAtMs}`;
  const games = sorted.map((e, i) => ({
    id: String(e.id), order: i, kickoff: new Date(e.date).toISOString(), group,
    away: e.away.abbr, home: e.home.abbr, awayName: e.away.name, homeName: e.home.name,
  }));
  const tb = key === 'P4' ? games[0].id : null;
  return { games, groups: { [group]: { lockAtMs, games: games.map(g => g.id), label: round.name } }, tiebreakGameId: tb, tiebreakGroup: tb && group };
}
