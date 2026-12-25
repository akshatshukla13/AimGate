// What a student did, as small records { id, kind, at, value } (see backend/src/sync.js), and
// everything the pages show, worked out from them. No browser features here, so it is easy to test.
import { dayKey } from './streak.js';

const DAY = 864e5;
/** Days until a question that was once wrong comes back, after 0, 1, 2, 3 right answers in a row. */
export const GAPS = [1, 3, 7, 21];

/** Newest version of each record wins. */
export function merge(mine, theirs) {
  const out = { ...mine };
  theirs.forEach((r) => { if (!out[r.id] || r.at > out[r.id].at) out[r.id] = r; });
  return out;
}

const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const daysLater = (t, n) => { const d = new Date(startOfDay(t)); d.setDate(d.getDate() + n); return d.getTime(); };

export function derive(records) {
  const log = [];
  const out = { attempts: {}, bookmarks: [], notes: {}, tests: [], plans: [], settings: {}, perDay: {}, log };
  Object.values(records).forEach((r) => {
    if (r.kind === 'attempt') log.push({ ...r.value, at: r.at });
    else if (r.kind === 'bookmark') { if (r.value) out.bookmarks.push([r.at, r.id.slice(9)]); }
    else if (r.kind === 'note') { if (r.value) out.notes[r.id.slice(5)] = r.value; }
    else if (r.kind === 'setting') out.settings[r.id.slice(8)] = r.value;
    else if (r.kind === 'plan') { if (r.value) out.plans.push({ id: r.id.slice(5), ...r.value }); }
    else if (r.kind === 'test') out.tests.push({ id: r.id.slice(5), at: r.at, ...r.value });
  });
  out.bookmarks = out.bookmarks.sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  out.tests.sort((a, b) => b.at - a.at);
  out.plans.sort((a, b) => b.created - a.created);
  log.sort((a, b) => a.at - b.at);
  log.forEach((e) => {
    const day = dayKey(new Date(e.at));
    const d = out.perDay[day] ||= { done: 0, right: 0, marked: 0, ms: 0 };
    d.done += 1; d.ms += e.ms || 0;
    if (e.c !== null) d.marked += 1;
    if (e.c) d.right += 1;

    const a = out.attempts[e.q] ||= { subject: e.s, tries: 0, wrong: 0, ms: 0, step: null, due: null };
    a.tries += 1; a.correct = e.c; a.last = e.at; a.ms += e.ms || 0;
    if (e.c === false) { a.wrong += 1; a.step = 0; a.due = daysLater(e.at, GAPS[0]); }
    else if (e.c && a.step !== null && e.at >= a.due) { // answering again on the same day does not count as remembering
      a.step += 1;
      if (a.step < GAPS.length) a.due = daysLater(e.at, GAPS[a.step]); else { a.step = null; a.due = null; }
    }
  });
  out.days = [...new Set([...(out.settings.oldDays || []), ...Object.keys(out.perDay)])];
  return out;
}

export const isDue = (a, now = Date.now()) => Boolean(a?.due) && a.due <= now;
export const dueIds = (attempts, now) => Object.keys(attempts).filter((id) => isDue(attempts[id], now)).sort((a, b) => attempts[a].due - attempts[b].due);

/** Progress saved by the first version of the app, as records. */
export function fromOldFormat(old, makeId) {
  const days = [...(old.days || [])].sort();
  const at = days.length ? new Date(`${days.at(-1)}T12:00:00`).getTime() : 1;
  return [
    ...Object.entries(old.attempts || {}).map(([q, a]) => ({ id: `attempt:${makeId()}`, kind: 'attempt', at, value: { q, s: a.subject, c: a.correct, ms: 0 } })),
    ...(old.bookmarks || []).map((q, i) => ({ id: `bookmark:${q}`, kind: 'bookmark', at: at + i, value: true })),
    ...Object.entries(old.notes || {}).map(([q, value]) => ({ id: `note:${q}`, kind: 'note', at, value })),
    ...(days.length ? [{ id: 'setting:oldDays', kind: 'setting', at, value: days }] : []),
  ];
}

const percent = (a, b) => (b ? Math.round((a / b) * 100) : null);

/** Per subject and per topic: how much is done and how much of that is right. Uses each question's last answer. */
export function breakdown(catalog, attempts) {
  const subjects = new Map();
  const topics = new Map();
  const add = (map, key, base, a) => {
    if (!map.has(key)) map.set(key, { ...base, total: 0, done: 0, marked: 0, right: 0 });
    const s = map.get(key);
    s.total += 1;
    if (a) { s.done += 1; if (a.correct !== null) { s.marked += 1; if (a.correct) s.right += 1; } }
  };
  catalog.forEach((q) => {
    const a = attempts[q.id];
    add(subjects, q.subject, { subject: q.subject }, a);
    add(topics, `${q.subject}|${q.topic}`, { subject: q.subject, topic: q.topic }, a);
  });
  const finish = (map) => [...map.values()].map((s) => ({ ...s, accuracy: percent(s.right, s.marked) }));
  return { subjects: finish(subjects), topics: finish(topics) };
}

/** Topics with enough answers to judge, lowest accuracy first. */
export const weakTopics = (topics) => topics.filter((t) => t.marked >= 3 && t.accuracy < 70)
  .sort((a, b) => a.accuracy - b.accuracy || b.marked - a.marked).slice(0, 6);

/** Whole days from today to a yyyy-mm-dd date; null when there is none. */
export function daysUntil(date, now = Date.now()) {
  const t = /^\d{4}-\d\d-\d\d$/.test(date || '') ? new Date(`${date}T00:00:00`).getTime() : NaN;
  return Number.isNaN(t) ? null : Math.round((t - startOfDay(now)) / DAY);
}
export function duration(ms) {
  const m = Math.round(ms / 6e4);
  if (ms < 6e4) return `${Math.round(ms / 1000)}s`;
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

const noon = (now, back = 0) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - back); return d; };
const NOTHING = { done: 0, right: 0, marked: 0, ms: 0 };
/** The last `count` days up to today (or ending `back` days ago), oldest first. */
export const lastDays = (perDay, count, now = Date.now(), back = 0) => Array.from({ length: count }, (_, i) => {
  const date = noon(now, back + count - 1 - i);
  return { date, ...NOTHING, ...perDay[dayKey(date)] };
});
/** Those days added up, with the accuracy. */
export function totals(days) {
  const t = days.reduce((n, d) => ({ done: n.done + d.done, right: n.right + d.right, marked: n.marked + d.marked, ms: n.ms + d.ms }), NOTHING);
  return { ...t, accuracy: percent(t.right, t.marked) };
}
export function bestStreak(days) {
  let best = 0; let run = 0; let before = null;
  [...new Set(days)].sort().forEach((key) => {
    const t = Date.parse(`${key}T00:00:00Z`);
    run = before !== null && t - before === DAY ? run + 1 : 1;
    before = t; best = Math.max(best, run);
  });
  return best;
}
/** How many questions come back for revision today, tomorrow, and in the five days after that. */
export function revisionPlan(attempts, now = Date.now()) {
  const out = { today: 0, tomorrow: 0, week: 0 };
  Object.values(attempts).forEach((a) => {
    if (!a.due) return;
    if (a.due <= now) out.today += 1;
    else if (a.due <= daysLater(now, 1)) out.tomorrow += 1;
    else if (a.due <= daysLater(now, 6)) out.week += 1;
  });
  return out;
}
