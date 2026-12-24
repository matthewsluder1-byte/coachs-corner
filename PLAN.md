# Coach's Corner: build plan

Goal: **Coach's Corner**, an NFL pick'em app that replaces footballfrenzyonline.com for our pool, starting with the **2027 season, Week 1**.
Each player signs in, makes their own picks, and gets the live scores, odds, Grid and Season
pages from the current tracker. A manager runs the pool day to day; Matt is the site admin.

Starting point: a copy of the 2026 tracker (`nfl-pickem`), without its pool data or history.
The tracker keeps running unchanged for the rest of 2026.

## Decisions so far

| Topic | Decision |
|---|---|
| Launch | 2027 Week 1. Build and test over the 2026 playoffs and offseason. |
| Sign-in | Email + password **and** Google, the player chooses. |
| Leagues | Many separate leagues on one site. Each has its own members, invite link, picks, log and money. Anyone can **ask** to start one; the **site admin (Matt) approves** it, and the person who asked becomes its manager. |
| Roles | In each league: **Player**, **Co-manager** (helps run it), **Manager** (also changes roles; can be more than one). The site admin approves leagues but can't see inside one they haven't joined. |
| In two leagues | Separate picks in each, with a button to copy your picks from another league (open games only). |
| What a manager sets | The league's name and its money. Every league uses the same pick'em rules. |
| Rules | Same as now: straight up, a missed pick or an NFL tie is wrong. Weekly tiebreaker = closest to the Monday night total (2nd Monday game if two), still tied = split. Season = most correct, tiebreaker = lowest average Monday-total miss. |
| Loser pool | Everyone is in. Pick one team a week to lose, each team once. A win, a tie or no pick and you're out. Locks at the week's first game. If everyone left goes out in the same week they're all back in (with anyone who joined late and hasn't had a pick), and used teams stay used. Ends when one is left; more than one after week 18 split the held money. A game that isn't played keeps you in. |
| Locks | Thu/Fri/Sat games lock at kickoff; Sunday and Monday games lock at noon Central Sunday (or at kickoff if earlier). |
| Manager fixes a pick | Allowed, rarely used, and **always visible**: the pick shows a "set by manager" mark to everyone, the player sees a notice, and every change is logged. |
| Manager before the lock | Sees **only who has picked** (and which games are missing), not which teams. |
| Money | A tracker: entry fees, who has paid, the pot, and payouts. No payments are taken in the app. Each player sees **only their own balance plus the pot total**; the manager and admin see everyone. |
| Payouts | A fixed amount to **each week's winner** (split on ties), and the rest to **season 1st, 2nd and 3rd**. Each league's manager sets its own amounts. |
| Joining | **Invite link + approval:** people sign up from the manager's link and wait as "pending" until approved. |
| Analyst picks | **Left out.** `/my-picks` stays in the 2026 tracker only. |
| Reminders | A "copy emails of who hasn't picked" button. No automatic emails. |
| Name and address | **Coach's Corner**, at `https://coachscorner.web.app` (before that, `matthewsluder1-byte.github.io/coachs-corner`). |
| Cost | $0. |

## Setup: Firebase (free)

- **The site:** a static page on Firebase Hosting (it began on GitHub Pages, whose address now forwards). No build tools;
  Firebase's JavaScript is loaded from Google's CDN.
- **Firebase (Spark plan, no credit card):**
  - **Authentication** handles sign-in and sends the password-reset emails itself.
  - **Firestore** (the database) holds players, picks and money.
  - **Security rules** run on Google's servers and use the server clock, so the page can't be tricked:
    - you can only write your own picks, and only before that game locks;
    - other players' picks are readable only after the lock;
    - only the manager and admin can change other people's picks, money and roles.
- **Free limits that matter:** 50,000 database reads a day, 20,000 writes a day, 1 GB stored,
  50,000 monthly active users. Reads are the tight one (see below).

### The read budget

If Firestore hits 50,000 reads in a day, it stops answering until midnight Pacific, which would be a
disaster on a Sunday. The design keeps well under:

- Picks don't change after they lock, so each device reads a week's revealed picks **once** and keeps them
  in the browser. Refreshes after that ask only "anything changed since …?", which costs about 1 read.
- Live scores, odds and the chart come from ESPN and the browser, not Firestore.
- Finished weeks are stored as one small results document each, so the Season page reads a few
  documents, not every pick.
