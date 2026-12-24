// Chance to win the week, over time. My line is black and thick, everyone else's is gray, and each one is named at its end.
// Moments are spaced evenly (Thursday to Sunday would otherwise be one long flat line); a line marks each new day.
import { esc } from './ui.js';
import { pcShort } from './standing.js';

const day = ms => new Date(ms).toLocaleDateString([], { weekday: 'short' });
const when = ms => new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const HIGH = 11, GAP = 1.3;   // rem: the height of the plot, and the least room between two names

/** points [{ at, players: { pid: win }, now? }], series [{ pid, label, me?, out? }] (out: can't win any more). '' until there are two moments to join. */
export function lineChart(points, series) {
  const n = points.length;
  if (n < 2 || !series.length) return '';
  const val = (p, s) => p.players[s.pid] ?? 0, end = s => (s.out ? 'Out' : pcShort(val(points[n - 1], s)));
  // Scale to the data: with 50 players nobody gets near 100%, so a fixed scale would flatten every line.
  const peak = Math.max(...points.flatMap(p => series.map(s => val(p, s)))), top = [0.1, 0.2, 0.4, 0.6, 0.8, 1].find(v => v >= peak * 1.05) ?? 1;
  const x = i => (100 * i) / (n - 1), y = v => 100 * (1 - v / top);
  const days = points.map((p, i) => ({ i, d: day(p.at) })).filter((p, i) => !i || p.d !== day(points[i - 1].at));
  const order = [...series].sort((a, b) => !!a.me - !!b.me);   // mine is drawn last, on top
  // Names at the line ends, pushed apart where lines finish close together.
  const ends = series.map(s => ({ s, at: (HIGH * y(val(points[n - 1], s))) / 100 })).sort((a, b) => a.at - b.at);
  for (let i = 1; i < ends.length; i++) ends[i].at = Math.max(ends[i].at, ends[i - 1].at + GAP);
  for (let i = ends.length - 1, max = HIGH; i >= 0; i--, max = ends[i + 1].at - GAP) ends[i].at = Math.min(ends[i].at, max);
  const data = JSON.stringify({ at: points.map(p => p.at), now: points.map(p => !!p.now), top, s: series.map(s => ({ l: s.label, m: !!s.me, o: !!s.out, v: points.map(p => +val(p, s).toFixed(4)) })) });
  return `<div class="chart" data-chart="${esc(data)}">
    <div class="plot" tabindex="0" role="img" aria-label="${esc(`Chance to win the week. Now: ${series.map(s => `${s.label} ${end(s)}`).join(', ')}`)}">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${[0, 0.5, 1].map(f => `<path class="gl" d="M0 ${100 * f}H100"/>`).join('')}${days.slice(1).map(d => `<path class="gl" d="M${x(d.i).toFixed(2)} 0V100"/>`).join('')}${order.map(s => `<path class="ln${s.me ? ' me' : ''}" d="M${points.map((p, i) => `${x(i).toFixed(2)} ${y(val(p, s)).toFixed(2)}`).join('L')}"/>`).join('')}</svg>
      <i class="xh" hidden></i><div class="tip" hidden></div>
      ${[1, 0.5].map(f => `<span class="ax" style="top:${100 * (1 - f)}%">${Math.round(100 * top * f)}%</span>`).join('')}
    </div>
    <ul class="ends" aria-hidden="true">${ends.map(({ s, at }) => `<li class="num${s.me ? ' me' : ''}" style="top:${at.toFixed(2)}rem"><span>${esc(s.label)}</span> ${end(s)}</li>`).join('')}</ul>
    <div class="days" aria-hidden="true">${days.map(d => `<span style="left:${x(d.i).toFixed(2)}%">${esc(d.d)}</span>`).filter((_, i) => !days[i + 1] || days[i + 1].i - days[i].i > n / 9).join('')}</div>
  </div>`;
}

/** Everyone's chance at the moment under the finger, the mouse or the arrow keys. */
function show(plot, i) {
  const d = JSON.parse(plot.parentElement.dataset.chart), n = d.at.length, k = Math.max(0, Math.min(n - 1, i)), xh = plot.querySelector('.xh'), tip = plot.querySelector('.tip');
  plot.dataset.i = k;
  xh.hidden = tip.hidden = false;
  xh.style.left = `${(100 * k) / (n - 1)}%`;
  tip.innerHTML = `<b>${d.now[k] ? 'Now' : esc(when(d.at[k]))}</b>${d.s.map(s => ({ ...s, x: s.v[k] })).sort((a, b) => b.x - a.x).map(s => `<div class="num${s.m ? ' me' : ''}"><span>${esc(s.l)}</span>${s.o && k === n - 1 ? 'Out' : pcShort(s.x)}</div>`).join('')}`;
  const w = plot.clientWidth, x = (w * k) / (n - 1);
  tip.style.left = `${Math.max(0, x > w / 2 ? x - tip.offsetWidth - 12 : x + 12)}px`;
}
const hide = p => { p.querySelector('.xh').hidden = p.querySelector('.tip').hidden = true; delete p.dataset.i; };
globalThis.document?.addEventListener('pointermove', move); globalThis.document?.addEventListener('pointerdown', move);
function move(e) {
  const p = e.target.closest?.('.plot');
  document.querySelectorAll('.plot[data-i]').forEach(o => { if (o !== p) hide(o); });
  if (!p) return;
  const r = p.getBoundingClientRect(), n = JSON.parse(p.parentElement.dataset.chart).at.length;
  show(p, Math.round(((e.clientX - r.left) / r.width) * (n - 1)));
}
globalThis.document?.addEventListener('keydown', e => {
  const p = e.target.closest?.('.plot'), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!p || !step) return;
  e.preventDefault();
  const n = JSON.parse(p.parentElement.dataset.chart).at.length;
  show(p, (p.dataset.i == null ? n - 1 - Math.min(0, step) : +p.dataset.i) + step);
});
