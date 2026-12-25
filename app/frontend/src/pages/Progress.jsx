import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getCatalog, getSubjects, useLoad } from '../api.js';
import Covered from '../components/Covered.jsx';
import Layout from '../components/Layout.jsx';
import { buttonClass, Card, Icon, Waiting } from '../components/ui.jsx';
import { useProgress } from '../progress.js';
import { bestStreak, breakdown, duration, lastDays, revisionPlan, totals, weakTopics } from '../records.js';
import { dayKey, streak } from '../streak.js';
import { iconOf } from '../subjects.js';
import { DEFAULT_GOAL } from './Account.jsx';

const WEEKS = 52;
const STEPS = ['#262a27', '#1f5a35', '#2b8449', '#40b364', '#7cfc9b']; // one green, dark (none) to light (most)
const level = (n) => (n === 0 ? 0 : n < 5 ? 1 : n < 15 ? 2 : n < 30 ? 3 : 4);

function Calendar({ perDay }) {
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const start = new Date(today); start.setDate(start.getDate() - ((today.getDay() + 6) % 7) - (WEEKS - 1) * 7);
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; }).filter((d) => d <= today);
  const describe = (d) => { const x = perDay[dayKey(d)]; return `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: ${x ? `${x.done} answered, ${x.right} of ${x.marked} right, ${duration(x.ms)}` : 'nothing yet'}`; };
  const [text, setText] = useState(describe(today));
  return (
    <div>
      <div className="overflow-x-auto pb-1" dir="rtl">
        <div dir="ltr" role="img" aria-label={`Questions answered per day over ${WEEKS} weeks`} className="grid grid-flow-col gap-[3px] w-max" style={{ gridTemplateRows: 'repeat(7, 14px)' }}>
          {days.map((d) => <span key={dayKey(d)} data-day={dayKey(d)} onMouseEnter={() => setText(describe(d))} onClick={() => setText(describe(d))} className="w-3.5 h-3.5 rounded-[3px] hover:ring-2 hover:ring-on-surface" style={{ background: STEPS[level(perDay[dayKey(d)]?.done || 0)] }} />)}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-on-surface-variant">
        <span aria-live="polite">{text}</span>
        <span className="flex items-center gap-1">0{STEPS.map((c) => <span key={c} className="w-3 h-3 rounded-[3px]" style={{ background: c }} />)}30+</span>
      </div>
    </div>
  );
}

const nice = (n) => { const step = n <= 20 ? 5 : n <= 50 ? 10 : n <= 100 ? 25 : 50; return Math.ceil(n / step) * step; };

