// Redrawing a page while people are looking at it: things stay where they are, scores slide in, rows glide.
//   data-a  something to hold still while the page around it changes
//   data-k  a row that glides when its place in a list changes
//   data-v  a number that slides in when it changes      data-p (with data-n)  a chance: only when it moves a full point
import { morph, reduced } from './ui.js';

let last = 0, down = false;
for (const [n, f] of [['scroll', null], ['pointerdown', true], ['pointerup', false], ['pointercancel', false], ['touchend', false]]) {
  globalThis.addEventListener?.(n, () => { last = Date.now(); if (f !== null) down = f; }, { passive: true, capture: true });
}
/** Touching or scrolling right now (or a moment ago). */
export const busy = () => down || Date.now() - last < 400;

const seen = r => r.bottom > 0 && r.top < innerHeight;
export function update(el, html, { still = false } = {}) {
  if (still || !el.firstElementChild || reduced()) { hold(el, () => morph(el, html)); return; }
  const at = new Map(), was = new Map();
  for (const n of el.querySelectorAll('[data-k]')) { const r = n.getBoundingClientRect(); if (seen(r)) at.set(n.dataset.k, r.top); }
  for (const n of el.querySelectorAll('[data-v],[data-p]')) was.set(n.dataset.v || n.dataset.p, n.dataset.v ? n.textContent : +n.dataset.n);
  hold(el, () => morph(el, html));
  const moved = new Set();
  if (!busy()) for (const n of el.querySelectorAll('[data-k]')) {
    const top = at.get(n.dataset.k), r = top == null ? null : n.getBoundingClientRect(), d = r ? top - r.top : 0;
    if (Math.abs(d) < 2 || !seen(r)) continue;
    moved.add(n);
    n.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.23,1,.32,1)' });
  }
  for (const n of el.querySelectorAll('[data-v],[data-p]')) {
    const old = was.get(n.dataset.v || n.dataset.p);
    if (old === undefined || (n.dataset.v ? old === n.textContent : Math.abs(old - n.dataset.n) < 0.01)) continue;
    const row = n.closest('[data-k],[data-a]');   // one thing at a time in a row
    if (moved.has(row) || !seen(n.getBoundingClientRect())) continue;
    if (row) moved.add(row);
    n.animate(n.dataset.v ? [{ transform: 'translateY(35%)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ opacity: 0.2 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.23,1,.32,1)' });
  }
}

/** Runs a change, then scrolls by however much it moved what the person was looking at. */
function hold(el, change) {
  const a = scrollY > 0 ? [...el.querySelectorAll('[data-a]')].find(n => n.getBoundingClientRect().bottom > 0) : null, key = a?.dataset.a, top = a?.getBoundingClientRect().top;
  change();
  if (!key) return;
  const b = [...el.querySelectorAll('[data-a]')].find(n => n.dataset.a === key), d = b ? b.getBoundingClientRect().top - top : 0;
  if (Math.abs(d) >= 1) scrollBy(0, d);
}
