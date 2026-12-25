import { useState } from 'react';
import { choicesOf } from '../answers.js';
import { getCatalog, getQuestion, getSubjects, useLoad } from '../api.js';
import { shuffle, testable } from '../exam.js';
import { useProgress } from '../progress.js';
import Rich from './Rich.jsx';
import { Button, Icon, Waiting } from './ui.jsx';

const FIELD = 'w-full bg-surface-container-lowest text-sm rounded-lg px-3 py-2 border border-outline-variant/30';
const SMALL = 'w-10 h-10 shrink-0 rounded-lg inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest';
const TYPES = { mcq: 'MCQ', msq: 'MSQ', nat: 'NAT' };
export const MAX_QUESTIONS = 100;
const asItem = (q) => ({ q: q.id, m: q.marks || 1 });

export const totalMarks = (items) => items.reduce((n, i) => n + i.m, 0);
export const testLine = (t) => `${t.items.length} question${t.items.length === 1 ? '' : 's'} · ${totalMarks(t.items)} marks · ${t.minutes} min · ${t.negative ? 'negative marking' : 'no negative marking'}`;

function Preview({ id }) {
  const load = useLoad(() => getQuestion(id), id);
  if (!load.data) return <Waiting {...load} />;
  const q = load.data;
  return (
    <div className="px-3 pb-3 space-y-2 text-sm" data-preview>
      <Rich text={q.question} />
      {q.showOriginal && <img src={`/api/images/${q.screenshot}`} alt="Question as printed" className="w-full bg-white rounded-lg" />}
      {['mcq', 'msq'].includes(q.type) && choicesOf(q).map((c) => <div key={c.label} className="flex gap-2"><span className="text-on-surface-variant">{c.label}.</span><Rich text={c.text || ''} className="flex-1" /></div>)}
    </div>
  );
}

function Adder({ catalog, subjects, items, onAdd }) {
  const { attempts } = useProgress();
  const first = catalog.find((q) => q.id === items[0]?.q);
  const [f, setF] = useState({ subject: first?.subject || subjects[0]._id, topic: '', type: '', marks: '', pool: 'all' });
  const [count, setCount] = useState(5);
  const has = new Set(items.map((i) => i.q));
  const inSubject = catalog.filter((q) => q.subject === f.subject);
  const found = inSubject.filter((q) => testable(q) && !has.has(q.id) && (!f.topic || q.topic === f.topic) && (!f.type || q.type === f.type)
    && (!f.marks || q.marks === Number(f.marks)) && (f.pool === 'all' || (f.pool === 'new' ? !attempts[q.id] : attempts[q.id]?.correct === false)));
  const size = Math.min(Math.max(1, count || 1), found.length, MAX_QUESTIONS - items.length);
  const select = (name, label, options) => <select aria-label={label} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value, ...(name === 'subject' ? { topic: '' } : {}) })} className={FIELD}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>;
  return (
    <div className="p-3 rounded-xl border border-outline-variant/30 space-y-2" data-adder>
      <div className="grid grid-cols-2 gap-2">
        {select('subject', 'Subject to add from', subjects.map((s) => [s._id, s.name]))}
        {select('topic', 'Topic to add from', [['', 'All topics'], ...[...new Set(inSubject.map((q) => q.topic))].map((t) => [t, t])])}
        {select('type', 'Type to add', [['', 'Any type'], ...Object.entries(TYPES)])}
        {select('marks', 'Marks to add', [['', '1 or 2 marks'], ['1', '1 mark'], ['2', '2 marks']])}
        {select('pool', 'Which questions', [['all', 'All questions'], ['new', 'Not attempted yet'], ['wrong', 'Ones I got wrong']])}
        <label className="flex items-center gap-2 text-xs text-on-surface-variant">How many<input type="number" min="1" max="100" value={count} onChange={(e) => setCount(Number(e.target.value))} className={FIELD} /></label>
      </div>
      <Button variant="secondary" size="sm" className="min-h-10" disabled={size < 1} onClick={() => onAdd(shuffle(found).slice(0, size).map(asItem))}><Icon name="shuffle" />{size < 1 ? 'No matching questions' : `Add ${size} of ${found.length} at random`}</Button>
      <div className="max-h-56 overflow-y-auto divide-y divide-outline-variant/20">
        {found.slice(0, 40).map((q) => (
          <div key={q.id} className="flex items-center gap-2"><p className="flex-1 min-w-0 text-xs truncate">{q.topic} {q.number} <span className="text-on-surface-variant">· {q.year} · {TYPES[q.type]}</span></p><button type="button" aria-label={`Add ${q.topic} ${q.number}`} disabled={items.length >= MAX_QUESTIONS} onClick={() => onAdd([asItem(q)])} className={SMALL}><Icon name="add" className="text-xl" /></button></div>
        ))}
      </div>
    </div>
  );
}

