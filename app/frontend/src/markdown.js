// The tutor's Markdown as safe HTML. Raw HTML from the model is shown as text, links keep only
// safe addresses, and pictures are not loaded, so nothing it writes can run or call out.
import katex from 'katex';
import { Marked } from 'marked';

const escape = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const maths = (name, level, start, rules, displayMode) => ({
  name, level, start: (src) => { const i = src.search(start); return i < 0 ? undefined : i; },
  tokenizer(src) {
    for (const rule of rules) { const m = rule.exec(src); if (m) return { type: name, raw: m[0], text: m[1].trim() }; }
    return undefined;
  },
  renderer({ text }) {
    const html = katex.renderToString(text, { displayMode, throwOnError: false, strict: false });
    return displayMode ? `<div class="maths">${html}</div>` : html;
  },
});
const DISPLAY = [/^\$\$([\s\S]+?)\$\$/, /^\\\[([\s\S]+?)\\\]/];

const marked = new Marked({
  gfm: true, breaks: true,
  extensions: [
    maths('blockMaths', 'block', /\$\$|\\\[/, DISPLAY.map((r) => new RegExp(`${r.source}[ \\t]*(?:\\n+|$)`)), true),
    maths('shownMaths', 'inline', /\$\$|\\\[/, DISPLAY, true),
    maths('inlineMaths', 'inline', /\$|\\\(/, [/^\$(?![\s$])((?:\\.|[^$\\\n])*?[^\s$\\]|(?:\\.|[^$\\\n])*?\\.)\$(?!\d)/, /^\\\(([\s\S]+?)\\\)/], false),
  ],
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => escape(text || ''),
    table({ header, rows }) {
      const row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`;
      return `<div class="table-scroll"><table><thead>${row(header, 'th')}</thead><tbody>${rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>`;
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (/^\/solve\/[\w.-]+$/.test(href)) return `<a href="${escape(href)}" data-inside>${text}</a>`;
      if (/^https?:\/\//i.test(href)) return `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
      return text;
    },
  },
});
export const markdownHtml = (text) => marked.parse(text);
