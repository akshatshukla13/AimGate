import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { answerKind, answerText, choicesOf, correctLabels, grade, hasKey, isMulti, isStudy, parseNumber } from '../answers.js';
import { getAnswer, getCatalog, getFrozenList, getQuestion, imageUrl, prepare, listKey, sendReport, useLoad } from '../api.js';
import Choice from '../components/Choice.jsx';
import Rich from '../components/Rich.jsx';
import { Badge, Button, buttonClass, Icon, Modal, Waiting } from '../components/ui.jsx';
import { recordAttempt, saveNote, setLastOpened, toggleBookmark, toggleReview, useProgress } from '../progress.js';
import { duration } from '../records.js';
import { PER_PAGE, TYPE_NAMES } from './Problems.jsx';

const REASONS = ['Image not visible', 'Wrong question type', 'Incomplete question', 'Wrong answer key', 'Typo or formatting issue'];
const SMALL = 'text-xs px-2 py-1 rounded border border-outline-variant/30 bg-surface-container text-on-surface-variant hover:text-primary inline-flex items-center gap-1';
const SMALL_ON = 'text-xs px-2 py-1 rounded border border-primary/40 bg-primary-container/20 text-primary inline-flex items-center gap-1';
const FIELD = 'w-full bg-surface-container-lowest rounded-xl px-5 py-3 border border-outline-variant/30 text-sm outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20';
const TOUCH = 'min-h-10 min-w-10 justify-center sm:min-h-0 sm:min-w-0'; // finger-sized on phones
const typing = (el) => el.matches('input, textarea, select');
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

const scrollsSideways = (el) => {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
};

/** Swipe left for the next question, right for the previous one. */
function useSwipe(onLeft, onRight) {
  const start = useRef(null);
  return {
    onTouchStart: (e) => {
      const t = e.touches[0];
      start.current = e.touches.length === 1 && !typing(e.target) && !scrollsSideways(e.target) ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
    },
    onTouchEnd: (e) => {
      if (!start.current) return;
      const dx = e.changedTouches[0].clientX - start.current.x;
      const dy = e.changedTouches[0].clientY - start.current.y;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2.5 * Math.abs(dy) && Date.now() - start.current.at < 700) (dx < 0 ? onLeft : onRight)();
      start.current = null;
    },
  };
}

/** Counts up from 0, or down from `from` to 0. */
function Timer({ icon, label, from, autoStart }) {
  const [running, setRunning] = useState(!!autoStart);
  const [seconds, setSeconds] = useState(from ?? 0);
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setSeconds((s) => (from === undefined ? s + 1 : Math.max(0, s - 1))), 1000);
    return () => clearInterval(id);
  }, [running, from]);
  const button = 'text-xs px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant hover:text-on-surface';
  return (
    <div title={label} className="flex items-center gap-1.5 bg-surface-container px-2 py-1 rounded border border-outline-variant/20">
      <Icon name={icon} className="text-sm text-on-surface-variant" />
      <span aria-label={label} className={`text-xs font-semibold tabular-nums ${from !== undefined && seconds <= 20 ? 'text-tertiary' : ''}`}>{clock(seconds)}</span>
      <button type="button" className={button} onClick={() => setRunning(!running)}>{running ? 'Pause' : 'Start'}</button>
      <button type="button" className={button} onClick={() => { setSeconds(from ?? 0); if (from !== undefined) setRunning(false); }}>Reset</button>
    </div>
  );
}

function Note({ id }) {
  const saved = useProgress().notes[id] || '';
  const [text, setText] = useState(saved);
  return (
    <form onSubmit={(e) => { e.preventDefault(); saveNote(id, text); }} className="flex items-center gap-2 flex-1 min-w-[220px] bg-surface-container px-2 py-1 rounded border border-outline-variant/20">
      <Icon name="lightbulb" className="text-sm text-on-surface-variant" />
      <input aria-label="Note for this question" value={text} onChange={(e) => setText(e.target.value)} placeholder="Hint note for this question..." className="flex-1 min-w-0 bg-transparent text-xs placeholder-outline outline-none" />
      <button type="submit" className="text-xs px-2 py-0.5 rounded bg-primary-container/20 text-primary hover:bg-primary-container/30">{saved && saved === text.trim() ? 'Saved' : 'Save'}</button>
    </form>
  );
}

