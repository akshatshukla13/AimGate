// How subjects are grouped and named on the pages.
// First match on the subject's address name wins; anything else gets the general icon.
const ICONS = [
  ['algorithm', 'account_tree'], ['data-structure', 'storage'], ['database', 'database'], ['operating', 'memory'],
  ['network', 'lan'], ['compiler', 'code'], ['programming', 'code'], ['architecture', 'developer_board'], ['digital', 'electrical_services'],
  ['computation', 'calculate'], ['discrete', 'functions'], ['math', 'calculate'], ['aptitude', 'psychology'],
];
const GROUPS = [['Discrete Mathematics', 'discrete-'], ['Engineering Mathematics', 'engineering-'], ['General Aptitude', 'general-aptitude-']];

export const iconOf = (id) => ICONS.find(([word]) => id.includes(word))?.[1] || 'quiz';
/** "Discrete Mathematics: Graph Theory" is just "Graph Theory" under its group's heading. */
export const shortName = (name) => name.split(': ').at(-1);

/** [{ name, subjects }]: computer science first, then the maths and aptitude parts. */
export function groupSubjects(subjects) {
  const of = (s) => GROUPS.find(([, start]) => s._id.startsWith(start))?.[0] || 'Computer Science';
  return ['Computer Science', ...GROUPS.map(([name]) => name)]
    .map((name) => ({ name, subjects: subjects.filter((s) => of(s) === name) })).filter((g) => g.subjects.length);
}

/** The newest question of a catalogue not answered yet, as the lists order them; the first one when all are done. */
export function nextUp(catalog, attempts) {
  const sorted = [...catalog].sort((a, b) => (b.year || 0) - (a.year || 0));
  return sorted.find((q) => !attempts[q.id]) || sorted[0];
}
