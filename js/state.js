// What the page is showing right now, shared by the shell (app.js) and the Live, League and Season pages (pages.js).
export const S = {
  me: null, connected: false,                    // connected: the server has confirmed who this is
  season: null, seasonType: null,
  weekKnown: false,                              // ESPN has told us the week (otherwise it's kept from last time, or a guess)
  currentWeek: null, nowWeek: null,              // the week being played (18 once the playoffs start), and the week or playoff round
  week: null,                                    // the one being shown: 1 to 18, or 'P1' to 'P4' (weeks.js)
  tab: 'pick', timer: null,
  board: null, feedError: null,
  // Replay mode (?replay=<week>): a finished week played back at a chosen moment.
  replay: null,                                  // { at: ms, real: final board, realWeek }
  pools: new Map(), roster: null, rosterAt: 0,   // what's been read from the league: week -> { week, mine, reveals }
  weekData: null, poolState: '', poolErr: '',    // this week's picks; poolState: '' | 'loading' | 'closed' (not opened yet)
  po: null, roundBoards: {},                     // the playoffs so far (playoffs.js), and the scores of rounds that aren't showing
  odds: null, oddsKey: '',
  hist: null, histKey: '', histCache: new Map(), histRun: 0,   // win-% over time
  results: null, resultsAt: 0, curBoard: null,
  seasonData: null, seasonSort: { key: 'rank', dir: 1 }, seasonRun: 0, seasonOddsCache: null, gameCounts: {},
  cardPid: null, seeded: null,                   // seeded: this week as kept on the device, until the server answers
  render: () => {}, setStatus: () => {},         // filled in by app.js
};
export const ROLE = { player: 'Player', manager: 'Co-manager', admin: 'Manager' };
export const POOL_TABS = ['live', 'grid', 'season'];    // the pages that need everyone's picks
export const $ = s => document.querySelector(s);
export const now = () => (S.replay?.at ?? Date.now());
export const eventsById = () => new Map((S.board?.events || []).map(e => [e.id, e]));
