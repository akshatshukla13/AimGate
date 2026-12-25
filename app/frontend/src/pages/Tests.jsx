import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getCatalog, getSubjects, useLoad } from '../api.js';
import Layout from '../components/Layout.jsx';
import MyTests from '../components/MyTests.jsx';
import { Badge, Button, buttonClass, Card, Icon, Waiting } from '../components/ui.jsx';
import { clearRun, getRun, mayStart, PAPER_MINUTES, papers, shuffle, startPlan, startRun, testable } from '../exam.js';
import { useProgress } from '../progress.js';
import { duration } from '../records.js';

const FIELD = 'w-full bg-surface-container-lowest text-sm rounded-lg px-3 py-2 border border-outline-variant/30';
const PAPERS_SHOWN = 6;

function Builder({ catalog, subjects, onStart }) {
  const { attempts } = useProgress();
  const [chosen, setChosen] = useState([]);
  const [count, setCount] = useState(20);
  const [minutes, setMinutes] = useState(35);
  const [pool, setPool] = useState('all');
  const available = catalog.filter((q) => testable(q) && (!chosen.length || chosen.includes(q.subject))
    && (pool === 'all' || (pool === 'new' ? !attempts[q.id] : attempts[q.id]?.correct === false)));
  const size = Math.min(Math.max(1, count || 1), available.length);
  const start = () => onStart(chosen.length === 1 ? subjects.find((s) => s._id === chosen[0]).name : chosen.length ? `${chosen.length} subjects` : 'All subjects',
    shuffle(available).slice(0, size), Math.min(600, Math.max(1, minutes || 1)));
  return (
    <Card className="p-5">
      <h2 className="font-semibold font-headline mb-1">Make your own test</h2>
      <p className="text-xs text-on-surface-variant mb-4">Random questions that have an answer key. Choose no subject to mix all of them.</p>
      <div className="flex flex-wrap gap-2 mb-4">
        {subjects.map((s) => {
          const on = chosen.includes(s._id);
          return <button key={s._id} type="button" aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((c) => c !== s._id) : [...chosen, s._id])} className={`text-xs px-3 py-2 rounded-full border ${on ? 'border-primary bg-primary-container/20 text-primary' : 'border-outline-variant/30 text-on-surface-variant hover:text-on-surface'}`}>{s.name}</button>;
        })}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        <label className="text-xs text-on-surface-variant">Questions<input type="number" min="1" max="100" value={count} onChange={(e) => { const n = Math.min(100, Number(e.target.value)); setCount(n); setMinutes(Math.max(1, Math.round(n * 1.75))); }} className={`${FIELD} mt-1`} /></label>
        <label className="text-xs text-on-surface-variant">Minutes<input type="number" min="1" max="600" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={`${FIELD} mt-1`} /></label>
        <label className="text-xs text-on-surface-variant col-span-2 sm:col-span-1">From<select value={pool} onChange={(e) => setPool(e.target.value)} className={`${FIELD} mt-1`}><option value="all">All questions</option><option value="new">Not attempted yet</option><option value="wrong">Ones I got wrong</option></select></label>
      </div>
      <Button onClick={start} disabled={!available.length} className="w-full sm:w-auto justify-center min-h-11"><Icon name="shuffle" />{available.length ? `Start ${size} question${size === 1 ? '' : 's'}` : 'No matching questions'}</Button>
    </Card>
  );
}

export default function Tests() {
  const navigate = useNavigate();
  const catalog = useLoad(getCatalog, 'catalog');
  const subjects = useLoad(getSubjects, 'subjects');
  const { tests } = useProgress();
  const [all, setAll] = useState(false);
  const [running, setRunning] = useState(getRun);
  if (!catalog.data || !subjects.data) return <Layout title="Tests"><Waiting {...(catalog.data ? subjects : catalog)} /></Layout>;

  const list = papers(catalog.data);
  function start(name, questions, minutes) {
    if (!mayStart()) return;
    startRun(name, questions, minutes);
    navigate('/test');
  }
  const best = (name) => tests.filter((t) => t.name === name && t.max).sort((a, b) => b.score / b.max - a.score / a.max)[0];

  return (
    <Layout title="Tests">
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold font-headline mb-1">Tests</h1>
          <p className="text-on-surface-variant text-sm">Marked like GATE: a wrong MCQ costs a third of its marks, MSQ and numerical answers cost nothing.</p>
        </div>
        {running && (
          <Card className="p-4 flex flex-wrap items-center gap-3 !border-primary/40">
            <Icon name="timer" className="text-xl text-primary" />
            <p className="flex-1 text-sm">Test in progress: <strong>{running.name}</strong></p>
            <Button variant="ghost" size="sm" onClick={() => { if (window.confirm('Discard this test without a result?')) { clearRun(); setRunning(null); } }}>Discard</Button>
            <Link to="/test" className={buttonClass('primary', 'sm', 'min-h-10')}>Resume</Link>
          </Card>
        )}
        <MyTests onStart={(plan) => { if (startPlan(plan, catalog.data)) navigate('/test'); }} />
        <section>
          <h2 className="font-semibold font-headline mb-1">Full GATE papers</h2>
          <p className="text-xs text-on-surface-variant mb-3">3 hours. Before 2020 a few questions are missing from the PDF, so those papers total slightly less than 100 marks.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {list.slice(0, all ? undefined : PAPERS_SHOWN).map((p) => {
              const top = best(p.name);
              return (
                <Card key={p.id} className="p-4 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{p.name}</p>
                    <p className="text-xs text-on-surface-variant mt-0.5">{p.questions.length} questions · {p.marks} marks{top && <span className="text-primary"> · best {top.score}</span>}</p>
                  </div>
                  <Button variant="secondary" size="sm" className="min-h-10" aria-label={`Start ${p.name}`} onClick={() => start(p.name, p.questions, PAPER_MINUTES)}><Icon name="play_arrow" />Start</Button>
                </Card>
              );
            })}
          </div>
          {!all && list.length > PAPERS_SHOWN && <Button variant="ghost" size="sm" className="mt-2 min-h-10" onClick={() => setAll(true)}>Show all {list.length} papers</Button>}
        </section>
        <Builder catalog={catalog.data} subjects={subjects.data} onStart={start} />
        <section>
          <h2 className="font-semibold font-headline mb-3">Your results</h2>
          {tests.length === 0 ? <p className="text-sm text-on-surface-variant">Finished tests appear here.</p> : (
            <Card className="divide-y divide-outline-variant/20 overflow-hidden">
              {tests.map((t) => (
                <Link key={t.id} to={`/tests/${t.id}`} className="flex items-center gap-3 p-4 hover:bg-surface-container-high">
                  <div className="flex-1 min-w-0"><p className="text-sm font-medium truncate">{t.name}</p><p className="text-xs text-on-surface-variant">{new Date(t.at).toLocaleDateString()} · {t.items.length} questions · {duration(t.ms)}</p></div>
                  <Badge>{t.score} / {t.max}</Badge><Icon name="chevron_right" className="text-outline" />
                </Link>
              ))}
            </Card>
          )}
        </section>
      </div>
    </Layout>
  );
}
