// Shared pieces of the page: updating in place, sheets (dialogs), questions, and the one floating bar.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Makes el's contents match `html`, changing only what's different: scroll, focus, typing and open sections stay put.
 * Things with an id are matched by id; everything else is matched in order, by tag.
 */
export function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html || '';
  children(el, t.content);
}
function children(from, to) {
  const byId = new Map([...from.children].filter(c => c.id).map(c => [c.id, c]));
  let at = from.firstChild;
  for (const want of [...to.childNodes]) {
    let have = null;
    if (want.id) have = byId.get(want.id) || null;
    else { let n = at; while (n && n.id) n = n.nextSibling; if (n && n.nodeName === want.nodeName) have = n; }
    if (have && have.nodeName !== want.nodeName) have = null;
    if (!have) { from.insertBefore(want, at); continue; }
    if (have === at) at = at.nextSibling; else from.insertBefore(have, at);
    if (have.nodeType !== 1) { if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue; continue; }
    attributes(have, want);
    children(have, want);
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next; }
}
function attributes(have, want) {
  const own = n => n === 'open' && have.localName === 'details';   // whether it's open is up to the person
  for (const { name, value } of [...want.attributes]) if (!own(name) && have.getAttribute(name) !== value) have.setAttribute(name, value);
  for (const { name } of [...have.attributes]) if (!own(name) && !want.hasAttribute(name)) have.removeAttribute(name);
  // What's in a box is only replaced when nobody is typing in it.
  if (have.localName === 'input' && have !== document.activeElement && have.value !== want.value) have.value = want.value;
}

/** Skeleton rows; CSS keeps them invisible for the first 200 ms. */
export const skeleton = (rows = 7) => `<div class="skel" aria-hidden="true">${'<i></i>'.repeat(rows)}</div>`;

// ---------- sheets ----------
// Every sheet closes by its button, a tap outside, Escape, or the phone's back button.
const stack = [];
let ownBack = 0;   // history.back() calls made here, so the popstate they cause closes nothing else
addEventListener('popstate', () => {
  if (ownBack) { ownBack--; return; }
  const d = stack.at(-1);
  if (d) { d.byBack = true; d.close(); }
});

/** Shows a <dialog> as a sheet. */
export function showSheet(d) {
  if (!d.wired) {
    d.wired = true;
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
    d.addEventListener('close', () => {
      const i = stack.indexOf(d);
      if (i >= 0) stack.splice(i, 1);
      if (d.byBack) d.byBack = false;
      else { ownBack++; history.back(); }
    });
  }
  if (d.open) return;
  stack.push(d);
  history.pushState({ sheet: stack.length }, '');
  d.showModal();
}

/** Opens a one-off sheet and returns its <dialog>. It's removed from the page when it closes. */
export function openSheet({ title, html, cls = '', onClose }) {
  const d = document.createElement('dialog');
  d.className = `sheet ${cls}`;
  d.setAttribute('aria-label', title);
  d.innerHTML = sheetHtml(title, html);
  document.body.append(d);
  d.addEventListener('close', () => { onClose?.(d); setTimeout(() => d.remove(), 250); });
  showSheet(d);
  return d;
}
export const sheetHtml = (title, html) => `<div class="sh-head"><h2>${esc(title)}</h2><button type="button" data-close>Close</button></div><div class="sh-body">${html}</div>`;

/** A yes/no question. Resolves true only if they press the yes button. */
export function ask({ title, text, yes, no = 'Cancel' }) {
  return new Promise(done => {
    let ok = false;
    const d = openSheet({
      title, cls: 'ask', onClose: () => done(ok),
      html: `<p>${esc(text)}</p><div class="sh-acts"><button type="button" class="btn" data-close>${esc(no)}</button><button type="button" class="btn dark" data-yes>${esc(yes)}</button></div>`,
    });
    d.querySelector('[data-yes]').onclick = () => { ok = true; d.close(); };
  });
}

// ---------- the floating bar ----------
// One slot above the dock. A message (toast) takes it over from the bar the page put there.
let base = '', toasts = [];
const slot = () => document.getElementById('bar');
const RANK = { trouble: 2, normal: 1 };

function paint() {
  const el = slot();
  if (!el) return;
  const t = [...toasts].sort((a, b) => RANK[b.kind] - RANK[a.kind] || b.n - a.n)[0];
  morph(el, t ? toastHtml(t) : base);
}
export const toastHtml = t => `<div class="fbar toast ${t.kind}" id="toast-${esc(t.id)}"><span>${esc(t.text)}</span>${t.action ? `<button type="button" class="act" data-toast="${esc(t.id)}">${esc(t.action)}</button>` : ''}</div>`;

/** What the page wants in the bar when there's no message ('' = nothing). */
export function setBar(html) { base = html; paint(); }

let count = 0;
/** Shows a message. Same id = replaces the last one. ms = goes by itself; kind 'trouble' wins over others. */
export function toast({ id, text, action = '', run = null, ms = 0, kind = 'normal' }) {
  const old = toasts.find(t => t.id === id);
  if (old && old.text === text && old.action === action && !ms) { old.run = run; return; }
  if (old) clearTimeout(old.timer);
  const t = { id, text, action, run, kind, n: ++count };
  toasts = [...toasts.filter(x => x.id !== id), t];
  if (ms) t.timer = setTimeout(() => dropToast(id), ms);
  const say = document.getElementById('say');
  if (say) say.textContent = text;   // read out by screen readers
  paint();
}
export function dropToast(id) {
  const t = toasts.find(x => x.id === id);
  if (!t) return;
  clearTimeout(t.timer);
  toasts = toasts.filter(x => x !== t);
  paint();
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-toast]');
  const t = b && toasts.find(x => x.id === b.dataset.toast);
  if (t) { dropToast(t.id); t.run?.(); }
});
