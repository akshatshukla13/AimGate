const LETTERS = ['A', 'B', 'C', 'D'];

// Questions reach the browser without their answer; the server adds `kind`, `multi` and `key` instead.
/** How a question is answered: choice, number or text. Decided by its data, not only its declared type. */
export function answerKind(q) {
  if (q.kind) return q.kind;
  if (q.options.length || q.optionsInImage || typeof q.answer === 'boolean' || q.type === 'true_false') return 'choice';
  if (q.type === 'nat' || typeof q.answer === 'number' || q.answer?.min !== undefined) return 'number';
  return 'text';
}

/** Shown to read and think about, without asking for an answer: written questions, and numbers nobody can check. */
export const isStudy = (q) => {
  const kind = answerKind(q);
  return kind === 'text' || (q.type === 'descriptive' && !q.options.length) || (kind === 'number' && !hasKey(q));
};

export function choicesOf(q) {
  if (q.options.length) return q.options;
  if (q.optionsInImage) return LETTERS.map((label) => ({ label, text: `Option ${label} in the figure` }));
  if (answerKind(q) === 'choice') return [{ label: 'T', text: 'True' }, { label: 'F', text: 'False' }];
  return [];
}

export const isMulti = (q) => q.multi ?? (q.type === 'msq' || (Array.isArray(q.answer) && q.answer.length > 1));

/** False when the PDF prints N/A, TBA or X instead of an answer. */
export const hasKey = (q) => q.key ?? (q.answer !== null && q.answer !== 'X');

export function correctLabels(q) {
  if (Array.isArray(q.answer)) return q.answer;
  if (typeof q.answer === 'boolean') return [q.answer ? 'T' : 'F'];
  return [];
}

export function answerText(q) {
  if (!hasKey(q)) return q.answerRaw;
  if (Array.isArray(q.answer)) return q.answer.join(', ');
  if (typeof q.answer === 'boolean') return q.answer ? 'True' : 'False';
  if (q.answer?.min !== undefined) return `${q.answer.min} to ${q.answer.max}`;
  return String(q.answer);
}

/** true or false, or null when it cannot be marked. */
export function grade(q, { picked = [], number = '' }) {
  if (!hasKey(q)) return null;
  const kind = answerKind(q);
  if (kind === 'choice') return [...picked].sort().join() === [...correctLabels(q)].sort().join();
  if (kind === 'number') {
    const value = parseNumber(number);
    if (value === null) return false;
    const { min, max } = typeof q.answer === 'number' ? { min: q.answer, max: q.answer } : q.answer;
    return value >= min - 1e-9 && value <= max + 1e-9;
  }
  return null;
}

export function parseNumber(s) {
  const clean = String(s).trim().replace(/−/g, '-');
  return clean && Number.isFinite(Number(clean)) ? Number(clean) : null;
}
