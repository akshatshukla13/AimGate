import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getCatalog, getSubjects, useLoad } from '../api.js';
import { saveDraft } from '../chats.js';
import { startPlan } from '../exam.js';
import { savePlan, useProgress } from '../progress.js';
import TestEditor, { testLine } from './TestEditor.jsx';
import { Badge, Button, buttonClass, Icon } from './ui.jsx';

const tidy = (t) => ({ ...t, name: t.name.trim() || 'Practice test', minutes: t.minutes || 1 });

/** A test the tutor suggests. It reaches the Tests page only when the student presses Publish. */
export default function DraftCard({ chat, draft, older }) {
  const navigate = useNavigate();
  const plan = useProgress().plans.find((p) => p.id === draft.id);
  const catalog = useLoad(getCatalog, 'catalog');
  const subjects = useLoad(getSubjects, 'subjects');
  const [test, setTest] = useState(plan ? { ...draft, ...plan } : draft);
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waiting = useRef(null);

  useEffect(() => { if (plan && !changed) setTest({ ...draft, ...plan }); }, [plan?.name, plan?.minutes, plan?.negative, plan?.items]);
  const keep = async () => {
    const next = waiting.current?.next;
    clearTimeout(waiting.current?.timer);
    waiting.current = null;
    if (next) try { await saveDraft(chat, { ...tidy(next), published: false }); setError(''); } catch (e) { setError(`Not saved: ${e.message}`); }
  };
  useEffect(() => () => { keep(); }, []);
  function change(values) {
    const next = { ...test, ...values };
    setTest(next);
    setChanged(true);
    if (plan) return; // a published test changes only when the student says so
    clearTimeout(waiting.current?.timer);
    waiting.current = { next, timer: setTimeout(keep, 700) };
  }
  async function publish() {
    clearTimeout(waiting.current?.timer);
    waiting.current = null;
    setBusy(true); setError('');
    try {
      const saved = await saveDraft(chat, { ...tidy(test), published: true });
      savePlan(draft.id, { ...saved, reason: draft.reason, created: plan?.created });
      setTest({ ...test, ...saved }); setChanged(false); setEditing(false);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  const topics = catalog.data && subjects.data ? (() => {
    const info = new Map(catalog.data.map((q) => [q.id, q]));
    const count = new Map();
    test.items.forEach((i) => { const q = info.get(i.q); if (q) count.set(q.topic, (count.get(q.topic) || 0) + 1); });
    return [...count].sort((a, b) => b[1] - a[1]);
  })() : [];
  const update = plan && changed;
  return (
    <section aria-label={`Test: ${test.name}`} data-draft={draft.id} className={`my-3 rounded-2xl border bg-surface-container p-4 ${plan ? 'border-primary/40' : 'border-outline-variant/30'} ${older && !plan && !editing ? 'opacity-70' : ''}`}>
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 shrink-0 rounded-xl bg-primary-container/20 text-primary flex items-center justify-center"><Icon name="assignment" className="text-xl" /></span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold font-headline break-words">{test.name}</p>
          <p className="text-xs text-on-surface-variant mt-0.5" data-draft-line>{testLine(test)}</p>
        </div>
        <Badge variant={plan ? 'primary' : 'default'}>{plan ? 'Published' : older ? 'Earlier draft' : 'Draft'}</Badge>
      </div>
      {!editing && topics.length > 0 && <div className="flex flex-wrap gap-1.5 mt-3">{topics.slice(0, 6).map(([t, n]) => <span key={t} className="text-xs px-2 py-1 rounded-full bg-surface-container-high text-on-surface-variant">{t} · {n}</span>)}{topics.length > 6 && <span className="text-xs px-2 py-1 text-on-surface-variant">+{topics.length - 6} more</span>}</div>}
      {editing && <div className="mt-4"><TestEditor value={test} onChange={change} /></div>}
      {error && <p role="alert" className="text-sm text-tertiary mt-3">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        {(!plan || update) && <Button size="sm" className="min-h-10" disabled={busy} onClick={publish}><Icon name="publish" />{busy ? 'Saving...' : update ? 'Update test' : 'Publish'}</Button>}
        {plan && !update && <Button size="sm" className="min-h-10" onClick={() => catalog.data && startPlan(plan, catalog.data) && navigate('/test')}><Icon name="play_arrow" />Start</Button>}
        <Button variant="secondary" size="sm" className="min-h-10" aria-expanded={editing} onClick={() => setEditing(!editing)}><Icon name={editing ? 'check_circle' : 'edit'} />{editing ? 'Done' : 'Review and edit'}</Button>
        {plan && <Link to="/tests" className={buttonClass('ghost', 'sm', 'min-h-10')}>Open in Tests<Icon name="arrow_forward" /></Link>}
      </div>
      {!plan && <p className="text-xs text-outline mt-2">Past-year questions only. Publishing adds it to your Tests page.</p>}
    </section>
  );
}
