# Coach's Corner: one-time setup

About 20 minutes. Everything here is free and needs no credit card. Steps 1–6 happen in your browser;
tell me when they're done and I'll do step 7.

## 1. GitHub repository (the website)

1. Go to https://github.com/new while signed in as `matthewsluder1-byte`.
2. Repository name: **`coachs-corner`**. Leave it **Public** (free GitHub Pages needs a public repo; the code is
   public, but the pool's data lives in Firebase behind sign-in). Don't add a README.
3. Click **Create repository**.

## 2. Firebase project

1. Go to https://console.firebase.google.com and sign in with your Google account.
2. **Create a project** → name it **Coachs Corner** → turn **off** Google Analytics (not needed) → **Create project**.
3. It starts on the free **Spark** plan. Don't upgrade.

## 3. Sign-in methods

1. Left menu: **Build → Authentication** → **Get started**.
2. **Sign-in method** tab:
   - **Email/Password** → Enable (leave "Email link" off) → Save.
   - **Google** → Enable → pick your email as the support email → Save.
3. **Settings** tab → **Authorized domains** → **Add domain** → `matthewsluder1-byte.github.io`.
   (`localhost` is already there, for testing on this computer.)
4. Optional: **Templates** tab → Password reset → set the sender name to **Coach's Corner**.

## 4. Connect the website to Firebase

1. Gear icon (top left) → **Project settings** → **General** → **Your apps** → the **web** icon (`</>`).
2. App nickname: **Coach's Corner**. Leave "Firebase Hosting" unchecked → **Register app**.
3. It shows a `firebaseConfig = { apiKey: ..., authDomain: ..., ... }` block. Paste that block to me in chat
   (or put the values into `js/firebase-config.js` yourself). These values are **not secrets**: every visitor's
   browser gets them, and the security rules decide what anyone can do.

## 5. Database

1. Left menu: **Build → Firestore Database** → **Create database**.
2. Location: **nam5 (United States)**. This can't be changed later.
3. Choose **Start in production mode** (everything locked) → **Create**.

## 6. Security rules

1. In Firestore Database, open the **Rules** tab.
2. Delete what's there, paste the whole contents of [`firestore.rules`](firestore.rules), and click **Publish**.
3. Every time `firestore.rules` changes in a later phase, repeat this step (I'll tell you when).

## 7. Publish the site (I do this)

I connect this folder to the new repository and push it. Then, in the repository on GitHub:
**Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save.**
A minute or two later the site is at **https://matthewsluder1-byte.github.io/coachs-corner/**.

## 8. Become the site admin

1. Open **https://matthewsluder1-byte.github.io/coachs-corner/?setup** (note the `?setup`).
2. Sign in (Google or create an email account), then click **Set up the site**. You're now the site admin.
   This works only once: after that, the setup screen never shows again.
3. Under **Start a league**, name your league and click **Create league**. You're its manager.

## 9. Try joining as a player

1. Open the **Manage** tab → **Copy** the invite link.
2. In a private/incognito window (or on your phone), open the link and sign up with a *different* email.
   You'll see that the manager needs to approve you.
3. Back in your own window, reload **Manage** → **Approve**. The other window opens the league by itself.

To let someone help run your league, choose **Co-manager** next to their name on the Manage tab.

## 10. Other people's leagues

1. They sign in at the site, open **Start a league**, type a name and click **Ask to start it**.
2. You open your initials (top right) → **My leagues**. Requests are at the bottom: **Approve** or **Decline**.
3. They sign in again and their league is there, with its own invite link on its Manage tab.

## Keeping an eye on the free limits

Firebase console → Firestore Database → **Usage** shows reads per day. The free limit is 50,000 reads a day;
Coach's Corner is designed to stay well under it (see PLAN.md, "The read budget").

## The clean address: coachscorner.web.app

Firebase Hosting serves the same files at **https://coachscorner.web.app**. It is on the free plan: don't upgrade to Blaze for it.

1. Firebase console -> **Hosting** -> set up the site with the ID **`coachscorner`**.
2. **Authentication -> Settings -> Authorized domains -> Add domain** -> `coachscorner.web.app` (Google sign-in fails without it).
3. **Project settings -> Service accounts -> Generate new private key**. Then in GitHub: this repository -> **Settings ->
   Secrets and variables -> Actions -> New repository secret**, name `FIREBASE_SERVICE_ACCOUNT`, and paste the whole file in.
   Delete the downloaded file. Never put it in this folder: this repository is public.

After that, every push to `main` runs the unit tests and updates the site (`.github/workflows/deploy.yml`). To run it
without a push: **Actions -> Update the site -> Run workflow**. From this computer instead: `npx firebase login` once,
then `npm run deploy`. Neither one touches the Firestore rules; those are still pasted in by hand (step 6).

Only the files listed in `tools/site.mjs` are published. If the site ever needs a new folder, add it there.
