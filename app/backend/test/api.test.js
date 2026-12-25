import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';
import { connect } from '../src/db.js';
import { importSubject } from '../src/importer.js';
import { binary } from '../scripts/localDb.js';

const FOLDER = fileURLToPath(new URL('../../../data/compiler-design', import.meta.url));
const source = JSON.parse(await readFile(path.join(FOLDER, 'questions.json'), 'utf8')).questions;
let mongo; let store; let server; let base; let first;
const get = async (url) => (await fetch(base + url)).json();

before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { systemBinary: await binary() } });
  store = await connect(mongo.getUri(), 'test');
  first = await importSubject(store, FOLDER);
  server = createApp(store, { limits: false }).listen(0);
  await new Promise((ok) => { server.once('listening', ok); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server?.close(); await store?.client.close(); await mongo?.stop(); });

test('import stores everything and repeating it changes nothing', async () => {
  assert.equal(first.questions, 242);
  assert.equal(first.imagesWritten, 259);
  const again = await importSubject(store, FOLDER);
  assert.equal(again.imagesWritten, 0);
  assert.equal(again.removed, 0);
  assert.equal(await store.db.collection('images.files').countDocuments(), 259);
});

test('every question matches the JSON', async () => {
  const ids = await get('/questions/ids');
  assert.equal(ids.length, source.length);
  const docs = await store.db.collection('questions').find().sort({ order: 1 }).toArray();
  docs.forEach((d, i) => {
    const q = source[i];
    assert.equal(d._id, ids[i]);
    assert.deepEqual([d.number, d.answer, d.answerRaw, d.options.map((o) => o.label), d.tags, d.url],
      [q.id, q.answer, q.answer_raw, q.options.map((o) => o.label), q.tags, q.url]);
    assert.equal(d.question.replaceAll('](compiler-design/', '](images/'), q.question);
  });
});

test('every image comes back byte for byte', async () => {
  const files = source.flatMap((q) => [...(q.show_original ? [q.question_image] : []), ...q.images.map((i) => i.file)]);
  const hidden = source.find((q) => !q.show_original).question_image;
  assert.equal((await fetch(`${base}/images/compiler-design/${path.basename(hidden)}`)).status, 404, 'pictures of the PDF are not served');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const check = async (f) => {
    const res = await fetch(`${base}/images/compiler-design/${path.basename(f)}`);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(sha(Buffer.from(await res.arrayBuffer())), sha(await readFile(path.join(FOLDER, f))), f);
  };
  // In small groups, as a browser would: Windows refuses hundreds of new connections at once.
  for (let i = 0; i < files.length; i += 8) await Promise.all(files.slice(i, i + 8).map(check));
});

test('image revalidation, missing items', async () => {
  const url = `${base}/images/compiler-design/2.5.2-fig1.png`;
  const etag = (await fetch(url)).headers.get('etag');
  assert.equal((await fetch(url, { headers: { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' } })).status, 304);
  assert.equal((await fetch(`${base}/images/compiler-design/nope.png`)).status, 404);
  assert.equal((await fetch(`${base}/questions/nope`)).status, 404);
});

test('filters', async () => {
  const count = async (qs) => (await get(`/questions/ids?${qs}`)).length;
  assert.equal(await count('topic=Grammar'), 47);
  assert.equal(await count('type=msq'), source.filter((q) => q.type === 'msq').length);
  assert.equal(await count('noAnswer=1'), 44);
  assert.equal(await count('year=2026'), source.filter((q) => q.exam.year === 2026).length);
  assert.equal(await count('marks=1'), source.filter((q) => q.marks === 1).length);
  assert.equal(await count('q=ambiguous+2007'), 2);
  assert.equal(await count(`q=${encodeURIComponent('(*[')}`), 0);
  assert.equal(await count('subject=other'), 0);
  assert.equal(await count('subject[$ne]=x'), 242); // operator ignored, not executed
});

test('batch keeps order; reports are validated and stored', async () => {
  const ids = (await get('/questions/ids')).slice(0, 3).reverse();
  assert.deepEqual((await get(`/questions/batch?ids=${ids}`)).map((d) => d._id), ids);
  const post = (body) => fetch(`${base}/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ questionId: ids[0] })).status, 400);
  assert.equal((await post({ questionId: { $ne: 1 }, reason: 'x' })).status, 404);
  assert.equal((await post({ questionId: ids[0], reason: 'Wrong answer' })).status, 201);
  assert.equal(await store.db.collection('reports').countDocuments(), 1);
});
