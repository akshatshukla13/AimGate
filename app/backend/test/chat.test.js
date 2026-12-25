import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';
import { connect } from '../src/db.js';
import { GeminiError } from '../src/gemini.js';
import { binary } from '../scripts/localDb.js';

let mongo; let store; let server; let base; let seen; let script; let extras;
// Stands in for Gemini: each call takes the next step of the script.
const gemini = {
  async* stream(model, body, signal) { const step = script.shift(); seen.push({ model, body: structuredClone(body) }); yield* step(signal, model); },
  json: async () => extras(),
};
const say = (...texts) => async function* () { for (const text of texts) yield { text }; };
const call = (name, args) => async function* () { yield { functionCall: { name, args, id: 'c1' }, thoughtSignature: 'sig' }; };
const fail = (status) => async function* () { throw new GeminiError(status, 'x'); }; // eslint-disable-line require-yield
const hang = () => async function* (signal) { await new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason)); }); };

const q = (n, more = {}) => ({ _id: `db-${n}`, subject: 'databases', topic: n <= 4 ? 'B Tree' : 'SQL', number: `3.${n}`, type: 'mcq', marks: n % 2 ? 1 : 2, exam: { name: 'GATE CSE', year: 2000 + n }, answer: ['A'], options: [{ label: 'A', text: 'yes' }, { label: 'B', text: 'no' }], tags: n < 3 ? ['easy'] : [], images: [], preview: `text ${n}`, question: `text ${n}`, order: n, ...more });
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { systemBinary: await binary() } });
  store = await connect(mongo.getUri(), 'chat');
  await store.db.collection('subjects').insertMany([{ _id: 'databases', name: 'Databases', topics: [{ name: 'B Tree' }, { name: 'SQL' }] }]);
  await store.db.collection('questions').insertMany([1, 2, 3, 4, 5, 6].map((n) => q(n)).concat(q(7, { answer: null }), q(8, { type: 'descriptive' })));
  server = createApp(store, { googleClientId: 'x', verifyGoogle: async (t) => ({ sub: t, email: `${t}@example.com`, email_verified: true, name: t }), gemini, limits: false, dailyLimit: 8, firstPartMs: 150 }).listen(0);
  await new Promise((ok) => { server.once('listening', ok); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server?.close(); await store?.client.close(); await mongo?.stop(); });
beforeEach(() => { seen = []; script = []; extras = () => ({ title: 'B Tree help', suggestions: ['Harder', 'Shorter', 'More', 'Extra'] }); });

