import 'katex/dist/katex.min.css';
import { useMemo } from 'react';
import { imageUrl } from '../api.js';
import { richHtml } from '../richText.js';

/** Question text with maths, code, tables and figures. Apart from ui.jsx, so pages without questions skip the maths library. */
export default function Rich({ text, className = '' }) {
  const html = useMemo(() => ({ __html: richHtml(text, imageUrl) }), [text]);
  return <div className={`rich ${className}`} dangerouslySetInnerHTML={html} />;
}
