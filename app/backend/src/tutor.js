// What the tutor knows and can do. Every question it uses comes from the database, and it can
// only draft a test: publishing is a button the student presses.
import { randomUUID } from 'node:crypto';
import { breakdown, derive, dueIds, daysUntil, weakTopics } from '../../frontend/src/records.js';
import { marksOf } from './marks.js';

export const MAX_ITEMS = 100;
const TYPES = ['mcq', 'msq', 'nat'];
const LEVELS = ['easy', 'normal', 'difficult'];
const STATUS = ['any', 'new', 'wrong', 'due', 'right'];
const list = { type: 'array', items: { type: 'string' } };
const filters = {
  subject: { type: 'string', description: 'Subject name from the list. A shared prefix such as "Discrete Mathematics" means all its parts.' },
  topics: { ...list, description: 'Topic names from the list. Leave out for the whole subject.' },
  types: { type: 'array', items: { type: 'string', enum: TYPES } },
  difficulty: { type: 'array', items: { type: 'string', enum: LEVELS }, description: 'Only about two thirds of the questions carry a difficulty and few are "difficult"; prefer 2-mark questions for a hard test.' },
  status: { type: 'string', enum: STATUS, description: 'By this student\'s history: new = never attempted, wrong = last answer wrong, due = due for revision.' },
  marks: { type: 'integer', description: '1 or 2.' },
  from_year: { type: 'integer' }, to_year: { type: 'integer' },
};
export const DECLARATIONS = [
  { name: 'get_progress', description: 'This student\'s results: accuracy and coverage by subject, weak topics, latest mistakes, revision due, recent tests.', parameters: { type: 'object', properties: { subject: { type: 'string', description: 'Limit to one subject and list all its topics.' } } } },
  { name: 'search_questions', description: 'Find past GATE questions in the app\'s question bank.', parameters: { type: 'object', properties: { ...filters, words: { type: 'string', description: 'Words that must appear in the question.' }, limit: { type: 'integer', description: 'At most 15.' } } } },
  { name: 'get_question', description: 'One question in full with options, official answer and this student\'s history on it.', parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  {
    name: 'propose_test',
    description: 'Draft a test from the question bank. The student sees it as a card where they can change it and approve it. Nothing is published by this call.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short name, at most 6 words.' },
        reason: { type: 'string', description: 'One sentence to the student: why these questions.' },
        minutes: { type: 'integer', description: 'About 1.8 minutes per mark unless the student wants otherwise.' },
        negative_marking: { type: 'boolean', description: 'GATE rule for wrong MCQs. Default true.' },
        sections: { type: 'array', description: 'What to pick. Questions are chosen at random within each section.', items: { type: 'object', properties: { ...filters, count: { type: 'integer' } }, required: ['subject', 'count'] } },
        question_ids: { ...list, description: 'Particular questions to include, by id.' },
      },
      required: ['name', 'minutes', 'reason'],
    },
  },
];

const LIMIT = 'The student reached today\'s reading limit for questions. It opens again tomorrow.';
const words = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const whole = (v, min, max, other) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(Number(v)))) : other);
const array = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 100) : []);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
  return items;
}

/** Can be marked, so it may be in a test. */
export const usable = (q) => Boolean(q) && TYPES.includes(q.type) && q.answer !== null && q.answer !== 'X';

