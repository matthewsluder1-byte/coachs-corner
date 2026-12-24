# Coach's Corner

An NFL pick'em pool: everyone picks the winners each week, and the app keeps the scores, odds, standings and money.

**https://coachscorner.web.app**

- First-time setup and how to update the site: [SETUP.md](SETUP.md)
- What was decided and why: [PLAN.md](PLAN.md)
- Trying it out with a few people first: [DRY-RUN.md](DRY-RUN.md)

## For managers: the week

| When | What to do | Where |
|---|---|---|
| Tuesday | **Open the week.** Check the lock times it lists, then press Open. Nobody can pick until you do. | Pick |
| Wednesday or Thursday | See who hasn't picked. **Copy their emails** and paste them into Bcc. | Manage |
| Any time | Approve people waiting to join. A number on your initials means someone is. | Manage |
| Any time | Record who has paid. | Money |
| Tuesday, after Monday's game | **Save the week's result.** The Season page and the prizes count only saved weeks. | Money |
| After week 18 | Save the season prizes. | Money |

**If someone can't pick:** Manage → **Set picks** next to their name, before the games lock. Everyone will see "set by
manager" on those picks, the player gets a notice, and it stays in the log.

**If a score is corrected later:** open that week on Money. It says the result differs from what was saved; save it again.

**Week 18:** the NFL sets its times late, usually the Sunday night before. The app won't open the week until they're out.

**A new season:** everyone stays in the league. Set the fee and prizes for the new year on Money, then open week 1. The app follows
ESPN's season, which should change over in early August. Check that Money shows the new year before you set anything.

## The rules it follows

- **Scoring:** one point for each right pick, no spread. A missed pick is wrong. If a game ends in a tie, is postponed or is
  canceled, nobody gets it right.
- **Locks:** Thursday, Friday and Saturday games lock at kickoff. Sunday and Monday games all lock at **noon Central on Sunday**,
  or at kickoff if that's earlier (London games). Google's clock decides, not the phone's.
- **Who sees what:** nobody sees your picks until those games lock. Before that, managers see which games you've picked, never
  which teams.
- **Winning the week:** most right. Tied: closest to the total points in Monday's game, over or under. Still tied: they split.
  With two Monday games the later one counts; with none, the week's last game does.
- **Winning the season:** most right over all saved weeks. Tied: lowest average miss on the Monday totals.
- **Removed players** stop counting, but their name stays on old results.
- **Money:** the app only keeps track. It never takes a payment. Players see their own balance and the pot; managers see
  everyone's. Entries can't be edited, only undone, and the undo stays on the list.
- **Changing the prize** doesn't change weeks already saved.

## How the odds work

- **A game:** from the point spread before kickoff, then the score, time left and who has the ball. With no spread, the home team
  gets 1.5 points.
- **The week:** the rest of the games are played out thousands of times. Hidden picks are guessed from how the rest of the league
  picked, so odds are rougher before Sunday's lock. **Out** means you can't catch the leader any more.
- **The season:** the same idea for the weeks still to come, using how often the league's favorites win and how often each player
  goes with the crowd. Early in the season, treat it as a guess.

## What it depends on

### ESPN's scores

Games, times, scores and spreads come from ESPN's public score feed. It's free and needs no account, but ESPN doesn't document or
promise it, so it can change without notice. Picks, results and money are in our own database and are never lost to that.

| If this happens | You'd see | The fix |
|---|---|---|
| The feed is down | "No scores right now", or the last scores with their time. Picks still save and still lock on time. A new week can't be opened. | Wait. |
| ESPN renames things | Blank or wrong scores, teams or times | `normEvent()` in `js/espn.js` is the only place that reads the feed. `tests/fixtures/scoreboard-2026-w10.json` shows the shape it expects. |
| ESPN blocks other sites | "No scores right now" that never ends | Another feed, or a small free proxy in front of this one. |
| ESPN changes a team's short code, like WSH | Its logo is missing, and picks already saved that week count as wrong | `normEvent()` again: turn the new code back into the old one. |
| The NFL moves a game **after** the week is opened | Its lock stays where it was | Usually harmless, since Sunday and Monday games lock together. If a Thursday, Friday or Saturday game moves **earlier**, people could still pick after it starts: tell the league, and check those picks. Opening the week on Tuesday, not sooner, avoids most of this. |

### Google's free limits

The site, sign-in and database are on Firebase's free plan. It can't run up a bill: past a limit, that part stops until it resets.

- **Database:** 50,000 reads a day, resetting at midnight Pacific. This is the one to watch. Firebase console → Firestore → **Usage**.
- **Hosting:** each new visitor downloads about 0.2 MB. Firebase console → Hosting → **Usage**.

## For whoever works on the code

Plain HTML, CSS and JavaScript. No framework and no build step; Firebase loads from Google.

```
index.html          the page; its file list and fingerprints are written by npm run stamp
js/app.js           the shell: tabs, week menu, score refreshes
js/pickui.js        Pick: saving, undo, offline      js/pickview.js   what it looks like
js/pages.js         Live, League and Season          js/liveview.js, js/leagueview.js   what they look like
js/manage.js, js/members.js   Manage                 js/manageview.js what it looks like
js/moneyui.js       Money                            js/money.js, js/moneydata.js       the sums, and saving
js/auth.js          sign-in, joining, leagues        js/fb.js, js/league.js             the database connection
js/picks.js         weeks and picks in the database  js/espn.js       the score feed
js/scoring.js, js/season.js, js/results.js           the rules: locks, winners, standings
js/odds.js, js/seasonodds.js, js/history.js          the odds and the chart
js/keep.js          what's kept on the device so it opens fast; cleared at sign-out
firestore.rules     who can read and write what. The page can't get around these.
tests/              see below                        tools/           publishing, and a local server
design/             the demo, logo checks and screenshots
```

- **After changing anything in `js/` or `css/`:** `npm run stamp`. Browsers refuse files that don't match their fingerprint.
- **Tests:** `npm run test:unit`. After changing `firestore.rules`: `npm run test:rules` (needs Java).
- **Look at every screen without signing in:** run `powershell -ExecutionPolicy Bypass -File tools\serve.ps1`, then open
  `http://localhost:8787/tests/ui.html` (Pick), `tests/live.html` (Live, League, Season) and `tests/desk.html` (sign-in, Manage).
  The older browser tests are at `http://localhost:8787/tests/`.
- **Play back a finished week:** add `?replay=10` to the address while signed in. Your league must have opened that week. Nothing is saved.
- **Publish:** commit, push `main`, then `npm run deploy`. It never touches the database rules. Those are pasted into the Firebase
  console by hand ([SETUP.md](SETUP.md), step 6).
- **This repository is public.** Real players' names, emails and picks belong only in the database.