/** Questions per day as bars, with the daily goal as a line. */
function Bars({ days, goal }) {
  const top = nice(Math.max(goal, ...days.map((d) => d.done)) * 1.05);
  const describe = (d) => `${d.date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.done ? `${d.done} answered, ${d.right} of ${d.marked} right, ${duration(d.ms)}` : 'nothing'}`;
  const [at, setAt] = useState(days.length - 1);
  const few = days.length <= 7;
  return (
    <div>
      <div className="flex gap-2">
        <div aria-hidden="true" className="relative w-7 h-44 text-[11px] text-on-surface-variant tabular-nums">
          {[top, top / 2, 0].map((n) => <span key={n} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(n / top) * 100}%` }}>{Math.round(n)}</span>)}
        </div>
        <div className="flex-1 min-w-0">
          <div role="group" aria-label={`Questions answered per day, last ${days.length} days`} className="relative h-44 flex items-stretch border-b border-outline-variant" onMouseLeave={() => setAt(days.length - 1)}>
            {[0.5, 1].map((y) => <span key={y} aria-hidden="true" className="absolute inset-x-0 border-t border-outline-variant/25" style={{ bottom: `${y * 100}%` }} />)}
            {days.map((d, i) => (
              <button key={dayKey(d.date)} type="button" data-bar={d.done} aria-label={describe(d)} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)} className="relative flex-1 min-w-0 flex flex-col justify-end items-center px-px">
                {few && d.done > 0 && <span className="relative z-10 text-xs leading-4 px-1 rounded bg-surface-container tabular-nums text-on-surface mb-0.5">{d.done}</span>}
                <span className={`block w-full max-w-7 rounded-t bg-primary-container ${at === i ? 'brightness-125' : ''}`} style={{ height: `${(d.done / top) * 100}%`, minHeight: d.done ? 3 : 0 }} />
              </button>
            ))}
            <span aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-on-surface-variant/60 pointer-events-none" style={{ bottom: `${(goal / top) * 100}%` }} />
          </div>
          <div aria-hidden="true" className="flex mt-1.5 text-[11px] text-on-surface-variant">
            {days.map((d, i) => <span key={dayKey(d.date)} className="flex-1 min-w-0 text-center whitespace-nowrap overflow-visible">{few ? d.date.toLocaleDateString([], { weekday: 'short' }) : (days.length - 1 - i) % 7 === 0 ? <span className="inline-block -mx-4">{d.date.toLocaleDateString([], { day: 'numeric', month: 'short' })}</span> : ''}</span>)}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-3 text-xs text-on-surface-variant">
        <span aria-live="polite">{describe(days[Math.min(at, days.length - 1)])}</span>
        <span className="flex items-center gap-2"><span className="w-5 border-t border-dashed border-on-surface-variant" />Daily goal: {goal}. <Link to="/account" className="text-primary underline">Change</Link></span>
      </div>
    </div>
  );
}

const RANGES = [['7', '7 days'], ['30', '30 days'], ['year', 'Year']];
function Tabs({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 bg-surface-container-low p-1 rounded-lg">
      {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={`text-xs px-3 min-h-9 rounded-md whitespace-nowrap ${value === key ? 'bg-surface-container-highest text-on-surface font-medium' : 'text-on-surface-variant hover:text-on-surface'}`}>{text}</button>)}
    </div>
  );
}

const Tile = ({ label, value, note, children }) => (
  <Card className="p-4 flex flex-col">
    <p className="text-xs text-on-surface-variant">{label}</p>
    <p className="text-2xl font-bold font-headline mt-1">{value}</p>
    {children}
    <p className="text-xs text-on-surface-variant mt-auto pt-1.5">{note}</p>
  </Card>
);

const ORDERS = {
  done: ['Most done', (a, b) => b.done - a.done],
  weak: ['Weakest', (a, b) => (a.accuracy ?? 101) - (b.accuracy ?? 101) || b.done - a.done],
};
function Subjects({ rows, names }) {
  const [order, setOrder] = useState('done');
  const [all, setAll] = useState(false);
  const by = (a, b) => ORDERS[order][1](a, b) || names.get(a.subject).localeCompare(names.get(b.subject));
  const started = rows.filter((s) => s.done).sort(by);
  const rest = rows.filter((s) => !s.done).sort(by);
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h2 className="font-semibold font-headline">By subject</h2>
        {started.length > 1 && <Tabs label="Order of the subjects" options={Object.entries(ORDERS).map(([k, [t]]) => [k, t])} value={order} onChange={setOrder} />}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-on-surface-variant mb-2">
        <span className="flex items-center gap-1.5"><span className="w-3 h-2 rounded-full bg-primary-container" />Right</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-2 rounded-full bg-[#6b776a]" />Done, but wrong or not marked</span>
      </p>
      <ul className="grid grid-cols-1 lg:grid-cols-2 lg:gap-x-8">
        {[...started, ...(all ? rest : [])].map((s) => (
          <li key={s.subject} className="border-t border-outline-variant/15">
            <Link to={`/practice?subject=${s.subject}`} data-row={s.subject} className="group flex items-center gap-3 py-3">
              <Icon name={iconOf(s.subject)} className="text-xl text-on-surface-variant group-hover:text-primary" />
              <span className="flex-1 min-w-0">
                <span className="flex justify-between gap-3 text-sm"><span className="min-w-0 break-words group-hover:text-primary">{names.get(s.subject)}</span><span className="tabular-nums whitespace-nowrap">{s.accuracy === null ? <span className="text-on-surface-variant">{s.done ? 'Not marked' : 'Not started'}</span> : `${s.accuracy}% right`}</span></span>
                <Covered {...s} className="h-2 mt-2" />
                <span className="block text-xs text-on-surface-variant mt-1.5 tabular-nums">{s.done} of {s.total} done</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {rest.length > 0 && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="text-sm text-primary min-h-10 mt-1">{all ? 'Hide subjects not started' : `Show ${rest.length} subject${rest.length === 1 ? '' : 's'} not started`}</button>}
    </Card>
  );
}

export default function Progress() {
  const p = useProgress();
  const [range, setRange] = useState('7');
  const catalog = useLoad(getCatalog, 'catalog');
  const subjects = useLoad(getSubjects, 'subjects');
  if (!catalog.data || !subjects.data) return <Layout title="Progress"><Waiting {...(catalog.data ? subjects : catalog)} /></Layout>;

  if (!p.log.length && !p.tests.length) {
    return (
      <Layout title="Progress">
        <div className="p-4 sm:p-6 max-w-lg mx-auto text-center py-16">
          <Icon name="bar_chart" className="text-5xl text-primary mx-auto" />
          <h1 className="text-2xl font-bold font-headline mt-4">Your progress starts here</h1>
          <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">Answer your first question and this page shows your accuracy, daily activity, weak topics and what to revise next.</p>
          <div className="flex flex-wrap justify-center gap-2 mt-6"><Link to="/practice" className={buttonClass('primary', 'md', 'min-h-11')}><Icon name="play_arrow" />Pick a subject</Link><Link to="/tests" className={buttonClass('secondary', 'md', 'min-h-11')}><Icon name="assignment" />Take a test</Link></div>
        </div>
      </Layout>
    );
  }

  const names = new Map(subjects.data.map((s) => [s._id, s.name]));
  const { subjects: rows, topics } = breakdown(catalog.data, p.attempts);
  const weak = weakTopics(topics);
  const info = new Map(catalog.data.map((q) => [q.id, q]));
  const recent = [...p.log].reverse().slice(0, 8);
  const scored = p.tests.filter((t) => t.max).slice(0, 6);
  const sum = (field) => rows.reduce((n, s) => n + s[field], 0);
  const [total, done, marked, right] = ['total', 'done', 'marked', 'right'].map(sum);
  const week = totals(lastDays(p.perDay, 7));
  const before = totals(lastDays(p.perDay, 7, Date.now(), 7));
  const plan = revisionPlan(p.attempts);
  const run = streak(p.days);
  const time = Object.values(p.perDay).reduce((n, d) => n + d.ms, 0);
  const row = 'flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-surface-container-high';

  return (
    <Layout title="Progress">
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4 sm:space-y-6">
        <div>
          <h1 className="text-2xl font-bold font-headline">Your progress</h1>
          <p className="text-sm text-on-surface-variant mt-1" data-week>{week.done ? `${week.done} question${week.done === 1 ? '' : 's'} in the last 7 days${before.done ? `, ${week.done === before.done ? 'the same as' : `${Math.abs(week.done - before.done)} ${week.done > before.done ? 'more' : 'fewer'} than`} the 7 days before` : ''}.` : 'Nothing in the last 7 days. A few questions today gets you going again.'}</p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Tile label="Questions done" value={done.toLocaleString()} note={`of ${total.toLocaleString()}`}><Covered total={total} done={done} right={right} className="h-1.5 mt-2" /></Tile>
          <Tile label="Accuracy" value={marked ? `${Math.round((right / marked) * 100)}%` : 'None yet'} note={week.accuracy === null ? `${right} of ${marked} right` : `${week.accuracy}% in the last 7 days`} />
          <Tile label="Study time" value={time ? duration(time) : 'None yet'} note={week.ms ? `${duration(week.ms)} in the last 7 days` : 'None in the last 7 days'} />
          <Tile label="Streak" value={`${run} day${run === 1 ? '' : 's'}`} note={`Your best: ${bestStreak(p.days)}`} />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          <Card className="p-5 lg:col-span-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h2 className="font-semibold font-headline">Questions per day</h2>
              <Tabs label="Period" options={RANGES} value={range} onChange={setRange} />
            </div>
            {range === 'year' ? <Calendar perDay={p.perDay} /> : <Bars key={range} days={lastDays(p.perDay, Number(range))} goal={p.settings.goal || DEFAULT_GOAL} />}
          </Card>
          <Card className="p-5 flex flex-col">
            <h2 className="font-semibold font-headline">Revision</h2>
            <p className="text-3xl font-bold font-headline mt-4" data-due={plan.today}>{plan.today}<span className="text-sm font-medium text-on-surface-variant"> due today</span></p>
            <dl className="text-sm mt-3 divide-y divide-outline-variant/15">
              {[['Tomorrow', plan.tomorrow], ['Rest of the week', plan.week]].map(([label, n]) => <div key={label} className="flex justify-between py-2"><dt className="text-on-surface-variant">{label}</dt><dd className="tabular-nums">{n}</dd></div>)}
            </dl>
            <p className="text-xs text-on-surface-variant mt-2 mb-4 leading-relaxed">Wrong answers come back the next day, then after 3, 7 and 21 days as you get them right.</p>
            {plan.today > 0 && <Link to="/problems?revise=1" className={buttonClass('primary', 'md', 'mt-auto min-h-11 justify-center')}><Icon name="replay" />Revise now</Link>}
          </Card>
        </div>
        <Card className="p-5">
          <h2 className="font-semibold font-headline">Topics to work on</h2>
          <p className="text-xs text-on-surface-variant mt-1 mb-3">Below 70% right, with at least 3 marked answers.</p>
          {weak.length === 0 ? <p className="text-sm text-on-surface-variant">{topics.some((t) => t.marked >= 3) ? 'No weak topics right now. Keep going!' : 'Answer 3 questions in a topic and it is checked here.'}</p> : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {weak.map((t) => (
                <Link key={t.subject + t.topic} to={`/problems?${new URLSearchParams({ subject: t.subject, topic: t.topic })}`} data-weak={t.topic} className="group block p-4 rounded-lg bg-surface-container-low border border-outline-variant/20 hover:border-primary/40">
                  <span className="flex justify-between gap-3"><span className="text-sm font-medium truncate group-hover:text-primary">{t.topic}</span><span className="text-sm font-semibold tabular-nums">{t.accuracy}%</span></span>
                  <span className="block text-xs text-on-surface-variant truncate mt-0.5">{names.get(t.subject)}</span>
                  <Covered total={t.marked} done={t.marked} right={t.right} className="h-1.5 mt-3" />
                  <span className="flex justify-between text-xs text-on-surface-variant mt-2"><span>{t.right} of {t.marked} right</span><span className="text-primary inline-flex items-center">Practise<Icon name="chevron_right" /></span></span>
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Subjects rows={rows} names={names} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          <Card className="p-5 min-w-0">
            <h2 className="font-semibold font-headline mb-3">Test scores</h2>
            {scored.length === 0 ? <p className="text-sm text-on-surface-variant">No tests yet. <Link to="/tests" className="text-primary underline">Take one</Link></p> : scored.map((t) => (
              <Link key={t.id} to={`/tests/${t.id}`} className="block py-2.5 px-2 -mx-2 rounded-lg hover:bg-surface-container-high">
                <span className="flex justify-between gap-3 text-sm"><span className="truncate">{t.name}</span><span className="tabular-nums whitespace-nowrap">{t.score} / {t.max}</span></span>
                <span className="block h-2 mt-2 rounded-full bg-surface-container-highest overflow-hidden"><span className="block h-full rounded-full bg-primary-container" style={{ width: `${Math.max(0, (t.score / t.max) * 100)}%` }} /></span>
                <span className="flex justify-between text-xs text-on-surface-variant mt-1.5 tabular-nums"><span>{new Date(t.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</span><span>{Math.round((t.score / t.max) * 100)}%</span></span>
              </Link>
            ))}
          </Card>
          <Card className="p-5 min-w-0">
            <h2 className="font-semibold font-headline mb-3">Recent answers</h2>
            {recent.map((e, i) => (
              <Link key={`${e.q}${e.at}${i}`} to={`/solve/${e.q}`} className={`${row} text-sm`}>
                <Icon name={e.c === null ? 'radio_button_unchecked' : e.c ? 'check_circle' : 'cancel'} className={`text-lg ${e.c === null ? 'text-outline' : e.c ? 'text-primary' : 'text-tertiary'}`} />
                <span className="flex-1 min-w-0"><span className="block truncate">{info.get(e.q)?.topic || e.q}<span className="sr-only">{e.c === null ? ', done' : e.c ? ', right' : ', wrong'}</span></span><span className="block text-xs text-on-surface-variant truncate">{names.get(e.s)}</span></span>
                <span className="text-xs text-on-surface-variant whitespace-nowrap">{e.ms ? `${duration(e.ms)} · ` : ''}{new Date(e.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>
              </Link>
            ))}
          </Card>
        </div>
      </div>
    </Layout>
  );
}