/** Everything about one student and the question bank that a reply needs. */
export async function openTutor(db, bank, userId, open = async () => true) {
  const [{ subjects, list: questions, byId }, records] = await Promise.all([
    bank.get(), db.collection('records').find({ user: userId }, { projection: { _id: 0, user: 0 } }).toArray(),
  ]);
  const viewer = { id: userId, user: true }; // reading through the tutor counts like reading on the page
  const student = derive(Object.fromEntries(records.map((r) => [r.id, r])));
  const { attempts } = student;
  const nameOf = new Map(subjects.map((s) => [s._id, s.name]));
  const due = new Set(dueIds(attempts));
  const stats = breakdown(questions.map((q) => ({ id: q._id, subject: q.subject, topic: q.topic })), attempts);

  function pick(f) {
    let wanted = subjects;
    const subject = words(f?.subject, 100);
    if (subject) {
      wanted = subjects.filter((s) => same(s.name, subject) || s._id === subject);
      if (!wanted.length) wanted = subjects.filter((s) => s.name.toLowerCase().startsWith(`${subject.toLowerCase()}:`));
      if (!wanted.length) return { error: `No subject "${subject}". Use a name from the list.` };
    }
    const all = wanted.flatMap((s) => s.topics.map((t) => t.name));
    let topics = null;
    if (array(f?.topics).length) {
      topics = new Set(array(f.topics).flatMap((t) => {
        const exact = all.filter((n) => same(n, t));
        return exact.length ? exact : all.filter((n) => n.toLowerCase().includes(t.toLowerCase()));
      }));
      if (!topics.size) return { error: `None of these topics exist here. Topics: ${[...new Set(all)].join(', ')}` };
    }
    const ids = new Set(wanted.map((s) => s._id));
    const types = array(f?.types).filter((t) => TYPES.includes(t));
    const levels = array(f?.difficulty).filter((t) => LEVELS.includes(t));
    const [from, to, marks] = [whole(f?.from_year, 1980, 2100, 0), whole(f?.to_year, 1980, 2100, 9999), whole(f?.marks, 1, 2, 0)];
    const look = words(f?.words, 100).toLowerCase().split(' ').filter(Boolean);
    return {
      found: questions.filter((q) => ids.has(q.subject) && (!topics || topics.has(q.topic))
        && (!types.length || types.includes(q.type)) && (!levels.length || levels.some((l) => q.tags.includes(l)))
        && (!marks || marksOf(q) === marks) && ((!f?.from_year && !f?.to_year) || (q.exam.year >= from && q.exam.year <= to))
        && look.every((w) => `${q.topic} ${q.preview} ${q.tags.join(' ')}`.toLowerCase().includes(w))
        && ({ new: !attempts[q._id], wrong: attempts[q._id]?.correct === false, right: attempts[q._id]?.correct === true, due: due.has(q._id) }[f?.status] ?? true)),
    };
  }
  const brief = (q) => ({
    id: q._id, number: q.number, subject: nameOf.get(q.subject), topic: q.topic, year: q.exam.year, type: q.type, marks: marksOf(q),
    difficulty: LEVELS.find((l) => q.tags.includes(l)), last: attempts[q._id] ? (attempts[q._id].correct === null ? 'not marked' : attempts[q._id].correct ? 'right' : 'wrong') : 'new', text: q.preview,
  });
  const latestWrong = () => [...student.log].reverse().filter((e) => e.c === false).map((e) => e.q).filter((id, i, a) => a.indexOf(id) === i && byId.has(id));

  const tools = {
    get_progress({ subject } = {}) {
      const rows = (r) => r.filter((s) => s.done).map((s) => ({ subject: nameOf.get(s.subject), topic: s.topic, done: s.done, total: s.total, accuracy_percent: s.accuracy }));
      if (subject) {
        const s = subjects.find((x) => same(x.name, words(subject, 100)));
        if (!s) return { error: 'No such subject. Use a name from the list.' };
        return { topics: stats.topics.filter((t) => t.subject === s._id).map((t) => ({ topic: t.topic, done: t.done, total: t.total, accuracy_percent: t.accuracy })) };
      }
      return {
        answered: Object.keys(attempts).length, of: questions.length, subjects: rows(stats.subjects), weak_topics: rows(weakTopics(stats.topics)),
        latest_mistakes: latestWrong().slice(0, 12).map((id) => brief(byId.get(id))), revision_due: due.size,
        tests: student.tests.slice(0, 5).map((t) => ({ name: t.name, score: t.score, out_of: t.max, date: new Date(t.at).toISOString().slice(0, 10) })),
        daily_goal: student.settings.goal || 20, days_to_exam: daysUntil(student.settings.examDate),
      };
    },
    async search_questions(args = {}) {
      const { found, error } = pick(args);
      if (error) return { error };
      const some = shuffle([...found]).slice(0, whole(args.limit, 1, 15, 8));
      if (!await open(viewer, some.map((q) => q._id), 'listed', { check: false })) return { error: LIMIT };
      return { total: found.length, questions: some.map(brief) };
    },
    async get_question({ id } = {}) {
      const q = typeof id === 'string' && byId.get(id);
      if (!q) return { error: 'No question with this id.' };
      if (!await open(viewer, [id], 'seen', { check: false })) return { error: LIMIT };
      return { ...brief(q), text: q.question, options: q.options.map((o) => `${o.label}. ${o.text}`), has_figure: q.images.length > 0, official_answer: q.answer === null || q.answer === 'X' ? 'none in the PDF' : q.answer, times_tried: attempts[id]?.tries || 0 };
    },
    propose_test(args = {}) {
      const chosen = new Map();
      array(args.question_ids).map((id) => byId.get(id)).filter(usable).forEach((q) => chosen.size < MAX_ITEMS && chosen.set(q._id, q));
      const report = [];
      for (const s of (Array.isArray(args.sections) ? args.sections : []).slice(0, 20)) {
        const { found, error } = pick(s);
        if (error) return { error };
        const asked = whole(s.count, 1, MAX_ITEMS, 5);
        const take = shuffle(found.filter((q) => usable(q) && !chosen.has(q._id))).slice(0, Math.min(asked, MAX_ITEMS - chosen.size));
        take.forEach((q) => chosen.set(q._id, q));
        report.push({ subject: s.subject, topics: s.topics, asked, found: take.length });
      }
      if (!chosen.size) return { error: 'No question with an answer key matches. Loosen the filters.', sections: report };
      const items = [...chosen.values()].map((q) => ({ q: q._id, m: marksOf(q) || 1 }));
      const draft = {
        id: randomUUID(), name: words(args.name, 80) || 'Practice test', reason: words(args.reason, 300), minutes: whole(args.minutes, 1, 600, Math.ceil(items.length * 2)),
        negative: args.negative_marking !== false, items, published: false,
      };
      return { draft, reply: { ok: true, shown_to_student: true, questions: items.length, marks: items.reduce((n, i) => n + i.m, 0), minutes: draft.minutes, sections: report } };
    },
  };

  /** Ideas for a new chat, from what this student did. */
  function ideas() {
    const out = [];
    const weak = weakTopics(stats.topics);
    const [mistake] = latestWrong();
    if (weak[0]) out.push({ icon: 'trending_down', title: `Fix ${weak[0].topic}`, text: `I keep getting ${weak[0].topic} (${nameOf.get(weak[0].subject)}) wrong. Explain the key ideas, then make me a short test on it.` });
    if (mistake) { const q = byId.get(mistake); out.push({ icon: 'lightbulb', title: 'Explain my last mistake', text: `Explain the question I last got wrong: ${q.topic} ${q.number} in ${nameOf.get(q.subject)}. Where do people usually slip?` }); }
    if (due.size) out.push({ icon: 'replay', title: 'Revise what is due', text: `Make a test from my ${due.size} question${due.size === 1 ? '' : 's'} due for revision.` });
    if (student.tests[0]) out.push({ icon: 'assignment', title: 'Review my last test', text: `Go through my last test, "${student.tests[0].name}", and tell me what to work on.` });
    const fresh = [...stats.subjects].sort((a, b) => a.done / a.total - b.done / b.total || b.total - a.total)[0];
    const plan = daysUntil(student.settings.examDate);
    out.push({ icon: 'assignment', title: 'Make me a test', text: 'Make a 30 minute test with 15 questions I have not attempted, from the most important GATE topics.' });
    if (fresh) out.push({ icon: 'menu_book', title: `Start ${nameOf.get(fresh.subject)}`, text: `I am new to ${nameOf.get(fresh.subject)}. What should I learn first, and give me 5 easy questions to begin.` });
    out.push({ icon: 'event', title: 'Plan my week', text: plan > 0 ? `My exam is in ${plan} days. Plan my next 7 days.` : 'Plan my next 7 days of GATE preparation.' });
    out.push({ icon: 'quiz', title: 'Clear a doubt', text: 'I confuse deadlock prevention and deadlock avoidance. Explain the difference, then make a short test from past questions on it.' });
    return out.slice(0, 4);
  }

  const prompt = `You are the tutor inside a practice app for GATE Computer Science (India). You help one student understand topics, learn from mistakes and practise.

How to work
- The app holds ${questions.length} past questions. Use the tools to look at the student's results and the questions. Never invent a past question, a year, or a result.
- Practice questions come ONLY from the app's past-year questions (PYQs). Never write a practice question, quiz or variation of your own, not even one line in the chat, also when asked for it: say the app practises with past-year questions only, and offer real ones through propose_test or search_questions. A small worked example while you explain an idea is fine; do not present it as a question to solve.
- When the student wants practice, or names something they find hard, call propose_test. If the request is clear enough, draft it straight away with sensible choices; ask one short question only if you truly cannot choose.
- propose_test only shows a draft card. The student changes and approves it there. After calling it, say in one or two sentences what is in it and that they can edit it and press Publish. Do not list its questions or give away answers. Never say it is published.
- To change a draft, call propose_test again with the full new version.
- If fewer questions were found than asked, say so plainly.
- The official answer is given by get_question. If your own working disagrees with it, say that openly instead of forcing the working to fit.
- If the student asks for a hint, give only a hint.
- You cannot see figures unless a picture is attached. If has_figure is true and none is attached, say so.
- Stay with GATE preparation and studying. Politely decline anything else.

How to write
- Clear, friendly, short. Work step by step where there is a calculation. Answer in the student's language.
- Markdown. Maths between $ signs in LaTeX. Code in fenced blocks.
- Link a question as [topic number](/solve/<id>) using its exact id.

Today: ${new Date().toDateString()}. Days to the student's exam: ${daysUntil(student.settings.examDate) ?? 'not set'}.

Subjects and their topics
${subjects.map((s) => `${s.name}: ${s.topics.map((t) => t.name).join('; ')}`).join('\n')}`;

  return { tools, prompt, ideas, byId, nameOf, attempts };
}
