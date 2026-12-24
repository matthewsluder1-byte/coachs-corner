// Copies the files the website needs into site/, which is what Firebase Hosting publishes. Runs by itself before each
// deploy (firebase.json, "predeploy"). Only what's listed here goes public, so a stray or private file never does.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const FILES = ['index.html', 'css', 'js', 'design/fonts', 'design/pick.html', 'design/live.html', 'design/stage-a.js', 'design/stage-a.css', 'design/week10.json'];

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'site');
rmSync(out, { recursive: true, force: true });
for (const f of FILES) {
  mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
  cpSync(path.join(root, f), path.join(out, f), { recursive: true });
}
console.log(`Copied ${FILES.length} items into site/`);
