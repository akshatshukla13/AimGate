import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerKind, answerText, choicesOf, grade, isMulti, isStudy, parseNumber } from '../src/answers.js';
import { streak } from '../src/streak.js';

const q = (o) => ({ options: [], optionsInImage: false, type: 'mcq', answer: null, answerRaw: 'N/A', ...o });
const four = ['A', 'B', 'C', 'D'].map((label) => ({ label, text: label }));

test('single and multiple choice', () => {
  const one = q({ options: four, answer: ['B'] });
  assert.equal(grade(one, { picked: ['B'] }), true);
  assert.equal(grade(one, { picked: ['A'] }), false);
  const many = q({ options: four, type: 'msq', answer: ['A', 'C'] });
  assert.equal(isMulti(many), true);
  assert.equal(grade(many, { picked: ['C', 'A'] }), true);
  assert.equal(grade(many, { picked: ['A'] }), false);
});
test('options inside a picture, and true/false', () => {
  assert.equal(choicesOf(q({ optionsInImage: true, answer: ['D'] })).length, 4);
  const bool = q({ type: 'descriptive', answer: false });
  assert.equal(answerKind(bool), 'choice');
  assert.equal(grade(bool, { picked: ['F'] }), true);
  assert.equal(answerText(bool), 'False');
});
test('numbers and ranges', () => {
  const n = q({ type: 'nat', answer: 10 });
  for (const s of ['10', ' 10.0 ', '1e1']) assert.equal(grade(n, { number: s }), true, s);
  for (const s of ['', 'ten', '10.1']) assert.equal(grade(n, { number: s }), false, s);
  const range = q({ type: 'nat', answer: { min: 1, max: 1.5 } });
  assert.equal(grade(range, { number: '1.5' }), true);
  assert.equal(grade(range, { number: '1.6' }), false);
  assert.equal(grade(q({ type: 'nat', answer: 0 }), { number: '0' }), true);
  assert.equal(parseNumber('−3'), -3);
});
test('no usable key is never marked', () => {
  assert.equal(grade(q({ options: four, answer: 'X', answerRaw: 'X' }), { picked: ['A'] }), null);
  assert.equal(grade(q({ type: 'descriptive' }), {}), null);
});
test('streak', () => {
  const now = new Date(2026, 2, 2, 12);
  assert.equal(streak([], now), 0);
  assert.equal(streak(['2026-03-02', '2026-03-01', '2026-02-28'], now), 3);
  assert.equal(streak(['2026-03-01'], now), 1);
  assert.equal(streak(['2026-02-28'], now), 0);
});
test('written questions are only read; everything that can be answered still asks', () => {
  assert(isStudy(q({ type: 'descriptive' }))); assert(isStudy(q({ type: 'descriptive', answer: 2.33 }))); assert(isStudy(q({ type: 'descriptive', answer: true })));
  assert(isStudy(q({ type: 'fill_in_the_blank' }))); assert(isStudy(q({ type: 'nat' })), 'a number nobody can check');
  assert(!isStudy(q({ type: 'nat', answer: 5 }))); assert(!isStudy(q({ options: four, answer: ['A'] })));
  assert(!isStudy(q({ type: 'descriptive', options: four, answer: ['B'] }))); assert(!isStudy(q({ type: 'true_false', answer: true })));
});
