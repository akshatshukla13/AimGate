// Google sign-in and keeping this device in step with the server.
import { useSyncExternalStore } from 'react';
import { request } from './api.js';
import { forget, getOwner, getState, setState, subscribe, switchTo, updateOwner } from './progress.js';
import { merge } from './records.js';

const BATCH = 300;
let account = { ready: false, user: getOwner(), googleClientId: null, sync: 'idle', signedIn: false };
const listeners = new Set();
function update(change) { account = { ...account, ...change }; listeners.forEach((l) => l()); }
export const useAccount = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => account);

const send = (url, body, method = 'POST') => request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

let running = null;
async function syncOnce() {
  const user = getOwner();
  if (!user || !account.signedIn) return;
  update({ sync: 'busy' });
  let more = true;
  while (more) {
    const { records, pending, rev } = getState();
    const batch = pending.slice(0, BATCH).map((id) => records[id]).filter(Boolean);
    const reply = await send('/sync', { user: user.id, rev, records: batch });
    if (getOwner()?.id !== user.id) return; // signed out meanwhile
    const now = getState();
    const sent = new Map(batch.map((r) => [r.id, r.at]));
    const left = now.pending.filter((id) => now.records[id] && !(sent.has(id) && sent.get(id) === now.records[id].at));
    setState({ rev: reply.rev, pending: left, ...(reply.records ? { records: merge(now.records, reply.records) } : {}) });
    more = left.length > 0 && batch.length > 0;
  }
  update({ sync: 'done' });
}
/** Only one sync at a time; asking again while one runs waits for that one. */
export function sync() {
  running ||= syncOnce().catch((error) => {
    if (error.status === 401 || error.status === 409) update({ signedIn: false, sync: 'signed-out' });
    else update({ sync: 'offline' });
  }).finally(() => { running = null; });
  return running;
}

let timer;
let lastPending = 0;
function onChange() {
  update({ user: getOwner() });
  const { length } = getState().pending;
  if (length && length !== lastPending) { clearTimeout(timer); timer = setTimeout(sync, 800); }
  lastPending = length;
}

export async function startAccount() {
  subscribe(onChange);
  const again = () => { if (document.visibilityState === 'visible') { if (account.ready) sync(); else connect(); } };
  window.addEventListener('online', again);
  window.addEventListener('focus', again);
  setInterval(() => { if (account.sync === 'offline' || !account.ready) again(); }, 30000);
  await connect();
}
async function connect() {
  let me;
  try { me = await request('/me'); } catch { return; } // offline: progress still saves here
  const known = getOwner();
  if (me.user) { if (known && known.id === me.user.id) updateOwner(me.user); else switchTo(me.user); }
  // A session that ran out keeps its progress on this device until the same person signs in again.
  update({ ready: true, googleClientId: me.googleClientId, user: getOwner(), signedIn: Boolean(me.user), sync: known && !me.user ? 'signed-out' : 'idle' });
  await sync();
}

export async function signIn(credential) {
  const { user } = await send('/auth/google', { credential });
  switchTo(user);
  update({ user, signedIn: true });
  await sync();
}
/** Progress leaves this device only once the server has all of it. */
export async function signOut() {
  await sync();
  const user = getOwner();
  const safe = getState().pending.length === 0;
  await send('/auth/logout', {});
  window.google?.accounts?.id.disableAutoSelect();
  switchTo(null);
  if (safe && user) forget(user);
  update({ user: null, signedIn: false, sync: 'idle' });
}
export async function deleteAccount() {
  const user = getOwner();
  await request('/me', { method: 'DELETE' });
  switchTo(null);
  forget(user);
  update({ user: null, signedIn: false, sync: 'idle' });
}

let script;
export function loadGoogle() {
  script ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { script = null; s.remove(); reject(new Error('Could not load Google sign-in. Check your internet connection.')); };
    document.head.append(s);
  });
  return script;
}
