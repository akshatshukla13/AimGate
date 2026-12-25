import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getCatalog, getSubjects, useLoad } from '../api.js';
import Covered from '../components/Covered.jsx';
import Layout from '../components/Layout.jsx';
import { buttonClass, Card, Icon, Waiting } from '../components/ui.jsx';
import { useProgress } from '../progress.js';
import { breakdown } from '../records.js';
import { groupSubjects, iconOf, nextUp, shortName } from '../subjects.js';

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const listOf = (filters) => `/problems?${new URLSearchParams(filters)}`;
const EMPTY = { total: 0, done: 0, marked: 0, right: 0, accuracy: null };

/** Opens the next question straight away, inside the list it belongs to. */
function startLink(catalog, attempts, filters) {
  const mine = catalog.filter((q) => q.subject === filters.subject && (!filters.topic || q.topic === filters.topic));
  const q = nextUp(mine, attempts);
  if (!q) return listOf(filters);
  return `/solve/${q.id}?${new URLSearchParams(attempts[q.id] ? filters : { ...filters, unattempted: 1 })}`;
}

function Find({ value, onChange, placeholder }) {
  return (
    <label className="flex items-center gap-2 bg-surface-container px-3 min-h-11 rounded-xl border border-outline-variant/30 focus-within:border-primary/60">
      <Icon name="search" className="text-lg text-outline" />
      <input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="flex-1 min-w-0 bg-transparent text-sm placeholder-outline outline-none" />
    </label>
  );
}

function SubjectCard({ subject: s, stats }) {
  return (
    <Link to={`/practice?subject=${s._id}`} data-subject={s._id} className="group flex flex-col gap-3 bg-surface-container border border-outline-variant/20 rounded-xl p-4 hover:border-primary/40 hover:bg-surface-container-high transition-colors">
      <span className="flex items-center gap-3">
        <span className="w-10 h-10 shrink-0 rounded-lg bg-primary-container/15 flex items-center justify-center"><Icon name={iconOf(s._id)} className="text-xl text-primary" /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold font-headline text-sm leading-snug">{shortName(s.name)}</span>
          <span className="block text-xs text-on-surface-variant mt-0.5">{plural(s.count, 'question')} · {plural(s.topics.length, 'topic')}</span>
        </span>
        <Icon name="chevron_right" className="text-lg text-outline group-hover:text-primary" />
      </span>
      <span className="mt-auto">
        <Covered {...stats} className="h-1.5" />
        <span className="flex justify-between gap-2 text-xs text-on-surface-variant mt-2 tabular-nums">
          <span>{stats.done ? `${stats.done.toLocaleString()} done` : 'Not started'}</span>
          {stats.accuracy !== null && <span>{stats.accuracy}% right</span>}
        </span>
      </span>
    </Link>
  );
}

function TopicRow({ topic: t, where, start }) {
  const complete = t.total > 0 && t.done >= t.total;
  return (
    <li data-topic={t.topic} className="flex items-center gap-3 sm:gap-5 px-4 py-3 border-t border-outline-variant/15 first:border-t-0 hover:bg-surface-container-high/60 transition-colors">
      <Link to={listOf({ subject: t.subject, topic: t.topic })} className="flex-1 min-w-0 group sm:flex sm:items-center sm:gap-5">
        <span className="block sm:flex-1 min-w-0">
          <span className="block text-sm font-medium group-hover:text-primary break-words">{t.topic}</span>
          {where && <span className="block text-xs text-on-surface-variant truncate">{where}</span>}
        </span>
        <span className="block mt-2 sm:mt-0 sm:w-48 shrink-0">
          <Covered {...t} className="h-1.5" />
          <span className="flex justify-between gap-2 text-xs text-on-surface-variant mt-1.5 tabular-nums"><span>{t.done} of {t.total} done</span>{t.accuracy !== null && <span>{t.accuracy}% right</span>}</span>
        </span>
      </Link>
      <Link to={start} aria-label={`${complete ? 'Practise again' : t.done ? 'Continue' : 'Start'}: ${t.topic}`} className={buttonClass('secondary', 'sm', 'min-h-10 min-w-10 sm:w-28 justify-center')}>
        <Icon name={complete ? 'replay' : 'play_arrow'} className="text-lg" /><span className="hidden sm:inline">{complete ? 'Again' : t.done ? 'Continue' : 'Start'}</span>
      </Link>
    </li>
  );
}

