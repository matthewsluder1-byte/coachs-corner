// What gets published: everything the app and the demo load, and nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteFiles } from '../../tools/site.mjs';

const files = siteFiles(), names = Object.keys(files);
test('only the app and the demo are published', () => {
  for (const f of names) assert.match(f, /^(index\.html|(css|js)\/[\w-]+\.(css|js)|design\/(pick|live)\.html|design\/stage-a\.(js|css)|design\/week10\.json|design\/fonts\/[\w.]+|design\/js\/[\w-]+\.js)$/, f);
});
test('every file the pages ask for is there', () => {
  const at = (from, to) => new URL(to, `http://x/${from}`).pathname.slice(1);
  for (const [f, body] of Object.entries(files)) {
    if (!/\.(html|js|css)$/.test(f)) continue;
    for (const [, a, b, c, d] of body.toString().replace(f.endsWith('.js') ? /(?:src|href)=/g : '', '').matchAll(/from '(\.[^']+)'|import\('(\.[^']+)'\)|(?:src|href)="(?!https?:|data:|#)([^"]+)"|url\((?!data:|["'])([^)]+)\)/g)) assert.ok(names.includes(at(f, a || b || c || d)), `${f} asks for ${a || b || c || d}`);
  }
});
test('the demo never loads the app\'s own copies', () => assert.ok(!/\.\.\/js\//.test(files['design/stage-a.js'].toString())));
test('npm run deploy goes through the checks in tools/deploy.mjs', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts.deploy, 'node tools/deploy.mjs');
});
