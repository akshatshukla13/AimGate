import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { answerKind, choicesOf, isMulti } from '../answers.js';
import { getAnswers, getFull, useLoad } from '../api.js';
import Choice from '../components/Choice.jsx';
import Rich from '../components/Rich.jsx';
import { Badge, Button, buttonClass, Icon, Modal, Waiting } from '../components/ui.jsx';
import { clearRun, finishTest, getRun, saveRun } from '../exam.js';
import { recordTest } from '../progress.js';
import { TYPE_NAMES } from './Problems.jsx';

const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':'); };
const answered = (a) => Boolean(a && (a.picked?.length || a.number?.trim()));

function Palette({ run, onPick }) {
  const groups = { answered: 0, flagged: 0, seen: 0, left: 0 };
  const cells = run.items.map(({ id }, i) => {
    const done = answered(run.answers[id]);
    const flag = run.flagged.includes(id);
    const seen = run.seen.includes(id);
    groups[done ? 'answered' : seen ? 'seen' : 'left'] += 1;
    if (flag) groups.flagged += 1;
    const look = done ? 'bg-primary text-on-primary border-primary' : seen ? 'border-tertiary/60 text-tertiary' : 'border-outline-variant/40 text-on-surface-variant';
    return (
      <button key={id} type="button" onClick={() => onPick(i)} aria-current={i === run.at ? 'true' : undefined} aria-label={`Question ${i + 1}, ${done ? 'answered' : seen ? 'not answered' : 'not visited'}${flag ? ', marked for review' : ''}`} className={`relative h-10 rounded-lg border text-sm font-medium ${look} ${i === run.at ? 'ring-2 ring-on-surface' : ''}`}>
        {i + 1}{flag && <Icon name="flag" className="absolute -top-1.5 -right-1.5 text-sm text-secondary bg-background rounded-full" />}
      </button>
    );
  });
  return (
    <div>
      <p className="text-xs text-on-surface-variant mb-3">{groups.answered} answered · {groups.seen} seen, not answered · {groups.left} not visited · {groups.flagged} marked for review</p>
      <div className="grid grid-cols-6 sm:grid-cols-8 lg:grid-cols-5 gap-2">{cells}</div>
    </div>
  );
}

