import assert from 'node:assert/strict';
import test from 'node:test';
import { finishTest, markAnswer, papers } from '../src/exam.js';
import { bestStreak, breakdown, daysUntil, derive, dueIds, fromOldFormat, isDue, lastDays, merge, revisionPlan, totals, weakTopics } from '../src/records.js';
import { groupSubjects, nextUp, shortName } from '../src/subjects.js';

const at = (day, hour = 12) => new Date(2026, 0, day, hour).getTime();
const tries = (...list) => derive(merge({}, list.map(([day, c, hour], i) => ({ id: `attempt:${i}`, kind: 'attempt', at: at(day, hour), value: { q: 'q', s: 's', c, ms: 60000 } }))));

test('merge keeps the newest, in any order', () => {
  const a = { id: 'note:1', kind: 'note', at: 1, value: 'a' }; const b = { ...a, at: 2, value: 'b' };
  assert.equal(merge(merge({}, [a]), [b])['note:1'].value, 'b');
  assert.equal(merge(merge({}, [b]), [a])['note:1'].value, 'b');
});
test('revision: wrong comes back next day, then after longer gaps, then leaves', () => {
  assert.equal(tries([1, true]).attempts.q.due, null);
  let q = tries([1, false]).attempts.q;
  assert(!isDue(q, at(1, 23)) && isDue(q, at(2, 0)));
  assert.equal(tries([1, false], [1, true, 13]).attempts.q.step, 0, 'same day does not count');
  q = tries([1, false], [2, true]).attempts.q;
  assert.deepEqual([q.step, isDue(q, at(4)), isDue(q, at(5))], [1, false, true]);
  assert.equal(tries([1, false], [2, true], [5, true], [12, true], [33 - 0, true]).attempts.q.due, null);
  assert.equal(tries([1, false], [2, true], [5, false]).attempts.q.step, 0);
  assert.deepEqual(dueIds(tries([1, false]).attempts, at(3)), ['q']);
});
test('per day, tries, removed bookmark', () => {
  const v = tries([1, false], [1, true, 13], [2, null]);
  assert.deepEqual(v.perDay['2026-01-01'], { done: 2, right: 1, marked: 2, ms: 120000 });
  assert.deepEqual([v.attempts.q.tries, v.attempts.q.wrong, v.attempts.q.correct], [3, 1, null]);
  assert.deepEqual(derive({ a: { id: 'bookmark:x', kind: 'bookmark', at: 1, value: false } }).bookmarks, []);
});
test('old saved progress is carried over', () => {
  let n = 0;
  const v = derive(merge({}, fromOldFormat({ attempts: { q: { correct: false, subject: 's' } }, bookmarks: ['b', 'a'], notes: { q: 'hi' }, days: ['2026-01-02', '2026-01-01'] }, () => (n += 1))));
  assert.deepEqual([v.attempts.q.correct, v.bookmarks, v.notes, v.days.sort()], [false, ['b', 'a'], { q: 'hi' }, ['2026-01-01', '2026-01-02']]);
});
test('breakdown and weak topics', () => {
  const cat = ['a', 'b', 'c', 'd'].map((id) => ({ id, subject: 's', topic: 't' }));
  const r = breakdown(cat, { a: { correct: true }, b: { correct: false }, c: { correct: false }, d: { correct: null } });
  assert.deepEqual([r.subjects[0].done, r.subjects[0].marked, r.subjects[0].accuracy], [4, 3, 33]);
  assert.equal(weakTopics(r.topics).length, 1);
  assert.equal(daysUntil('2026-01-10', at(1)), 9); assert.equal(daysUntil('', 0), null);
});
const mcq = { _id: 'm', subject: 's', type: 'mcq', options: [{ label: 'A' }], answer: ['B'] };
const msq = { ...mcq, _id: 's', type: 'msq', answer: ['A', 'C'] };
const nat = { _id: 'n', subject: 's', type: 'nat', options: [], answer: { min: 1, max: 2 } };
test('GATE marking', () => {
  const p = (q, a, m) => { const r = markAnswer(q, a, m); return [r.c, Math.round(r.p * 100) / 100]; };
  assert.deepEqual(p(mcq, { picked: ['B'] }, 2), [true, 2]);
  assert.deepEqual(p(mcq, { picked: ['A'] }, 2), [false, -0.67]);
  assert.deepEqual(p(mcq, undefined, 2), [null, 0]);
  assert.deepEqual(p(mcq, { picked: [] }, 1), [null, 0]);
  assert.deepEqual(p(msq, { picked: ['C', 'A'] }, 2), [true, 2]);
  assert.deepEqual(p(msq, { picked: ['A'] }, 2), [false, 0]);
  assert.deepEqual(p(nat, { number: '1.5' }, 1), [true, 1]);
  assert.deepEqual(p(nat, { number: '3' }, 1), [false, 0]);
  assert.deepEqual(p(nat, { number: ' ' }, 1), [null, 0]);
});
test('finished test: total, unmarkable question left out, time capped', () => {
  const x = { ...mcq, _id: 'x', answer: 'X' };
  const run = { name: 'T', minutes: 1, startedAt: 0, items: [{ id: 'm', marks: 1 }, { id: 's', marks: 2 }, { id: 'x', marks: 2 }], answers: { m: { picked: ['A'] }, s: { picked: ['A', 'C'] }, x: { picked: ['A'] } }, times: { m: 5 } };
  const t = finishTest(run, new Map([mcq, msq, x].map((q) => [q._id, q])), 1e9);
  assert.deepEqual([t.score, t.max, t.ms, t.items[2].c], [1.67, 3, 60000, null]);
});
test('papers', () => {
  const cat = Array.from({ length: 55 }, (_, i) => ({ id: String(i), subject: 'algorithms', exam: 'GATE CSE', year: 2024, set: 1, n: 55 - i, marks: 1 }));
  cat.push({ ...cat[0], id: 'g', subject: 'general-aptitude-verbal', n: 1 }, { ...cat[0], year: 2005 });
  const [p, ...rest] = papers(cat);
  assert.deepEqual([rest.length, p.name, p.questions.length, p.questions[0].id, p.questions[1].n], [0, 'GATE CSE 2024 Set 1', 56, 'g', 1]);
});
test('last days, their totals, best streak and what comes back when', () => {
  const v = tries([1, false], [1, true, 13], [3, null], [9, true]);
  const week = lastDays(v.perDay, 7, at(3));
  assert.deepEqual([week.length, week.at(-1).done, week.at(-3).done, week.at(-2).done], [7, 1, 2, 0]);
  assert.deepEqual(totals(week), { done: 3, right: 1, marked: 2, ms: 180000, accuracy: 50 });
  assert.equal(totals(lastDays(v.perDay, 7, at(10), 7)).done, 3); assert.equal(totals([]).accuracy, null);
  assert.equal(bestStreak(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-01', '2026-03-05']), 3); assert.equal(bestStreak([]), 0);
  const due = (n) => ({ due: new Date(2026, 0, n).getTime() });
  assert.deepEqual(revisionPlan({ a: due(1), b: due(3), c: due(4), d: due(5), e: due(9), f: due(10), g: { due: null } }, at(3)), { today: 2, tomorrow: 1, week: 2 });
});
test('subject groups and the next question', () => {
  const s = (_id, name) => ({ _id, name });
  assert.deepEqual(groupSubjects([s('algorithms', 'Algorithms'), s('discrete-mathematics-x', 'Discrete Mathematics: X')]).map((g) => [g.name, g.subjects.length]), [['Computer Science', 1], ['Discrete Mathematics', 1]]);
  assert.equal(shortName('Discrete Mathematics: X'), 'X');
  const cat = [{ id: 'a', year: 2000 }, { id: 'b', year: 2024 }, { id: 'c', year: 2024 }, { id: 'd', year: null }];
  assert.equal(nextUp(cat, {}).id, 'b'); assert.equal(nextUp(cat, { b: {}, c: {} }).id, 'a');
  assert.equal(nextUp(cat, { a: {}, b: {}, c: {}, d: {} }).id, 'b'); assert.equal(nextUp([], {}), undefined);
});
