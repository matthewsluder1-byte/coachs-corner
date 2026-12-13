# Coach's Corner: build plan

Goal: **Coach's Corner**, an NFL pick'em app that replaces footballfrenzyonline.com for our pool, starting with the **2027 season, Week 1**.
Each player signs in, makes their own picks, and gets the live scores, odds, Sweat and Season
pages from the current tracker. A manager runs the pool day to day; Matt is the site admin.

Starting point: a copy of the 2026 tracker (`nfl-pickem`), without its pool data or history.
The tracker keeps running unchanged for the rest of 2026.

## Decisions so far

| Topic | Decision |
|---|---|
| Launch | 2027 Week 1. Build and test over the 2026 playoffs and offseason. |
| Sign-in | Email + password **and** Google, the player chooses. |
| Roles | **Player**, **Manager** (another person), **Admin** (Matt: everything the manager can do, plus roles and settings). |
| Rules | Same as now: straight up, a missed pick or an NFL tie is wrong. Weekly tiebreaker = closest to the Monday night total (2nd Monday game if two), still tied = split. Season = most correct, tiebreaker = lowest average Monday-total miss. No loser pool. |
| Locks | Thu/Fri/Sat games lock at kickoff; Sunday and Monday games lock at noon Central Sunday (or at kickoff if earlier). |
| Manager fixes a pick | Allowed, rarely used, and **always visible**: the pick shows a "set by manager" mark to everyone, the player sees a notice, and every change is logged. |
| Manager before the lock | Sees **only who has picked** (and which games are missing), not which teams. |
| Money | A tracker: entry fees, who has paid, the pot, and payouts. No payments are taken in the app. Each player sees **only their own balance plus the pot total**; the manager and admin see everyone. |
| Payouts | A fixed amount to **each week's winner** (split on ties), and the rest to **season 1st, 2nd and 3rd**. The manager enters the amounts. |
| Joining | **Invite link + approval:** people sign up from the manager's link and wait as "pending" until approved. |
| Analyst picks | **Left out.** `/my-picks` stays in the 2026 tracker only. |
| Reminders | A "copy emails of who hasn't picked" button. No automatic emails. |
| Name and address | **Coach's Corner**, e.g. `matthewsluder1-byte.github.io/coachs-corner`. |
| Cost | $0. |

## Setup: GitHub Pages + Firebase (both free)

- **The site:** a static page on GitHub Pages from a new repository, same as now. No build tools; Firebase's
  JavaScript is loaded from Google's CDN.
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
- Live scores, odds and the Sweat tab come from ESPN and the browser, not Firestore.
- Finished weeks are stored as one small results document each, so the Season page reads a few
  documents, not every pick.
- Estimate for 100 players on two devices each: about 30,000 reads in a typical week, with Sunday the
  busiest day at about 15,000. The admin page will show the day's usage.

## Data (Firestore)

```
settings/pool            name, season, entry fee, payout plan, current week
users/{uid}              name, email, role (player | manager | admin), status (pending | active | left)
weeks/{season-week}      games [{id, away, home, kickoff, lockAt}], tiebreaker game, opened/finalized
  entries/{uid-group}    one per player per lock group (e.g. Thursday, Sunday):
                         picks {gameId: team}, Monday-total guess, lockAt, updatedAt,
                         setBy (uid), setByManager (true/false)
  status/{uid}           how many games this player has picked (checked against the entry by the rules),
                         so the manager can see who hasn't picked without seeing the picks
  results                final per-player correct counts, tiebreaker misses, winner(s)
ledger/{uid}             fee due, payments [{amount, date, note, by}], payouts
audit/{auto}             every manager/admin change: who, what, before, after, when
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
4. **Money tracker.** Entry fee, record payments, who's paid / owes, the pot, weekly winner payouts (split on
   ties) and season 1st/2nd/3rd from the results.
5. **Bring over the tracker pages.** Live, Sweat, Picks grid, Season, the win-% chart and player cards,
   reading from Firestore instead of pasted files. Remove the paste import and the analyst-picks display.
6. **Launch prep.** A dry run with a few players on 2026 playoff games or a replayed week. Invite everyone
   for 2027. Write the README (setup, weekly routine for the manager, every assumption, and what breaks if
   ESPN changes).

## Open questions

None for now. Questions that come up while building will be asked at the end of the phase.