export default function TestRun() {
  const navigate = useNavigate();
  const [run, setRun] = useState(getRun);
  const [now, setNow] = useState(Date.now);
  const [dialog, setDialog] = useState('');
  const [handing, setHanding] = useState(null); // 'busy', or why handing in failed
  const done = useRef(false);
  const latest = useRef(run);
  latest.current = run;
  const close = useCallback(() => setDialog(''), []);
  const ids = run?.items.map((i) => i.id) || [];
  const load = useLoad(() => (ids.length ? getFull(ids) : Promise.resolve([])), ids.join());
  const byId = load.data && new Map(load.data.map((q) => [q._id, q]));
  const current = run?.items[run.at];

  const change = (values) => setRun((r) => { const next = { ...r, ...values(r) }; saveRun(next); return next; });
  const retryAt = useRef(0);
  const endedAt = useRef(0);
  async function finish() {
    if (done.current || !byId) return;
    done.current = true;
    endedAt.current ||= Date.now(); // waiting for the network is not test time
    setHanding('busy');
    let answers;
    try { answers = await getAnswers(ids); } catch (error) { // the answers stay saved here; it tries again by itself
      setHanding(error.message);
      retryAt.current = Date.now() + 8000;
      done.current = false;
      return;
    }
    const id = recordTest(finishTest(latest.current, new Map([...byId].map(([k, v]) => [k, { ...v, ...answers[k] }])), endedAt.current));
    clearRun();
    navigate(`/tests/${id}`, { replace: true });
  }

  useEffect(() => { // clock, and the time spent on the question in view
    if (!run || !load.data) return undefined;
    let last = Date.now();
    const tick = setInterval(() => {
      const t = Date.now();
      const spent = document.visibilityState === 'visible' ? Math.min(t - last, 2000) : 0;
      last = t;
      setNow(t);
      change((r) => { const { id } = r.items[r.at]; return { times: { ...r.times, [id]: (r.times[id] || 0) + spent } }; });
    }, 1000);
    return () => clearInterval(tick);
  }, [load.data]);
  useEffect(() => { if (run && byId && now >= run.endsAt && now >= retryAt.current) finish(); });
  useEffect(() => { if (current && !run.seen.includes(current.id)) change((r) => ({ seen: [...r.seen, current.id] })); window.scrollTo(0, 0); }, [current?.id]);
  useEffect(() => { document.title = `${run?.name || 'Test'} | AimGate`; }, []);

  const go = (at) => { if (at >= 0 && at < run.items.length) change(() => ({ at })); setDialog(''); };
  const q = byId?.get(current?.id);
  const answer = (current && run.answers[current.id]) || {};
  const setAnswer = (value) => change((r) => ({ answers: { ...r.answers, [current.id]: value } }));
  function pick(label) {
    const picked = answer.picked || [];
    if (!isMulti(q)) setAnswer({ picked: picked.includes(label) ? [] : [label] });
    else setAnswer({ picked: picked.includes(label) ? picked.filter((l) => l !== label) : [...picked, label] });
  }
  useEffect(() => {
    const onKey = (e) => {
      if (dialog || !q || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, textarea, select')) return;
      if (e.key === 'ArrowLeft') go(run.at - 1);
      else if (e.key === 'ArrowRight') go(run.at + 1);
      else if (choicesOf(q).some((c) => c.label === e.key.toUpperCase())) pick(e.key.toUpperCase());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (handing && (handing === 'busy' || (run && now >= run.endsAt))) {
    return <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-6 text-center"><Waiting /><p role="status" className="text-sm text-on-surface-variant max-w-sm">{handing === 'busy' ? 'Marking your test...' : `${handing} Your answers are safe on this device. Trying again shortly.`}</p></div>;
  }
  if (!run) return done.current ? null : <Navigate to="/tests" replace />;
  if (!q) return <div className="min-h-screen bg-background"><Waiting {...load} /></div>;
  const left = run.endsAt - now;
  const count = run.items.filter((i) => answered(run.answers[i.id])).length;
  const kind = answerKind(q);
  const flagged = run.flagged.includes(current.id);

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col">
      <header className="sticky top-0 z-30 bg-surface-container-lowest border-b border-outline-variant/30 px-3 sm:px-4 py-2 flex items-center gap-2">
        <Link to="/tests" aria-label="Leave the test; the clock keeps running" title="Leave; the clock keeps running" className={buttonClass('ghost', 'sm', 'min-h-10')}><Icon name="arrow_back" /></Link>
        <p className="flex-1 min-w-0 text-sm font-medium truncate">{run.name}</p>
        <span role="timer" aria-label="Time left" className={`tabular-nums font-semibold text-sm px-2 py-1 rounded border ${left < 3e5 ? 'text-tertiary border-tertiary/40' : 'border-outline-variant/30'}`}>{clock(left)}</span>
        <Button size="sm" className="min-h-10" onClick={() => setDialog('submit')}>Submit</Button>
      </header>
      <div className="flex-1 flex">
        <main className="flex-1 min-w-0 p-4 sm:p-8 max-w-4xl mx-auto w-full space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold" data-test-position>Question {run.at + 1} of {run.items.length}</span>
            <Badge>{TYPE_NAMES[q.type]}</Badge><Badge variant={current.marks === 2 ? 'medium' : 'primary'}>{current.marks} Mark{current.marks > 1 && 's'}</Badge>
            {kind === 'choice' && !isMulti(q) && run.negative !== false && <span className="text-xs text-on-surface-variant">Wrong: −{current.marks === 2 ? '2/3' : '1/3'}</span>}
          </div>
          <Rich text={q.question} />
          {q.showOriginal && <div className="overflow-x-auto rounded-xl bg-white"><img src={`/api/images/${q.screenshot}`} alt="Question as printed" className="w-full min-w-[640px]" /></div>}
          {kind === 'choice' && <div className="space-y-3">{isMulti(q) && <p className="text-xs text-on-surface-variant">Select all correct options</p>}{choicesOf(q).map((c) => <Choice key={c.label} option={c} selected={(answer.picked || []).includes(c.label)} onClick={() => pick(c.label)} />)}</div>}
          {kind === 'number' && <input key={q._id} aria-label="Numerical answer" inputMode="decimal" value={answer.number || ''} onChange={(e) => setAnswer({ number: e.target.value })} placeholder="Enter numerical answer" className="w-full bg-surface-container-lowest rounded-xl px-5 py-3 border border-outline-variant/30 text-sm" />}
          {kind === 'text' && <p className="text-sm text-secondary">This question cannot be marked, so it does not count in the result.</p>}
        </main>
        <aside className="hidden lg:block w-80 shrink-0 border-l border-outline-variant/20 p-4 bg-surface-container-lowest"><Palette run={run} onPick={go} /></aside>
      </div>
      <footer className="sticky bottom-0 bg-surface-container-lowest border-t border-outline-variant/20 px-3 sm:px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex items-center gap-2">
        <Button variant="ghost" className="min-h-11" aria-label="Previous question" disabled={run.at === 0} onClick={() => go(run.at - 1)}><Icon name="arrow_back" /><span className="hidden sm:inline">Previous</span></Button>
        <Button variant="ghost" className={`min-h-11 ${flagged ? '!text-secondary' : ''}`} aria-pressed={flagged} aria-label="Mark for review" onClick={() => change((r) => ({ flagged: flagged ? r.flagged.filter((f) => f !== current.id) : [...r.flagged, current.id] }))}><Icon name="flag" /><span className="hidden sm:inline">{flagged ? 'Marked' : 'Mark for review'}</span></Button>
        <Button variant="ghost" className="min-h-11" disabled={!answered(answer)} onClick={() => setAnswer({})}>Clear</Button>
        <Button variant="secondary" className="min-h-11 lg:hidden ml-auto" onClick={() => setDialog('palette')}>{count}/{run.items.length}</Button>
        <Button variant="secondary" className="min-h-11 lg:ml-auto" aria-label="Next question" disabled={run.at === run.items.length - 1} onClick={() => go(run.at + 1)}>Next<Icon name="arrow_forward" /></Button>
      </footer>
      {dialog === 'palette' && <Modal title="Questions" sheet onClose={close}><Palette run={run} onPick={go} /></Modal>}
      {dialog === 'submit' && (
        <Modal title="Submit the test?" onClose={close}>
          <p className="text-sm text-on-surface-variant mb-4">{count} of {run.items.length} answered{run.flagged.length ? `, ${run.flagged.length} marked for review` : ''}. {clock(left)} left.</p>
          {handing && <p role="alert" className="text-sm text-tertiary mb-4">{handing} Your answers are safe. Please submit again.</p>}
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={close}>Keep going</Button><Button onClick={finish}>Submit test</Button></div>
        </Modal>
      )}
    </div>
  );
}