/** Everything about a test a student can change: name, time, marking and each question. */
export default function TestEditor({ value, onChange }) {
  const catalog = useLoad(getCatalog, 'catalog');
  const subjects = useLoad(getSubjects, 'subjects');
  const [view, setView] = useState('');
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');
  if (!catalog.data || !subjects.data) return <Waiting {...(catalog.data ? subjects : catalog)} />;
  const info = new Map(catalog.data.map((q) => [q.id, q]));
  const { items } = value;
  const has = new Set(items.map((i) => i.q));

  function swap(item) {
    const old = info.get(item.q);
    const others = shuffle(catalog.data.filter((q) => testable(q) && !has.has(q.id) && q.subject === old?.subject));
    const same = others.filter((q) => q.topic === old?.topic);
    const next = same.find((q) => q.type === old.type && q.marks === old.marks) || same[0] || others[0];
    if (!next) { setNote('No other question left in this subject.'); return; }
    setNote(next.topic === old.topic ? '' : `No more in ${old.topic}, so this one is from ${next.topic}.`);
    onChange({ items: items.map((i) => (i === item ? asItem(next) : i)) });
  }
  return (
    <div className="space-y-3">
      <label className="block text-xs text-on-surface-variant">Name<input value={value.name} maxLength={80} onChange={(e) => onChange({ name: e.target.value })} className={`${FIELD} mt-1`} /></label>
      <div className="flex items-end gap-4">
        <label className="block text-xs text-on-surface-variant w-24">Minutes<input type="number" min="1" max="600" value={value.minutes || ''} onChange={(e) => onChange({ minutes: Math.min(600, Math.max(0, Math.round(Number(e.target.value)))) })} className={`${FIELD} mt-1`} /></label>
        <label className="flex items-center gap-2 text-sm min-h-10"><input type="checkbox" checked={value.negative} onChange={(e) => onChange({ negative: e.target.checked })} className="w-4 h-4 accent-[#5edf81]" />Negative marking</label>
      </div>
      <div className="rounded-xl border border-outline-variant/20 divide-y divide-outline-variant/20 max-h-[24rem] overflow-y-auto" data-questions>
        {items.map((item, n) => {
          const q = info.get(item.q);
          const name = q ? `${q.topic} ${q.number}` : item.q;
          return (
            <div key={item.q}>
              <div className="flex items-center pl-3">
                <span className="w-6 text-xs text-outline">{n + 1}</span>
                <button type="button" aria-expanded={view === item.q} onClick={() => setView(view === item.q ? '' : item.q)} className="flex-1 min-w-0 text-left py-2">
                  <span className="block text-sm truncate">{name}</span>
                  <span className="block text-xs text-on-surface-variant">{q && `${q.exam} ${q.year} · ${TYPES[q.type]} · `}{item.m} mark{item.m > 1 && 's'}</span>
                </button>
                <button type="button" aria-label={`Swap ${name} for another`} title="Swap for another on this topic" onClick={() => swap(item)} className={SMALL}><Icon name="shuffle" className="text-lg" /></button>
                <button type="button" aria-label={`Remove ${name}`} title="Remove" disabled={items.length === 1} onClick={() => onChange({ items: items.filter((i) => i !== item) })} className={`${SMALL} disabled:opacity-40`}><Icon name="close" className="text-lg" /></button>
              </div>
              {view === item.q && <Preview id={item.q} />}
            </div>
          );
        })}
      </div>
      {note && <p role="status" className="text-xs text-secondary">{note}</p>}
      <Button variant="ghost" size="sm" aria-expanded={adding} className="min-h-10" onClick={() => setAdding(!adding)}><Icon name={adding ? 'close' : 'add'} />{adding ? 'Close' : 'Add questions'}</Button>
      {adding && <Adder catalog={catalog.data} subjects={subjects.data} items={items} onAdd={(more) => onChange({ items: [...items, ...more].slice(0, MAX_QUESTIONS) })} />}
    </div>
  );
}
