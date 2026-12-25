import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';
import { createBank, bumpBank } from '../src/bank.js';
import { connect } from '../src/db.js';
import { addressKey, bucket } from '../src/guard.js';
import { pageHeader, unseal } from '../../frontend/src/seal.js';
import { binary } from '../scripts/localDb.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36';
let mongo; let store; const servers = [];
const q = (n, more = {}) => ({ _id: `s-${n}`, subject: 's', order: n, number: `1.${n}`, goId: 100 + n, title: 'T', topic: 'T', exam: { name: 'GATE CSE', year: 2020 }, type: 'mcq', marks: 1, question: `secret text ${n}`, options: [{ label: 'A', text: 'x' }], optionsInImage: false, answer: ['A'], answerRaw: 'A', images: [], screenshot: `s/${n}.png`, showOriginal: false, thumbnail: null, preview: 'p'.repeat(220), tags: [], url: 'u', answerUrl: 'au', pdfPage: 1, search: `text ${n}`, ...more });
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { systemBinary: await binary() } });
  store = await connect(mongo.getUri(), 'guard');
  await store.db.collection('subjects').insertOne({ _id: 's', name: 'S', topics: [{ name: 'T', count: 9 }] });
  await store.db.collection('questions').insertMany([1, 2, 3, 4, 5, 6, 7, 8].map((n) => q(n)).map((x) => (x._id === 's-1' || x._id === 's-5' ? { ...x, showOriginal: true } : x)).concat(q(9, { answer: ['A', 'C'], type: 'msq', images: [{ file: 's/fig.png' }], thumbnail: 's/fig.png' })));
  for (const f of ['s/1.png', 's/2.png', 's/5.png', 's/fig.png']) await new Promise((ok, no) => { store.images.openUploadStream(f, { metadata: { sha256: f, contentType: 'image/png' } }).on('finish', ok).on('error', no).end(Buffer.from(f)); });
});
after(async () => { servers.forEach((s) => s.close()); await store?.client.close(); await mongo?.stop(); });
async function start(limits = { user: { seen: 5, listed: 8 }, guest: { seen: 2, listed: 3 } }, human = null) {
  const server = createApp(store, { googleClientId: 'x', verifyGoogle: async (t) => ({ sub: t, email: `${t}@example.com`, email_verified: true, name: t }), gemini: null, limits, human }).listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((ok) => { server.once('listening', ok); });
  return (url, { cookie = '', headers = {}, body, method = body ? 'POST' : 'GET' } = {}) => fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'user-agent': UA, 'x-page': pageHeader(), cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
}
const login = async (get, who) => (await get('/api/auth/google', { body: { credential: who } })).headers.get('set-cookie').split(';')[0];

