import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { bumpBank } from './bank.js';

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/** Copy one image into GridFS unless the same bytes are already there. */
async function putImage(images, folder, slug, file) {
  const filename = `${slug}/${path.basename(file)}`;
  const data = await readFile(path.join(folder, file));
  const sha256 = createHash('sha256').update(data).digest('hex');
  const old = await images.find({ filename }).toArray();
  if (old.length === 1 && old[0].metadata.sha256 === sha256) return { filename, added: 0 };
  await pipeline(Readable.from([data]), images.openUploadStream(filename, {
    metadata: { subject: slug, sha256, contentType: TYPES[path.extname(file).toLowerCase()] },
  }));
  await Promise.all(old.map((f) => images.delete(f._id)));
  return { filename, added: 1 };
}

const relink = (s, slug) => s.replace(/!\[figure\]\(images\/(.+?)\)/g, `![figure](${slug}/$1)`);

function toDocument(q, order, slug) {
  const image = (file) => `${slug}/${path.basename(file)}`;
  return {
    _id: `${slug}-${q.id.replaceAll('.', '-')}`,
    subject: slug,
    order,
    number: q.id,
    goId: q.go_id,
    title: q.title,
    topic: q.topic,
    exam: q.exam,
    type: q.type,
    marks: q.marks,
    question: relink(q.question, slug),
    options: q.options.map((o) => ({ label: o.label, text: relink(o.text, slug) })),
    optionsInImage: q.options_in_image,
    answer: q.answer,
    answerRaw: q.answer_raw,
    images: q.images.map((i) => ({ file: image(i.file), width: i.width, height: i.height })),
    screenshot: image(q.question_image),
    showOriginal: Boolean(q.show_original), // the text cannot show the printed layout, so show the picture too
    thumbnail: q.images.length ? image(q.images[0].file) : null,
    preview: q.question_plain.replace(/```[\s\S]*?```|!\[figure\]\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220),
    tags: q.tags,
    url: q.url,
    answerUrl: q.answer_url,
    pdfPage: q.pdf_page,
    search: [q.id, q.title, q.tags.join(' '), q.question_plain, ...q.options.map((o) => o.text_plain)].join(' ').toLowerCase(),
  };
}

/** Load data/<slug> into the database. Safe to repeat: it replaces what changed. */
export async function importSubject({ db, images }, folder) {
  const slug = path.basename(folder);
  const data = JSON.parse(await readFile(path.join(folder, 'questions.json'), 'utf8'));
  if (data.questions.length !== data.declared_count) {
    throw new Error(`${slug}: ${data.questions.length} questions, the PDF declares ${data.declared_count}`);
  }
  const files = [...new Set(data.questions.flatMap((q) => [q.question_image, ...q.images.map((i) => i.file)]))];
  const stored = [];
  for (let i = 0; i < files.length; i += 16) { // images first, so no question ever points at a missing one
    stored.push(...await Promise.all(files.slice(i, i + 16).map((f) => putImage(images, folder, slug, f))));
  }
  const docs = data.questions.map((q, i) => toDocument(q, i, slug));
  await db.collection('questions').bulkWrite(docs.map((d) => ({
    replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true },
  })));
  const gone = await db.collection('questions').deleteMany({ subject: slug, _id: { $nin: docs.map((d) => d._id) } });
  const stale = await images.find({ 'metadata.subject': slug, filename: { $nin: stored.map((s) => s.filename) } }).toArray();
  await Promise.all(stale.map((f) => images.delete(f._id)));

  const topics = new Map();
  docs.forEach((d) => topics.set(d.topic, (topics.get(d.topic) || 0) + 1));
  const years = [...new Set(docs.map((d) => d.exam.year).filter(Boolean))].sort((a, b) => b - a);
  await db.collection('subjects').replaceOne({ _id: slug }, {
    name: data.subject, count: docs.length, topics: [...topics].map(([name, count]) => ({ name, count })),
    years, source: data.source, importedAt: new Date(),
  }, { upsert: true });
  await bumpBank(db);
  return {
    slug, questions: docs.length, images: files.length,
    imagesWritten: stored.reduce((n, s) => n + s.added, 0), removed: gone.deletedCount + stale.length,
  };
}
