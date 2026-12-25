// The tutor's chats. Kept outside the pages, so an answer keeps arriving while another chat is open.
import { useSyncExternalStore } from 'react';
import { sync } from './account.js';
import { request } from './api.js';
import { getOwner, getState } from './progress.js';

const FRESH = { owner: null, info: null, infoError: null, list: null, listError: null, open: {} };
let state = FRESH;
const listeners = new Set();
const stops = new Map();
const set = (change) => { state = { ...state, ...change }; listeners.forEach((l) => l()); };
const setChat = (id, change) => { const old = state.open[id] || { messages: [] }; set({ open: { ...state.open, [id]: { ...old, ...(typeof change === 'function' ? change(old) : change) } } }); };
export const useChats = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const listed = (chat) => set({ list: [chat, ...(state.list || []).filter((c) => c.id !== chat.id)] });
const change = (id, values) => state.list && set({ list: state.list.map((c) => (c.id === id ? { ...c, ...values } : c)) });

/** Another student on this device must never see the last one's chats. */
export function useOwner(id) {
  if (state.owner !== id) { stops.forEach((s) => s.abort()); stops.clear(); state = { ...FRESH, owner: id }; }
}
export async function loadInfo() {
  const { owner } = state;
  try { const info = await request('/tutor'); if (state.owner === owner) set({ info, infoError: null }); } catch (infoError) { if (state.owner === owner) set({ infoError }); }
}
export async function loadList() {
  const { owner } = state;
  try { const list = await request('/chats'); if (state.owner === owner) set({ list, listError: null }); } catch (listError) { if (state.owner === owner) set({ listError }); }
}
export async function openChat(id) {
  const { owner } = state;
  if (state.open[id]?.busy) return;
  try {
    const { messages } = await request(`/chats/${id}`);
    if (state.owner === owner && !state.open[id]?.busy) setChat(id, { messages, loaded: true, error: null });
  } catch (error) { if (state.owner === owner && !state.open[id]?.loaded) setChat(id, { error }); }
}
export const newChatId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

/** Sends a message and shows the answer while it is written. `replace` drops that message and all after it first. */
export async function send(id, text, { question, replace } = {}) {
  if (state.open[id]?.busy) return;
  const { owner } = state;
  const mine = () => state.owner === owner;
  const stop = new AbortController();
  stops.set(id, stop);
  const local = { id: 'sending', role: 'user', text, at: Date.now(), ...(question ? { question } : {}) };
  setChat(id, (c) => {
    const at = replace ? c.messages.findIndex((m) => m.id === replace) : -1;
    return { messages: [...(at >= 0 ? c.messages.slice(0, at) : c.messages), local], loaded: true, error: null, busy: true, live: { text: '', draft: null, status: '' }, failed: null };
  });
  const finish = (reply, failed = null) => setChat(id, (c) => (c.busy ? { messages: reply ? [...c.messages, reply] : c.messages, busy: false, live: null, failed } : {}));
  const partial = () => { const { live } = state.open[id]; return live?.text || live?.draft ? { id: newChatId(), role: 'model', text: live.text, draft: live.draft || undefined, at: Date.now(), stopped: true } : null; };
  try {
    if (getOwner() && getState().pending.length) await sync(); // the tutor reads results from the server
    const res = await fetch(`/api/chats/${id}/messages`, { ...json('POST', { text, question, replace }), signal: stop.signal });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'The server is not responding. Is the backend running?');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let ended = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !mine()) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const e of lines.filter(Boolean).map((l) => JSON.parse(l))) {
        if (e.type === 'start') { setChat(id, (c) => ({ messages: c.messages.map((m) => (m.id === 'sending' ? { ...m, id: e.id } : m)) })); listed({ id, title: e.title, updatedAt: new Date().toISOString() }); }
        else if (e.type === 'text') setChat(id, (c) => ({ live: { ...c.live, text: c.live.text + e.text, status: '' } }));
        else if (e.type === 'status') setChat(id, (c) => ({ live: { ...c.live, status: e.text } }));
        else if (e.type === 'draft') setChat(id, (c) => ({ live: { ...c.live, draft: e.draft } }));
        else if (e.type === 'message') { ended = true; finish(e.message); set({ info: { ...state.info, left: e.left } }); }
        else if (e.type === 'error') { ended = true; finish(e.reply, e.message); }
        else if (e.type === 'extras') {
          setChat(id, (c) => ({ messages: c.messages.map((m) => (m.id === e.id ? { ...m, suggestions: e.suggestions } : m)) }));
          if (e.title) change(id, { title: e.title });
        }
      }
    }
    if (!ended && mine()) finish(partial(), 'The connection was lost. Please try again.');
  } catch (error) {
    if (mine() && state.open[id]?.busy) finish(partial(), stop.signal.aborted ? null : error instanceof TypeError ? 'Cannot reach the server. Is the backend running?' : error.message);
  } finally { if (stops.get(id) === stop) stops.delete(id); }
  // After Stop the server gives the saved part its own ids; editing and publishing need those.
  if (stop.signal.aborted && mine()) setTimeout(() => openChat(id), 700);
}
export const stopChat = (id) => stops.get(id)?.abort();

export async function renameChat(id, title) {
  const before = state.list?.find((c) => c.id === id)?.title;
  change(id, { title });
  try { await request(`/chats/${id}`, json('PATCH', { title })); } catch (error) { change(id, { title: before }); throw error; }
}
export async function deleteChat(id) {
  stopChat(id);
  await request(`/chats/${id}`, { method: 'DELETE' });
  const open = { ...state.open };
  delete open[id];
  set({ open, list: state.list?.filter((c) => c.id !== id) });
}
export async function saveDraft(chat, draft) {
  const saved = await request(`/chats/${chat}/drafts/${draft.id}`, json('PATCH', draft));
  setChat(chat, (c) => ({ messages: c.messages.map((m) => (m.draft?.id === draft.id ? { ...m, draft: { ...m.draft, ...saved } } : m)) }));
  return saved;
}