test('questions, lists and answers travel encrypted for one page', async () => {
  const site = await start();
  const cookie = await login(site, 'eve');
  const get = (url, more) => site(url, { cookie, ...more });
  for (const [url, has] of [['/api/questions/s-1', 'secret text 1'], ['/api/answers?ids=s-1', 'answerUrl'], ['/api/questions/batch?ids=s-1,s-2', 'ppppp'], ['/api/questions/ids', 's-9']]) {
    const res = await get(url);
    assert.equal(res.headers.get('cache-control'), 'no-store', url);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert(!bytes.includes(has) && !bytes.includes('s-1'), `${url} is readable`);
    assert(JSON.stringify(await unseal(bytes)).includes(has), url);
    bytes[bytes.length - 1] ^= 1;
    await assert.rejects(unseal(bytes), /reload/);
  }
  for (const page of ['', 'nonsense', `${'A'.repeat(43)}=`]) assert.equal((await get('/api/questions/s-1', { headers: { 'x-page': page } })).status, 400);
  assert.equal((await get('/api/questions/s-1', { headers: { 'x-page': `${pageHeader()}a` } })).status, 403, 'automated browser');
  const other = Buffer.from(await (await get('/api/questions/s-1', { headers: { 'x-page': `${Buffer.alloc(32, 7).toString('base64')}.` } })).arrayBuffer());
  await assert.rejects(unseal(other), /reload/, 'made for another page');
});
test('questions never carry their answer', async () => {
  const plain = await start(false);
  const get = (url) => plain(url, { headers: { 'x-page': '' } });
  const secret = /answer|au"|goId|search|preview/;
  assert(!secret.test(await (await get('/api/questions/s-9')).text()));
  assert(!secret.test(await (await get('/api/questions/full?ids=s-1,s-9')).text()));
  assert(!/answer|secret text/.test(await (await get('/api/catalog')).text()));
  const [row] = await (await get('/api/questions/batch?ids=s-1')).json();
  assert.equal(row.preview.length, 160); assert(!('answer' in row) && !('question' in row));
  const nine = await (await get('/api/questions/s-9')).json();
  assert.deepEqual([nine.key, nine.multi, nine.kind], [true, true, 'choice']);
  const res = await get('/api/answers?ids=s-9,nope');
  assert.deepEqual(await res.json(), { 's-9': { answer: ['A', 'C'], answerRaw: 'A', answerUrl: 'au' } });
  assert.equal(res.headers.get('cache-control'), 'no-store');
});
test('pictures of the PDF are out of reach unless the text needs one or comparing is on', async () => {
  const get = await start(false);
  const plain = { headers: { 'x-page': '' } };
  assert.equal((await get('/api/images/s/2.png')).status, 404);
  assert.equal((await get('/api/images/s/1.png')).status, 200);
  assert(!('screenshot' in await (await get('/api/questions/s-2', plain)).json()));
  assert.equal((await (await get('/api/questions/s-1', plain)).json()).screenshot, 's/1.png');
  const open = createBank(store, { comparePdf: true });
  const { owner, byId } = await open.get();
  assert(owner.has('s/2.png')); assert.equal(open.askOnly(byId.get('s-2')).screenshot, 's/2.png');
});
test('guests: a few questions a day; answers and pictures count too; reopening is free', async () => {
  const get = await start();
  assert.equal((await get('/api/questions/s-1')).status, 200);
  assert.equal((await get('/api/answers?ids=s-2')).status, 200);
  for (const url of ['/api/questions/s-3', '/api/answers?ids=s-3', '/api/questions/full?ids=s-3,s-4', '/api/images/s/5.png']) {
    const res = await get(url);
    assert.equal(res.status, 429, url); assert.equal((await res.json()).signIn, true);
  }
  assert.equal((await get('/api/questions/s-2')).status, 200);
  assert.equal(await (await get('/api/images/s/1.png')).text(), 's/1.png');
  assert.equal((await get('/api/questions/batch?ids=s-3,s-4,s-9')).status, 200);
  assert.equal((await get('/api/questions/batch?ids=s-5')).status, 429);
  assert.equal((await get('/api/images/s/fig.png')).status, 200, 'small picture of a listed question');
});
test('the count survives a restart, a new session and deleting the account', async () => {
  let get = await start();
  const a = await login(get, 'ann');
  assert.equal((await get('/api/questions/full?ids=s-1,s-2,s-3,s-4', { cookie: a })).status, 200);
  assert.equal((await get('/api/questions/full?ids=s-5,s-6', { cookie: a })).status, 429, 'all or nothing');
  await new Promise((r) => { setTimeout(r, 100); });
  await get('/api/me', { cookie: a, method: 'DELETE' });
  get = await start();
  const b = await login(get, 'ann');
  assert.equal((await get('/api/questions/s-5', { cookie: b })).status, 200);
  const res = await get('/api/questions/s-6', { cookie: b });
  assert.equal(res.status, 429); assert.equal((await res.json()).signIn, undefined);
  assert.equal((await get('/api/questions/s-6', { cookie: await login(get, 'bob') })).status, 200);
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal((await store.db.collection('views').findOne({ viewer: 'google-ann' })).over.seen, true);
  assert.equal(await store.db.collection('views').countDocuments({ viewer: /127/ }), 0, 'addresses are not stored');
});
test('parallel requests cannot slip past the limit', async () => {
  const get = await start();
  const cookie = await login(get, 'cat');
  const all = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => get(`/api/questions/s-${n}`, { cookie })));
  assert.equal(all.filter((r) => r.status === 200).length, 5);
});
test('scripts, other websites and blocked accounts are turned away', async () => {
  const get = await start();
  for (const agent of ['curl/8.0', 'python-requests/2.3', 'Scrapy/2', 'Mozilla/5.0 HeadlessChrome/140']) assert.equal((await get('/api/catalog', { headers: { 'user-agent': agent } })).status, 403, agent);
  for (const from of ['cross-site', 'same-site', 'none']) assert.equal((await get('/api/catalog', { headers: { 'sec-fetch-site': from } })).status, 403);
  assert.equal((await get('/api/catalog', { headers: { 'sec-fetch-site': 'same-origin' } })).status, 200);
  assert.equal((await get('/api/health', { headers: { 'user-agent': 'curl/8' } })).status, 200);
  await login(get, 'dan');
  await store.db.collection('users').updateOne({ _id: 'google-dan' }, { $set: { blocked: true } });
  assert.equal((await get('/api/me', { cookie: await login(get, 'dan') })).status, 403);
  const spoof = await get('/api/questions/full?ids=s-1,s-2,s-3', { headers: { 'x-forwarded-for': '9.9.9.9' } });
  assert.equal(spoof.status, 429, 'a made-up address gives no new allowance');
});
test('too many requests are slowed down', async () => {
  const take = bucket(3, 1);
  assert.deepEqual([0, 0, 0, 0, 2000, 2000, 2000].map((t) => take('a', 1, t)), [true, true, true, false, true, true, false]);
  assert.equal(take('b', 1, 0), true);
  assert.equal(addressKey('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(addressKey('2001:db8:0:1::5'), addressKey('2001:db8:0:1:ffff::9'));
  assert.notEqual(addressKey('2001:db8:0:1::5'), addressKey('2001:db8:0:2::5'));
});
test('headers, compression and revalidation', async () => {
  const get = await start();
  const res = await get('/api/catalog', { headers: { 'accept-encoding': 'br' } });
  assert.equal(res.headers.get('content-encoding'), 'br');
  assert.equal((await res.json()).length, 9);
  assert.equal((await get('/api/catalog', { headers: { 'if-none-match': res.headers.get('etag'), 'cache-control': 'max-age=0' } })).status, 304);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(res.headers.get('cache-control'), /private/);
});
test('a new import shows up without a restart', async () => {
  const bank = createBank(store);
  assert.equal((await bank.get()).list.length, 9);
  await store.db.collection('questions').insertOne(q(10));
  await bumpBank(store.db);
  const { now } = Date; Date.now = () => now() + 2e4;
  try { for (let i = 0; i < 50 && (await bank.get()).list.length !== 10; i += 1) await new Promise((r) => { setTimeout(r, 20); }); } finally { Date.now = now; }
  assert.equal((await bank.get()).list.length, 10);
  await store.db.collection('questions').deleteOne({ _id: 's-10' });
});
test('robot check: first questions are free, then a passed check opens the next ones', async () => {
  const asked = [];
  const human = { siteKey: 'site', verify: async (token) => { asked.push(token); return token === 'down' ? null : token === 'good'; } };
  const get = await start({ user: { seen: 300, listed: 300 }, guest: { seen: 300, listed: 300 } }, human);
  const cookie = await login(get, 'fay');
  const first = await get('/api/questions/full?ids=s-1,s-2,s-3,s-4,s-5', { cookie });
  assert.deepEqual([first.status, first.headers.get('x-human')], [200, 'site'], 'asks early');
  const no = await get('/api/questions/s-6', { cookie });
  assert.equal(no.status, 403); assert.equal((await no.json()).siteKey, 'site');
  assert.equal((await get('/api/answers?ids=s-1', { cookie })).status, 200, 'opened ones stay open');
  const prove = (token) => get('/api/human', { cookie, body: { token } });
  assert.equal((await prove('bad')).status, 403);
  assert.equal((await prove('x'.repeat(3000))).status, 400);
  assert.equal((await prove({ $ne: 1 })).status, 400);
  assert.equal((await get('/api/questions/s-6', { cookie })).status, 403);
  assert.equal((await prove('good')).status, 200);
  const yes = await get('/api/questions/s-6', { cookie });
  assert.deepEqual([yes.status, yes.headers.get('x-human')], [200, null]);
  const other = await login(get, 'gil');
  assert.equal((await get('/api/questions/full?ids=s-1,s-2,s-3,s-4,s-5,s-6', { cookie: other })).status, 403, 'each reader proves it separately');
  assert.equal((await get('/api/human', { cookie: other, body: { token: 'down' } })).status, 200, 'Cloudflare down does not lock students out');
  assert.equal((await get('/api/questions/full?ids=s-1,s-2,s-3,s-4,s-5,s-6', { cookie: other })).status, 200);
  assert.deepEqual(asked, ['bad', 'good', 'down']);
  assert.match(first.headers.get('content-security-policy'), /challenges\.cloudflare\.com/);
});
