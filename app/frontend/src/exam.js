// Building, running and marking tests.
import { answerKind, grade, isMulti } from './answers.js';

const RUNNING = 'gate-pyq-test';
export const PAPER_MINUTES = 180;

/** Past GATE CSE papers since 2010, newest first. They have the marks pattern and nearly all their questions. */
export function papers(catalog) {
  const map = new Map();
  catalog.forEach((q) => {
    if (q.exam !== 'GATE CSE' || !(q.year >= 2010) || !q.marks || !q.n) return;
    const id = `${q.year}${q.set ? `-${q.set}` : ''}`;
    if (!map.has(id)) map.set(id, { id, name: `GATE CSE ${q.year}${q.set ? ` Set ${q.set}` : ''}`, year: q.year, set: q.set || 0, questions: [] });
    map.get(id).questions.push(q);
  });
  const aptitude = (q) => (q.subject.startsWith('general-aptitude') ? 0 : 1);
  return [...map.values()].filter((p) => p.questions.length >= 50)
    .map((p) => ({ ...p, questions: p.questions.sort((a, b) => aptitude(a) - aptitude(b) || a.n - b.n), marks: p.questions.reduce((n, q) => n + q.marks, 0) }))
    .sort((a, b) => b.year - a.year || a.set - b.set);
}

export const testable = (q) => q.key && ['mcq', 'msq', 'nat'].includes(q.type);

export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** GATE marking: a wrong MCQ costs a third of its marks; MSQ and numerical answers cost nothing. */
export function markAnswer(q, answer, marks, negative = true) {
  const kind = answerKind(q);
  const given = kind === 'number' ? answer?.number?.trim() || null : answer?.picked?.length ? [...answer.picked].sort() : null;
  const correct = given === null ? null : grade(q, { picked: answer.picked, number: answer.number });
  const penalty = negative && kind === 'choice' && !isMulti(q) ? marks / 3 : 0;
  return { a: given, c: correct, p: correct ? marks : correct === false && penalty ? -penalty : 0 };
}

const round = (n) => Math.round(n * 100) / 100;
export function finishTest(run, byId, now = Date.now()) {
  const items = run.items.map(({ id, marks }) => {
    const q = byId.get(id);
    const scored = q.answer !== null && q.answer !== 'X' && answerKind(q) !== 'text';
    return { q: id, s: q.subject, m: scored ? marks : 0, ms: Math.round(run.times[id] || 0), ...markAnswer(q, run.answers[id], marks, run.negative !== false) };
  });
  return {
    name: run.name, minutes: run.minutes, ...(run.plan ? { plan: run.plan } : {}), ms: Math.min(now - run.startedAt, run.minutes * 6e4), items,
    score: round(items.reduce((n, i) => n + i.p, 0)), max: items.reduce((n, i) => n + i.m, 0),
  };
}

export const getRun = () => { try { return JSON.parse(localStorage.getItem(RUNNING)); } catch { return null; } };
export const saveRun = (run) => { try { localStorage.setItem(RUNNING, JSON.stringify(run)); } catch { /* storage blocked: lasts until the page closes */ } };
export const clearRun = () => { try { localStorage.removeItem(RUNNING); } catch { /* nothing saved */ } };
export const mayStart = () => { const run = getRun(); return !run || window.confirm(`"${run.name}" is still running. Discard it and start a new test?`); };
/** Starts one of the student's own tests; false when they keep the one that is running. */
export function startPlan(plan, catalog) {
  const known = new Set(catalog.map((q) => q.id));
  const questions = plan.items.filter((i) => known.has(i.q)).map((i) => ({ id: i.q, marks: i.m }));
  if (!questions.length || !mayStart()) return false;
  startRun(plan.name, questions, plan.minutes || 1, { negative: plan.negative, plan: plan.id });
  return true;
}
/** options.negative false: wrong answers cost nothing. options.plan: which of the student's own tests this is. */
export function startRun(name, questions, minutes, { negative = true, plan } = {}) {
  const now = Date.now();
  const run = { name, minutes, negative, plan, startedAt: now, endsAt: now + minutes * 6e4, items: questions.map((q) => ({ id: q.id, marks: q.marks || 1 })), answers: {}, flagged: [], seen: [], times: {}, at: 0 };
  saveRun(run);
  return run;
}