/** Milliseconds the question has been on screen, up to 30 minutes. */
function useTimeOnScreen(stopped) {
  const time = useRef(0);
  useEffect(() => {
    if (stopped) return undefined;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      if (document.visibilityState === 'visible') time.current = Math.min(18e5, time.current + Math.min(now - last, 2000));
      last = now;
    }, 500);
    return () => clearInterval(id);
  }, [stopped]);
  return time;
}

function History({ attempt }) {
  if (!attempt) return null;
  const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  if (attempt.correct === null) return <p data-history className="text-xs text-on-surface-variant flex items-center gap-1.5"><Icon name="history" className="text-sm" />Done on {day(attempt.last)}</p>;
  const last = attempt.correct ? 'right' : 'wrong';
  return <p data-history className="text-xs text-on-surface-variant flex items-center gap-1.5"><Icon name="history" className="text-sm" />Answered {attempt.tries === 1 ? 'once' : `${attempt.tries} times`}, last {last} on {day(attempt.last)}{attempt.due ? `. Revise from ${new Date(attempt.due).toLocaleDateString([], { day: 'numeric', month: 'short' })}` : ''}</p>;
}

function Result({ q, result }) {
  const [icon, tone, message] = !hasKey(q)
    ? ['error', 'secondary', 'There is no official answer for this question, so it is not marked.']
    : result === true ? ['check_circle', 'primary', `Correct! Answer: ${answerText(q)}`]
      : result === false ? ['cancel', 'tertiary', `Wrong. Correct answer: ${answerText(q)}`]
        : ['lightbulb', 'primary', `Answer: ${answerText(q)}`];
  const tones = {
    primary: 'bg-primary-container/15 border-primary/40 text-primary',
    secondary: 'bg-secondary-container/10 border-secondary/30 text-secondary',
    tertiary: 'bg-tertiary-container/15 border-tertiary/40 text-tertiary',
  };
  return (
    <div role="status" data-result className={`rounded-xl p-4 flex items-start gap-3 border ${tones[tone]}`}>
      <Icon name={icon} className="text-xl mt-0.5" />
      <div className="text-sm">
        <p className="font-semibold">{message}</p>
        <a href={q.answerUrl || q.url} target="_blank" rel="noopener noreferrer" className="inline-block mt-1 text-xs text-on-surface-variant underline hover:text-on-surface">See the discussion on GateOverflow</a>
      </div>
    </div>
  );
}

function Report({ q, onClose }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [status, setStatus] = useState('');
  async function submit() {
    setStatus('sending');
    try { await sendReport({ questionId: q._id, reason, details }); setStatus('sent'); } catch (error) { setStatus(error.message); }
  }
  if (status === 'sent') {
    return <Modal title="Report saved" onClose={onClose}><p className="text-sm text-on-surface-variant mb-4">Thanks. It is stored with question {q.number}.</p><div className="text-right"><Button size="sm" onClick={onClose}>Close</Button></div></Modal>;
  }
  return (
    <Modal title={`Report question ${q.number}`} onClose={onClose}>
      <div className="flex flex-wrap gap-2 my-3">
        {REASONS.map((r) => <button key={r} type="button" aria-pressed={r === reason} onClick={() => setReason(r)} className={r === reason ? SMALL_ON : SMALL}>{r}</button>)}
      </div>
      <textarea aria-label="Details" value={details} onChange={(e) => setDetails(e.target.value)} rows={4} maxLength={2000} placeholder="Optional details..." className={FIELD} />
      {status && status !== 'sending' && <p role="alert" className="text-sm text-tertiary mt-2">{status}</p>}
      <div className="flex gap-2 justify-end mt-4">
        <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button size="sm" onClick={submit} disabled={status === 'sending' || (!reason && !details.trim())}>Submit Report</Button>
      </div>
    </Modal>
  );
}

