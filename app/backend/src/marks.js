/** Marks of a question: as tagged in the PDF, else from the fixed pattern GATE has used since 2010, else null. */
export function marksOf(q) {
  if (q.marks) return q.marks;
  return patternMarks(q);
}
export function patternMarks({ exam, subject }) {
  const n = parseInt(exam.question, 10);
  if (exam.name !== 'GATE CSE' || !(exam.year >= 2010) || !n) return null;
  if (subject.startsWith('general-aptitude')) {
    const k = n > 55 ? n - 55 : n; // 2010 to 2013 number them 56 to 65
    return k <= 5 ? 1 : k <= 10 ? 2 : null;
  }
  return n <= 25 ? 1 : n <= 55 ? 2 : null;
}
