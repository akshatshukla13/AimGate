import katex from 'katex';

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = (s) => escape(s.replaceAll('\\$', '$'));

function inline(s) {
  let html = '';
  let last = 0;
  for (const m of s.matchAll(/(?<!\\)\$((?:\\.|[^$\\])*)\$/g)) {
    html += plain(s.slice(last, m.index)) + katex.renderToString(m[1], { throwOnError: false, strict: false });
    last = m.index + m[0].length;
  }
  return html + plain(s.slice(last));
}

function table(lines) {
  const row = (line) => line.slice(1, -1).split(/(?<!\\)\|/).map((c) => `<td>${inline(c.trim().replaceAll('\\|', '|'))}</td>`).join('');
  return `<div class="table-scroll"><table><tbody>${lines.filter((_, i) => i !== 1).map((l) => `<tr>${row(l)}</tr>`).join('')}</tbody></table></div>`;
}

/** The Markdown subset written by tools/extract.py: $maths$, ``` code, | tables | and figures. */
export function richHtml(text, imageUrl) {
  return text.split(/(^```\n[\s\S]*?\n```$)/m).map((part) => {
    if (part.startsWith('```\n')) return `<pre><code>${escape(part.slice(4, -4))}</code></pre>`;
    return part.split(/\n{2,}/).filter((b) => b.trim()).map((block) => {
      const b = block.replace(/^\n+|\n+$/g, '');
      const figure = b.match(/^!\[figure\]\((.+)\)$/);
      if (figure) return `<img alt="Figure from the question" src="${escape(imageUrl(figure[1]))}">`;
      const lines = b.split('\n');
      if (/^\|( --- \|)+$/.test(lines[1] || '')) return table(lines);
      return `<div class="p">${inline(b)}</div>`;
    }).join('');
  }).join('');
}