const api = (method, url, cookie = '', body) => fetch(base + url, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
const login = async (who) => (await api('POST', '/auth/google', '', { credential: who })).headers.get('set-cookie').split(';')[0];
const send = async (cookie, chat, text, more = {}) => { const r = await api('POST', `/chats/${chat}/messages`, cookie, { text, ...more }); return (await r.text()).trim().split('\n').map((l) => JSON.parse(l)); };
const get = async (cookie, url) => (await api('GET', url, cookie)).json();
const pick = (events, type) => events.find((e) => e.type === type);

test('needs sign-in; students cannot reach each other\'s chats', async () => {
  assert.equal((await api('GET', '/chats')).status, 401);
  assert.equal((await api('POST', '/chats/chat-0001/messages', '', { text: 'hi' })).status, 401);
  const [ann, bob] = [await login('ann'), await login('bob')];
  script = [say('Hello ', 'Ann')];
  const events = await send(ann, 'chat-0001', 'hi');
  assert.equal(pick(events, 'message').message.text, 'Hello Ann');
  assert.equal(pick(events, 'message').left, 7);
  assert.equal((await api('GET', '/chats/chat-0001', bob)).status, 404);
  assert.equal((await api('PATCH', '/chats/chat-0001', bob, { title: 'x' })).status, 404);
  await api('DELETE', '/chats/chat-0001', bob);
  assert.equal((await get(ann, '/chats')).length, 1);
  assert.deepEqual(await get(bob, '/chats'), []);
  script = [say('Bob only')]; // same id, other student: a chat of its own
  await send(bob, 'chat-0001', 'yo');
  assert.equal((await get(ann, '/chats/chat-0001')).messages.length, 2);
  assert.equal((await api('GET', '/chats/bad', ann)).status, 400);
  assert.equal((await api('POST', '/chats/chat-0002/messages', ann, { text: { $ne: 1 } })).status, 400);
});

test('names itself once and never over the student\'s own name', async () => {
  const c = await login('cat');
  script = [say('a'), say('b'), say('c'), say('d')];
  assert.equal(pick(await send(c, 'chat-name', 'why  b trees'), 'extras').title, 'B Tree help');
  extras = () => ({ title: 'Other', suggestions: [] });
  assert.equal(pick(await send(c, 'chat-name', 'more'), 'extras').title, undefined);
  extras = () => { throw new Error('busy'); };
  assert.equal(pick(await send(c, 'chat-two2', 'why b trees'), 'extras'), undefined);
  assert.equal((await api('PATCH', '/chats/chat-two2', c, { title: '  My name ' })).status, 200);
  assert.equal((await api('PATCH', '/chats/chat-two2', c, { title: ' ' })).status, 400);
  extras = () => ({ title: 'Other', suggestions: [] });
  await send(c, 'chat-two2', 'more');
  assert.deepEqual((await get(c, '/chats')).map((x) => x.title).sort(), ['B Tree help', 'My name']);
  assert.deepEqual((await get(c, '/chats/chat-name')).messages[1].suggestions, ['Harder', 'Shorter', 'More']);
});

test('a draft holds only markable past questions, and the student\'s changes are checked', async () => {
  const c = await login('dan');
  script = [call('propose_test', { name: 'Trees', minutes: 10, reason: 'r', sections: [{ subject: 'databases', count: 50 }], question_ids: ['made-up', 'db-7', 'db-8', 'db-1'] }), say('Ready')];
  const events = await send(c, 'chat-draft', 'test please');
  const { draft } = pick(events, 'draft');
  assert.deepEqual(draft.items.map((i) => i.q).sort(), ['db-1', 'db-2', 'db-3', 'db-4', 'db-5', 'db-6']);
  assert.equal(draft.published, false);
  assert.equal(draft.items.find((i) => i.q === 'db-2').m, 2);
  const back = seen[1].body.contents;
  assert.equal(back.at(-2).parts[0].thoughtSignature, 'sig');
  assert.equal(back.at(-1).parts[0].functionResponse.response.questions, 6);
  assert.match(seen[0].body.systemInstruction.parts[0].text, /ONLY from the app's past-year questions/);

  const url = `/chats/chat-draft/drafts/${draft.id}`;
  const saved = await (await api('PATCH', url, c, { name: 'Mine', minutes: 9999, negative: false, items: [{ q: 'db-2', m: 50 }, { q: 'db-2' }, { q: 'db-7' }, { q: { $ne: 1 } }, { q: 'nope' }], published: true })).json();
  assert.deepEqual([saved.items, saved.minutes, saved.negative, saved.published], [[{ q: 'db-2', m: 2 }], 600, false, true]);
  assert.equal((await get(c, '/chats/chat-draft')).messages[1].draft.name, 'Mine');
  assert.equal((await api('PATCH', url, c, { name: 'x', items: [] })).status, 400);
  assert.equal((await api('PATCH', url, await login('eve'), { name: 'x', minutes: 1, items: [{ q: 'db-1' }] })).status, 404);
  script = [say('ok')];
  await send(c, 'chat-draft', 'thanks');
  assert.match(seen.at(-1).body.contents.at(-1).parts[0].text, /"Mine" now has 1 questions.*is published/);
});

test('search filters by topic, difficulty and history', async () => {
  const c = await login('fay');
  const { user } = await get(c, '/me');
  await api('POST', '/sync', c, { user: user.id, records: [{ id: 'attempt:1', kind: 'attempt', at: 5, value: { q: 'db-1', s: 'databases', c: false } }] });
  const tries = [[{ subject: 'Databases', topics: ['b tree'], status: 'new' }, ['db-2', 'db-3', 'db-4']], [{ status: 'wrong' }, ['db-1']], [{ difficulty: ['easy'], marks: 2 }, ['db-2']], [{ from_year: 2005, types: ['mcq'] }, ['db-5', 'db-6', 'db-7']]];
  script = tries.map(([args]) => call('search_questions', args)).concat(call('search_questions', { subject: 'Cooking' }), say('done'));
  await send(c, 'chat-find', 'find');
  const replies = seen.at(-1).body.contents.filter((x) => x.parts[0].functionResponse).map((x) => x.parts[0].functionResponse.response);
  tries.forEach(([args, ids], i) => assert.deepEqual(replies[i].questions.map((x) => x.id).sort(), ids, JSON.stringify(args)));
  assert.match(replies[4].error, /No subject/);
});

test('a busy or silent model is replaced; other failures are told plainly', async () => {
  const c = await login('gus');
  const quiet = console.warn; const quiet2 = console.error; console.warn = () => {}; console.error = () => {};
  try {
    script = [hang(), fail(503), say('from the last one')];
    assert.equal(pick(await send(c, 'chat-busy', 'hi'), 'message').message.text, 'from the last one');
    assert.deepEqual(new Set(seen.map((s) => s.model)).size, 3);
    script = [fail(429)]; // the busy ones are skipped for a while
    const bad = await send(c, 'chat-busy', 'again');
    assert.match(pick(bad, 'error').message, /usage limit/);
    assert.equal(seen.length, 4);
    const { id } = pick(bad, 'start');
    script = [say('now it works')];
    await send(c, 'chat-busy', 'again', { replace: id });
    assert.deepEqual((await get(c, '/chats/chat-busy')).messages.map((m) => m.text), ['hi', 'from the last one', 'again', 'now it works']);
  } finally { console.warn = quiet; console.error = quiet2; }
});

test('Stop keeps what was written and frees the chat', async () => {
  const c = await login('hal');
  script = [async function* (signal) { yield { text: 'half an ans' }; yield* hang()(signal); }];
  const stop = new AbortController();
  const res = await fetch(`${base}/chats/chat-stop/messages`, { method: 'POST', signal: stop.signal, headers: { cookie: c, 'Content-Type': 'application/json' }, body: '{"text":"hi"}' });
  const reader = res.body.getReader();
  while (!Buffer.from((await reader.read()).value).includes('half')); // left open: closing it would be Stop
  assert.equal((await api('POST', '/chats/chat-stop/messages', c, { text: 'second' })).status, 409);
  stop.abort();
  let chat;
  for (let i = 0; i < 50 && chat?.messages.length !== 2; i += 1) { await new Promise((r) => { setTimeout(r, 20); }); chat = await get(c, '/chats/chat-stop'); }
  assert.deepEqual([chat.messages[1].text, chat.messages[1].stopped], ['half an ans', true]);
});

test('daily limit, and deleting the account removes chats', async () => {
  const c = await login('ivy');
  script = Array.from({ length: 8 }, () => say('x'));
  for (let i = 0; i < 8; i += 1) await send(c, 'chat-many', `m${i}`);
  assert.equal((await api('POST', '/chats/chat-many/messages', c, { text: 'one more' })).status, 429);
  assert.equal((await get(c, '/tutor')).left, 0);
  const { user } = await get(c, '/me');
  assert(await store.db.collection('chats').countDocuments({ user: user.id }));
  await api('DELETE', '/me', c);
  assert.equal(await store.db.collection('chats').countDocuments({ user: user.id }), 0);
});

test('published tests sync, and stay deleted', async () => {
  const c = await login('jon');
  const { user } = await get(c, '/me');
  const plan = (at, value) => ({ id: 'plan:1', kind: 'plan', at, value });
  let r = await (await api('POST', '/sync', c, { user: user.id, records: [plan(1, { name: 'T', minutes: 5, negative: false, items: [{ q: 'db-1', m: 1, x: 1 }], extra: 1 })] })).json();
  assert.deepEqual(r.records[0].value, { name: 'T', minutes: 5, negative: false, created: 0, reason: '', items: [{ q: 'db-1', m: 1 }] });
  r = await (await api('POST', '/sync', c, { user: user.id, records: [plan(2, null)] })).json();
  assert.equal(r.records[0].value, null);
});
