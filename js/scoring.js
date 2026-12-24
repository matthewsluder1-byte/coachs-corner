// Correct / max-possible counts and pick locks.

export const HIDDEN = 'HIDDEN';   // picked or not, we can't see it yet
export const NONE = 'NONE';       // no pick
export const isTeam = v => !!v && v !== HIDDEN && v !== NONE;

const etWeekday = iso => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date(iso));

/** The Monday game whose total breaks ties: the second one if there are two; no Monday game -> the week's last game. */
export function tiebreakerGameId(games) {
  const sorted = [...games].sort((a, b) => a.order - b.order);
  const mon = sorted.filter(g => etWeekday(g.kickoff) === 'Mon');
  return (mon[1] || mon[0] || sorted[sorted.length - 1])?.id ?? null;
}

/** Winner abbreviation, 'TIE', 'VOID' (postponed/canceled: counts for nobody), or null if not final. */
export function gameResult(ev) {
  if (!ev || ev.state !== 'post') return null;
  if (!ev.completed) return 'VOID';
  if (ev.away.score === ev.home.score) return 'TIE';
  return ev.away.score > ev.home.score ? ev.away.abbr : ev.home.abbr;
}

// The pool runs on Central time: its menu says "Picks Deadline: Sunday 12:00 PM - Central Standard Time".
const POOL_TZ = 'America/Chicago';

const poolFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: POOL_TZ, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', hourCycle: 'h23',
});
const partsOf = new Map();   // the calendar is slow to ask and never changes its answer; a page asks thousands of times
function poolParts(ms) {
  let r = partsOf.get(ms);
  if (!r) {
    const p = Object.fromEntries(poolFmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    partsOf.set(ms, r = { y: +p.year, m: +p.month, d: +p.day, wd: p.weekday, h: +p.hour });
  }
  return r;
}

/** UTC ms for 12:00 noon Central time on the given Central calendar date (CDT = UTC-5, CST = UTC-6). */
export function poolNoon(y, m, d) {
  for (const off of [5, 6]) {
    const t = Date.UTC(y, m - 1, d, 12 + off);
    if (poolParts(t).h === 12) return t;
  }
  return Date.UTC(y, m - 1, d, 18);
}

/**
 * Pool rule: Thursday/Friday/Saturday games lock at kickoff; every Sunday and Monday game
 * locks at noon Central on Sunday (or at kickoff if earlier, e.g. an 8:30 AM CT London game).
 */
export function lockTime(game) {
  const k = Date.parse(game.kickoff);
  const p = poolParts(k);
  if (p.wd !== 'Sun' && p.wd !== 'Mon') return k;
  const sunday = p.wd === 'Mon' ? poolParts(k - 24 * 3600e3) : p;
  return Math.min(k, poolNoon(sunday.y, sunday.m, sunday.d));
}

/**
 * Per player, per game cell state:
 *   win / loss      final, decided (a missing pick is a loss)
 *   open            pick known, game not final
 *   hidden          pick not revealed yet (could still be right)
 *   pending-none    no pick yet and the game is not locked (they can still pick)
 *   none            no pick, game locked: cannot be right
 *   unknown         game final but the pick hasn't loaded
 */
export function scorePlayers(weekData, eventsById, nowMs = Date.now()) {
  const games = [...weekData.games].sort((a, b) => a.order - b.order);
  const results = Object.fromEntries(games.map(g => [g.id, gameResult(eventsById.get(g.id))]));
  return Object.entries(weekData.picks).map(([pid, picks]) => {
    let correct = 0, possible = 0;
    const cells = games.map(g => {
      const v = picks[g.id] ?? NONE;
      const res = results[g.id];
      const locked = nowMs >= (g.lockAtMs ?? lockTime(g));   // a playoff game locks with its round
      let st;
      if (res) st = v === HIDDEN ? 'unknown' : v === res ? 'win' : 'loss';
      else if (isTeam(v)) st = 'open';
      else if (v === HIDDEN) st = 'hidden';
      else st = locked ? 'none' : 'pending-none';
      if (st === 'win') correct++;
      if (st === 'open' || st === 'hidden' || st === 'pending-none' || st === 'unknown') possible++;
      return { gameId: g.id, value: v, state: st };
    });
    return { pid, correct, max: correct + possible, cells };
  });
}
