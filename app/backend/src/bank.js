// Every question, kept in memory. The database holds the master copy; students are answered from here,
// so nobody waits for the database, and only the fields meant for them ever leave the server.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { answerKind, hasKey, isMulti } from '../../frontend/src/answers.js';
import { marksOf } from './marks.js';

const compress = promisify(brotliCompress);
const CHECK = 1e4; // how often to look for a new import
const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : ''); // query values can arrive as arrays or objects

/** The picture of a question as printed: only where the text cannot show the layout, unless comparing is on. */
const printed = (q, compare) => (compare || q.showOriginal ? q.screenshot : undefined);
/** A question without its answer. `key`, `kind` and `multi` are what the page needs to know before checking. */
const askOnly = (q, compare) => ({
  _id: q._id, subject: q.subject, number: q.number, topic: q.topic, exam: q.exam, type: q.type, marks: q.marks,
  question: q.question, options: q.options, optionsInImage: q.optionsInImage, screenshot: printed(q, compare), showOriginal: q.showOriginal,
  url: q.url, key: hasKey(q), kind: answerKind(q), multi: isMulti(q),
});
const answerOnly = (q) => ({ answer: q.answer, answerRaw: q.answerRaw, answerUrl: q.answerUrl });
const row = (q) => ({ _id: q._id, number: q.number, subject: q.subject, topic: q.topic, exam: q.exam, type: q.type, marks: q.marks, tags: q.tags, preview: q.preview.slice(0, 160), thumbnail: q.thumbnail });
const line = (q) => ({ id: q._id, subject: q.subject, topic: q.topic, number: q.number, type: q.type, marks: marksOf(q), exam: q.exam.name, year: q.exam.year, set: q.exam.set, n: parseInt(q.exam.question, 10) || null, key: hasKey(q) });

async function packed(value) {
  const body = Buffer.from(JSON.stringify(value));
  return { body, br: await compress(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }), etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"` };
}

export function createBank({ db, images }, { imageCacheMb = 64, comparePdf = false } = {}) {
  let current = null;
  let loading = null;
  let checked = 0;
  const pictures = new Map(); // least recently used first
  let bytes = 0;

  const version = async () => (await db.collection('meta').findOne({ _id: 'bank' }))?.version || 0;
  async function load() {
    const v = await version();
    const [subjects, all, files] = await Promise.all([
      db.collection('subjects').find().sort({ name: 1 }).toArray(),
      db.collection('questions').find().toArray(),
      images ? images.find({}, { projection: { filename: 1, length: 1, metadata: 1, uploadDate: 1 } }).sort({ uploadDate: 1 }).toArray() : [],
    ]);
    const plain = (a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.order - b.order);
    const list = all.sort(plain);
    const by = (year) => [...list].sort((a, b) => year((a.exam.year || 0), (b.exam.year || 0)) || plain(a, b));
    const owner = new Map(); // picture -> its question
    list.forEach((q) => [printed(q, comparePdf), ...q.images.map((i) => i.file)].forEach((f) => f && owner.set(f, q)));
    const [catalogFile, subjectsFile] = await Promise.all([packed(list.map(line)), packed(subjects)]);
    current = {
      version: v, subjects, list, owner, catalogFile, subjectsFile, files: new Map(files.map((f) => [f.filename, f])),
      sorted: { book: list, year: by((a, b) => b - a), oldest: by((a, b) => a - b) }, byId: new Map(list.map((q) => [q._id, q])),
    };
    pictures.clear(); bytes = 0;
    checked = Date.now();
    return current;
  }
  const reload = () => { loading ||= load().finally(() => { loading = null; }); return loading; };
  /** The questions. After an import the old ones are used for a moment while the new ones load. */
  async function get() {
    if (!current) return reload();
    if (Date.now() - checked > CHECK) {
      checked = Date.now();
      version().then((v) => { if (v !== current.version) return reload(); return null; }).catch((e) => console.warn('Question check:', e.message));
    }
    return current;
  }

  async function ids(query) {
    const { sorted } = await get();
    const [subject, topic, type] = [text(query.subject), text(query.topic), text(query.type)];
    const [year, marks] = [Number(text(query.year)), Number(text(query.marks))];
    const words = text(query.q).toLowerCase().split(/\s+/).filter(Boolean);
    const sort = text(query.sort);
    return (Object.hasOwn(sorted, sort) ? sorted[sort] : sorted.book).filter((q) => (!subject || q.subject === subject) && (!topic || q.topic === topic) && (!type || q.type === type)
      && (!year || q.exam.year === year) && (!marks || q.marks === marks) && (text(query.noAnswer) !== '1' || q.answer === null)
      && words.every((w) => q.search.includes(w))).map((q) => q._id);
  }

  /** The bytes of a picture, from memory when it was used lately. */
  async function picture(file) {
    const info = (await get()).files.get(file);
    if (!info) return null;
    let data = pictures.get(file);
    if (data) pictures.delete(file);
    else {
      const chunks = [];
      for await (const c of images.openDownloadStream(info._id)) chunks.push(c);
      data = Buffer.concat(chunks);
      bytes += data.length;
    }
    pictures.set(file, data);
    for (const [name, old] of pictures) { if (bytes <= imageCacheMb * 1048576 || name === file) break; pictures.delete(name); bytes -= old.length; }
    return data;
  }
  return { get, ids, picture, askOnly: (q) => askOnly(q, comparePdf), answerOnly, row };
}

/** Tells running servers that the questions changed. */
export const bumpBank = (db) => db.collection('meta').updateOne({ _id: 'bank' }, { $inc: { version: 1 } }, { upsert: true });
