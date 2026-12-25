import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';
import { googleVerifier } from '../src/auth.js';
import { connect } from '../src/db.js';
import { patternMarks } from '../src/marks.js';
import { cleanRecord } from '../src/sync.js';
import { binary } from '../scripts/localDb.js';

let mongo; let store; let server; let base;
const people = { ann: { sub: '1', email: 'ann@example.com', email_verified: true, name: 'Ann' }, bob: { sub: '2', email: 'bob@example.com', email_verified: true, name: 'Bob' }, odd: { sub: '3', email: 'x@example.com', email_verified: false } };
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { systemBinary: await binary() } });
  store = await connect(mongo.getUri(), 'accounts');
  const verifyGoogle = async (t) => { if (!people[t]) throw new Error('bad token'); return people[t]; };
  server = createApp(store, { limits: false, googleClientId: 'test-client', verifyGoogle }).listen(0);
  await new Promise((ok) => { server.once('listening', ok); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server?.close(); await store?.client.close(); await mongo?.stop(); });

const call = (method, url, body, cookie = '') => fetch(base + url, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
async function login(who) {
  const res = await call('POST', '/auth/google', { credential: who });
  const header = res.headers.get('set-cookie');
  return { res, header, cookie: header?.split(';')[0], user: (await res.json()).user };
}
const note = (q, value, at) => ({ id: `note:${q}`, kind: 'note', at, value });

test('sign in, session cookie, sign out', async () => {
  assert.deepEqual(await (await call('GET', '/me')).json(), { user: null, googleClientId: 'test-client' });
  assert.equal((await login('forged')).res.status, 401);
  assert.equal((await login('odd')).res.status, 401);
  assert.equal((await call('POST', '/auth/google', { credential: { $ne: 1 } })).status, 400);
  const ann = await login('ann');
  assert.match(ann.header, /HttpOnly/); assert.match(ann.header, /SameSite=Lax/);
  assert.equal((await (await call('GET', '/me', null, ann.cookie)).json()).user.email, 'ann@example.com');
  assert(!JSON.stringify(await store.db.collection('sessions').find().toArray()).includes(ann.cookie.split('=')[1]), 'cookie is not stored readable');
  await call('POST', '/auth/logout', {}, ann.cookie);
  assert.equal((await (await call('GET', '/me', null, ann.cookie)).json()).user, null);
  assert.equal((await call('POST', '/sync', { user: ann.user.id }, ann.cookie)).status, 401);
});

test('two devices end up the same; newest note wins; students are separate', async () => {
  const [a, b, bob] = [await login('ann'), await login('ann'), await login('bob')];
  const sync = async (who, rev, records = []) => (await call('POST', '/sync', { user: who.user.id, rev, records }, who.cookie)).json();
  const attempt = { id: 'attempt:1', kind: 'attempt', at: 50, value: { q: 'x', s: 's', c: true, ms: 900 } };
  let r = await sync(a, null, [note('q1', 'new', 200), attempt]);
  assert.equal(r.records.length, 2);
  assert.equal((await sync(a, r.rev)).records, undefined);
  r = await sync(b, null, [note('q1', 'old', 100), note('q2', 'b', 5)]);
  assert.deepEqual(r.records.map((x) => [x.id, x.value]).sort(), [['attempt:1', attempt.value], ['note:q1', 'new'], ['note:q2', 'b']]);
  assert.equal((await sync(a, 1)).records.length, 3);
  assert.equal((await sync(bob, null)).records.length, 0);
  assert.equal((await call('POST', '/sync', { user: a.user.id, records: [] }, bob.cookie)).status, 409);
  await call('DELETE', '/me', null, a.cookie);
  assert.equal(await store.db.collection('records').countDocuments({ user: a.user.id }), 0);
  assert.equal((await (await call('GET', '/me', null, b.cookie)).json()).user, null);
});

test('records are cleaned', () => {
  assert.equal(cleanRecord({ id: 'x:1', kind: 'x', at: 1 }), null);
  assert.equal(cleanRecord({ id: 'constructor:1', kind: 'constructor', at: 1 }), null);
  assert.equal(cleanRecord({ id: 'note:1', kind: 'attempt', at: 1 }), null);
  assert.equal(cleanRecord({ id: 'note:1', kind: 'note', at: 1e15, value: 'a' }, 1000).at, 61000);
  assert.deepEqual(cleanRecord({ id: 'attempt:1', kind: 'attempt', at: 1, value: { q: { $gt: '' }, c: 'yes', extra: 1 } }).value, { q: '', s: '', c: null, ms: 0 });
});

test('the real Google check rejects a made-up token', async () => {
  await assert.rejects(googleVerifier('id')('a.b.c'));
});

test('marks pattern', () => {
  const m = (question, subject = 'algorithms', year = 2024) => patternMarks({ exam: { name: 'GATE CSE', year, question: String(question) }, subject });
  assert.deepEqual([m(25), m(26), m(55), m(5, 'general-aptitude-x'), m(6, 'general-aptitude-x'), m(61, 'general-aptitude-x', 2011), m(3, 'algorithms', 2005)], [1, 2, 2, 1, 2, 2, null]);
});