- Estimate for 100 players on two devices each: about 30,000 reads in a typical week, with Sunday the
  busiest day at about 15,000. The Firebase console shows the day's usage.

## Data (Firestore)

```
settings/pool              site: name, season, ownerUid (the site admin)
users/{uid}                your account: name, email, leagues {id: name} (a shortcut list; gives no access)
requests/{uid}             asking to start a league: leagueName, status (waiting | approved | declined)
leagues/{lid}              name, season, ownerUid
  members/{uid}            name, email, role (player | manager = co-manager | admin = manager), status
  info/invite, info/roster the invite code; every member's name
  weeks/{season-week}      games [{id, away, home, kickoff, lockAt}], tiebreaker game, opened/finalized
    entries/{uid_group}    one per player per lock group: picks {gameId: team}, Monday-total guess, lockAt,
                           mgr { by, at, audit, picks, tiebreak }: what a manager set, if anything
    status/{uid_group}     which games are picked (never the team), checked against the entry by the rules
  audit/{auto}             every manager-set pick: who, for whom, which games and teams, when (add-only)
  money/{season}           entry fee and prizes, set by the managers
  ledger/{id}              payments, payouts, fee adjustments and undos (add-only; a player sees only their own)
  pot/{season}             money in and prizes out, kept in step with the ledger by the rules
  results/{week or season} right picks, Monday misses, winners and prize shares; season prizes
  moneylog/{id}            every change to the fee, prizes or results (add-only)
```

## Phases (I stop after each one so you can test)

1. **Accounts.** Sign up (email or Google), sign in, password reset. Join with an invite link; new sign-ups
   wait as "pending" until the manager approves them. Admin page to set roles.
   *You do:* create the Firebase project and the GitHub repository (I'll walk you through both).
2. **Making picks.** The week's games load from ESPN. Tap a team for each game, enter the Monday-total guess,
   save, and see a "picks saved" confirmation. Locks are enforced by the server. After a lock, everyone's picks for those
   games are revealed. Rules tests: early/late writes, peeking before lock, editing someone else's picks.
3. **Manager view.** Who hasn't picked (whole week or some games) with a copy-emails button. Set or fix a
   pick for a player, with the visible mark, the player's notice and the log. Approve or remove players.
   Open the week, refresh kickoff times (flexed games), finalize the week.
   **3b. Leagues (added).** Separate leagues with their own managers, requests to start one, switching between
   leagues, and copying picks from one to another.
4. **Money tracker.** Each league's manager sets the entry fee (once or weekly), the weekly prize and the season
   1st/2nd/3rd prizes (fixed amounts or a share of the pot). Record payments, who's paid / owes, the pot, and
   payouts from the results (weekly prize split on ties). Every change is logged; players see the current fee and prizes.
   **Added:** a season fee counts as 18 weekly credits. The weekly prize, the season prizes, and money held for the
   playoffs and the loser pool can each be a set amount, an amount for each player in the league, or a percent.
   Everyone active in the league counts. The loser pool runs in the app
   (js/loser*.js, tests/unit/loser*.test.mjs); so does the playoff contest (js/weeks.js, js/playoffs.js,
   tests/unit/playoff*.test.mjs). Playoffs: pick every game each round; a round locks at its first kickoff; every game counts
   the same; ties go to the closest Super Bowl total, then split; only 1st is paid. A round opens once ESPN has its teams and times.
5. **Bring over the tracker pages.** Live (with the old Sweat tab folded in), Grid (was Picks), Season, the win-%
   chart and player cards, all from the league's own picks. The paste import and analyst-picks code is gone.
   Tabs since the design pass: Pick, Live, League (was Grid) and Season. Money and Manage open from the account button.
   Every state of every page, with made-up people: tests/ui.html (Pick), tests/live.html, tests/desk.html (sign-in, Manage).
   - Other people's picks show as each group of games locks. Before the first lock there's no "most likely to win" list.
   - Season counts the results managers save on the Money tab, plus the week being played. A finished week nobody
     has saved is listed as "not counted yet".
   - People removed from a league stop counting, but keep their name on old results.
6. **Launch prep.** A dry run with a few players on a real week, 2026 week 17 ([DRY-RUN.md](DRY-RUN.md)), then invite everyone
   for 2027. The README has the manager's weekly routine, every assumption, and what breaks if ESPN changes.
   A week can't be opened until the NFL has set all its kickoff times (week 18 has none until the week before).

## Open questions

None for now. Questions that come up while building will be asked at the end of the phase.
