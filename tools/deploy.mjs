// npm run deploy: puts what's on main at https://coachscorner.web.app. Hosting only; the database rules are never touched.
// It stops, changing nothing, if this folder isn't on an up-to-date main or a test fails.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, siteFiles } from './site.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'coachs-corner-a3fdf', URL_ = 'https://coachscorner.web.app/';
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const node = (...a) => spawnSync(process.execPath, a, { cwd: root, stdio: 'inherit' }).status === 0;
const stop = why => { console.error(`\nNot published. ${why}`); process.exit(1); };
const version = html => html.match(/js\/app\.js\?v=([0-9a-f]+)/)?.[1];

if (git('branch', '--show-current') !== 'main') stop('This folder is not on main.');
if (git('status', '--porcelain')) stop('There are changes that are not committed yet.');
try { git('fetch', 'origin', 'main'); } catch { /* git complains about old folders it can't tidy; the check below decides */ }
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) stop('main here and main on GitHub differ. Push or pull first.');

const tests = readdirSync(path.join(root, 'tests/unit')).filter(f => f.endsWith('.test.mjs')).map(f => `tests/unit/${f}`);
if (!node('--test', '--test-reporter=dot', ...tests)) stop('A test failed.');
try { console.log(`${build().length} files ready.`); } catch (e) { stop(e.message); }
if (!node('node_modules/firebase-tools/lib/bin/firebase.js', 'deploy', '--only', 'hosting', '--project', PROJECT, '--non-interactive')) stop('Firebase said no; see above. If it asks you to sign in: npx firebase login');

const want = version(siteFiles()['index.html'].toString());
for (let i = 0; i < 10; i++) {
  const live = await fetch(URL_, { cache: 'no-store' }).then(r => r.text()).then(version, () => null);
  if (live === want) { console.log(`\nLive: ${URL_} (version ${want})`); process.exit(0); }
  await new Promise(r => setTimeout(r, 2000));
}
stop(`It was sent, but ${URL_} isn't showing version ${want} yet. Look again in a minute.`);
