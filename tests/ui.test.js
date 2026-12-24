// Updating the page in place (js/ui.js morph).
import { test, eq, ok } from './harness.js';
import { morph } from '../js/ui.js';

const box = html => { const d = document.createElement('div'); d.innerHTML = html; document.body.append(d); return d; };
test('morph: the same result as setting the page anew, for adds, removes, moves and text', () => {
  const pages = ['<p>one</p>', '<p id="a">A</p><p id="b">B</p>', '<p id="b">B2</p><i>x</i><p id="a" class="k">A</p>', 'text<b>bold</b>', '<ul><li id="q">1</li></ul><p id="a">A</p>', '', '<p id="a" style="color:red">Z</p>'];
  const d = box('');
  for (const x of pages) for (const y of pages) { morph(d, x); eq(d.innerHTML, x); morph(d, y); eq(d.innerHTML, y); }
  d.remove();
});
test('morph: rows keep their element, focus and what is being typed; open sections stay open', () => {
  const d = box('<div id="r1"><button>x</button></div><input id="t" value="1"><details id="d"><summary>s</summary></details>');
  const row = d.querySelector('#r1'), input = d.querySelector('#t');
  input.focus(); input.value = '47'; d.querySelector('details').open = true;
  morph(d, '<p>new</p><div id="r1" class="on"><button>y</button></div><input id="t" value="2"><details id="d"><summary>s</summary></details>');
  ok(d.querySelector('#r1') === row && row.className === 'on');
  if (document.hasFocus()) eq([document.activeElement === input, input.value], [true, '47']);
  ok(d.querySelector('details').open);
  d.remove();
});
