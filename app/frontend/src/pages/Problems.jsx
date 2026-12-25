import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { freezeList, getIds, getSubjects, getSummaries, imageUrl, listKey, useLoad } from '../api.js';
import Layout from '../components/Layout.jsx';
import { Badge, Button, Icon, Modal, Waiting } from '../components/ui.jsx';
import { toggleBookmark, useProgress } from '../progress.js';

export const PER_PAGE = 50;
export const TYPE_NAMES = {
  mcq: 'MCQ', msq: 'MSQ', nat: 'NAT', descriptive: 'Descriptive',
  true_false: 'True / False', fill_in_the_blank: 'Fill in the blank', unspecified: 'Other',
};

function Select({ label, value, onChange, options, all }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-on-surface-variant uppercase tracking-widest mb-2">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full bg-surface-container text-sm rounded px-2 py-1.5 border border-outline-variant/30">
        {all && <option value="">{all}</option>}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

function Filters({ params, change, subjects }) {
  const get = (name) => params.get(name) || '';
  const subject = subjects.find((s) => s._id === get('subject'));
  const years = [...new Set((subject ? [subject] : subjects).flatMap((s) => s.years))].sort((a, b) => b - a);
  const select = (name) => ({ value: get(name), onChange: (v) => change({ [name]: v }) });
  const toggle = (name, label) => (
    <button
      key={name}
      type="button"
      aria-pressed={!!get(name)}
      onClick={() => change({ [name]: get(name) ? '' : '1' })}
      className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${get(name) ? 'border-primary bg-primary-container/15 text-primary' : 'border-outline-variant/30 bg-surface-container text-on-surface-variant hover:text-on-surface'}`}
    >
      {label}<Icon name={get(name) ? 'check_circle' : 'radio_button_unchecked'} className="text-sm" />
    </button>
  );
  return (
    <div className="space-y-5">
      <Select label="Subject" all="All Subjects" options={subjects.map((s) => [s._id, s.name])} value={get('subject')} onChange={(v) => change({ subject: v, topic: '' })} />
      {subject && <Select label="Topic" all="All Topics" options={subject.topics.map((t) => [t.name, `${t.name} (${t.count})`])} {...select('topic')} />}
      <Select label="Year" all="All Years" options={years.map((y) => [String(y), y])} {...select('year')} />
      <div className="grid grid-cols-2 gap-2">
        <Select label="Marks" all="All" options={[['1', '1'], ['2', '2']]} {...select('marks')} />
        <Select label="Type" all="All" options={Object.entries(TYPE_NAMES)} {...select('type')} />
      </div>
      <Select label="Sort" options={[['', 'Newest first'], ['oldest', 'Oldest first']]} {...select('sort')} />
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-widest mb-2">Show only</p>
        {toggle('bookmarked', 'Bookmarked')}
        {toggle('unattempted', 'Unattempted')}
        {toggle('incorrect', 'Previously incorrect')}
        {toggle('revise', 'Due for revision')}
        {toggle('noted', 'With my notes')}
        {toggle('noAnswer', 'Missing answer key')}
      </div>
    </div>
  );
}

function Row({ q, index, to, onOpen, attempt, bookmarked }) {
  const [status, variant] = !attempt ? ['Unseen', 'default']
    : attempt.correct === null ? ['Done', 'medium'] : attempt.correct ? ['Solved', 'primary'] : ['Unsolved', 'hard'];
  return (
    <div className="relative flex items-start gap-3 sm:gap-4 px-4 py-3 border-b border-outline-variant/10 hover:bg-surface-container-high/50 transition-colors group">
      <span className="text-xs text-outline w-8 text-right shrink-0 mt-0.5">{index}</span>
      <div className="flex-1 min-w-0">
        {/* after:inset-0 makes the whole row clickable while staying a normal link */}
        <Link to={to} onClick={onOpen} className="block text-sm truncate group-hover:text-primary transition-colors after:absolute after:inset-0">
          {q.topic} <span className="text-xs text-outline">{q.number}</span>
        </Link>
        <p className="mt-1 text-xs text-on-surface-variant leading-5 line-clamp-2">{q.preview}</p>
        {q.thumbnail && <img src={imageUrl(q.thumbnail)} alt="" loading="lazy" className="mt-2 h-16 w-24 object-contain rounded bg-white p-1" />}
        <div className="flex items-center gap-2 mt-2 flex-wrap">
          <Badge variant={variant}>{status}</Badge>
          {q.tags.filter((t) => t !== q.subject && !/^\d|gate|mark|set/.test(t)).slice(0, 2).map((t) => <Badge key={t}>{t}</Badge>)}
        </div>
      </div>
      <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 sm:gap-3 shrink-0">
        <button type="button" aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark'} onClick={() => toggleBookmark(q._id)} className={`relative z-10 p-1 text-xl hover:text-primary ${bookmarked ? 'text-primary' : 'text-outline'}`}>
          <Icon name={bookmarked ? 'bookmark_added' : 'bookmark'} />
        </button>
        {q.marks && <Badge variant={q.marks === 1 ? 'primary' : 'medium'}>{q.marks} Mark{q.marks > 1 && 's'}</Badge>}
        <span className="text-xs text-on-surface-variant w-10 text-right">{q.exam.year}</span>
      </div>
    </div>
  );
}

export default function Problems() {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const { attempts, bookmarks } = useProgress();
  const [showFilters, setShowFilters] = useState(false);
  const closeFilters = useCallback(() => setShowFilters(false), []);
  const [query, setQuery] = useState(params.get('q') || '');
  const searchBox = useRef(null);
  const scroller = useRef(null);

  const key = listKey(params);
  const active = ['subject', 'topic', 'year', 'marks', 'type', 'sort', 'bookmarked', 'unattempted', 'incorrect', 'revise', 'noted', 'noAnswer'].filter((n) => params.get(n)).length;
  const subjects = useLoad(getSubjects, 'subjects');
  // Removing a bookmark while viewing bookmarks should drop the row, so progress is part of the key there.
  const list = useLoad(() => getIds(params), key + (params.get('bookmarked') ? `#${bookmarks.length}` : ''));
  const ids = list.data || [];
  const pages = Math.max(1, Math.ceil(ids.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.get('page'))) || 1));
  const shown = ids.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const rows = useLoad(() => getSummaries(shown), shown.join());

  useEffect(() => { if (state?.focus) searchBox.current.focus(); }, [state?.focus]);
  useEffect(() => { setQuery(params.get('q') || ''); }, [params.get('q')]);
  useEffect(() => { scroller.current.scrollTop = 0; }, [key, page]);

  function change(values) {
    const next = new URLSearchParams(params);
    next.delete('page');
    Object.entries(values).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  }
  const filters = subjects.data && <Filters params={params} change={change} subjects={subjects.data} />;
  const waiting = !list.data ? list : !rows.data ? rows : null;

  return (
    <Layout title="Problems">
      <div className="flex h-[calc(100dvh-3.5rem-var(--bottom-bar))]">
        <aside className="w-64 shrink-0 bg-surface-container-lowest border-r border-outline-variant/20 overflow-y-auto p-4 hidden lg:block">{filters}</aside>
        <div className="flex-1 flex flex-col min-w-0">
          <div className="bg-surface-container-lowest/80 border-b border-outline-variant/20 px-4 py-3">
            <form onSubmit={(e) => { e.preventDefault(); change({ q: query.trim() }); }} className="flex items-center gap-2 sm:gap-3">
              <div className="flex-1 min-w-0 flex items-center gap-2 bg-surface-container px-3 py-2 rounded-lg border border-outline-variant/30 focus-within:border-primary/50">
                <Icon name="search" className="text-outline" />
                <input id="question-search" ref={searchBox} aria-label="Search questions" placeholder="Search questions by topic or keyword..." value={query} onChange={(e) => setQuery(e.target.value)} className="flex-1 min-w-0 bg-transparent text-sm placeholder-outline outline-none" />
              </div>
              <Button variant="secondary" size="sm" className="lg:hidden min-h-10" aria-label={active ? `Filters, ${active} active` : 'Filters'} aria-expanded={showFilters} onClick={() => setShowFilters(true)}><Icon name="tune" /><span className="hidden sm:inline">Filters</span>{active > 0 && <span className="text-primary">{active}</span>}</Button>
              <Button type="submit" size="sm" className="hidden sm:inline-flex">Search</Button>
              {key && <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => setParams({})}><Icon name="close" />Clear</Button>}
            </form>
            <p className="text-xs text-on-surface-variant mt-2" aria-live="polite">
              {list.data ? `${ids.length.toLocaleString()} question${ids.length === 1 ? '' : 's'} found` : list.error ? '' : 'Searching...'}
            </p>
          </div>
          <div ref={scroller} className="flex-1 overflow-y-auto">
            {waiting ? <Waiting {...waiting} /> : ids.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-3">
                <Icon name="search_off" className="text-4xl text-outline" />
                <p className="text-on-surface-variant text-sm">No questions found. Try adjusting filters.</p>
              </div>
            ) : rows.data.map((q, i) => (
              <Row
                key={q._id}
                q={q}
                index={(page - 1) * PER_PAGE + i + 1}
                to={`/solve/${q._id}${key && `?${key}`}`}
                onOpen={() => freezeList(key, ids)}
                attempt={attempts[q._id]}
                bookmarked={bookmarks.includes(q._id)}
              />
            ))}
          </div>
          {pages > 1 && (
            <div className="border-t border-outline-variant/20 px-4 py-3 flex items-center justify-between bg-surface-container-lowest/50">
              {[['Previous', -1], ['Next', 1]].map(([label, step]) => (
                <Button
                  key={label}
                  variant="secondary"
                  size="sm"
                  className={step > 0 ? 'order-3' : ''}
                  disabled={page + step < 1 || page + step > pages}
                  onClick={() => { const next = new URLSearchParams(params); next.set('page', page + step); setParams(next); }}
                >
                  {step < 0 && <Icon name="arrow_back" />}{label}{step > 0 && <Icon name="arrow_forward" />}
                </Button>
              ))}
              <span className="order-2 text-sm text-on-surface-variant">Page {page} of {pages}</span>
            </div>
          )}
        </div>
      </div>
      {showFilters && (
        <Modal title="Filters" sheet onClose={closeFilters}>
          {filters}
          <div className="sticky -bottom-5 -mx-5 -mb-5 mt-5 px-5 py-3 flex gap-2 bg-surface-container border-t border-outline-variant/20">
            <Button variant="ghost" disabled={!key} onClick={() => setParams({})}>Clear all</Button>
            <Button className="flex-1 justify-center" onClick={closeFilters}>{list.data ? `Show ${ids.length.toLocaleString()} question${ids.length === 1 ? '' : 's'}` : 'Searching...'}</Button>
          </div>
        </Modal>
      )}
    </Layout>
  );
}
