import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { freezeList, getCatalog, getSubjects, useLoad } from '../api.js';
import Layout from '../components/Layout.jsx';
import { Badge, buttonClass, Card, Icon, Waiting } from '../components/ui.jsx';
import { useProgress } from '../progress.js';
import { duration } from '../records.js';

const round = (n) => Math.round(n * 100) / 100;
const outcome = (i) => (i.m === 0 ? 'unmarked' : i.a === null ? 'skipped' : i.c ? 'right' : 'wrong');
const LOOK = { right: ['Correct', 'primary', 'check_circle'], wrong: ['Wrong', 'hard', 'cancel'], skipped: ['Not answered', 'default', 'radio_button_unchecked'], unmarked: ['Not marked', 'default', 'error'] };

export default function TestResult() {
  const { id } = useParams();
  const test = useProgress().tests.find((t) => t.id === id);
  const catalog = useLoad(getCatalog, 'catalog');
  const subjects = useLoad(getSubjects, 'subjects');
  const [show, setShow] = useState('all');
  if (!test) return <Layout title="Result"><p className="p-6 text-sm text-on-surface-variant">This result is not on this device. <Link to="/tests" className="text-primary underline">All tests</Link></p></Layout>;
  if (!catalog.data || !subjects.data) return <Layout title="Result"><Waiting {...(catalog.data ? subjects : catalog)} /></Layout>;

  const info = new Map(catalog.data.map((q) => [q.id, q]));
  const names = new Map(subjects.data.map((s) => [s._id, s.name]));
  const rows = test.items.map((i, n) => ({ ...i, n: n + 1, result: outcome(i), info: info.get(i.q) }));
  const count = (r) => rows.filter((x) => x.result === r).length;
  const lost = -rows.reduce((n, r) => n + Math.min(0, r.p), 0);
  const groups = [...rows.reduce((m, r) => m.set(r.info?.subject, [...(m.get(r.info?.subject) || []), r]), new Map())]
    .map(([subject, list]) => ({ subject, score: round(list.reduce((n, r) => n + r.p, 0)), max: list.reduce((n, r) => n + r.m, 0), ms: list.reduce((n, r) => n + r.ms, 0) })).sort((a, b) => b.max - a.max);
  const shown = rows.filter((r) => show === 'all' || r.result === show);

  return (
    <Layout title="Result">
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-6">
        <div>
          <p className="text-sm text-on-surface-variant">{test.name} · {new Date(test.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
          <h1 className="text-4xl font-bold font-headline mt-1" data-score>{test.score} <span className="text-lg text-on-surface-variant font-medium">/ {test.max} marks</span></h1>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[['Correct', count('right')], ['Wrong', count('wrong')], ['Not answered', count('skipped')], ['Lost to wrong answers', round(lost)], ['Time used', duration(test.ms)]].map(([label, value]) => (
            <Card key={label} className="p-4"><p className="text-xl font-bold font-headline">{value}</p><p className="text-xs text-on-surface-variant mt-0.5">{label}</p></Card>
          ))}
        </div>
        <Card className="p-5 overflow-x-auto">
          <h2 className="font-semibold font-headline mb-3">By subject</h2>
          <table className="w-full text-sm"><thead><tr className="text-left text-xs text-on-surface-variant"><th className="font-medium pb-2">Subject</th><th className="font-medium pb-2 text-right">Marks</th><th className="font-medium pb-2 text-right pl-4">Time</th></tr></thead>
            <tbody>{groups.map((g) => <tr key={g.subject} className="border-t border-outline-variant/20"><td className="py-2 pr-2">{names.get(g.subject) || 'Other'}</td><td className="py-2 text-right tabular-nums whitespace-nowrap">{g.score} / {g.max}</td><td className="py-2 pl-4 text-right tabular-nums whitespace-nowrap text-on-surface-variant">{duration(g.ms)}</td></tr>)}</tbody></table>
        </Card>
        <section>
          <div className="flex flex-wrap gap-2 mb-3">
            {[['all', 'All'], ['wrong', 'Wrong'], ['skipped', 'Not answered'], ['right', 'Correct']].map(([v, label]) => <button key={v} type="button" aria-pressed={show === v} onClick={() => setShow(v)} className={`text-xs px-3 py-2 rounded-full border ${show === v ? 'border-primary bg-primary-container/20 text-primary' : 'border-outline-variant/30 text-on-surface-variant'}`}>{label} {v === 'all' ? rows.length : count(v)}</button>)}
          </div>
          <Card className="divide-y divide-outline-variant/20 overflow-hidden">
            {shown.map((r) => {
              const [label, variant, icon] = LOOK[r.result];
              return (
                <Link key={r.q} to={`/solve/${r.q}?test=${id}`} onClick={() => freezeList(`test=${id}`, shown.map((x) => x.q))} className="flex items-center gap-3 p-3 hover:bg-surface-container-high">
                  <span className="w-6 text-right text-xs text-outline">{r.n}</span>
                  <div className="flex-1 min-w-0"><p className="text-sm truncate">{r.info?.topic || r.q}</p><p className="text-xs text-on-surface-variant">{r.a !== null && `Your answer: ${[].concat(r.a).join(', ')} · `}{duration(r.ms)}</p></div>
                  <Badge variant={variant}><Icon name={icon} className="text-sm mr-1" />{label}</Badge>
                  <span className="w-12 text-right text-xs tabular-nums">{r.p > 0 ? `+${r.p}` : r.p < 0 ? `−${round(-r.p)}` : '0'}</span>
                </Link>
              );
            })}
            {shown.length === 0 && <p className="p-4 text-sm text-on-surface-variant">None.</p>}
          </Card>
        </section>
        <div className="flex flex-wrap gap-2">
          <Link to="/tests" className={buttonClass('secondary')}><Icon name="arrow_back" />All tests</Link>
          {count('wrong') + count('skipped') > 0 && <Link to="/chat" state={{ ask: `Go through my mistakes in my last test, "${test.name}", and make me a new test on what I got wrong.` }} className={buttonClass('primary')}><Icon name="chat" />Practise my mistakes with the tutor</Link>}
        </div>
      </div>
    </Layout>
  );
}
