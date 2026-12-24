// Writes the file list in index.html: one version for the whole app, plus a fingerprint of every file.
// Run it after changing anything in js/ or css/ (npm run stamp); npm run test:unit fails if you forget.
//
// Why: browsers may keep files for 10 minutes. The version changes only when a file changes, so nothing is downloaded
// twice for no reason, and the fingerprints stop a browser from ever running a mix of old and new files.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const sha = t => `sha384-${createHash('sha384').update(t).digest('base64')}`;

// Needed for the first screen, then to connect: fetched right away. The rest wait until the page is idle.
const FIRST = ['app', 'state', 'weeks', 'espn', 'scoring', 'look', 'ui', 'keep', 'moment', 'pickview', 'loserview', 'loser', 'money', 'pickui', 'copypicks'];
const NEXT = ['auth', 'fb', 'firebase-config', 'league', 'picks'];
const FIREBASE = ['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/12.6.0/firebase-${n}.js`);

/** index.html as it should be for the files on disk. */
export function stamped() {
  const js = readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).map(f => `js/${f}`).sort();
  const css = ['css/app.css', 'css/style.css'];
  const text = Object.fromEntries([...js, ...css].map(f => [f, read(f)]));
  const v = createHash('sha256').update(JSON.stringify(text)).digest('hex').slice(0, 10);
  const url = f => `./${f}?v=${v}`;
  const map = { imports: Object.fromEntries(js.map(f => [`./${f}`, url(f)])), integrity: Object.fromEntries(js.map(f => [url(f), sha(text[f])])) };
  const pre = (names, extra = '') => names.map(n => `  <link rel="modulepreload" href="${url(`js/${n}.js`)}" integrity="${sha(text[`js/${n}.js`])}"${extra}>`);
  const head = [
    ...css.map(f => `  <link rel="stylesheet" href="${url(f)}" integrity="${sha(text[f])}">`),
    `  <script type="importmap">${JSON.stringify(map)}</script>`,
    ...pre(FIRST), ...pre(NEXT),
    ...FIREBASE.map(u => `  <link rel="modulepreload" href="${u}" crossorigin>`),
  ].join('\n');
  const put = (t, name, body) => {
    const re = new RegExp(`(<!-- ${name} -->)[\\s\\S]*?(\\s*<!-- /${name} -->)`);
    if (!re.test(t)) throw new Error(`index.html has no "${name}" markers`);
    return t.replace(re, (_, a, b) => `${a}\n${body}${b}`);
  };
  let html = put(read('index.html'), 'files', head);
  html = put(html, 'start', `  <script type="module" src="${url('js/app.js')}" integrity="${sha(text['js/app.js'])}"></script>`);
  return { html, js, version: v, files: Object.keys(text) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { html, js, version, files } = stamped();
  // The fingerprints are of files with plain line endings, so make sure that's what is on disk.
  for (const f of files) if (readFileSync(path.join(root, f), 'utf8').includes('\r\n')) writeFileSync(path.join(root, f), read(f));
  const changed = read('index.html') !== html;
  writeFileSync(path.join(root, 'index.html'), html);
  console.log(`${changed ? 'Stamped' : 'Already up to date:'} version ${version}, ${js.length} js files`);
}
