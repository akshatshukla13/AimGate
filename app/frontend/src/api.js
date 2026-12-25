import { useCallback, useEffect, useState } from 'react';
import { proveHuman, proveSoon } from './human.js';
import { getProgress } from './progress.js';
import { isDue } from './records.js';
import { pageHeader, unseal } from './seal.js';

export async function request(url, options, again = false) {
  let res;
  const sealed = /^\/(questions|answers)\b/.test(url);
  try { res = await fetch(`/api${url}`, sealed ? { ...options, headers: { ...options?.headers, 'X-Page': pageHeader() } } : options); } catch { throw new Error('Cannot reach the server. Is the backend running?'); }
  if (sealed && res.headers.get('x-human')) proveSoon(res.headers.get('x-human'));
  if (res.ok && res.headers.get('content-type') === 'application/octet-stream') return unseal(await res.arrayBuffer());
  const body = await res.json().catch(() => null);
  if (body?.siteKey && !again) { await proveHuman(body.siteKey); return request(url, options, true); }
  if (!res.ok) throw Object.assign(new Error(body?.message || 'The server is not responding. Is the backend running?'), { status: res.status, signIn: Boolean(body?.signIn) });
  return body;
}

// Questions do not change while someone is practising, so each address is fetched once per visit.
const cache = new Map();
function cached(url) {
  if (!cache.has(url)) {
    const promise = request(url);
    promise.catch(() => cache.delete(url));
    cache.set(url, promise);
  }
  return cache.get(url);
}

export const getSubjects = () => cached('/subjects');
export const getQuestion = (id) => cached(`/questions/${encodeURIComponent(id)}`);
export const getCatalog = () => cached('/catalog');
/** The official answer { answer, answerRaw, answerUrl }: asked for only when a student checks one. */
export const getAnswer = async (id) => (await cached(`/answers?ids=${encodeURIComponent(id)}`))[id];
export const getAnswers = (ids) => request(`/answers?ids=${ids.map(encodeURIComponent).join(',')}`);
/** Several whole questions at once, for a test. */
export const getFull = (ids) => cached(`/questions/full?ids=${ids.map(encodeURIComponent).join(',')}`);
export const getSummaries = (ids) => (ids.length ? cached(`/questions/batch?ids=${ids.map(encodeURIComponent).join(',')}`) : Promise.resolve([]));
export const sendReport = (report) => request('/reports', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report),
});
export const imageUrl = (file) => `/api/images/${file}`;

/** Loads a question and its figures ahead of time, so going there feels instant. */
export async function prepare(id) {
  try {
    const q = await getQuestion(id);
    for (const [, file] of [q.question, ...q.options.map((o) => o.text)].join('\n').matchAll(/!\[figure\]\((.+?)\)/g)) { new Image().src = imageUrl(file); }
  } catch { /* shown when the student gets there */ }
}

const LOCAL = ['bookmarked', 'unattempted', 'incorrect', 'revise', 'noted', 'page'];

/** Address-bar filters without the page number: identifies one list of questions. */
export function listKey(params) {
  const p = new URLSearchParams(params);
  p.delete('page');
  p.sort();
  return p.toString();
}

/** Ids matching the filters, in order. Server filters first, then the ones based on this browser's progress. */
export async function getIds(params) {
  const test = params.get('test') && getProgress().tests.find((t) => t.id === params.get('test'));
  if (test) return test.items.map((i) => i.q);
  const p = new URLSearchParams(params);
  LOCAL.forEach((name) => p.delete(name));
  if (p.get('sort') !== 'oldest') p.set('sort', 'year');
  p.sort();
  const ids = await cached(`/questions/ids?${p}`);
  const { attempts, bookmarks, notes } = getProgress();
  const marked = new Set(bookmarks);
  return ids.filter((id) => (!params.get('bookmarked') || marked.has(id))
    && (!params.get('unattempted') || !attempts[id])
    && (!params.get('incorrect') || attempts[id]?.correct === false)
    && (!params.get('revise') || isDue(attempts[id]))
    && (!params.get('noted') || notes[id]));
}

// The list is frozen when a question is opened, so answering one does not make it
// vanish from "unattempted" and shift previous/next under the reader.
export function freezeList(key, ids) {
  try { sessionStorage.setItem('question-list', JSON.stringify({ key, ids })); } catch { /* rebuilt when needed */ }
}
export async function getFrozenList(params, id) {
  const key = listKey(params);
  try {
    const saved = JSON.parse(sessionStorage.getItem('question-list'));
    if (saved?.key === key && saved.ids.includes(id)) return saved.ids;
  } catch { /* fall through */ }
  let ids = await getIds(params);
  if (!ids.includes(id)) ids = await getIds(new URLSearchParams());
  freezeList(key, ids);
  return ids;
}

/** Runs load() again whenever key changes; answers that arrive late are dropped. */
export function useLoad(load, key) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ key, data }),
      (error) => current && setState({ key, error }),
    );
    return () => { current = false; };
  }, [key, attempt]); // load is rebuilt on every render; key says when it means something new
  const retry = useCallback(() => { setState({}); setAttempt((n) => n + 1); }, []);
  const fresh = state.key === key;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, last: state.data, retry };
}