/** A question to read and think about: nothing to type, nothing marked. */
function Study({ q, answer, shown, onShow, busy, error, done, onDone }) {
  const mcqs = useLoad(getCatalog, 'catalog').data?.filter((c) => c.subject === q.subject && c.topic === q.topic && c.type === 'mcq').length;
  return (
    <div data-study className="space-y-4">
      <h2 className="text-lg font-bold font-headline">Read and practise</h2>
      <p className="text-sm text-on-surface-variant leading-relaxed">No answer is needed here. GATE often brings older questions back as MCQs, so work this one out on paper and learn the idea behind it.</p>
      {shown && answer ? <Result q={{ ...q, ...answer }} result={null} /> : (
        <div className="flex flex-wrap gap-2">
          {hasKey(q) && <Button onClick={onShow} disabled={busy} className="min-h-11"><Icon name="lightbulb" />Show answer</Button>}
          <a href={q.url} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'md', 'min-h-11')}><Icon name="open_in_new" />Read the solution on GateOverflow</a>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-tertiary">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-outline-variant/20">
        {done ? <p role="status" className="text-sm text-primary flex items-center gap-2 min-h-11"><Icon name="check_circle" className="text-lg" />Marked as done</p>
          : <Button variant="secondary" className="min-h-11" onClick={onDone}><Icon name="check_circle" />Mark as done</Button>}
        {mcqs > 0 && <Link to={`/problems?${new URLSearchParams({ subject: q.subject, topic: q.topic, type: 'mcq' })}`} className={buttonClass('ghost', 'md', 'min-h-11')}><Icon name="quiz" />{mcqs} MCQ{mcqs === 1 ? '' : 's'} on {q.topic}</Link>}
      </div>
    </div>
  );
}

const HEADINGS = { number: 'Numerical Answer' };

