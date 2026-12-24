// Catches a module that uses something from another js/ file (such as the database connection) without importing it.
// The browser only notices when that line runs, so a page can load fine and then fail to save.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../../js/', import.meta.url);
const files = Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.js')).map(f => [f, readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')]));

/** What fb.js gives the other files: its own exports and the Firebase functions it passes on. */
function fbNames() {
  const t = files['fb.js'], names = new Set([...t.matchAll(/export (?:const|let|function|async function) (\w+)/g)].map(m => m[1]));
  for (const m of t.matchAll(/export \{([^}]*)\}/g)) for (const n of m[1].split(',')) { const x = n.trim().split(/\s+as\s+/).pop(); if (x) names.add(x); }
  return names;
}

test('every file imports what it uses from fb.js', () => {
  const names = fbNames();
  assert.ok(names.has('db') && names.has('writeBatch'));
  const missing = [];
  for (const [f, t] of Object.entries(files)) {
    if (f === 'fb.js') continue;
    const imported = new Set([...t.matchAll(/import \{([^}]*)\}/g)].flatMap(m => m[1].split(',').map(x => x.trim().split(/\s+as\s+/).pop())));
    const body = t.replace(/import [^;]*;/g, '');
    for (const n of names) {
      if (imported.has(n) || new RegExp(`(?:const|let|var|function)\\s+${n}\\b`).test(body)) continue;
      // Called, or handed to a function: not a property (x.name), a key (name:) or a word in text.
      if (new RegExp(`(?<![\\w.$'"\`-])${n}\\(|\\(${n}[,)]`).test(body)) missing.push(`${f}: ${n}`);
    }
  }
  assert.deepEqual(missing, []);
});
