// Progress lives in this browser first, so everything works signed out and offline.
// When someone is signed in, account.js copies it to the server and back.
import { useSyncExternalStore } from 'react';
import { derive, fromOldFormat, merge } from './records.js';

const OWNER = 'gate-pyq-user';
const OLD = 'gate-pyq-progress';
const EMPTY = { records: {}, pending: [], rev: null, review: false, lastOpened: null };
const listeners = new Set();
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

const load = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked: stays in memory */ } };
const drop = (key) => { try { localStorage.removeItem(key); } catch { /* nothing to remove */ } };
const keyOf = (user) => `gate-pyq-v2:${user ? user.id : 'guest'}`;

let owner = load(OWNER);
function readState() {
  const saved = load(keyOf(owner));
  if (saved) return { ...EMPTY, ...saved };
  const old = !owner && load(OLD);
  if (!old) return EMPTY;
  const list = fromOldFormat(old, newId);
  const state = { ...EMPTY, records: merge({}, list), pending: list.map((r) => r.id), review: Boolean(old.review) };
  store(keyOf(null), state);
  drop(OLD);
  return state;
}
let state = readState();
let view = null;
function publish() { view = null; listeners.forEach((l) => l()); }

window.addEventListener('storage', (e) => { // another tab saved something or switched accounts
  if (e.key === OWNER) owner = load(OWNER);
  if (e.key === OWNER || e.key === keyOf(owner)) { state = readState(); publish(); }
});

export function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export const getOwner = () => owner;
export const getState = () => state;
export function setState(change) {
  state = { ...state, ...change };
  store(keyOf(owner), state);
  publish();
}
/** Everything the pages need, rebuilt only after a change. */
export const getProgress = () => { view ||= { ...derive(state.records), review: state.review, lastOpened: state.lastOpened, pending: state.pending.length }; return view; };
export const useProgress = () => useSyncExternalStore(subscribe, getProgress);

function put(...list) {
  const now = Date.now();
  const stamped = list.map(([kind, key, value]) => {
    const id = `${kind}:${key}`;
    return { id, kind, at: Math.max(now, (state.records[id]?.at || 0) + 1), value };
  });
  setState({
    records: { ...state.records, ...Object.fromEntries(stamped.map((r) => [r.id, r])) },
    pending: [...new Set([...state.pending, ...stamped.map((r) => r.id)])],
  });
}

/** correct: true, false, or null when the PDF has no answer to mark against. */
export const recordAttempt = (q, correct, ms = 0) => put(['attempt', newId(), { q: q._id, s: q.subject, c: correct, ms: Math.round(ms) }]);
export const toggleBookmark = (id) => put(['bookmark', id, !state.records[`bookmark:${id}`]?.value]);
export const saveNote = (id, note) => put(['note', id, note.trim()]);
export const saveSetting = (name, value) => put(['setting', name, value]);
/** A test the student approved in a chat with the tutor; null deletes it. */
export const savePlan = (id, plan) => put(['plan', id, plan && { name: plan.name, minutes: plan.minutes, negative: plan.negative, reason: plan.reason || '', created: plan.created || Date.now(), items: plan.items }]);
/** A finished test: kept as a whole, and each answered question also counts as an attempt. */
export function recordTest(test) {
  const id = newId();
  put(['test', id, test], ...test.items.filter((i) => i.a !== null).map((i) => ['attempt', `${id}-${i.q}`, { q: i.q, s: i.s, c: i.c, ms: i.ms, t: id }]));
  return id;
}
export const toggleReview = () => setState({ review: !state.review });
export const setLastOpened = (lastOpened) => setState({ lastOpened });

/** Sign in: what was done as a guest on this device joins the account. */
export function switchTo(user) {
  const guest = !owner && user ? state : null;
  owner = user;
  if (user) store(OWNER, user); else drop(OWNER);
  state = readState();
  if (guest && Object.keys(guest.records).length) {
    setState({
      records: merge(state.records, Object.values(guest.records)),
      pending: [...new Set([...state.pending, ...Object.keys(guest.records)])],
      review: guest.review, lastOpened: guest.lastOpened || state.lastOpened,
    });
    drop(keyOf(null));
  } else publish();
}
export function updateOwner(user) { owner = user; store(OWNER, user); publish(); }
export const forget = (user) => drop(keyOf(user));
