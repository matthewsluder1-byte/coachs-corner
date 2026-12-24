// Makes site/, the folder Firebase Hosting publishes: only what's listed here, and exactly as committed. A private,
// stray or half-edited file on this computer can't get in, and Windows line endings can't upset the fingerprints.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'site');
const git = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 1 << 26 });

// The app, then the demo (design/pick.html, whose Live tab opens live.html).
const APP = ['index.html', 'css', 'js', 'design/fonts'];
const DEMO = ['design/pick.html', 'design/live.html', 'design/stage-a.js', 'design/stage-a.css', 'design/week10.json'];

/** { path: contents } of everything to publish, from the last commit. */
export function siteFiles() {
  const names = git('ls-tree', '-r', '--name-only', 'HEAD', '--', ...APP, ...DEMO).toString().trim().split('\n');
  const files = Object.fromEntries(names.map(f => [f, git('cat-file', 'blob', `HEAD:${f}`)]));
  // The demo borrows some of the app's code. It gets its own copies, never kept by browsers without asking,
  // because the app's files are only safe to mix and match when they're loaded through index.html's fingerprints.
  const copy = f => {
    if (files[`design/js/${f}`]) return;
    files[`design/js/${f}`] = files[`js/${f}`];
    for (const [, x] of files[`js/${f}`].toString().matchAll(/from '\.\/([\w-]+\.js)'/g)) copy(x);
  };
  const demo = files['design/stage-a.js'].toString();
  for (const [, f] of demo.matchAll(/from '\.\.\/js\/([\w-]+\.js)'/g)) copy(f);
  files['design/stage-a.js'] = Buffer.from(demo.replaceAll("from '../js/", "from './js/"));
  return files;
}

/** Files whose contents don't match the fingerprint in index.html: browsers would refuse them. */
export function mismatched(files) {
  const html = files['index.html'].toString(), want = { ...JSON.parse(html.match(/<script type="importmap">(.*?)<\/script>/s)[1]).integrity };
  for (const [, url, sum] of html.matchAll(/(?:href|src)="(\.\/(?:css|js)\/[^"]+)" integrity="([^"]+)"/g)) want[url] = sum;
  return Object.entries(want).filter(([url, sum]) => {
    const body = files[url.replace(/^\.\//, '').split('?')[0]];
    return !body || `sha384-${createHash('sha384').update(body).digest('base64')}` !== sum;
  }).map(([url]) => url);
}

export function build() {
  const files = siteFiles(), bad = mismatched(files);
  if (bad.length) throw new Error(`These don't match index.html, so browsers would refuse them. Run npm run stamp and commit.\n  ${bad.join('\n  ')}`);
  rmSync(out, { recursive: true, force: true });
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    writeFileSync(path.join(out, f), body);
  }
  return Object.keys(files);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(build().join('\n'));