function Question({ q: asked, compare, review, blocked }) {
  const [answer, setAnswer] = useState(null);
  const [state, setState] = useState(''); // 'busy', or why the answer did not come
  const q = answer ? { ...asked, ...answer } : asked;
  const [picked, setPicked] = useState([]);
  const [input, setInput] = useState('');
  const [checked, setChecked] = useState(false);
  const [shown, setShown] = useState(false); // the answer of a question that is only read
  const kind = answerKind(q);
  const study = isStudy(asked);
  const choices = study ? [] : choicesOf(q);
  const multi = isMulti(q);
  const revealed = Boolean(answer) && (checked || review);
  const time = useTimeOnScreen(checked);
  const attempt = useProgress().attempts[q._id];
  const result = checked ? grade(q, { picked, number: input }) : null;
  const ready = kind === 'choice' ? picked.length > 0 : parseNumber(input) !== null;

  function pick(label) {
    if (revealed) return;
    early();
    if (!multi) setPicked([label]);
    else setPicked(picked.includes(label) ? picked.filter((l) => l !== label) : [...picked, label]);
  }
  const early = () => { getAnswer(asked._id).catch(() => {}); }; // on its way while the student decides
  async function check() {
    if (study || revealed || !ready || state === 'busy') return;
    const spent = time.current;
    setState('busy');
    try {
      const key = await getAnswer(asked._id);
      setAnswer(key); setChecked(true); setState('');
      recordAttempt(asked, grade({ ...asked, ...key }, { picked, number: input }), spent);
    } catch (error) { setState(error.message); }
  }
  async function show() {
    setShown(true); setState('busy');
    try { setAnswer(await getAnswer(asked._id)); setState(''); } catch (error) { setShown(false); setState(error.message); }
  }
  function finish() { setChecked(true); recordAttempt(asked, null, time.current); }
  useEffect(() => { // "Show answers" is on
    if (review && !answer && (!study || hasKey(asked))) getAnswer(asked._id).then(setAnswer, (error) => setState(error.message));
  }, [review]);
  function again() { setPicked([]); setInput(''); setChecked(false); time.current = 0; }

  useEffect(() => {
    const onKey = (e) => {
      if (blocked || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const key = e.key.toUpperCase();
      if (choices.some((c) => c.label === key)) pick(key);
      // Enter on a focused option checks the answer; on any other button or link it keeps its normal job.
      else if (key === 'ENTER' && (e.target.dataset?.option || !e.target.closest('button, a'))) { e.preventDefault(); check(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      <section className="lg:w-[55%] lg:overflow-y-auto p-4 sm:p-8 border-b lg:border-b-0 lg:border-r border-outline-variant/20 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{q.exam.name} {q.exam.year || ''}{q.exam.set ? ` Set ${q.exam.set}` : ''}{q.exam.question ? ` · Q${q.exam.question}` : ''}</Badge>
          {q.marks && <Badge variant={q.marks === 1 ? 'primary' : 'medium'}>{q.marks} Mark{q.marks > 1 && 's'}</Badge>}
          <Badge>{TYPE_NAMES[q.type]}</Badge>
          {!hasKey(q) && !study && <Badge variant="hard">No answer key</Badge>}
        </div>
        <h1 className="text-xl sm:text-2xl font-bold font-headline">{q.topic} <span className="text-base font-medium text-outline">{q.number}</span></h1>
        <History attempt={attempt} />
        <Rich text={q.question} />
        {q.screenshot && (compare || q.showOriginal) && (
          <figure>
            <figcaption className="text-xs text-on-surface-variant mb-2">As printed</figcaption>
            <div className="overflow-x-auto rounded-xl bg-white">
              <img src={imageUrl(q.screenshot)} alt={`Question ${q.number} as printed`} data-screenshot className="w-full min-w-[640px]" />
            </div>
          </figure>
        )}
      </section>

      <section className="lg:w-[45%] lg:overflow-y-auto p-4 sm:p-8 space-y-4">
        {study ? <Study q={asked} answer={answer} shown={shown || review} onShow={show} busy={state === 'busy'} error={state !== 'busy' && state} done={checked} onDone={finish} /> : <>
        <h2 className="text-lg font-bold font-headline">{HEADINGS[kind] || (multi ? 'Select All Correct Options' : 'Select the Correct Option')}</h2>
        {kind === 'choice' && (
          <div className="space-y-3">
            {choices.map((c) => (
              <Choice key={c.label} option={c} selected={picked.includes(c.label)} correct={correctLabels(q).includes(c.label)} revealed={revealed} marked={hasKey(q)} onClick={() => pick(c.label)} />
            ))}
          </div>
        )}
        {kind === 'number' && (
          <form onSubmit={(e) => { e.preventDefault(); check(); }}>
            <input aria-label="Numerical answer" inputMode="decimal" value={input} disabled={revealed} onFocus={early} onChange={(e) => setInput(e.target.value)} placeholder="Enter numerical answer" className={FIELD} />
          </form>
        )}
        {checked && <p className="text-xs text-on-surface-variant">Time: {duration(time.current)}{!review && <button type="button" onClick={again} className="ml-3 text-primary underline min-h-10">Try again</button>}</p>}
        {state && state !== 'busy' && <p role="alert" className="text-sm text-tertiary">{state}</p>}
        {revealed ? <Result q={q} result={result} /> : (
          <Button onClick={check} disabled={!ready || state === 'busy'} className="w-full justify-center py-3"><Icon name="check_circle" />Check Answer</Button>
        )}
        </>}
      </section>
    </div>
  );
}

export default function Solve() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { bookmarks, review } = useProgress();
  const [compare, setCompare] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [tools, setTools] = useState(false);
  const closeReport = useCallback(() => setReporting(false), []);

  const key = listKey(params);
  const query = key && `?${key}`;
  const question = useLoad(() => getQuestion(id), id);
  const list = useLoad(() => getFrozenList(params, id), key);
  const ids = list.data || [];
  const index = ids.indexOf(id);
  const previous = ids[index - 1];
  const next = index < 0 ? undefined : ids[index + 1];
  const go = (target) => target && navigate(`/solve/${target}${query}`, { replace: true });
  const back = new URLSearchParams(key);
  if (index >= PER_PAGE) back.set('page', Math.floor(index / PER_PAGE) + 1);
  const q = question.data;
  const comparable = Boolean(q?.screenshot && !q.showOriginal); // only when the server has COMPARE_PDF=1

  useEffect(() => { // have the next one ready, so moving on feels instant
    if (q && next) { prepare(next); if (review) getAnswer(next).catch(() => {}); }
  }, [q, next, review]);
  useEffect(() => { if (q) document.title = `${q.number} ${q.topic} | AimGate`; }, [q]);
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  useEffect(() => { if (q) setLastOpened({ to: `/solve/${id}${query}`, title: `${q.topic} ${q.number}` }); }, [q, id, query]);
  useEffect(() => {
    const onKey = (e) => {
      if (reporting || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (e.key === 'ArrowLeft') go(previous);
      else if (e.key === 'ArrowRight') go(next);
      else if (e.key.toLowerCase() === 'p' && comparable) setCompare((c) => !c);
      else if (e.key.toLowerCase() === 'r') toggleReview();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const marked = bookmarks.includes(id);
  const swipe = useSwipe(() => go(next), () => go(previous));
  return (
    <div className="min-h-[100dvh] lg:h-screen bg-background flex flex-col">
      <header className="min-h-14 bg-surface-container-lowest border-b border-outline-variant/30 flex items-center px-2 sm:px-4 py-2 gap-1.5 sm:gap-2 sticky top-0 z-30 sm:flex-wrap lg:static">
        <Link to={params.get('test') ? `/tests/${params.get('test')}` : `/problems${back.size ? `?${back}` : ''}`} aria-label="Back to the list" className={buttonClass('ghost', 'sm', 'min-h-10 sm:min-h-0')}><Icon name="arrow_back" /><span className="hidden sm:inline">Back</span></Link>
        <span className="flex-1 text-xs text-on-surface-variant" data-position>{index >= 0 && `${index + 1} of ${ids.length}`}</span>
        <button type="button" aria-pressed={review} aria-label="Show answers" title="Always show the answer (R)" onClick={toggleReview} className={`${review ? SMALL_ON : SMALL} ${TOUCH}`}><Icon name="visibility" className="text-xl sm:text-sm" /><span className="hidden sm:inline">Show answers</span></button>
        {comparable && <button type="button" aria-pressed={compare} aria-label="Compare with PDF" title="Show the original from the PDF (P)" onClick={() => setCompare(!compare)} className={`${compare ? SMALL_ON : SMALL} ${TOUCH}`}><Icon name="picture_as_pdf" className="text-xl sm:text-sm" /><span className="hidden sm:inline">Compare with PDF</span></button>}
        <Link to={`/chat?question=${id}`} aria-label="Ask the tutor" title="Ask the tutor about this question" className={`${SMALL} ${TOUCH}`}><Icon name="chat" className="text-xl sm:text-sm" /><span className="hidden sm:inline">Ask the tutor</span></Link>
        <button type="button" aria-pressed={marked} disabled={!q} aria-label={marked ? 'Bookmarked' : 'Bookmark'} onClick={() => toggleBookmark(id)} className={`${marked ? SMALL_ON : SMALL} ${TOUCH}`}><Icon name={marked ? 'bookmark_added' : 'bookmark'} className="text-xl sm:hidden" /><span className="hidden sm:inline">{marked ? 'Bookmarked' : 'Bookmark'}</span></button>
        <button type="button" aria-expanded={tools} aria-label="Timer, note and more" onClick={() => setTools(!tools)} className={`${tools ? SMALL_ON : SMALL} ${TOUCH} sm:hidden`}><Icon name="tune" className="text-xl" /></button>
        <button type="button" disabled={!q} onClick={() => setReporting(true)} className={`${SMALL} hidden sm:inline-flex`}>Report</button>
        {q && <a href={q.url} target="_blank" rel="noopener noreferrer" className={`${SMALL} hidden sm:inline-flex`}><Icon name="open_in_new" className="text-sm" />View on GateOverflow</a>}
      </header>
      {q ? (
        <>
          <div key={`tools-${id}`} className={`bg-[#101010] border-b border-outline-variant/20 px-4 py-2 flex-wrap items-center gap-2 sm:flex ${tools ? 'flex' : 'hidden'}`}>
            <Timer icon="timer" label="3 minute timer" from={180} />
            <Timer icon="schedule" label="Stopwatch" autoStart />
            <Note id={id} />
            <div className="flex gap-2 basis-full sm:hidden">
              <button type="button" onClick={() => setReporting(true)} className={`${SMALL} min-h-10 flex-1 justify-center`}><Icon name="error" />Report</button>
              <a href={q.url} target="_blank" rel="noopener noreferrer" className={`${SMALL} min-h-10 flex-1 justify-center`}><Icon name="open_in_new" />View on GateOverflow</a>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex flex-col" {...swipe}>
            <Question key={id} q={q} compare={compare} review={review} blocked={reporting} />
          </div>
        </>
      ) : <div className="flex-1"><Waiting {...question} /></div>}
      <footer className="sticky bottom-0 bg-surface-container-lowest border-t border-outline-variant/20 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center gap-3">
        <Button variant="ghost" className="flex-1 md:flex-none justify-center min-h-11" disabled={!previous} onClick={() => go(previous)}><Icon name="arrow_back" />Previous</Button>
        <p className="flex-1 text-center text-xs text-outline hidden md:block">← → move · A–D choose · Enter check · R show answers</p>
        <Button variant="secondary" className="flex-1 md:flex-none justify-center min-h-11 md:ml-auto" disabled={!next} onClick={() => go(next)}>Next<Icon name="arrow_forward" /></Button>
      </footer>
      {reporting && q && <Report q={q} onClose={closeReport} />}
    </div>
  );
}
