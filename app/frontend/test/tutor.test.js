import assert from 'node:assert/strict';
import test from 'node:test';
import { finishTest, markAnswer } from '../src/exam.js';
import { markdownHtml } from '../src/markdown.js';
import { derive } from '../src/records.js';

test('the tutor\'s text cannot carry code, unsafe links or pictures', () => {
  const html = markdownHtml('<img src=x onerror=alert(1)> <script>alert(1)</script>\n\n<div onclick="x()">hi</div>\n\n[a](javascript:alert(1)) [b](data:text/html,x) ![p](https://e.com/p.png) [c](https://e.com/"onmouseover="x) [d](/solve/x"y) [e](//e.com) | `<b>`');
  assert(!/<(img|script|div|b)[\s>]/i.test(html), html);
  assert(!/href="(javascript|data|\/\/)/i.test(html), html);
  assert(!/<a[^>]*\son\w+=/i.test(html), html);
  assert(!/<(img|iframe|a)[^>]*javascript:/i.test(markdownHtml('$\\href{javascript:alert(1)}{x}$ $\\includegraphics{https://e.com/x.png}$')));
});
test('Markdown, maths and links to questions', () => {
  assert.match(markdownHtml('**b** and $a_1 * b_1$ and *i*'), /<strong>b<\/strong>.*class="katex".*<em>i<\/em>/s);
  for (const t of ['$$x^2$$', 'so $$x^2$$ holds', '\\[x^2\\]', 'text\n\\[\nx^2\n\\]\nmore']) assert.match(markdownHtml(t), /katex-display/, t);
  assert.match(markdownHtml('\\(x\\)'), /class="katex"/);
  assert(!markdownHtml('costs $5 and $6').includes('katex'));
  assert(!markdownHtml('`$x$`').includes('katex'));
  assert.match(markdownHtml('| a | b |\n|---|---|\n| $x$ | 2 |'), /<th>a<\/th>.*<td><span class="katex">/s);
  assert.match(markdownHtml('[B+ Tree 3.2.1](/solve/databases-3-2-1)'), /<a href="\/solve\/databases-3-2-1" data-inside>/);
});
test('published tests, newest first, deleted ones gone', () => {
  const plan = (id, created, value) => ({ id: `plan:${id}`, kind: 'plan', at: 1, value: value === null ? null : { name: id, created, items: [] } });
  assert.deepEqual(derive({ a: plan('a', 1), b: plan('b', 2), c: plan('c', 3, null) }).plans.map((p) => p.id), ['b', 'a']);
});
test('a test without negative marking', () => {
  const q = { _id: 'm', subject: 's', type: 'mcq', options: [{ label: 'A' }], answer: ['B'] };
  assert.equal(markAnswer(q, { picked: ['A'] }, 1, false).p, 0);
  const run = { name: 'T', minutes: 1, negative: false, plan: 'p', startedAt: 0, items: [{ id: 'm', marks: 1 }], answers: { m: { picked: ['A'] } }, times: {} };
  const r = finishTest(run, new Map([['m', q]]), 1000);
  assert.deepEqual([r.score, r.plan], [0, 'p']);
  assert.equal(finishTest({ ...run, negative: undefined }, new Map([['m', q]]), 1000).score, -0.33);
});