const ORDERS = {
  most: ['Most asked', (a, b) => b.total - a.total || a.topic.localeCompare(b.topic)],
  name: ['A to Z', (a, b) => a.topic.localeCompare(b.topic)],
  weak: ['Weakest first', (a, b) => (a.accuracy ?? 101) - (b.accuracy ?? 101) || b.total - a.total],
};

function Subject({ subject: s, stats, topics, catalog, attempts }) {
  const [find, setFind] = useState('');
  const [order, setOrder] = useState('most');
  const wrong = catalog.filter((q) => q.subject === s._id && attempts[q.id]?.correct === false).length;
  const mine = topics.filter((t) => t.subject === s._id);
  const shown = mine.filter((t) => t.topic.toLowerCase().includes(find.trim().toLowerCase())).sort(ORDERS[order][1]);
  return (
    <>
      <Link to="/practice" className="inline-flex items-center gap-1.5 min-h-10 text-sm text-on-surface-variant hover:text-on-surface"><Icon name="arrow_back" />All subjects</Link>
      <Card className="p-5 mt-1 mb-6">
        <div className="flex items-center gap-4">
          <span className="w-12 h-12 shrink-0 rounded-xl bg-primary-container/15 flex items-center justify-center"><Icon name={iconOf(s._id)} className="text-2xl text-primary" /></span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold font-headline leading-tight">{s.name}</h1>
            <p className="text-sm text-on-surface-variant mt-1">{plural(s.count, 'question')} · {plural(s.topics.length, 'topic')}</p>
          </div>
        </div>
        <div className="mt-5">
          <Covered {...stats} />
          <p className="flex flex-wrap justify-between gap-x-4 text-xs text-on-surface-variant mt-2 tabular-nums">
            <span>{stats.done.toLocaleString()} of {stats.total.toLocaleString()} done</span>
            {stats.marked > 0 && <span>{stats.right} of {stats.marked} marked answers right ({stats.accuracy}%)</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 mt-5">
          <Link to={startLink(catalog, attempts, { subject: s._id })} data-start className={buttonClass('primary', 'md', 'min-h-11 w-full sm:w-auto justify-center')}><Icon name="play_arrow" className="text-lg" />{stats.done >= stats.total ? 'Practise again' : stats.done ? 'Continue' : 'Start practising'}</Link>
          {wrong > 0 && <Link to={listOf({ subject: s._id, incorrect: 1 })} className={buttonClass('secondary', 'md', 'min-h-11 flex-1 sm:flex-none justify-center')}><Icon name="replay" />Retry {wrong} wrong</Link>}
          <Link to={listOf({ subject: s._id })} className={buttonClass('secondary', 'md', 'min-h-11 flex-1 sm:flex-none justify-center')}><Icon name="menu_book" />See all questions</Link>
        </div>
      </Card>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-3">
        <h2 className="font-semibold font-headline sm:flex-1">Topics</h2>
        <div role="group" aria-label="Order of the topics" className="flex gap-1 bg-surface-container-low p-1 rounded-lg self-start">
          {Object.entries(ORDERS).map(([key, [label]]) => <button key={key} type="button" aria-pressed={order === key} onClick={() => setOrder(key)} className={`text-xs px-3 min-h-9 rounded-md ${order === key ? 'bg-surface-container-highest text-on-surface font-medium' : 'text-on-surface-variant hover:text-on-surface'}`}>{label}</button>)}
        </div>
        {mine.length > 8 && <div className="sm:w-56"><Find value={find} onChange={setFind} placeholder="Find a topic" /></div>}
      </div>
      <Card className="overflow-hidden">
        {shown.length ? <ul>{shown.map((t) => <TopicRow key={t.topic} topic={t} start={startLink(catalog, attempts, { subject: s._id, topic: t.topic })} />)}</ul>
          : <p className="p-5 text-sm text-on-surface-variant">No topic called "{find.trim()}" here.</p>}
      </Card>
    </>
  );
}

function Overview({ subjects, stats, topics, catalog, attempts, lastOpened }) {
  const [find, setFind] = useState('');
  const word = find.trim().toLowerCase();
  const names = new Map(subjects.map((s) => [s._id, s.name]));
  const foundSubjects = word ? subjects.filter((s) => s.name.toLowerCase().includes(word)) : [];
  const foundTopics = word ? topics.filter((t) => t.topic.toLowerCase().includes(word)).sort(ORDERS.most[1]).slice(0, 30) : [];
  const grid = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4';
  const card = (s) => <SubjectCard key={s._id} subject={s} stats={stats.get(s._id) || EMPTY} />;
  return (
    <>
      <h1 className="text-2xl font-bold font-headline mb-1">Practice by subject</h1>
      <p className="text-on-surface-variant text-sm mb-5">Open a subject to see its topics and how far you are in each.</p>
      <div className="flex flex-col sm:flex-row gap-3 mb-8">
        <div className="flex-1"><Find value={find} onChange={setFind} placeholder="Find a subject or topic, like B Tree" /></div>
        {lastOpened && <Link to={lastOpened.to} className={buttonClass('primary', 'md', 'min-h-11 justify-center min-w-0 sm:max-w-xs')}><Icon name="play_circle" className="text-lg" /><span className="truncate">Continue: {lastOpened.title}</span></Link>}
      </div>
      {word ? (
        <div className="space-y-6">
          {foundSubjects.length > 0 && <div className={grid}>{foundSubjects.map(card)}</div>}
          {foundTopics.length > 0 && <Card className="overflow-hidden"><ul>{foundTopics.map((t) => <TopicRow key={`${t.subject}|${t.topic}`} topic={t} where={names.get(t.subject)} start={startLink(catalog, attempts, { subject: t.subject, topic: t.topic })} />)}</ul></Card>}
          {!foundSubjects.length && !foundTopics.length && <p className="text-sm text-on-surface-variant">Nothing called "{find.trim()}". <Link to={listOf({ q: find.trim() })} className="text-primary underline">Search inside the questions</Link></p>}
        </div>
      ) : (
        <div className="space-y-8">
          {groupSubjects(subjects).map((g) => (
            <section key={g.name}>
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <h2 className="font-semibold font-headline">{g.name}</h2>
                <span className="text-xs text-on-surface-variant tabular-nums">{plural(g.subjects.reduce((n, s) => n + s.count, 0), 'question')}</span>
              </div>
              <div className={grid}>{g.subjects.map(card)}</div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export default function Practice() {
  const subjects = useLoad(getSubjects, 'subjects');
  const catalog = useLoad(getCatalog, 'catalog');
  const { attempts, lastOpened } = useProgress();
  const id = useSearchParams()[0].get('subject');
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  if (!subjects.data || !catalog.data) return <Layout title="Practice"><Waiting {...(subjects.data ? catalog : subjects)} /></Layout>;

  const { subjects: rows, topics } = breakdown(catalog.data, attempts);
  const stats = new Map(rows.map((r) => [r.subject, r]));
  const open = subjects.data.find((s) => s._id === id);
  const shared = { stats, topics, catalog: catalog.data, attempts };
  return (
    <Layout title="Practice">
      <div className="p-4 sm:p-6 max-w-6xl mx-auto">
        {open ? <Subject key={id} {...shared} subject={open} stats={stats.get(id) || EMPTY} /> : <Overview {...shared} subjects={subjects.data} lastOpened={lastOpened} />}
      </div>
    </Layout>
  );
}
